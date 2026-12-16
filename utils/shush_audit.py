"""Offline PII and secret auditing powered by vendored `shush` (MIT)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Iterable

import numpy as np
import pandas as pd

from utils import shush_vendor

# Labels that can false-positive on valid 16-char lowercase hex SHA-256 digests
# (for example, an all-digit 16-hex prefix looks like a 16-digit card/numeric ID).
HASH_COL_IGNORED_LABELS: frozenset[str] = frozenset(
    {"LONG_ID", "AADHAAR_IN", "CARD_SPACED", "CREDIT_CARD", "NIR_FR", "ETH_ADDR"}
)

_HEX16_CHARS = frozenset("0123456789abcdef")


def _is_hex16_series(series: pd.Series) -> bool:
    non_null = series.dropna().astype(str)
    if non_null.empty:
        return True
    return bool(
        non_null.map(
            lambda s: len(s) == 16 and set(s).issubset(_HEX16_CHARS)
        ).all()
    )


def scan_text_with_shush(
    text: str,
    *,
    ignored_labels: Iterable[str] = (),
) -> dict[str, int]:
    """Scan a string with vendored `shush` and return `{label: count}` findings."""
    if not text:
        return {}
    ignored = set(ignored_labels)
    _, counts = shush_vendor.redact(text)
    return {
        label: int(cnt)
        for label, cnt in counts.items()
        if cnt > 0 and label not in ignored
    }


def scan_dataframe_with_shush(
    df: pd.DataFrame,
    *,
    hashed_cols: Iterable[str] = (),
    allowed_non_phi_cols: Iterable[str] = (),
    ignored_labels: Iterable[str] = (),
) -> dict[str, dict[str, int]]:
    """Scan DataFrame headers and cell values for PII or secrets via `shush`.

    - Non-numeric/non-boolean columns are scanned cell-by-cell so adjacent float
      columns cannot form false-positive cross-column matches.
    - Columns explicitly listed in `hashed_cols` that pass strict 16-char lowercase
      hex validation suppress only `HASH_COL_IGNORED_LABELS`.
    - Numeric columns are checked for integer values with `abs(val) >= 10**8`
      (9+ digit integers such as unhashed PHINs/MRNs) without flagging floats.
    """
    _ = allowed_non_phi_cols  # Retained for signature parity with privacy guardrails.
    base_ignored = set(ignored_labels)
    hashed_set = {str(c) for c in hashed_cols}
    findings: dict[str, dict[str, int]] = {}

    # 1. Scan column headers.
    for col in df.columns:
        hdr_hits = scan_text_with_shush(str(col), ignored_labels=base_ignored)
        if hdr_hits:
            findings[f"__header__:{col}"] = hdr_hits

    # 2. Scan column values.
    for col in df.columns:
        col_str = str(col)
        ser = df[col]
        if ser.empty:
            continue

        if pd.api.types.is_bool_dtype(ser):
            continue

        if pd.api.types.is_numeric_dtype(ser):
            num = pd.to_numeric(ser, errors="coerce").dropna()
            if num.empty:
                continue
            int_mask = np.isfinite(num) & (num == np.trunc(num)) & (num.abs() >= 10**8)
            n_long = int(int_mask.sum())
            if n_long > 0 and "LONG_ID" not in base_ignored:
                findings[col_str] = {"LONG_ID": n_long}
            continue

        col_ignored = set(base_ignored)
        if col_str in hashed_set and _is_hex16_series(ser):
            col_ignored |= HASH_COL_IGNORED_LABELS

        col_counts: Counter[str] = Counter()
        for val in ser.dropna().astype(str):
            if not val or val in {"<NA>", "nan", "NaN", "None", "NaT"}:
                continue
            hits = scan_text_with_shush(val, ignored_labels=col_ignored)
            if hits:
                col_counts.update(hits)
        if col_counts:
            findings[col_str] = dict(col_counts)

    return findings


def assert_shush_clean(
    df: pd.DataFrame,
    *,
    hashed_cols: Iterable[str] = (),
    allowed_non_phi_cols: Iterable[str] = (),
    ignored_labels: Iterable[str] = (),
) -> None:
    """Fail-closed assertion raising `ValueError` (counts only) if `shush` detects PII/secrets."""
    findings = scan_dataframe_with_shush(
        df,
        hashed_cols=hashed_cols,
        allowed_non_phi_cols=allowed_non_phi_cols,
        ignored_labels=ignored_labels,
    )
    if findings:
        summary = ", ".join(f"{col}: {counts}" for col, counts in findings.items())
        raise ValueError(f"Shush PII/secret audit failed — detections in {summary}")


def scrub_dataframe_with_shush(
    df: pd.DataFrame,
    *,
    hashed_cols: Iterable[str] = (),
) -> tuple[pd.DataFrame, dict[str, int]]:
    """Redact detected PII/secrets cell-by-cell in string columns into `[LABEL]` tokens."""
    out = df.copy()
    hashed_set = {str(c) for c in hashed_cols}
    total: Counter[str] = Counter()

    for col in out.columns:
        col_str = str(col)
        ser = out[col]
        if pd.api.types.is_numeric_dtype(ser) or pd.api.types.is_bool_dtype(ser):
            continue
        col_ignored = (
            HASH_COL_IGNORED_LABELS
            if (col_str in hashed_set and _is_hex16_series(ser))
            else frozenset()
        )

        def _scrub_val(val: Any) -> Any:
            if val is None or (isinstance(val, float) and np.isnan(val)):
                return val
            try:
                if pd.isna(val):
                    return val
            except (TypeError, ValueError):
                pass
            text = str(val)
            if not text or text in {"<NA>", "nan", "NaN", "None", "NaT"}:
                return val
            if not col_ignored:
                redacted, counts = shush_vendor.redact(text)
                total.update(counts)
                return redacted
            hits = scan_text_with_shush(text, ignored_labels=col_ignored)
            if not hits:
                return val
            redacted, _ = shush_vendor.redact(text)
            total.update(hits)
            return redacted

        out[col] = ser.map(_scrub_val)

    return out, dict(total)


def scan_file_with_shush(
    path: str | Path,
    *,
    hashed_cols: Iterable[str] = (),
    scrub_out: str | Path | None = None,
    ignored_labels: Iterable[str] = (),
) -> dict[str, Any]:
    """Audit a file (`.csv` via DataFrame rules, or any text/office file via `shush_vendor`)."""
    fpath = Path(path)
    ext = fpath.suffix.lower()

    if ext == ".csv":
        df = pd.read_csv(fpath, low_memory=False)
        detected_hashes = set(str(c) for c in hashed_cols)
        for col in df.columns:
            if str(col).lower().endswith("_hash") and _is_hex16_series(df[col]):
                detected_hashes.add(str(col))
        findings = scan_dataframe_with_shush(
            df,
            hashed_cols=sorted(detected_hashes),
            ignored_labels=ignored_labels,
        )
        if scrub_out is not None:
            scrubbed_df, _ = scrub_dataframe_with_shush(
                df, hashed_cols=sorted(detected_hashes)
            )
            out_p = Path(scrub_out)
            out_p.parent.mkdir(parents=True, exist_ok=True)
            scrubbed_df.to_csv(out_p, index=False)
        return {
            "path": str(fpath),
            "mode": "csv_dataframe",
            "n_rows": int(len(df)),
            "n_cols": int(df.shape[1]),
            "findings": findings,
            "clean": len(findings) == 0,
        }

    extractor = shush_vendor.EXTRACTORS.get(ext)
    if extractor is None:
        return {
            "path": str(fpath),
            "mode": "unsupported",
            "findings": {"__file__": {f"unsupported:{ext}": 1}},
            "clean": False,
        }

    text = extractor(str(fpath))
    counts = scan_text_with_shush(text, ignored_labels=ignored_labels)
    if scrub_out is not None:
        out_p = Path(scrub_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        shush_vendor.scrub_file(str(fpath), str(out_p))
    return {
        "path": str(fpath),
        "mode": "text_extractor",
        "findings": {"__text__": counts} if counts else {},
        "clean": len(counts) == 0,
    }


def _iter_target_files(
    paths: Iterable[Path],
    extensions: Iterable[str] | None = None,
) -> list[Path]:
    allowed_exts = (
        {e.lower() if e.startswith(".") else f".{e.lower()}" for e in extensions}
        if extensions
        else set(shush_vendor.EXTRACTORS)
    )
    files: list[Path] = []
    for p in paths:
        if p.is_file():
            files.append(p)
        elif p.is_dir():
            for root, _, names in os.walk(p):
                for name in sorted(names):
                    cand = Path(root) / name
                    if cand.suffix.lower() in allowed_exts:
                        files.append(cand)
    return sorted(files)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m utils.shush_audit",
        description="Offline fail-closed PII/secret audit powered by vendored shush.",
    )
    parser.add_argument("paths", nargs="+", type=Path, help="Files or directories to audit")
    parser.add_argument("--ext", nargs="+", default=None, help="Optional file extensions to scan when walking directories (e.g. .csv)")
    parser.add_argument("--scrub-dir", type=Path, default=None, help="Optional directory for redacted copies")
    parser.add_argument("--json", action="store_true", help="Emit JSON summary")
    args = parser.parse_args(argv)

    targets = _iter_target_files(args.paths, extensions=args.ext)
    if not targets:
        print("No supported files found to audit.", file=sys.stderr)
        return 1

    results: list[dict[str, Any]] = []
    any_findings = False
    for target in targets:
        scrub_out = None
        if args.scrub_dir is not None:
            scrub_name = target.name if target.suffix.lower() == ".csv" else f"{target.stem}.scrubbed.txt"
            scrub_out = args.scrub_dir / scrub_name
        res = scan_file_with_shush(target, scrub_out=scrub_out)
        results.append(res)
        if not res["clean"]:
            any_findings = True

    if args.json:
        print(json.dumps({"clean": not any_findings, "files": results}, indent=2))
    else:
        for res in results:
            status = "CLEAN" if res["clean"] else f"FINDINGS {res['findings']}"
            print(f"[{status}] {res['path']}")

    return 1 if any_findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
