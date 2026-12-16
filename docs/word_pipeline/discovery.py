"""Find unbound numbers and turn reviewed claims into durable Word bindings."""

from __future__ import annotations

import json
import math
import re
import subprocess
from collections import Counter
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile

from . import core as word


NUMBER = re.compile(r"(?<!\w)[−+-]?\d+(?:,\d{3})*(?:\.\d+)?")
REFERENCES = re.compile(r"^(references|bibliography|works cited)\s*$", re.I)


def format_value(value, spec):
    if value is None:
        raise ValueError(f"The results cannot estimate {spec['key']}.")
    if spec.get("text"):
        return str(value)
    if spec.get("probability"):
        p = float(str(value).lstrip("<"))
        operator = "<" if p < .001 or str(value).startswith("<") else "="
        digits = f"{max(.001, p):.3f}"
        separator = spec.get("operator_space", "")
        return operator + separator + digits if spec.get("operator") else ("<" if operator == "<" else "") + digits
    if not math.isfinite(float(value)):
        raise ValueError(f"The results cannot estimate {spec['key']}.")
    number = format(float(value), f"{spec.get('sign', '')}{spec.get('grouping', '')}.{spec['digits']}f")
    return number.replace("-", "−") if spec.get("minus") == "−" else number


def numeric_spec(text, match, key):
    token = match[0]
    start = match.start()
    spec = {
        "key": key, "digits": len(token.rpartition(".")[2]) if "." in token else 0,
        "grouping": "," if "," in token else "", "sign": "+" if token.startswith("+") else "",
        "minus": "−" if token.startswith("−") else "-",
    }
    if key.endswith((".p", "_p")):
        spec["probability"] = True
        if operator := re.search(r"([=<])(\s*)$", text[:start]):
            start = operator.start()
            spec.update(operator=True, operator_space=operator[2])
    return start, match.end(), spec


def _projection(paragraph, fields):
    """Keep the original text of tagged spans in the review fingerprint after refresh."""
    chunks, unbound_segments, visited = [], [], set()
    full_offset, raw_offset = 0, 0
    raw_nodes = set(word.run_text_nodes(paragraph))
    for node in word.select(paragraph, ".//w:t[not(ancestor::w:del or ancestor::w:moveFrom or ancestor::w:fldSimple)]"):
        container = next(node.iterancestors(word.W + "p"), None)
        if container is not paragraph:
            continue
        control = next(node.iterancestors(word.W + "sdt"), None)
        if control is not None:
            tag = word.control_tag(control)
            if control not in visited and tag in fields:
                origin = fields[tag].get("origin", word.joined(word.select(control, "./w:sdtContent//w:t")))
                chunks.append(origin)
                full_offset += len(origin)
            visited.add(control)
        elif node in raw_nodes:
            text = node.text or ""
            chunks.append(text)
            unbound_segments.append((full_offset, full_offset + len(text), raw_offset))
            full_offset += len(text)
            raw_offset += len(text)
    return "".join(chunks), unbound_segments


def candidates(root, manifest):
    """Find numeric occurrences left outside managed fields and known data tables."""
    found, counts = [], Counter()
    body = root.find(word.W + "body")
    section = ""
    for paragraph in word.select(body, ".//w:p"):
        if manifest.get("references_at_end") and paragraph.getparent() is body:
            heading = word.joined(word.run_text_nodes(paragraph)).strip()
            if REFERENCES.fullmatch(heading):
                break
        table = next(paragraph.iterancestors(word.W + "tbl"), None)
        if table is not None:
            label = table.find(f"{word.W}tblPr/{word.W}tblCaption")
            if label is not None and label.get(word.WVAL, "").startswith(word.PREFIX):
                continue
        if paragraph.getparent() is body:
            label = word.joined(word.run_text_nodes(paragraph)).strip()
            if label.casefold() in {"abstract", "background", "introduction", "methods", "results",
                                   "discussion", "limitations", "conclusions", "conclusion"}:
                section = label
        context, segments = _projection(paragraph, manifest["fields"])
        for match in NUMBER.finditer(context):
            covered = [(a, b, raw) for a, b, raw in segments if a < match.end() and b > match.start()]
            if sum(min(b, match.end()) - max(a, match.start()) for a, b, _ in covered) != len(match[0]):
                continue
            a, _, raw = covered[0]
            start = raw + match.start() - a
            signature = f"{section}\n{context}\n{match.start()}"
            counts[signature] += 1
            identifier = sha256(f"{signature}\n{counts[signature]}".encode()).hexdigest()[:24]
            excerpt_start = max(0, match.start() - 120)
            excerpt_end = min(len(context), match.end() + 120)
            excerpt = context[excerpt_start:match.start()] + "⟦" + match[0] + "⟧" + context[match.end():excerpt_end]
            found.append({
                "id": identifier, "section": section, "token": match[0], "context": excerpt,
                "_paragraph": paragraph, "_start": start, "_end": start + len(match[0]),
            })
    return found


def _matching_keys(token, values):
    """Metric keys whose current numeric value equals this token (text match proves nothing)."""
    try:
        target = float(token.replace(",", "").replace("−", "-"))
    except (TypeError, ValueError, AttributeError):
        return []
    matches = []
    for key, value in (values or {}).items():
        if isinstance(value, bool):
            continue
        try:
            current = float(str(value).strip().lstrip("<").replace(",", ""))
        except (TypeError, ValueError):
            continue
        if current == target:
            matches.append(key)
    return sorted(matches)


def _describe(candidate, values, reasons):
    """Classify one unbound candidate and draft the Word comment proposed for it."""
    token = candidate["token"]
    where = f" in {candidate['section']}" if candidate.get("section") else ""
    identifier = candidate["id"]
    reason = (reasons or {}).get(identifier)
    if reason:
        return {
            "status": "flagged", "matches": _matching_keys(token, values),
            "comment": (
                f'Number "{token}"{where} was flagged in review: {reason} '
                "Confirm the statistic, cohort, denominator, units, and rounding against "
                f"the analysis before use. Candidate {identifier}."
            ),
        }
    matches = _matching_keys(token, values)
    if matches:
        return {
            "status": "unbound", "matches": matches,
            "comment": (
                f'Unbound number "{token}"{where}: no approved binding to an analysis result. '
                f"It matches the current value of {', '.join(matches)}, but matching text alone "
                "does not prove the same statistic — confirm cohort, window, denominator, units, "
                f"and rounding, then bind it or mark it static. Candidate {identifier}."
            ),
        }
    return {
        "status": "unbound_no_match", "matches": matches,
        "comment": (
            f'Unbound number "{token}"{where} appears incorrect or unverified: no current '
            "analysis value matches it. Check whether it is stale, mistyped, or from a "
            "different cohort/window, or add the missing analysis output and bind it. "
            f"Candidate {identifier}."
        ),
    }


def bound_incorrect(root, manifest, values):
    """Managed controls whose displayed text is not the expected formatted result.

    Covers edited, duplicated, or missing anchors left behind by a refresh and
    bindings whose key is absent from (or not estimable from) the current artifacts.
    Entries with ``_control`` can be commented in place; missing anchors cannot.
    """
    values = values or {}
    fields = manifest.get("fields", {})
    controls = [node for node in word.select(root, "//w:sdt") if word.control_tag(node) in fields]
    counts = Counter(word.control_tag(node) for node in controls)
    incorrect = []
    for control in controls:
        tag = word.control_tag(control)
        spec = fields[tag]
        key = spec["key"]
        displayed = word.joined(word.select(control, "./w:sdtContent//w:t[not(ancestor::w:del or ancestor::w:moveFrom)]"))
        expected, status, detail = None, None, ""
        if counts[tag] != 1:
            status, detail = "duplicate_bound", "the same binding anchor occurs more than once"
        elif key not in values:
            status, detail = "unverifiable_bound", f"its key '{key}' is absent from the current analysis values"
        else:
            try:
                expected = format_value(values[key], spec)
            except Exception as exc:  # missing/non-numeric estimate: cannot verify this number
                status, detail = "unverifiable_bound", f"its result cannot be formatted ({exc})"
            else:
                if displayed != expected:
                    status, detail = "incorrect_bound", f"it displays '{displayed}' but {key} formats to '{expected}'"
        if status is None:
            continue
        incorrect.append({
            "id": tag, "key": key, "token": displayed, "expected": expected, "status": status,
            "comment": (
                f'Bound number appears incorrect: {detail}. Refresh from the analysis '
                "or fix the anchor before relying on this value."
            ),
            "_control": control,
        })
    for tag in sorted(set(fields) - set(counts)):
        spec = fields[tag]
        key = spec["key"]
        expected = None
        if key in values:
            try:
                expected = format_value(values[key], spec)
            except Exception:
                expected = None
        incorrect.append({
            "id": tag, "key": key, "token": None, "expected": expected, "status": "missing_bound",
            "comment": "Bound number appears incorrect: its binding anchor is missing from the manuscript.",
            "_control": None,
        })
    return incorrect


def flagged_numbers(root, manifest, values):
    """Numbers to comment: unbound candidates plus bound numbers that appear incorrect.

    Reviewer-flagged (``comment`` decisions) and missing-metric candidates keep their
    recorded reasons. Candidates already queued for the next refresh are left alone.
    Returns (anchored placements for ``add_comments``, unanchored incorrect entries).
    """
    reasons = {**(manifest.get("missing_metrics") or {}), **(manifest.get("flagged") or {})}
    queued = set(manifest.get("queued", {}))
    flagged = []
    for candidate in candidates(root, manifest):
        if candidate["id"] in manifest.get("static", {}) or candidate["id"] in queued:
            continue
        described = _describe(candidate, values, reasons)
        flagged.append({**candidate, **described})
    incorrect = bound_incorrect(root, manifest, values)
    flagged.extend(item for item in incorrect if item.get("_control") is not None)
    return flagged, [item for item in incorrect if item.get("_control") is None]


def review_packet(root, manifest, values, metric_descriptions=None, assets=None):
    metric_values = values if isinstance(values, dict) else {}
    metric_keys = metric_values.keys() if isinstance(values, dict) else values
    reasons = {**(manifest.get("missing_metrics") or {}), **(manifest.get("flagged") or {})}
    excluded = {**manifest.get("static", {}), **manifest.get("flagged", {})}
    pending = [item for item in candidates(root, manifest) if item["id"] not in excluded]
    public = []
    for item in pending:
        described = _describe(item, metric_values, reasons)
        public.append({key: value for key, value in item.items() if not key.startswith("_")} | described)
    incorrect = [
        {key: value for key, value in item.items() if not key.startswith("_")}
        for item in bound_incorrect(root, manifest, metric_values)
    ] if isinstance(values, dict) else []
    glossary = {key: (metric_descriptions or {}).get(key, "") for key in sorted(metric_keys)}
    return {"candidates": public, "incorrect": incorrect, "metrics": glossary, "assets": assets or {}}, pending


def automatic_review(command, packet):
    argv = json.loads(command)
    if not isinstance(argv, list) or not argv or not all(isinstance(arg, str) for arg in argv):
        raise ValueError("The reviewer command must be a JSON array of arguments.")
    policy = Path(__file__).with_name("REVIEW_PROMPT.md").read_text(encoding="utf-8")
    completed = subprocess.run(
        argv, input=json.dumps({"instructions": policy, **packet}, ensure_ascii=False),
        text=True, encoding="utf-8", capture_output=True, check=True, timeout=600,
    )
    return json.loads(completed.stdout)


def incorporate(root, manifest, pending, decisions, metric_keys):
    """Apply only known metric keys and literal static decisions to the exact scanned spans."""
    if not isinstance(decisions, dict) or set(decisions) != {item["id"] for item in pending}:
        raise ValueError("The review must cover each pending candidate exactly once. Rescan if Word edits moved a span.")
    fields = manifest["fields"]
    ids = [int(n.get(word.WVAL)) for n in word.select(root, "//w:sdtPr/w:id")]
    next_id = max([0, *ids]) + 1
    operations = {}
    for item in pending:
        decision = decisions[item["id"]]
        if not isinstance(decision, dict) or len(decision) != 1:
            raise ValueError(f"Review {item['id']} must have one key or static decision.")
        if "static" in decision and isinstance(decision["static"], str) and decision["static"].strip():
            manifest.setdefault("static", {})[item["id"]] = decision["static"]
            continue
        if "missing_metric" in decision:
            raise ValueError(f"Review {item['id']} needs an analysis output. {decision['missing_metric']}")
        key = decision.get("key")
        if not isinstance(key, str) or key not in metric_keys:
            raise ValueError(f"Unknown metric in review {item['id']}. Implement its producer and rescan first.")
        paragraph = item["_paragraph"]
        text = word.joined(word.run_text_nodes(paragraph))
        match = NUMBER.match(text, item["_start"])
        if match is None or match.end() != item["_end"] or match[0] != item["token"]:
            raise ValueError(f"The approved span {item['id']} changed or crosses protected text.")
        start, end, spec = numeric_spec(text, match, key)
        spec["origin"] = text[start:end]
        if item["section"].casefold() in {"conclusions", "conclusion"}:
            spec["section"] = "conclusions"
        tag = f"{word.PREFIX}new:{item['id']}"
        if tag in fields:
            raise ValueError(f"Review {item['id']} duplicates an existing control.")
        fields[tag] = spec
        operations.setdefault(paragraph, []).append((start, end, tag, next_id))
        next_id += 1
    for paragraph, bindings in operations.items():
        for start, end, tag, number in sorted(bindings, reverse=True):
            word.place_control(paragraph, start, end, tag, number)
    return sum(len(items) for items in operations.values())


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, suffix=".json.tmp", delete=False) as handle:
        temporary = Path(handle.name)
    try:
        temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def queue_decisions(root, manifest, values, document, *, decisions=None, reviewer=None, glossary=None):
    """Review new claims against refreshed results, without changing the Word document.

    A ``comment`` decision flags a number that appears incorrect without binding it:
    the reason is stored in ``manifest['flagged']`` so later audits comment that exact
    span in a review copy. ``missing_metric`` reasons are likewise persisted so the
    next commented copy can explain what analysis output is needed.
    """
    packet, pending = review_packet(root, manifest, values, glossary)
    packet_path = document.with_suffix(".review.json")
    if decisions is None and reviewer is None:
        write_json(packet_path, packet)
        return len(pending), 0
    if not pending:
        return 0, 0
    proposed = json.loads(decisions.read_text(encoding="utf-8")) if decisions else automatic_review(reviewer, packet)
    if not isinstance(proposed, dict) or proposed.keys() != {item["id"] for item in pending}:
        raise ValueError("Provide exactly one decision per pending claim in the current manuscript.")
    queued = manifest.setdefault("queued", {})
    static = manifest.setdefault("static", {})
    flagged = manifest.setdefault("flagged", {})
    missing = {}
    for identifier, decision in proposed.items():
        if not isinstance(decision, dict) or len(decision) != 1:
            raise ValueError(f"Invalid review decision for {identifier}: exactly one key, static, comment, or missing-metric decision is required.")
        kind, value = next(iter(decision.items()))
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"Empty review decision for {identifier}.")
        if kind == "static":
            static[identifier] = value
        elif kind == "key" and value in values:
            queued[identifier] = value
        elif kind == "comment":
            flagged[identifier] = value
        elif kind == "missing_metric":
            missing[identifier] = value
        else:
            raise ValueError(f"Unknown review decision or metric for {identifier}.")
    if missing:
        manifest["missing_metrics"] = missing
        write_json(packet_path, {**packet, "missing_metrics": missing})
    else:
        manifest.pop("missing_metrics", None)
    return len(pending), len(queued)


def attach_approved(root, manifest, values):
    """Materialize previously approved mappings when their exact text still matches."""
    queued = manifest.setdefault("queued", {})
    # Accept registries written before numeric refresh and model review were separated.
    queued.update(manifest.pop("deferred", {}))
    if not queued:
        return 0
    attached = [item for item in candidates(root, manifest) if item["id"] in queued]
    approvals = {item["id"]: {"key": queued[item["id"]]} for item in attached}
    added = incorporate(root, manifest, attached, approvals, values.keys())
    for identifier in approvals:
        del queued[identifier]
    return added


def write_pending(root, manifest, values, document, glossary=None):
    packet, pending = review_packet(root, manifest, values, glossary)
    write_json(document.with_suffix(".review.json"), packet)
    return len(pending)

