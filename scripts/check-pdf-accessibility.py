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
import os
import re
import sys
from pathlib import Path

from pypdf import PdfReader
from pypdf.generic import ArrayObject, BooleanObject, DictionaryObject, IndirectObject, NullObject

SKIP_DIRS = {".git", "__pycache__", "node_modules"}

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

    print(f"Audited {len(pdf_files)} PDF file(s) in {repo_root}.")
    print(f"Semantic review flags: {len(semantic_review)} file(s).")
    for path, notes in semantic_review:
        print(f"REVIEW: {path}: {'; '.join(notes)}")
    print("Human review of reading order, meaningful alternatives, heading/table semantics and source fidelity remains required.")
    if failures:
        print(f"\nFAIL: {len(failures)} PDF file(s) failed accessibility checks:", file=sys.stderr)
        for rel, errs in failures:
            print(f"  - {rel}:", file=sys.stderr)
            for err in errs:
                print(f"      * {err}", file=sys.stderr)
        return 1

    print(f"PASS: All {len(pdf_files)} PDF files pass PDF accessibility structure and metadata checks.")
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
