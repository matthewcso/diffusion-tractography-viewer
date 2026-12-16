"""Patch named Word content controls and embedded assets without reserializing other parts."""

from __future__ import annotations

from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

from lxml import etree as xml


DOCUMENT = "word/document.xml"
RELATIONSHIPS = "word/_rels/document.xml.rels"
COMMENTS = "word/comments.xml"
COMMENTS_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments"
COMMENTS_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"
RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
PREFIX = "postevt:"
NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}
W = f"{{{NS['w']}}}"
WVAL = W + "val"
SPACE = "{http://www.w3.org/XML/1998/namespace}space"


def select(node, expression):
    return node.xpath(expression, namespaces=NS)


def document_tree(data):
    return xml.fromstring(data, parser=xml.XMLParser(resolve_entities=False, no_network=True))


def run_text_nodes(paragraph):
    """Read the accepted text while keeping citation and built-in field controls opaque."""
    return select(paragraph, ".//w:t[not(ancestor::w:sdt or ancestor::w:del or ancestor::w:moveFrom or ancestor::w:fldSimple)]")


def joined(nodes):
    return "".join(node.text or "" for node in nodes)


def control_tag(control):
    tag = control.find(f"{W}sdtPr/{W}tag")
    return tag.get(WVAL, "") if tag is not None else ""


def protected_controls(root):
    return Counter(
        xml.tostring(node, exclusive=True, method="c14n")
        for node in select(root, "//w:sdt | //w:fldSimple | //w:instrText | //w:fldChar")
        if node.tag != W + "sdt" or not control_tag(node).startswith(PREFIX)
    )


def place_control(paragraph, start, end, tag, id_number, replacement=None):
    """Lift one contiguous span out of Word text runs, keeping formatting and revision parents."""
    cursor = 0
    spans = []
    for node in run_text_nodes(paragraph):
        length = len(node.text or "")
        if max(start, cursor) < min(end, cursor + length):
            spans.append((node, max(0, start - cursor), min(length, end - cursor)))
        cursor += length
    runs = [node.getparent() for node, _, _ in spans]
    mixed = list(dict.fromkeys(run for run in runs if len(run) - len(run.findall(W + "rPr")) > 1))
    if mixed:
        for run in mixed:
            parent = run.getparent()
            formatting = run.find(W + "rPr")
            for child in run:
                if child is formatting:
                    continue
                fragment = xml.Element(W + "r", attrib=run.attrib)
                if formatting is not None:
                    fragment.append(deepcopy(formatting))
                fragment.append(deepcopy(child))
                run.addprevious(fragment)
            parent.remove(run)
        return place_control(paragraph, start, end, tag, id_number, replacement)
    if not spans or any(
        run.tag != W + "r" or set(child.tag for child in run) - {W + "rPr", W + "t"}
        or len(run.findall(W + "t")) != 1
        for run in runs
    ):
        raise ValueError(f"Text span for {tag} includes an unsupported Word run.")
    parent = runs[0].getparent()
    if any(run.getparent() is not parent for run in runs):
        raise ValueError(f"Text span for {tag} crosses a revision or hyperlink boundary.")
    first = parent.index(runs[0])
    last = parent.index(runs[-1])
    if list(parent)[first:last + 1] != runs:
        raise ValueError(f"Text span for {tag} crosses a protected Word element.")

    def fragment(run, text):
        result = deepcopy(run)
        node = result.find(W + "t")
        node.text = text
        node.set(SPACE, "preserve")
        return result

    head = (spans[0][0].text or "")[:spans[0][1]]
    tail = (spans[-1][0].text or "")[spans[-1][2]:]
    content_runs = (
        [fragment(node.getparent(), (node.text or "")[left:right]) for node, left, right in spans]
        if replacement is None else [fragment(runs[0], replacement)]
    )
    parts = []
    if head:
        parts.append(fragment(runs[0], head))
    if tag is None:
        parts.extend(content_runs)
    else:
        control = xml.Element(W + "sdt")
        props = xml.SubElement(control, W + "sdtPr")
        xml.SubElement(props, W + "alias", {WVAL: tag.removeprefix(PREFIX).rsplit(":", 1)[0]})
        xml.SubElement(props, W + "tag", {WVAL: tag})
        xml.SubElement(props, W + "id", {WVAL: str(id_number)})
        xml.SubElement(props, W + "richText")
        xml.SubElement(control, W + "sdtContent").extend(content_runs)
        parts.append(control)
    if tail:
        parts.append(fragment(runs[-1], tail))
    for run in runs:
        parent.remove(run)
    for offset, item in enumerate(parts):
        parent.insert(first + offset, item)


def replace_text(node, text, *, allow_empty=False):
    """Update text inside a managed cell or control, leaving its paragraph and run properties."""
    if select(node, ".//w:sdt | .//w:fldSimple | .//w:instrText | .//w:fldChar | .//w:drawing"):
        raise ValueError("A managed region contains a protected citation, field or drawing.")
    nodes = select(node, ".//w:t[not(ancestor::w:del or ancestor::w:moveFrom)]")
    if joined(nodes) == text:
        return False
    if not nodes:
        if not allow_empty:
            raise ValueError("A managed text field has no text run.")
        paragraph = node.find(W + "p")
        if paragraph is None:
            raise ValueError("A managed cell has no Word paragraph.")
        run = xml.SubElement(paragraph, W + "r")
        nodes = [xml.SubElement(run, W + "t")]
    nodes[0].text = text
    nodes[0].set(SPACE, "preserve")
    for extra in nodes[1:]:
        extra.text = None
    return True


def update_controls(root, values):
    seen = set()
    changed = 0
    for control in select(root, "//w:sdt"):
        tag = control_tag(control)
        if not tag.startswith(PREFIX):
            continue
        if tag in seen:
            raise ValueError(f"Duplicate manuscript control {tag}.")
        seen.add(tag)
        if tag not in values:
            raise ValueError(f"Unregistered manuscript control {tag}.")
        if values[tag] is not None:
            changed += replace_text(control.find(W + "sdtContent"), values[tag])
    if missing := values.keys() - seen:
        raise ValueError(f"{len(missing)} manuscript controls are missing. First missing control: {min(missing)}.")
    return changed


def format_pvalue_cell(cell, value):
    try:
        significant = float(value.strip().lstrip("<")) < .05
    except ValueError:
        return
    for node in run_text_nodes(cell):
        run = node.getparent()
        props = run.find(W + "rPr")
        if props is None:
            props = xml.Element(W + "rPr")
            run.insert(0, props)
        bold = props.find(W + "b")
        if bold is None:
            bold = xml.SubElement(props, W + "b")
        bold.set(WVAL, "1" if significant else "0")


def update_figures(root, parts, assets):
    rels = document_tree(parts[RELATIONSHIPS])
    targets = {rel.get("Id"): rel.get("Target") for rel in rels if rel.get("TargetMode") != "External"}
    embedded = Counter(node.get(f"{{{NS['r']}}}embed") for node in select(root, "//a:blip"))
    replaced = set()
    for drawing in select(root, "//w:drawing"):
        prop = next(iter(select(drawing, ".//wp:docPr")), None)
        if prop is None or not prop.get("name", "").startswith(PREFIX):
            continue
        key = prop.get("name").removeprefix(PREFIX)
        linked = select(drawing, ".//a:blip")
        if key in replaced or len(linked) != 1:
            raise ValueError(f"Ambiguous embedded figure {key}.")
        rid = linked[0].get(f"{{{NS['r']}}}embed")
        target = targets.get(rid, "")
        part = f"word/{target}"
        if embedded[rid] != 1 or part not in parts or not target.startswith("media/") or not target.endswith(".png"):
            raise ValueError(f"Figure {key} requires an unshared embedded PNG.")
        new_data = assets[key]
        if not new_data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"Generated figure {key} is not a PNG.")
        parts[part] = new_data
        replaced.add(key)
    if replaced != assets.keys():
        raise ValueError("One or more managed figures were removed or renamed.")


def load_package(path: Path):
    with ZipFile(path) as archive:
        info = archive.infolist()
        parts = {item.filename: archive.read(item) for item in info}
    if len(info) != len(parts):
        raise ValueError("The Word package has duplicate parts.")
    return info, parts


def save_package(path, info, parts):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, suffix=".docx", delete=False) as handle:
        temp = Path(handle.name)
    try:
        with ZipFile(temp, "w") as archive:
            for item in info:
                archive.writestr(item, parts[item.filename])
            # Parts created during editing (e.g. word/comments.xml) have no source entry.
            known = {item.filename for item in info}
            for name in sorted(parts):
                if name not in known:
                    archive.writestr(name, parts[name])
        with ZipFile(temp) as archive:
            if archive.testzip() is not None:
                raise ValueError("The refreshed Word package failed its ZIP integrity check.")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def read_table(path):
    with ZipFile(path) as archive:
        document = document_tree(archive.read(DOCUMENT))
    tables = select(document, "/w:document/w:body/w:tbl")
    if len(tables) != 1:
        raise ValueError(f"{path.name} must contain exactly one top-level table.")
    return [[joined(run_text_nodes(cell)) for cell in row.findall(W + "tc")] for row in tables[0].findall(W + "tr")]


def content_hash(root, figure_names=None):
    """Hash Word content after removing pipeline anchors and normalizing split runs."""
    root = deepcopy(root)
    for control in select(root, "//w:sdt"):
        if control_tag(control).startswith(PREFIX):
            for child in list(control.find(W + "sdtContent")):
                control.addprevious(child)
            control.getparent().remove(control)
    for node in select(root, "//w:tblPr/w:tblCaption"):
        if node.get(WVAL, "").startswith(PREFIX):
            node.getparent().remove(node)
    for node in select(root, "//wp:docPr"):
        key = node.get("name", "").removeprefix(PREFIX)
        if node.get("name", "").startswith(PREFIX):
            node.set("name", (figure_names or {})[key])

    # Normalize Word run boundaries. Keep each character's formatting and all
    # intervening markup, including tabs, hyperlinks, fields and revisions.
    for run in select(root, "//w:r"):
        props = run.find(W + "rPr")
        children = [child for child in run if child is not props]
        if len(children) > 1:
            for child in children:
                fragment = xml.Element(W + "r", attrib=run.attrib)
                if props is not None:
                    fragment.append(deepcopy(props))
                fragment.append(deepcopy(child))
                run.addprevious(fragment)
            run.getparent().remove(run)
    for node in select(root, "//w:r/w:t"):
        node.attrib.pop(SPACE, None)
        run = node.getparent()
        prev = run.getprevious()
        if prev is None or prev.tag != W + "r":
            continue
        prev_text = prev.find(W + "t")
        if prev_text is None or len(prev) != 1 + len(prev.findall(W + "rPr")) or prev.attrib != run.attrib:
            continue
        formats = [xml.tostring(props, method="c14n", exclusive=True) if props is not None else b""
                   for props in (prev.find(W + "rPr"), run.find(W + "rPr"))]
        if formats[0] == formats[1]:
            prev_text.text = (prev_text.text or "") + (node.text or "")
            run.getparent().remove(run)
    return sha256(xml.tostring(root, method="c14n", exclusive=True)).hexdigest()


def _row_key(texts, count):
    labels = tuple(label.strip() for label in texts[:count])
    return labels[0] if count == 1 else labels


def update_tables(root, tables, rules=None):
    rules = rules or {}
    seen = set()
    changed = 0
    for table in select(root, "//w:tbl[w:tblPr/w:tblCaption]"):
        caption = table.find(f"{W}tblPr/{W}tblCaption").get(WVAL)
        if not caption.startswith(PREFIX):
            continue
        key = caption.removeprefix(PREFIX)
        if key in seen:
            raise ValueError(f"Duplicate managed Word table {key}.")
        seen.add(key)
        generated = tables[key]
        rule = rules.get(key, {})
        key_columns = rule.get("key_columns", 1)
        aliases = rule.get("aliases", {})
        lookup = {_row_key(row, key_columns): row for row in generated[1:]}
        rows = table.findall(W + "tr")
        for index, row in enumerate(rows):
            cells = row.findall(W + "tc")
            authored = [joined(run_text_nodes(cell)) for cell in cells]
            if index == 0:
                for col, label in enumerate(authored):
                    n = re.search(r"(?<=N = )[\d,]+", generated[0][col])
                    if n is not None:
                        target = re.sub(r"(?<=N = )[\d,]+", n[0], label)
                        changed += replace_text(cells[col], target)
                continue
            row_key = _row_key(authored, key_columns)
            generated_row = lookup.get(aliases.get(row_key, row_key))
            if generated_row is None:
                raise ValueError(f"Managed row in {key} has no generated match: {row_key}.")
            if len(generated_row) != len(cells):
                raise ValueError(f"A managed row in {key} has an unexpected number of cells.")
            for col in range(key_columns, len(cells)):
                if replace_text(cells[col], generated_row[col], allow_empty=True):
                    changed += 1
                    if "p-value" in generated[0][col] and generated_row[col].strip():
                        format_pvalue_cell(cells[col], generated_row[col])
    if seen != tables.keys():
        raise ValueError("One or more managed Word tables were removed or renamed.")
    return changed


def apply_saved_controls(root, values):
    """Update intact controls and leave edited, deleted or duplicated anchors for review."""
    controls = [item for item in select(root, "//w:sdt") if control_tag(item).startswith(PREFIX)]
    counts = Counter(control_tag(item) for item in controls)
    skipped = {tag for tag, value in values.items() if value is not None and counts[tag] != 1}
    changed = 0
    for control in controls:
        tag = control_tag(control)
        value = values.get(tag)
        if value is None or tag in skipped:
            continue
        content = control.find(W + "sdtContent")
        if content is None or select(content, ".//w:sdt | .//w:fldSimple | .//w:instrText | .//w:fldChar | .//w:drawing"):
            skipped.add(tag)
            continue
        changed += replace_text(content, value)
    return changed, skipped


def strip_asset_history(node):
    """Keep the displayed version of an asset, with no revision or comment markup."""
    for change in select(node, ".//w:del | .//w:moveFrom"):
        parent = change.getparent()
        if parent is not None:
            if parent.tag in (W + "trPr", W + "tcPr"):
                target = parent.getparent()
                target.getparent().remove(target)
            else:
                parent.remove(change)
    for change in select(node, ".//w:ins | .//w:moveTo"):
        if change.getparent() is not None:
            for child in list(change):
                change.addprevious(child)
            change.getparent().remove(change)
    ignored = {
        "cellDel", "cellIns", "cellMerge", "commentRangeStart", "commentRangeEnd", "commentReference",
        "moveFromRangeStart", "moveFromRangeEnd", "moveToRangeStart", "moveToRangeEnd",
        "tblGridChange", "tblPrExChange", "numberingChange",
    }
    for item in list(node.iter()):
        name = xml.QName(item.tag).localname if isinstance(item.tag, str) else ""
        if item is not node and item.getparent() is not None and (name in ignored or name.endswith("PrChange")):
            item.getparent().remove(item)
        else:
            for attr in list(item.attrib):
                if attr.startswith(W + "rsid"):
                    del item.attrib[attr]


def human_author(parts, name=None):
    """Use a configured human name or the human author already recorded in the document."""
    metadata = "docProps/core.xml"
    core = document_tree(parts[metadata]) if metadata in parts else None
    dc = "http://purl.org/dc/elements/1.1/"
    cp = "http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
    candidates = [name]
    if core is not None:
        candidates.extend((core.findtext(f"{{{cp}}}lastModifiedBy"), core.findtext(f"{{{dc}}}creator")))
    for candidate in candidates:
        if candidate and candidate.strip() and candidate.strip().casefold() not in {
            "python-docx", "ai assistant", "chatgpt", "codex", "unknown", "author",
        }:
            return candidate.strip()
    raise ValueError("Provide the human editor's name with --author.")


def set_last_editor(parts, author):
    metadata = "docProps/core.xml"
    if metadata not in parts:
        return
    core = document_tree(parts[metadata])
    tag = "{http://schemas.openxmlformats.org/package/2006/metadata/core-properties}lastModifiedBy"
    if core.findtext(tag) != author:
        node = core.find(tag)
        if node is None:
            node = xml.SubElement(core, tag)
        node.text = author
        parts[metadata] = xml.tostring(core, encoding="UTF-8", xml_declaration=True, standalone=True)



def clean_asset_markup(root):
    """Clean Word review markup from assets without touching editorial prose."""
    changed = 0
    for table in select(root, "//w:tbl[not(ancestor::w:tbl)]"):
        original = xml.tostring(table)
        strip_asset_history(table)
        changed += xml.tostring(table) != original
    ids = [int(node.get(W + "id")) for node in select(root, "//w:ins[@w:id] | //w:del[@w:id] | //w:moveTo[@w:id] | //w:moveFrom[@w:id]")]
    next_id = max([0, *ids]) + 1
    for run in select(root, "//w:r[w:drawing][not(ancestor::w:tbl)]"):
        revision = run.getparent()
        if revision.tag not in (W + "ins", W + "moveTo", W + "del", W + "moveFrom"):
            continue
        if select(run, "./w:t | ./w:delText | ./w:instrText | ./w:fldChar"):
            continue
        # Keep neighboring prose in its original revision.
        after = list(revision)[revision.index(run) + 1:]
        if after:
            tail = xml.Element(revision.tag, attrib=revision.attrib)
            tail.set(W + "id", str(next_id))
            next_id += 1
            tail.extend(after)
            revision.addnext(tail)
        if revision.tag in (W + "ins", W + "moveTo"):
            revision.addnext(run)
        else:
            revision.remove(run)
        if not len(revision):
            revision.getparent().remove(revision)
        changed += 1
    return changed


def _comment_reference_run(comment_id):
    run = xml.Element(W + "r")
    xml.SubElement(run, W + "commentReference", {W + "id": str(comment_id)})
    return run


def place_comment(paragraph, start, end, comment_id, sdt_id):
    """Wrap one text span in a Word comment range, reusing the control splitter.

    The span is first lifted into a temporary pipeline control (which splits runs
    exactly like a binding would), then the control is replaced by comment range
    markers around the same runs. Text and formatting are unchanged.
    """
    tag = f"{PREFIX}comment:{comment_id}"
    place_control(paragraph, start, end, tag, sdt_id)
    control = next(item for item in select(paragraph, ".//w:sdt") if control_tag(item) == tag)
    parent = control.getparent()
    index = parent.index(control)
    items = [
        xml.Element(W + "commentRangeStart", {W + "id": str(comment_id)}),
        *list(control.find(W + "sdtContent")),
        xml.Element(W + "commentRangeEnd", {W + "id": str(comment_id)}),
        _comment_reference_run(comment_id),
    ]
    for offset, item in enumerate(items):
        parent.insert(index + offset, item)
    parent.remove(control)


def _wrap_control_comment(control, comment_id):
    """Comment the whole content of a managed control in place."""
    content = control.find(W + "sdtContent")
    if content is None:
        raise ValueError("Managed control has no content to comment.")
    content.insert(0, xml.Element(W + "commentRangeStart", {W + "id": str(comment_id)}))
    content.append(xml.Element(W + "commentRangeEnd", {W + "id": str(comment_id)}))
    content.append(_comment_reference_run(comment_id))


def _comments_root(parts):
    if COMMENTS in parts:
        return document_tree(parts[COMMENTS])
    return xml.Element(W + "comments", nsmap={"w": NS["w"]})


def _ensure_comments_relationship(parts):
    if RELATIONSHIPS in parts:
        rels = document_tree(parts[RELATIONSHIPS])
    else:
        rels = xml.Element(f"{{{RELS_NS}}}Relationships", nsmap={"rel": RELS_NS})
    for rel in rels:
        if rel.get("Type") == COMMENTS_REL_TYPE:
            return rels
    used = {rel.get("Id") for rel in rels}
    number = 1
    while f"rId{number}" in used:
        number += 1
    xml.SubElement(rels, f"{{{RELS_NS}}}Relationship", {
        "Id": f"rId{number}", "Type": COMMENTS_REL_TYPE, "Target": "comments.xml",
    })
    parts[RELATIONSHIPS] = xml.tostring(rels, encoding="UTF-8", xml_declaration=True, standalone=True)
    return rels


def _ensure_comments_content_type(parts):
    name = "[Content_Types].xml"
    if name not in parts:
        return
    types = document_tree(parts[name])
    for node in types:
        if node.get("PartName") == "/word/comments.xml":
            return
    xml.SubElement(types, "{http://schemas.openxmlformats.org/package/2006/content-types}Override", {
        "PartName": "/word/comments.xml", "ContentType": COMMENTS_CONTENT_TYPE,
    })
    parts[name] = xml.tostring(types, encoding="UTF-8", xml_declaration=True, standalone=True)


def _comment_element(comment_id, author, when, text):
    initials = "".join(word[0] for word in author.split()[:2]).upper() or "Ed"
    comment = xml.Element(W + "comment", {
        W + "id": str(comment_id), W + "author": author, W + "date": when, W + "initials": initials,
    })
    for line in str(text).split("\n"):
        paragraph = xml.SubElement(comment, W + "p")
        run = xml.SubElement(paragraph, W + "r")
        node = xml.SubElement(run, W + "t")
        node.set(SPACE, "preserve")
        node.text = line
    return comment


def add_comments(root, parts, placements, *, author=None, when=None):
    """Add Word comments for flagged spans in ``root``/``parts`` (in memory only).

    Each placement is a mapping with ``comment`` text and either
    ``_paragraph``/``_start``/``_end`` (a prose span) or ``_control`` (a managed
    control to comment wholesale). Existing comments and their IDs are preserved;
    new IDs continue after the highest existing one. The caller saves the mutated
    package to a separate copy — this function never writes a file itself.
    Returns the number of comments added. Fails closed if any span cannot be
    anchored, or if flagged numbers exist but no human editor can be attributed.
    """
    if not placements:
        return 0
    try:
        editor = human_author(parts, author)
    except ValueError:
        raise ValueError(
            f"Cannot attribute comments on {len(placements)} flagged number(s). "
            "Provide the human editor's name with --author."
        ) from None
    when = when or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    comments = _comments_root(parts)

    def _existing_id(node):
        value = node.get(W + "id") or node.get(WVAL)
        return int(value) if value and value.lstrip("-").isdigit() else 0

    existing_ids = [_existing_id(node) for node in comments.findall(W + "comment")]
    existing_ids += [_existing_id(node) for node in select(root, "//w:commentRangeStart[@w:id] | //w:commentReference[@w:id]")]
    next_id = max([0, *existing_ids]) + 1
    sdt_ids = [int(node.get(WVAL)) for node in select(root, "//w:sdtPr/w:id")]
    next_sdt_id = max([0, *sdt_ids]) + 1

    prose = [item for item in placements if "_control" not in item]
    bound = [item for item in placements if "_control" in item]
    ordered = sorted(prose, key=lambda item: (id(item["_paragraph"]), -item["_start"])) + bound
    failures = []
    for placement in ordered:
        comment_id = next_id
        next_id += 1
        try:
            if "_control" in placement:
                _wrap_control_comment(placement["_control"], comment_id)
            else:
                place_comment(placement["_paragraph"], placement["_start"], placement["_end"],
                              comment_id, next_sdt_id)
                next_sdt_id += 1
        except Exception as exc:  # keep collecting so the report lists every failure
            failures.append(f"{placement.get('id', '?')}: {exc}")
            continue
        comments.append(_comment_element(comment_id, editor, when, placement["comment"]))
    if failures:
        raise ValueError(
            "Could not comment every flagged number (no copy was written): " + "; ".join(failures)
        )
    _ensure_comments_relationship(parts)
    _ensure_comments_content_type(parts)
    parts[COMMENTS] = xml.tostring(comments, encoding="UTF-8", xml_declaration=True, standalone=True)
    return len(placements)

