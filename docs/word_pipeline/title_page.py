"""Refresh manuscript statistics on an optional separate Word title page."""

from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
import re

from lxml import etree as xml

from . import core as word


TITLE_PAGE = re.compile(r"title[\s_-]*page(?:[\s_-]+tracked)?", re.I)
BODY_START = re.compile(r"(?:background|introduction):?", re.I)
BODY_STOP = re.compile(
    r"(?:references|bibliography|works cited|(?:figure|table) (?:legends|captions)|"
    r"acknowledg(?:e)?ments|author contributions|funding|conflicts? of interest|"
    r"data availability|supplementa(?:l|ry) (?:materials?|information))(?:\s*:.*)?", re.I,
)
CONCLUSION = re.compile(r"conclusions?(?:\s*[:.].*|\s*)", re.I)
FIELD = re.compile(r"^\s*(?P<label>[^:]+?)\s*:\s*(?P<count>\d[\d,]*)?(?:\s+words?)?\s*$", re.I)
ASSET = re.compile(r"(?P<supplemental>Supplemental_)?(?P<kind>Figure|Table)_.+\.docx", re.I)
LABELS = {
    "word count": "body", "body word count": "body", "main text word count": "body",
    "manuscript word count": "body", "word count (main text)": "body",
    "word count (body)": "body", "abstract word count": "abstract", "word count (abstract)": "abstract",
    "number of figures": "figures", "number of tables": "tables",
    "number of supplemental figures": "supplemental_figures",
    "number of supplemental tables": "supplemental_tables",
    "number of supplementals": "supplementals", "number of supplemental materials": "supplementals",
}


def require_manuscript(path):
    if TITLE_PAGE.fullmatch(path.stem):
        raise ValueError("Select the working manuscript rather than the separate title page.")


def _visible_text(paragraph):
    nodes = word.select(paragraph, """
        .//*[self::w:t or self::w:tab or self::w:br or self::w:cr]
            [not(ancestor::w:del or ancestor::w:moveFrom)]
    """)
    return "".join((node.text or "") if node.tag == word.W + "t" else " " for node in nodes).strip()


def _count(texts):
    # Keep hyphenated words and allow an en/em dash to separate adjoining terms.
    return sum(len(re.sub(r"(?<=\w)[–—](?=\w)", " ", text).split()) for text in texts)


def word_counts(document):
    """Count the accepted abstract and main text from their section boundaries."""
    body = document.find(word.W + "body")
    paragraphs = [_visible_text(p) for p in body.findall(word.W + "p")]
    abstract = next((i for i, text in enumerate(paragraphs) if text.casefold().rstrip(":") == "abstract"), None)
    search_from = 0 if abstract is None else abstract + 1
    start = next((i for i in range(search_from, len(paragraphs)) if BODY_START.fullmatch(paragraphs[i])), None)
    result = {}
    if abstract is not None and start is not None:
        abstract_text = "\n".join(paragraphs[abstract + 1:start])
        abstract_text = re.split(r"\b(?:key\s*words?|index terms)\s*:", abstract_text, maxsplit=1, flags=re.I)[0]
        result["abstract"] = _count(abstract_text.splitlines())
    if start is not None:
        stop = next((i for i in range(start + 1, len(paragraphs)) if BODY_STOP.fullmatch(paragraphs[i])), len(paragraphs))
        if any(CONCLUSION.fullmatch(text) for text in paragraphs[start:stop]):
            result["body"] = _count(paragraphs[start:stop])
    return result


def _assets(destination):
    manifest = destination.parent / f"{destination.name}.manifest.json"
    files = json.loads(manifest.read_text(encoding="utf-8")).get("files", {}) if manifest.is_file() else {}
    counts = Counter()
    for name in files:
        if match := ASSET.fullmatch(name):
            kind = match["kind"].lower() + "s"
            counts[("supplemental_" if match["supplemental"] else "") + kind] += 1
    counts["supplementals"] = counts["supplemental_tables"] + counts["supplemental_figures"]
    return {key: counts[key] for key in set(LABELS.values()) - {"body", "abstract"}}


def _find_title_page(directory):
    if not directory.is_dir():
        return None
    pages = [path for path in directory.iterdir()
             if path.is_file() and path.suffix.casefold() == ".docx" and TITLE_PAGE.fullmatch(path.stem)]
    if len(pages) > 1:
        raise ValueError(f"Several title pages are present in {directory}.")
    return pages[0] if pages else None


def _fields(root):
    for paragraph in word.select(root, "/w:document/w:body//w:p"):
        text = word.joined(word.run_text_nodes(paragraph))
        if match := FIELD.fullmatch(text):
            label = " ".join(match["label"].casefold().split()).replace("supplementary", "supplemental")
            if key := LABELS.get(label):
                yield key, paragraph, match


def _append_text(paragraph, text, style_from):
    formatting = word.select(style_from, "./w:r/w:rPr")
    run = xml.SubElement(paragraph, word.W + "r")
    if formatting:
        run.append(deepcopy(formatting[0]))
    xml.SubElement(run, word.W + "t", {word.SPACE: "preserve"}).text = text


def refresh(manuscript, destination, *, author=None, seed_abstract=False):
    """Update existing title page counts and comment changed body/abstract words."""
    tracked = manuscript.parent
    if tracked.name != "tracked_manuscript":
        return None
    editable = _find_title_page(tracked)
    source = editable or _find_title_page(tracked.parent / "original_manuscript")
    if source is None:
        return None
    initial = editable is None
    output = editable or tracked / source.name
    snapshot = sha256(source.read_bytes()).hexdigest()
    info, parts = word.load_package(source)
    root = word.document_tree(parts[word.DOCUMENT])
    protected = word.protected_controls(root)
    fields = list(_fields(root))
    if not fields:
        return None

    _, main_parts = word.load_package(manuscript)
    counts = _assets(destination) | word_counts(word.document_tree(main_parts[word.DOCUMENT]))
    if missing := {key for key, _, _ in fields} - counts.keys():
        raise ValueError(f"Could not locate manuscript sections for the title page's {', '.join(sorted(missing))} count.")

    updated = 0
    comments = []
    for key, paragraph, match in fields:
        old = match["count"]
        new = format(counts[key], ",d" if old and "," in old else "d")
        if old == new:
            continue
        if old is None:
            start = len(match[0]) + 1
            _append_text(paragraph, f" {new}", paragraph)
        else:
            start, end = match.span("count")
            word.place_control(paragraph, start, end, None, 0, replacement=new)
        updated += 1
        if key in {"body", "abstract"}:
            original = f"Previous {key} word count: {old}." if old else f"No previous {key} word count was recorded."
            comments.append({"_paragraph": paragraph, "_start": start, "_end": start + len(new),
                             "comment": f"{original} Recounted the current working manuscript."})

    body_field = next((p for key, p, _ in fields if key == "body"), None)
    if initial and seed_abstract and "abstract" in counts and body_field is not None and not any(
        key == "abstract" for key, _, _ in fields
    ):
        paragraph = xml.Element(word.W + "p")
        properties = body_field.find(word.W + "pPr")
        if properties is not None:
            paragraph.append(deepcopy(properties))
        label = "Abstract Word Count: "
        new = str(counts["abstract"])
        _append_text(paragraph, label + new, body_field)
        body_field.addnext(paragraph)
        comments.append({"_paragraph": paragraph, "_start": len(label), "_end": len(label) + len(new),
                         "comment": "No previous abstract word count was recorded. Counted the abstract before Keywords."})
        updated += 1

    if initial or updated:
        if comments:
            editor = word.human_author(parts, author)
            word.add_comments(root, parts, comments, author=editor)
        if word.protected_controls(root) != protected:
            raise ValueError("Updating the title page changed a protected Word field.")
        if sha256(source.read_bytes()).hexdigest() != snapshot or (initial and output.exists()):
            raise ValueError("The title page changed during refresh. Save and close it, then retry.")
        parts[word.DOCUMENT] = xml.tostring(root, encoding="UTF-8", xml_declaration=True, standalone=True)
        word.save_package(output, info, parts)

    shown = [f"{key.replace('_', ' ')} {counts[key]}" for key, _, _ in _fields(root)]
    print(f"Title page counts: {', '.join(shown)}. Updated {updated} fields.")
    return counts, updated
