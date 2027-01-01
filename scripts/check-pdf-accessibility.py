#!/usr/bin/env python3
"""Audit PDF tag structure and descriptive metadata across the repository (not PDF/UA certification).

Checks every *.pdf file in the repository for:
  - /StructTreeRoot (non-empty structure tree)       [WCAG 1.3.1 / PDF3]
  - /MarkInfo with /Marked true                      [WCAG 1.3.1]
  - Catalog /Lang (valid BCP-47 language tag)        [WCAG 3.1.1 / PDF16]
  - Clean descriptive /Title (DocInfo or XMP)        [WCAG 2.4.2 / G88 / F25]
    (rejecting raw .docx/.tmp/.pdf filenames, Windows paths, or truncated codes like SESS)
  - /ViewerPreferences with /DisplayDocTitle true    [WCAG 2.4.2 / PDF18]

Usage:
    python3 scripts/check-pdf-accessibility.py [repo_root]
"""

from __future__ import annotations

import argparse
import hashlib
import os
import re
import struct
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from pypdf import PdfReader
from pypdf.generic import ArrayObject, BooleanObject, DictionaryObject, IndirectObject, NullObject

SKIP_DIRS = {".git", "__pycache__", "node_modules"}
HTML_LINK_SKIP_DIRS = SKIP_DIRS | {"scripts"}

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

# Expected image metadata for assets embedded in scripts/pdf-templates/*.html.
# Keyed by path relative to scripts/pdf-templates/.
ARCHIVAL_TEMPLATE_IMAGES: dict[str, dict[str, object]] = {
    "assets/dei-emblem.png": {
        "width": 500,
        "height": 500,
        "orientation": "square",
        "sha256": "28631d191246e524209841eb7357f1ba2b387139e7bbe1bd18033f5a6e8241be",
    },
    "assets/dei-sample-invitation.png": {
        "width": 480,
        "height": 672,
        "orientation": "portrait",
        "sha256": "9eade6763afd93bf2334fda4f20e6d879a27ae143b7270b92fbfd4fc849e490e",
    },
    "assets/vesta-fig1.png": {
        "width": 581,
        "height": 465,
        "orientation": "landscape",
        "sha256": "ccb1f72fe0a2bbcd2fdbd709a9867c07b312ce4b9ad30f020f4e6d3c28a8e191",
    },
    "assets/vesta-fig2.png": {
        "width": 620,
        "height": 496,
        "orientation": "landscape",
        "sha256": "dab9e962903a5797ccc8b0e62896dde9c9fd23d6475cee72f94521c1ba20a375",
    },
    "assets/vesta-fig3.png": {
        "width": 581,
        "height": 663,
        "orientation": "portrait",
        "sha256": "ade881506944f3f3ae4a1f2d3e17c4c1ca5cfab749fd488e9a6407fedc34942c",
    },
    "assets/vesta-fig4.png": {
        "width": 654,
        "height": 304,
        "orientation": "landscape",
        "sha256": "842b63e9c1d8da83540a48e8dd3149df59cccdfefbd934bd63a4af4e3b4964dc",
    },
}

# Expected page counts for every archival PDF built by scripts/build-archival-pdfs.py.
ARCHIVAL_PDF_EXPECTED_PAGES: dict[str, int] = {
    "Ian-Wood/media/vesta-poster-session.pdf": 3,
    "media/exploring-the-crust-of-4-vesta.pdf": 4,
    "media/collections/761dbcd1abf85853/original.pdf": 5,
    "media/collections/af5c56188eaeb426/original.pdf": 3,
    "media/collections/b3eff5710a80f62a/original.pdf": 12,
    "media/collections/446435bda565995d/original.pdf": 2,
    "media/collections/b427808cf71d7655/original.pdf": 2,
    "media/collections/e2e80316a5747bc7/original.pdf": 3,
}

PAGE_COUNT_WORDS: dict[str, int] = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
    "twenty": 20,
}

PAGE_COUNT_LABEL_RE = re.compile(
    r"\b(" + "|".join(PAGE_COUNT_WORDS) + r"|\d+)[\s-]+pages?\b",
    re.IGNORECASE,
)

BCP47_RE = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")
BAD_TITLE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\.(?:docx?|tmp|pdf|pptx?|pub|indd|rtf)\b", re.IGNORECASE), "contains raw file extension"),
    (re.compile(r"(?:[A-Za-z]:\\|AppData\\|Local\\Temp|\\Users\\)", re.IGNORECASE), "contains Windows filesystem path"),
    (re.compile(r"^(?:SESS|Untitled|Document\d*|Microsoft Word\s*-.*)$", re.IGNORECASE), "is a truncated or placeholder title"),
]

# Reused placeholder and filename validation patterns from scripts/build-galleries.py
BAD_ALT_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\.(?:png|jpe?g|svg|pdf|webp|mp4|gif|dpi)\b", re.IGNORECASE), "contains a file extension"),
    (re.compile(r"\bcopy\s+of\b", re.IGNORECASE), "contains 'Copy of' prefix"),
    (re.compile(r"\b\d{6,}\b"), "contains a numeric stock ID"),
    (
        re.compile(
            r"(?:2000px|dpi_\d+|xmasivytrans|wri12|rd4print|300x148|250x250|139x300|10801080|--\d+-)",
            re.IGNORECASE,
        ),
        "contains raw filename artifact",
    ),
    (re.compile(r"\bphotograph\s+or\s+graphic\b", re.IGNORECASE), "uses generic 'photograph or graphic' placeholder"),
    (
        re.compile(r"^(?:image|figure|graphic|photo|picture|icon|logo|untitled|placeholder)(?:\s*\d+)?$", re.IGNORECASE),
        "is a generic placeholder description",
    ),
]


def _deref(obj: object) -> object:
    if isinstance(obj, IndirectObject):
        return obj.get_object()
    return obj


def _extract_title(reader: PdfReader) -> str:
    meta = reader.metadata
    if meta and meta.title:
        title = str(meta.title).strip()
        if title:
            return title

    try:
        xmp = reader.xmp_metadata
        if xmp and xmp.dc_title:
            if isinstance(xmp.dc_title, dict):
                for val in xmp.dc_title.values():
                    if str(val).strip():
                        return str(val).strip()
            else:
                val = str(xmp.dc_title).strip()
                if val:
                    return val
    except Exception:
        pass

    return ""


def _boolean_true(value: object) -> bool:
    value = _deref(value)
    if isinstance(value, BooleanObject):
        return value.value is True
    return value is True


def _table_lacks_headers(table_element: DictionaryObject, role_map: DictionaryObject | None) -> bool:
    """Return True if a /Table contains /TR or /TD descendants without any /TH header cell."""
    stack = [table_element.get("/K")]
    visited: set[int] = set()
    rows = cells = headers = 0
    while stack:
        raw = stack.pop()
        try:
            element = _deref(raw)
        except Exception:
            continue
        if isinstance(element, (list, ArrayObject)):
            stack.extend(reversed(element))
        elif isinstance(element, DictionaryObject):
            key = id(element)
            if key in visited:
                continue
            visited.add(key)
            role = str(_deref(element.get("/S", "")))
            if role and isinstance(role_map, DictionaryObject):
                role = str(_deref(role_map.get(role, role)))
            if role == "/Table":
                # Nested tables are audited independently when encountered by the outer traversal.
                continue
            if role == "/TR":
                rows += 1
            elif role == "/TD":
                cells += 1
            elif role == "/TH":
                headers += 1
            if "/K" in element:
                stack.append(element["/K"])
    return (rows > 0 or cells > 0) and headers == 0


def _audit_structure_tree(struct_root: DictionaryObject, pages: int) -> tuple[list[str], list[str]]:
    """Check headings, link children, table headers and figure descriptions."""
    errors: list[str] = []
    notes: list[str] = []
    stack = [struct_root.get("/K")]
    visited = set()
    headings = cells = headers = empty_links = tables_without_headers = 0
    heading_levels: list[int] = []
    roles = 0
    figures_without_alternative = 0
    bad_alt_errors: list[str] = []
    role_map = _deref(struct_root.get("/RoleMap"))
    if not isinstance(role_map, DictionaryObject):
        role_map = None
    while stack:
        raw = stack.pop()
        try:
            element = _deref(raw)
        except Exception:
            notes.append("unreadable structure child")
            continue
        if isinstance(element, (list, ArrayObject)):
            stack.extend(reversed(element))
        elif isinstance(element, DictionaryObject):
            key = id(element)
            if key in visited:
                continue
            visited.add(key)
            role = str(_deref(element.get("/S", "")))
            if role and role_map is not None:
                role = str(_deref(role_map.get(role, role)))
            if role:
                roles += 1
            if role == "/Link":
                kids = _deref(element.get("/K"))
                # Zero is a valid marked-content identifier.
                if kids is None or isinstance(kids, NullObject) or (isinstance(kids, (list, ArrayObject)) and not kids):
                    empty_links += 1
            heading_match = re.fullmatch(r"/H([1-6])?", role)
            if heading_match:
                headings += 1
                if heading_match.group(1):
                    heading_levels.append(int(heading_match.group(1)))
            if role == "/Table" and _table_lacks_headers(element, role_map):
                tables_without_headers += 1
            if role == "/TD":
                cells += 1
            if role == "/TH":
                headers += 1
            if role == "/Figure":
                alt = str(_deref(element.get("/Alt", ""))).strip()
                actual = str(_deref(element.get("/ActualText", ""))).strip()
                text_alt = alt or actual
                if not text_alt:
                    figures_without_alternative += 1
                else:
                    for pattern, reason in BAD_ALT_PATTERNS:
                        if pattern.search(text_alt):
                            bad_alt_errors.append(
                                f"Figure /Alt {text_alt!r} {reason}"
                            )
                            break
            if "/K" in element:
                stack.append(element["/K"])
    if empty_links:
        errors.append(
            f"{empty_links} empty link structure elements "
            "(rebuild via scripts/build-archival-pdfs.py or run scripts/remediate-pdf-structure.py)"
        )
    if pages > 1 and not headings:
        errors.append(
            "Multi-page document has no heading tags "
            "(rebuild via scripts/build-archival-pdfs.py or run scripts/remediate-pdf-structure.py)"
        )
    if heading_levels:
        if heading_levels[0] > 1:
            errors.append(
                f"Heading hierarchy starts at /H{heading_levels[0]} instead of /H1 "
                "(rebuild via scripts/build-archival-pdfs.py or run scripts/remediate-pdf-structure.py)"
            )
        skipped_transitions = [
            f"/H{prev}->/H{cur}"
            for prev, cur in zip(heading_levels, heading_levels[1:])
            if cur - prev > 1
        ]
        if skipped_transitions:
            sample = ", ".join(skipped_transitions[:3])
            suffix = f" (+{len(skipped_transitions) - 3} more)" if len(skipped_transitions) > 3 else ""
            errors.append(
                f"Skipped heading level(s): {sample}{suffix} "
                "(rebuild via scripts/build-archival-pdfs.py or run scripts/remediate-pdf-structure.py)"
            )
    if tables_without_headers:
        errors.append(
            f"{tables_without_headers} Table tag(s) have rows/cells without any /TH header cell "
            "(rebuild via scripts/build-archival-pdfs.py or run scripts/remediate-pdf-structure.py)"
        )
    elif cells and not headers:
        errors.append("Tagged table cells have no header cells")
    if not roles:
        notes.append("no semantic structure roles detected")
    if figures_without_alternative:
        errors.append(
            f"{figures_without_alternative} Figure tag(s) lack explicit /Alt or /ActualText "
            "(update scripts/pdf-figure-manifest.json and run scripts/remediate-pdf-figures.py)"
        )
    errors.extend(bad_alt_errors)
    return errors, notes


def audit_pdf(pdf_path: Path, review: list[str] | None = None) -> list[str]:
    errors: list[str] = []
    try:
        reader = PdfReader(str(pdf_path))
    except Exception as exc:
        return [f"failed to parse PDF: {exc}"]

    root = _deref(reader.trailer.get("/Root"))
    if not isinstance(root, DictionaryObject):
        return ["missing /Root catalog dictionary"]

    # 1. /StructTreeRoot
    struct_root = _deref(root.get("/StructTreeRoot"))
    if not isinstance(struct_root, DictionaryObject):
        errors.append("missing /StructTreeRoot (untagged PDF)")
    else:
        children = _deref(struct_root.get("/K"))
        if children is None or isinstance(children, NullObject) or (isinstance(children, (list, ArrayObject)) and not children):
            errors.append("/StructTreeRoot has no non-empty /K structure children")
        else:
            struct_errors, struct_notes = _audit_structure_tree(struct_root, len(reader.pages))
            errors.extend(struct_errors)
            if review is not None:
                review.extend(struct_notes)

    # 2. /MarkInfo << /Marked true >>
    mark_info = _deref(root.get("/MarkInfo"))
    marked = False
    if isinstance(mark_info, DictionaryObject):
        val = _deref(mark_info.get("/Marked"))
        marked = _boolean_true(val)
    if not marked:
        errors.append("missing /MarkInfo with /Marked true")

    # 3. Catalog /Lang
    lang_obj = _deref(root.get("/Lang"))
    lang = str(lang_obj).strip() if lang_obj is not None else ""
    if not lang:
        errors.append("missing catalog /Lang")
    elif not BCP47_RE.match(lang):
        errors.append(f"invalid catalog /Lang value {lang!r}")

    # 4. Clean descriptive /Title
    title = _extract_title(reader)
    if not title:
        errors.append("missing descriptive /Title")
    else:
        for pattern, reason in BAD_TITLE_PATTERNS:
            if pattern.search(title):
                errors.append(f"non-descriptive /Title {title!r} ({reason})")
                break

    # 5. /ViewerPreferences << /DisplayDocTitle true >>
    vp = _deref(root.get("/ViewerPreferences"))
    display_doc_title = False
    if isinstance(vp, DictionaryObject):
        val = _deref(vp.get("/DisplayDocTitle"))
        display_doc_title = _boolean_true(val)
    if not display_doc_title:
        errors.append("missing /ViewerPreferences with /DisplayDocTitle true")

    return errors


def check_vesta_links(repo_root: Path, pdf_path: Path) -> list[str]:
    """Keep the published poster citations in sync with the archival template."""
    template = repo_root / "scripts/pdf-templates/vesta-poster-session.html"
    expected = set(re.findall(r'href="(https?://[^"]+)"', template.read_text(encoding="utf-8")))
    actual = set()
    for page in PdfReader(str(pdf_path)).pages:
        for ref in page.get("/Annots", []):
            action = _deref(ref.get_object().get("/A"))
            if isinstance(action, DictionaryObject) and "/URI" in action:
                actual.add(str(action["/URI"]))
    if not expected or any(not url.startswith("https://") for url in expected | actual):
        return ["Vesta citations must be present and use HTTPS"]
    if expected != actual:
        return ["Vesta citation URLs differ between the template and published PDF"]
    return []


def _read_png_dimensions(png_path: Path) -> tuple[int, int]:
    """Read (width, height) from a PNG IHDR chunk using stdlib only."""
    header = png_path.read_bytes()[:24]
    if len(header) < 24 or header[:8] != PNG_SIGNATURE or header[12:16] != b"IHDR":
        raise ValueError(f"{png_path} is not a valid PNG file")
    width, height = struct.unpack(">II", header[16:24])
    return width, height


def _orientation_for(width: int, height: int) -> str:
    if width == height:
        return "square"
    return "portrait" if height > width else "landscape"


class _TemplateImgParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.srcs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "img":
            for k, v in attrs:
                if k.lower() == "src" and v:
                    self.srcs.append(v.strip())


class _PdfAnchorParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._in_a = False
        self._href = ""
        self._parts: list[str] = []
        self.links: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "a":
            attr_map = {k.lower(): (v or "") for k, v in attrs}
            href = attr_map.get("href", "").strip()
            if ".pdf" in href.lower():
                self._in_a = True
                self._href = href
                self._parts = []

    def handle_data(self, data: str) -> None:
        if self._in_a:
            self._parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "a" and self._in_a:
            label = " ".join("".join(self._parts).split())
            self.links.append((self._href, label))
            self._in_a = False
            self._href = ""
            self._parts = []


def check_archival_template_images(repo_root: Path) -> list[str]:
    """Verify every <img> in scripts/pdf-templates/*.html matches expected dimensions, orientation, and SHA-256."""
    errors: list[str] = []
    templates_dir = repo_root / "scripts" / "pdf-templates"
    if not templates_dir.is_dir():
        return [f"Missing archival templates directory: {templates_dir}"]

    referenced: set[str] = set()
    for template_path in sorted(templates_dir.glob("*.html")):
        parser = _TemplateImgParser()
        parser.feed(template_path.read_text(encoding="utf-8"))
        for src in parser.srcs:
            if src.startswith(("http://", "https://", "data:")):
                continue
            rel_src = Path(src).as_posix()
            referenced.add(rel_src)
            if rel_src not in ARCHIVAL_TEMPLATE_IMAGES:
                errors.append(
                    f"{template_path.relative_to(repo_root).as_posix()}: unrecorded template image {rel_src!r}"
                )
                continue
            expected = ARCHIVAL_TEMPLATE_IMAGES[rel_src]
            img_path = (templates_dir / rel_src).resolve()
            if not img_path.is_file():
                errors.append(f"Missing archival template image: {rel_src}")
                continue
            try:
                width, height = _read_png_dimensions(img_path)
            except Exception as exc:
                errors.append(f"{rel_src}: failed to inspect PNG dimensions: {exc}")
                continue
            orientation = _orientation_for(width, height)
            digest = hashlib.sha256(img_path.read_bytes()).hexdigest()
            exp_w = int(expected["width"])
            exp_h = int(expected["height"])
            exp_orient = str(expected["orientation"])
            exp_sha = str(expected["sha256"])
            if (width, height) != (exp_w, exp_h):
                errors.append(f"{rel_src}: dimensions {width}x{height} != expected {exp_w}x{exp_h}")
            if orientation != exp_orient:
                errors.append(f"{rel_src}: orientation {orientation!r} != expected {exp_orient!r}")
            if digest != exp_sha:
                errors.append(f"{rel_src}: SHA-256 {digest} != expected {exp_sha}")

    unreferenced = sorted(set(ARCHIVAL_TEMPLATE_IMAGES) - referenced)
    for rel_src in unreferenced:
        errors.append(f"ARCHIVAL_TEMPLATE_IMAGES entry {rel_src!r} is no longer referenced by any template")

    return errors


def check_archival_pdf_page_counts(repo_root: Path) -> list[str]:
    """Verify every archival PDF configured in scripts/build-archival-pdfs.py matches its expected page count."""
    errors: list[str] = []
    builder_path = repo_root / "scripts" / "build-archival-pdfs.py"
    if not builder_path.is_file():
        return ["Missing scripts/build-archival-pdfs.py"]

    builder_text = builder_path.read_text(encoding="utf-8")
    configured_outputs = set(re.findall(r'output="([^"]+\.pdf)"', builder_text))
    expected_outputs = set(ARCHIVAL_PDF_EXPECTED_PAGES)

    for rel in sorted(configured_outputs - expected_outputs):
        errors.append(f"Archival PDF {rel!r} in scripts/build-archival-pdfs.py is missing from ARCHIVAL_PDF_EXPECTED_PAGES")
    for rel in sorted(expected_outputs - configured_outputs):
        errors.append(f"ARCHIVAL_PDF_EXPECTED_PAGES entry {rel!r} is not configured in scripts/build-archival-pdfs.py")

    for rel, expected_pages in sorted(ARCHIVAL_PDF_EXPECTED_PAGES.items()):
        pdf_path = repo_root / rel
        if not pdf_path.is_file():
            errors.append(f"Missing archival PDF: {rel}")
            continue
        try:
            actual_pages = len(PdfReader(str(pdf_path)).pages)
        except Exception as exc:
            errors.append(f"{rel}: failed to read page count: {exc}")
            continue
        if actual_pages != expected_pages:
            errors.append(f"{rel}: page count {actual_pages} != expected {expected_pages}")

    return errors


def _extract_claimed_page_counts(label: str) -> list[int]:
    counts: list[int] = []
    for match in PAGE_COUNT_LABEL_RE.finditer(label):
        token = match.group(1).lower()
        if token.isdigit():
            counts.append(int(token))
        elif token in PAGE_COUNT_WORDS:
            counts.append(PAGE_COUNT_WORDS[token])
    return counts


def check_html_pdf_link_page_counts(repo_root: Path) -> list[str]:
    """Verify local .pdf link labels in portfolio HTML files do not state a conflicting page count."""
    errors: list[str] = []
    page_count_cache: dict[Path, int] = {}

    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in HTML_LINK_SKIP_DIRS)
        for filename in sorted(filenames):
            if not filename.lower().endswith(".html"):
                continue
            html_path = Path(dirpath) / filename
            rel_html = html_path.relative_to(repo_root).as_posix()
            parser = _PdfAnchorParser()
            parser.feed(html_path.read_text(encoding="utf-8", errors="replace"))
            for href, label in parser.links:
                parsed = urlsplit(href)
                if parsed.scheme in {"http", "https", "mailto", "tel", "javascript", "data"}:
                    continue
                path_part = unquote(parsed.path)
                if not path_part.lower().endswith(".pdf"):
                    continue
                claimed_counts = _extract_claimed_page_counts(label)
                if not claimed_counts:
                    continue
                if path_part.startswith("/portfolio/"):
                    target = (repo_root / path_part[len("/portfolio/"):]).resolve()
                elif path_part.startswith("/"):
                    target = (repo_root / path_part.lstrip("/")).resolve()
                else:
                    target = (html_path.parent / path_part).resolve()
                if not target.is_file():
                    errors.append(f"{rel_html}: PDF link {href!r} target does not exist")
                    continue
                if target not in page_count_cache:
                    try:
                        page_count_cache[target] = len(PdfReader(str(target)).pages)
                    except Exception as exc:
                        errors.append(f"{rel_html}: failed to read target PDF {href!r}: {exc}")
                        continue
                actual_pages = page_count_cache[target]
                for claimed in claimed_counts:
                    if claimed != actual_pages:
                        errors.append(
                            f"{rel_html}: link {href!r} label {label!r} claims {claimed} page(s), "
                            f"but {target.relative_to(repo_root).as_posix()} has {actual_pages} page(s)"
                        )

    return errors


def check_repository(repo_root: Path) -> int:
    pdf_files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            if filename.lower().endswith(".pdf"):
                pdf_files.append(Path(dirpath) / filename)

    failures: list[tuple[str, list[str]]] = []
    semantic_review: list[tuple[str, list[str]]] = []
    for pdf_path in pdf_files:
        rel = pdf_path.relative_to(repo_root).as_posix()
        notes: list[str] = []
        errs = audit_pdf(pdf_path, notes)
        if not errs and rel == "Ian-Wood/media/vesta-poster-session.pdf":
            errs.extend(check_vesta_links(repo_root, pdf_path))
        if notes:
            semantic_review.append((rel, notes))
        if errs:
            failures.append((rel, errs))

    integrity_checks: list[tuple[str, list[str]]] = [
        ("archival-template-images", check_archival_template_images(repo_root)),
        ("archival-pdf-page-counts", check_archival_pdf_page_counts(repo_root)),
        ("html-pdf-link-page-counts", check_html_pdf_link_page_counts(repo_root)),
    ]
    for label, errs in integrity_checks:
        if errs:
            failures.append((label, errs))

    print(f"Audited {len(pdf_files)} PDF file(s) in {repo_root}.")
    print(f"Semantic review flags: {len(semantic_review)} file(s).")
    for path, notes in semantic_review:
        print(f"REVIEW: {path}: {'; '.join(notes)}")
    print("Human review of reading order, meaningful alternatives, heading/table semantics and source fidelity remains required.")
    if failures:
        print(f"\nFAIL: {len(failures)} PDF accessibility/integrity check(s) failed:", file=sys.stderr)
        for rel, errs in failures:
            print(f"  - {rel}:", file=sys.stderr)
            for err in errs:
                print(f"      * {err}", file=sys.stderr)
        return 1

    print(f"PASS: All {len(pdf_files)} PDF files pass PDF accessibility structure, metadata, and archival integrity checks.")
    return 0


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Audit all PDFs in the repository for WCAG 2.2 Level A structure and metadata."
    )
    parser.add_argument(
        "root",
        nargs="?",
        default=str(default_root),
        help="Repository root directory (defaults to parent of scripts/).",
    )
    args = parser.parse_args()
    return check_repository(Path(args.root).resolve())


if __name__ == "__main__":
    raise SystemExit(main())
