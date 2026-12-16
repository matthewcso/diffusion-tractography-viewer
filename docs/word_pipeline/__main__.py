"""Portable command line interface for another analysis repository."""

from __future__ import annotations

import argparse
from copy import deepcopy
from hashlib import sha256
import json
import os
import shutil
from pathlib import Path

from lxml import etree as xml

from . import core as word
from . import discovery, editorial, exports, title_page
from . import reviewer as reviewer_driver


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def checksum(path):
    return sha256(path.read_bytes()).hexdigest()


def save_word(path, info, parts, root):
    parts[word.DOCUMENT] = xml.tostring(root, encoding="UTF-8", standalone=True, xml_declaration=True)
    word.save_package(path, info, parts)


def mark_layout(root, layout):
    figures = word.select(root, "/w:document/w:body//w:drawing[.//a:blip]")
    tables = word.select(root, "/w:document/w:body/w:tbl")
    names = {}
    for key, index in layout.get("figures", {}).items():
        prop = word.select(figures[index], ".//wp:docPr")[0]
        original = prop.get("name")
        if original is None or original.startswith(word.PREFIX):
            raise ValueError(f"Figure {key} has an invalid or already managed name.")
        names[key] = original
        prop.set("name", word.PREFIX + key)
    for key, index in layout.get("tables", {}).items():
        props = tables[index].find(word.W + "tblPr")
        if props.find(word.W + "tblCaption") is not None:
            raise ValueError(f"Table {key} already has an accessibility name. Review its metadata first.")
        node = xml.Element(word.W + "tblCaption", {word.WVAL: word.PREFIX + key})
        before = next((child for child in props if child.tag in (word.W + "tblDescription", word.W + "tblPrChange")), None)
        props.append(node) if before is None else before.addprevious(node)
    return names


def init(source, document, bindings, layout):
    if source.resolve() == document.resolve() or document.exists() or bindings.exists():
        raise FileExistsError("Use new document and registry destinations for initialization.")
    _, parts = word.load_package(source)
    root = word.document_tree(parts[word.DOCUMENT])
    content = word.content_hash(root)
    source_hash = checksum(source)
    if layout.get("source_sha256", source_hash) != source_hash:
        raise ValueError("The layout is for a different source document. Verify the asset indexes.")
    names = mark_layout(root, layout)
    if word.content_hash(root, names) != content:
        raise ValueError("The layout changed Word content during initialization.")
    document.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, document)
    if checksum(document) != source_hash:
        raise ValueError("The initial working copy did not match the original SHA-256.")
    discovery.write_json(bindings, {
        "source_sha256": source_hash, "content_sha256": content, "fields": {}, "static": {},
        "figure_names": names, "references_at_end": layout.get("references_at_end", False),
        "layout": layout, "materialized": False, "deferred": {},
    })
    print(f"Initialized {document.name}. Both DOCX files have SHA-256 {source_hash}.")


def verify(source, document, bindings):
    manifest = read_json(bindings)
    if not manifest.get("materialized", True) and checksum(source) != checksum(document):
        raise ValueError("The initial Word copy differs from the source file bytes.")
    _, a = word.load_package(source)
    _, b = word.load_package(document)
    if checksum(source) != manifest["source_sha256"] or list(a) != list(b):
        raise ValueError("The source has changed or the package parts differ.")
    if any(a[name] != b[name] for name in a if name != word.DOCUMENT):
        raise ValueError("A non-document Word package part differs.")
    content = word.content_hash(word.document_tree(b[word.DOCUMENT]), manifest["figure_names"])
    if content != manifest["content_sha256"] or content != word.content_hash(word.document_tree(a[word.DOCUMENT])):
        raise ValueError("The original and bound Word content differ.")
    print(f"Original SHA-256 {checksum(source)}")
    print(f"Bound SHA-256    {checksum(document)}")
    print(f"Content SHA-256  {content}")




def _exports(args, *, update_title=False):
    title_page.require_manuscript(args.document)
    destination = args.exports or exports.default_destination(args.document)
    if destination is not None:
        exported = exports.export(args.document, destination, author=args.author)
        print(f"Verified {exported} figure/table Word exports.")
        if update_title:
            title_page.refresh(args.document, destination, author=args.author)


def _prepare(root, manifest):
    started_bound = manifest.get("materialized", True)
    if not started_bound:
        manifest["figure_names"] = mark_layout(root, manifest["layout"])
    return started_bound


def sync(args):
    """Apply known results. Discovery and any model review are separate commands."""
    title_page.require_manuscript(args.document)
    saved = read_json(args.bindings)
    manifest = deepcopy(saved)
    artifacts = read_json(args.artifacts)
    base = args.artifacts.parent
    values = artifacts["values"]
    original = checksum(args.document)
    info, parts = word.load_package(args.document)
    before = dict(parts)
    root = word.document_tree(parts[word.DOCUMENT])
    protected = word.protected_controls(root)
    started_bound = _prepare(root, manifest)
    added = discovery.attach_approved(root, manifest, values)
    asset_cleanup = word.clean_asset_markup(root)
    updated = {tag: discovery.format_value(values[spec["key"]], spec) for tag, spec in manifest["fields"].items()}
    changes, skipped = word.apply_saved_controls(root, updated)
    assets = {key: (base / path).read_bytes() for key, path in artifacts.get("figures", {}).items()}
    if assets or manifest["figure_names"]:
        word.update_figures(root, parts, assets)
    rules = artifacts.get("tables", {})
    tables = {key: word.read_table(base / rule["file"]) for key, rule in rules.items()}
    changes += word.update_tables(root, tables, rules)
    if word.protected_controls(root) != protected:
        raise ValueError("The refresh changed protected citation or Word field elements.")
    changed = bool(changes or added or asset_cleanup or before != parts or not started_bound)
    if args.check:
        if changed:
            raise ValueError("The manuscript needs a numeric refresh.")
        print(f"Verified {len(manifest['fields'])} saved bindings.")
        return
    if changed:
        if checksum(args.document) != original:
            raise ValueError("Word changed during refresh. Save and close it, then retry.")
        word.set_last_editor(parts, word.human_author(parts, args.author))
        save_word(args.document, info, parts, root)
    manifest["materialized"] = True
    manifest["last_refreshed_sha256"] = checksum(args.document)
    if manifest != saved:
        discovery.write_json(args.bindings, manifest)
    _exports(args, update_title=True)
    print(f"Applied saved bindings. {changes} value changes, {added} new anchors, {len(skipped)} edited or absent anchors left alone.")


def _write_flagged_copy(args, info, parts, root, manifest, values):
    """Write a separate copy with Word comments on unbound/incorrect-looking numbers.

    The working manuscript is never commented directly: comments would break the
    byte/content-hash invariants that ``verify`` and ``sync`` rely on. The author
    resolves each comment in the working copy (bind, mark static, add the missing
    producer, or fix the number), then re-runs sync/audit until no comments remain.
    """
    output = getattr(args, "commented_output", None)
    if output is None:
        return 0
    if output.resolve() == args.document.resolve() or output.exists():
        raise FileExistsError("Use a new path for the commented copy; the working manuscript is never commented directly.")
    if output.parent.name == "original_manuscript":
        raise ValueError("Choose a commented copy outside original_manuscript.")
    flagged, unanchored = discovery.flagged_numbers(root, manifest, values)
    count = word.add_comments(root, parts, flagged, author=args.author)
    if count:
        word.set_last_editor(parts, word.human_author(parts, args.author))
    parts[word.DOCUMENT] = xml.tostring(root, encoding="UTF-8", standalone=True, xml_declaration=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    word.save_package(output, info, parts)
    print(f"Wrote {count} comments on unbound or incorrect-looking numbers to {output} (working copy unchanged).")
    if unanchored:
        print(f"{len(unanchored)} bound number(s) appear incorrect but have no span to comment; see the review packet.")
    return count


def numeric_review(args):
    manifest = read_json(args.bindings)
    artifacts = read_json(args.artifacts)
    info, parts = word.load_package(args.document)
    root = word.document_tree(parts[word.DOCUMENT])
    _prepare(root, manifest)
    if args.command == "audit":
        pending = discovery.write_pending(root, manifest, artifacts["values"], args.document, artifacts.get("metric_descriptions"))
        incorrect = discovery.bound_incorrect(root, manifest, artifacts["values"])
        _write_flagged_copy(args, info, parts, root, manifest, artifacts["values"])
        print(f"Found {pending} unbound numeric occurrences ({len(incorrect)} bound numbers appear incorrect).")
        return
    if manifest.get("last_refreshed_sha256") != checksum(args.document):
        raise ValueError("Refresh the saved manuscript before running binding review.")
    decision_cmd = resolve_reviewer(args)
    pending, queued = discovery.queue_decisions(
        root, manifest, artifacts["values"], args.document, decisions=args.decisions,
        reviewer=decision_cmd, glossary=artifacts.get("metric_descriptions"),
    )
    if decision_cmd or args.decisions:
        discovery.write_json(args.bindings, manifest)
    _write_flagged_copy(args, info, parts, root, manifest, artifacts["values"])
    print(f"Reviewed {pending} pending claims. {queued} approved bindings are queued for the next refresh, "
          f"{len(manifest.get('flagged', {}))} numbers are flagged for comment.")


def add_reviewer_args(parser):
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--provider", choices=("codex", "opencode", "antigravity"))
    selection.add_argument("--reviewer", help="Custom JSON argument array for the reviewer command.")
    parser.add_argument("--model", help="Model ID for the selected provider.")


def resolve_reviewer(args):
    if args.provider:
        return reviewer_driver.command_json(args.provider, args.model)
    return args.reviewer or os.getenv("WORD_PIPELINE_REVIEWER")


def ensure_working_copy(document):
    if document.parent.name == "original_manuscript":
        raise ValueError("Choose a working copy under tracked_manuscript.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for action in ("init", "verify", "sync", "audit", "review-bindings", "review", "export"):
        cmd = commands.add_parser(action)
        cmd.add_argument("--document", type=Path, required=True)
        if action not in ("review", "export"):
            cmd.add_argument("--bindings", type=Path, required=True)
        if action in ("init", "verify"):
            cmd.add_argument("--source", type=Path, required=True)
        if action == "init":
            cmd.add_argument("--layout", type=Path)
        if action in ("sync", "audit", "review-bindings"):
            cmd.add_argument("--artifacts", type=Path, required=True)
        if action in ("export", "sync", "init"):
            cmd.add_argument("--exports", type=Path, help="Defaults to the manuscript's figures_tables directory.")
        if action in ("export", "sync", "init", "review", "audit", "review-bindings"):
            cmd.add_argument("--author", help="Human editor's name. Defaults to the saved Word author.")
        if action == "sync":
            cmd.add_argument("--check", action="store_true")
        if action in ("audit", "review-bindings"):
            cmd.add_argument("--commented-output", type=Path,
                             help="Write a separate copy with Word comments on unbound or incorrect-looking numbers. "
                                  "The working manuscript is unchanged.")
        if action == "review-bindings":
            cmd.add_argument("--decisions", type=Path)
            add_reviewer_args(cmd)
        if action == "review":
            cmd.add_argument("--output", type=Path, required=True)
            cmd.add_argument("--edits", type=Path, help="Optional reviewed editorial proposals in JSON.")
            add_reviewer_args(cmd)
    args = parser.parse_args()
    if args.command in {"init", "sync"}:
        ensure_working_copy(args.document)
    if args.command == "init":
        init(args.source, args.document, args.bindings, read_json(args.layout) if args.layout else {})
        _exports(args)
    elif args.command == "verify":
        verify(args.source, args.document, args.bindings)
    elif args.command == "sync":
        sync(args)
    elif args.command in {"audit", "review-bindings"}:
        numeric_review(args)
    elif args.command == "review":
        edits = editorial.review(args.document, args.output, author=args.author, edits=args.edits,
                                 reviewer=resolve_reviewer(args))
        print(f"Editorial suggestions written: {edits}.")
    elif args.exports or exports.default_destination(args.document):
        _exports(args, update_title=True)
    else:
        parser.error("Supply --exports for a manuscript outside tracked_manuscript.")


if __name__ == "__main__":
    main()

