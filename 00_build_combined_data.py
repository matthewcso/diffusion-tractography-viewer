"""Build the local five-case manifest from the public file allowlist and audit it offline."""

from pathlib import Path
import argparse, hashlib, json
import pandas as pd
from utils.shush_audit import assert_shush_clean

ROOT = Path(__file__).resolve().parent


def build_combined_data(manifest):
    rows = json.loads(manifest.read_text(encoding="utf-8"))
    records = []
    for case in ["05", "02", "03", "06", "15"]:
        paths = [k for k, n, h in rows if f"sub-{case}/" in k]
        if (
            len(paths) != 12
            or len(set(paths)) != 12
            or any("ses-01" not in k or ".." in k for k in paths)
        ):
            raise ValueError("Unexpected file selection")
        for suffix in [
            "_FLAIR.nii.gz",
            "_FLAIR_.nii.gz",
            "_synthseg.nii.gz",
            "_dwi.nii.gz",
            "_dwi.bvals",
            "_dwi.bvecs",
            "_dwi_mask.nii.gz",
        ]:
            if not any(k.endswith(suffix) for k in paths):
                raise ValueError(suffix)
        public_id = "sub-" + case
        records.append(
            dict(
                case_hash=hashlib.sha256(
                    ("ds004910-1.0.1/viewer/" + public_id).encode()
                ).hexdigest()[:16],
                accession="ds004910",
                public_id=public_id,
                session="ses-01",
                files=len(paths),
            )
        )
    if len(rows) != 60:
        raise ValueError("Unexpected scan count")
    df = pd.DataFrame(records)
    assert_shush_clean(df, hashed_cols=["case_hash"])
    return df


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", type=Path, default=ROOT / "source-files.json")
    ap.add_argument("--output", type=Path, default=ROOT / "data/combined_data.csv")
    ap.add_argument("--verify-against", type=Path)
    args = ap.parse_args()
    df = build_combined_data(args.input)
    if args.verify_against:
        pd.testing.assert_frame_equal(df, pd.read_csv(args.verify_against))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(args.output, index=False)
    print("Shush passed for five public accessions.")
