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


def _structure_review(struct_root: DictionaryObject) -> list[str]:
    """Flag semantic concerns for human review without claiming PDF/UA conformance."""
    notes = []
    stack = [struct_root.get("/K")]
    visited = set()
    roles = 0
    figures_without_alternative = 0
    role_map = _deref(struct_root.get("/RoleMap"))
    while stack:
        raw = stack.pop()
        try:
            element = _deref(raw)
        except Exception:
            notes.append("unreadable structure child")
            continue
        if isinstance(element, (list, ArrayObject)):
            stack.extend(element)
        elif isinstance(element, DictionaryObject):
            key = id(element)
            if key in visited:
                continue
            visited.add(key)
            role = str(_deref(element.get("/S", "")))
            if role and isinstance(role_map, DictionaryObject):
                role = str(_deref(role_map.get(role, role)))
            if role:
                roles += 1
            if role == "/Figure" and not any(str(_deref(element.get(key, ""))).strip() for key in ("/Alt", "/ActualText")):
                figures_without_alternative += 1
            if "/K" in element:
                stack.append(element["/K"])
    if not roles:
        notes.append("no semantic structure roles detected")
    if figures_without_alternative:
        notes.append(f"{figures_without_alternative} Figure tag(s) lack explicit /Alt or /ActualText")
    return notes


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
        elif review is not None:
            review.extend(_structure_review(struct_root))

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
