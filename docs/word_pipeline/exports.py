"""Build a manuscript's per-item Word copies and combined reference document."""

from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import posixpath
import re
from tempfile import TemporaryDirectory

from lxml import etree as xml

from . import core as word
from .discovery import write_json


CAPTION = re.compile(
    r"^\s*(?P<kind>(?:supplemental|supplementary|supporting)?\s*(?:fig(?:ure)?\.?|table))"
    r"\s+(?P<number>[A-Z]?\d+(?:[.-]\d+)?[a-z]?|[A-Z])(?=\s*[:.\-–—]|\s|$)", re.I,
)
GENERATED = re.compile(r"(?:Supplemental_)?(?:Figure|Table)_[A-Za-z0-9_.-]+\.docx")
SETTINGS = "word/settings.xml"
EXPORT_FORMAT = 2


def default_destination(document):
    return document.parent.parent / "figures_tables" if document.parent.name == "tracked_manuscript" else None


def _label(node):
    text = word.joined(word.select(node, ".//w:t[not(ancestor::w:del or ancestor::w:moveFrom)]"))
    match = CAPTION.match(text)
    if not match:
        return None
    # Captions have a label separator or Word's Caption style. Running prose that
    # starts with "Figure 1 shows" should not be mistaken for a caption.
    style = node.find(f"{word.W}pPr/{word.W}pStyle")
    styled = style is not None and style.get(word.WVAL, "").casefold().startswith("caption")
    if not styled and not re.match(r"\s*[:.\-–—]", text[match.end():]):
        return None
    kind = match["kind"].strip().casefold()
    label = "Table" if kind.endswith("table") else "Figure"
    supplemental = kind.startswith(("supplemental", "supplementary", "supporting"))
    stem = f"{'Supplemental_' if supplemental else ''}{label}_{match['number']}"
    return label, stem


def _section(body, index):
    for node in list(body)[index:]:
        if node.tag == word.W + "sectPr":
            return deepcopy(node)
        found = node.find(f"{word.W}pPr/{word.W}sectPr")
        if found is not None:
            return deepcopy(found)
    return xml.Element(word.W + "sectPr")


def _is_asset(node):
    if node.tag == word.W + "tbl":
        return "Table", node
    if node.tag == word.W + "p" and word.select(node, ".//w:drawing[not(ancestor::w:del or ancestor::w:moveFrom)]"):
        return "Figure", node
    return None


def _content(node):
    copy = deepcopy(node)
    word.strip_asset_history(copy)
    section = copy.find(f"{word.W}pPr/{word.W}sectPr")
    if section is not None:
        section.getparent().remove(section)
    for boundary in word.select(copy, ".//w:br[@w:type='page' or @w:type='column'] | .//w:pageBreakBefore | .//w:lastRenderedPageBreak"):
        boundary.getparent().remove(boundary)
    return copy


def manuscript_items(root):
    body = root.find(word.W + "body")
    assets, captions = {}, {}
    for index, node in enumerate(body):
        if asset := _is_asset(node):
            assets[index] = asset
        if node.tag == word.W + "p" and (caption := _label(node)):
            captions[index] = caption

    paired, used = {}, set()
    indexes = list(assets)
    # In the normal case, each displayed item has a unique caption in order.
    # This handles headings above or below an item and separate legend sections.
    for kind in ("Figure", "Table"):
        by_kind = [index for index in indexes if assets[index][0] == kind]
        by_label = {}
        for index, (label_kind, label) in captions.items():
            if label_kind == kind:
                by_label.setdefault(label.casefold(), []).append(index)
        if len(by_kind) == len(by_label):
            for asset_index, choices in zip(by_kind, by_label.values(), strict=True):
                caption_index = min(choices, key=lambda index: abs(index - asset_index))
                paired[asset_index] = caption_index
                used.add(caption_index)
    for position, index in enumerate(indexes):
        if index in paired:
            continue
        kind, _ = assets[index]
        left = indexes[position - 1] if position else -1
        right = indexes[position + 1] if position + 1 < len(indexes) else len(body)
        nearby = [n for n, label in captions.items() if left < n < right and label[0] == kind and n not in used]
        after = [n for n in nearby if n >= index]
        before = [n for n in nearby if n < index]
        # Reserve captions immediately after the preceding asset for that asset.
        if after or before:
            selected = min(after) if after else max(before)
            paired[index] = selected
            used.add(selected)

    for kind in ("Figure", "Table"):
        unpaired = [i for i, asset in assets.items() if i not in paired and asset[0] == kind]
        remaining = [i for i, label in captions.items() if i not in used and label[0] == kind]
        if unpaired and len(unpaired) != len(remaining):
            raise ValueError(f"Could not pair {len(unpaired)} manuscript {kind.lower()} item(s) with their captions.")
        paired.update(zip(unpaired, remaining))

    items = []
    for index, (_, node) in assets.items():
        caption_index = paired[index]
        blocks = [_content(node)]
        if caption_index != index:
            blocks.append(_content(body[caption_index]))
        items.append((captions[caption_index][1] + ".docx", blocks, _section(body, index)))
    names = [name.casefold() for name, _, _ in items]
    if len(names) != len(set(names)):
        raise ValueError("Duplicate manuscript figure or table labels.")
    return items


def _disable_history(parts):
    if SETTINGS in parts:
        settings = word.document_tree(parts[SETTINGS])
        for node in word.select(settings, "./w:trackRevisions | ./w:revisionView | ./w:rsids"):
            settings.remove(node)
        parts[SETTINGS] = xml.tostring(settings, encoding="UTF-8", xml_declaration=True, standalone=True)


def _prune_media(root, parts):
    if word.RELATIONSHIPS not in parts:
        return
    relations = word.document_tree(parts[word.RELATIONSHIPS])
    r_namespace = "{" + word.NS["r"] + "}"
    used = {value for node in root.iter() for key, value in node.attrib.items() if key.startswith(r_namespace)}
    # Drop main-document links to media, old comments, and headers/footers.
    # Use reference usage across all remaining parts before dropping media bytes.
    for rel in list(relations):
        typ = rel.get("Type", "").rsplit("/", 1)[-1]
        if rel.get("Id") not in used and (typ in {"image", "comments", "header", "footer"} or typ.startswith("comment")):
            relations.remove(rel)
    parts[word.RELATIONSHIPS] = xml.tostring(relations, encoding="UTF-8", xml_declaration=True, standalone=True)
    media = set()
    for path, data in parts.items():
        if not path.endswith(".rels"):
            continue
        base = posixpath.dirname(posixpath.dirname(path))
        for rel in word.document_tree(data):
            target = rel.get("Target", "")
            if rel.get("TargetMode") != "External":
                part = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(base, target))
                if part.startswith("word/media/"):
                    media.add(part)
    for name in list(parts):
        if (name.startswith("word/media/") and name not in media) or name.startswith("word/comments"):
            del parts[name]
    types = word.document_tree(parts["[Content_Types].xml"])
    for node in list(types):
        part = node.get("PartName")
        if part and part.lstrip("/") not in parts:
            types.remove(node)
    parts["[Content_Types].xml"] = xml.tostring(types, encoding="UTF-8", xml_declaration=True, standalone=True)


def _render(path, info, source_parts, source_root, items, author):
    parts = dict(source_parts)
    root = deepcopy(source_root)
    body = root.find(word.W + "body")
    for child in list(body):
        body.remove(child)
    section = xml.Element(word.W + "sectPr")
    for position, (_, blocks, geometry) in enumerate(items):
        if position:
            separator = xml.SubElement(body, word.W + "p")
            xml.SubElement(separator, word.W + "pPr").append(section)
        body.extend(deepcopy(block) for block in blocks)
        section = deepcopy(geometry)
        for node in word.select(section, "./w:headerReference | ./w:footerReference"):
            section.remove(node)
    body.append(section)
    _disable_history(parts)
    word.set_last_editor(parts, author)
    _prune_media(root, parts)
    parts[word.DOCUMENT] = xml.tostring(root, encoding="UTF-8", xml_declaration=True, standalone=True)
    word.save_package(path, [entry for entry in info if entry.filename in parts], parts)


def export(document, destination, *, author=None):
    checksum = sha256(document.read_bytes()).hexdigest()
    registry = destination.parent / (destination.name + ".manifest.json")
    previous = json.loads(registry.read_text(encoding="utf-8")) if registry.exists() else {}
    current_files = previous.get("files", {})
    if any(name != "all_figures_tables.docx" and not GENERATED.fullmatch(name) for name in current_files):
        raise ValueError("The figure/table export registry contains an unexpected filename.")
    if previous.get("format") == EXPORT_FORMAT and previous.get("source_sha256") == checksum and previous.get("author_override") == author and current_files and all(
        (destination / name).is_file() and sha256((destination / name).read_bytes()).hexdigest() == digest
        for name, digest in current_files.items()
    ):
        return len(current_files)
    info, parts = word.load_package(document)
    root = word.document_tree(parts[word.DOCUMENT])
    items = manuscript_items(root)
    if not items and not current_files:
        return 0
    editor = word.human_author(parts, author)
    destination.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".figure_table_export_", dir=destination.parent) as tmp:
        staged = Path(tmp)
        for name, blocks, geometry in items:
            _render(staged / name, info, parts, root, [(name, blocks, geometry)], editor)
        _render(staged / "all_figures_tables.docx", info, parts, root, items, editor)
        generated = {path.name: sha256(path.read_bytes()).hexdigest() for path in staged.iterdir()}
        if sha256(document.read_bytes()).hexdigest() != checksum:
            raise ValueError("Word changed during export. Save and close it, then retry.")
        for name in generated:
            if (destination / name).exists() and name not in current_files:
                raise FileExistsError(f"An unmanaged file conflicts with the manuscript export: {name}")
        for name in generated:
            (staged / name).replace(destination / name)
        for name in current_files.keys() - generated.keys():
            if GENERATED.fullmatch(name):
                (destination / name).unlink(missing_ok=True)
    write_json(registry, {"format": EXPORT_FORMAT, "source_sha256": checksum, "author_override": author, "files": generated})
    return len(generated)

