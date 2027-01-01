#!/usr/bin/env python3
"""Build WCAG 2.2 Level A tagged archival PDFs from scripts/pdf-templates/*.html.

Modeled on scripts/build-resume.py. Renders each semantic HTML template to a
tagged PDF via headless Chromium (Playwright) and writes required accessibility
metadata (/Lang, /MarkInfo /Marked true, /ViewerPreferences /DisplayDocTitle true,
/Tabs /S, DocInfo /Title, and /Table /TH /Scope /Column attributes) using pypdf.

Usage:
    python3 scripts/build-archival-pdfs.py
    python3 scripts/build-archival-pdfs.py --doc vesta-poster-session
    python3 scripts/build-archival-pdfs.py --list

Requires:
    - playwright (with Chromium or /usr/bin/google-chrome)
    - pypdf (==7.4.2 in CI)
"""

from __future__ import annotations

import argparse
import os
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    BooleanObject,
    DictionaryObject,
    IndirectObject,
    NameObject,
    TextStringObject,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = REPO_ROOT / "scripts" / "pdf-templates"


@dataclass(frozen=True)
class ArchivalDocument:
    slug: str
    template: str
    output: str
    title: str
    author: str
    subject: str
    lang: str = "en-US"


ARCHIVAL_DOCUMENTS: tuple[ArchivalDocument, ...] = (
    ArchivalDocument(
        slug="vesta-poster-session",
        template="vesta-poster-session.html",
        output="Ian-Wood/media/vesta-poster-session.pdf",
        title="Poster Session: Differentiated Meteorites and Bodies — March 21, 2013",
        author="44th Lunar and Planetary Science Conference",
        subject="44th LPSC (2013) Poster Session R710 program including Ian Wood poster #114 (Abstract #1698).",
    ),
    ArchivalDocument(
        slug="exploring-the-crust-of-4-vesta",
        template="exploring-the-crust-of-4-vesta.html",
        output="media/exploring-the-crust-of-4-vesta.pdf",
        title="Exploring the Crust of 4 Vesta: Examination of Magmatic Clasts in Howardite NWA6817",
        author="I. Wood, C. K. Shearer, P. V. Burger, and C. Agee",
        subject="44th Lunar and Planetary Science Conference (2013) Abstract #1698.",
    ),
    ArchivalDocument(
        slug="dei-hosted-event-manual",
        template="dei-hosted-event-manual.html",
        output="media/collections/761dbcd1abf85853/original.pdf",
        title="Dominican Ecclesial Institute — D+E+I Hosted Event How-To Manual",
        author="Dominican Ecclesial Institute",
        subject="Fundraising hosting tool set and event manual for Dominican Ecclesial Institute.",
    ),
    ArchivalDocument(
        slug="impact-scholarship-application",
        template="impact-scholarship-application.html",
        output="media/collections/af5c56188eaeb426/original.pdf",
        title="IW HomeCommunity IMPACT Scholarship Application Form",
        author="IW HomeCommunity",
        subject="Application form for the IW HomeCommunity IMPACT Scholarship Program.",
    ),
    ArchivalDocument(
        slug="dei-2016-annual-report",
        template="dei-2016-annual-report.html",
        output="media/collections/b3eff5710a80f62a/original.pdf",
        title="D+E+I 2016 Annual Report",
        author="Dominican Ecclesial Institute",
        subject="Dominican Ecclesial Institute 2015–16 Annual Report (20th Anniversary Year).",
    ),
    ArchivalDocument(
        slug="ambassador-news-nov-2024",
        template="ambassador-news-nov-2024.html",
        output="media/collections/446435bda565995d/original.pdf",
        title="Ambassador News November 2024",
        author="St. André Bessette Catholic Church",
        subject="St. André Bessette Catholic Church Ambassador News — November 2024.",
    ),
    ArchivalDocument(
        slug="andre-bessette-chronicle-sep-2025",
        template="andre-bessette-chronicle-sep-2025.html",
        output="media/collections/b427808cf71d7655/original.pdf",
        title="Andre Bessette Chronicle September 2025",
        author="St. André Bessette Catholic Church",
        subject="St. André Bessette Catholic Church André Bessette Chronicle — September 2025.",
    ),
    ArchivalDocument(
        slug="iwhs-brochure",
        template="iwhs-brochure.html",
        output="media/collections/e2e80316a5747bc7/original.pdf",
        title="IWHS Brochure",
        author="IW HomeSource, Inc.",
        subject="IW HomeSource, Inc. Maintenance on a Budget residential and commercial maintenance brochure.",
    ),
)


def _find_chrome() -> str | None:
    for candidate in (
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if Path(candidate).is_file():
            return candidate
    return shutil.which("google-chrome") or shutil.which("chromium")


def _deref(obj: Any) -> Any:
    if isinstance(obj, IndirectObject):
        return obj.get_object()
    return obj


def _ensure_table_header_scope(struct_root: DictionaryObject) -> int:
    """Ensure every /TH element in /StructTreeRoot declares /A << /O /Table /Scope /Column >>."""
    role_map = _deref(struct_root.get("/RoleMap"))
    if not isinstance(role_map, DictionaryObject):
        role_map = None

    stack: list[Any] = [struct_root.get("/K")]
    visited: set[int] = set()
    updated = 0
    table_owner = NameObject("/Table")
    col_scope = NameObject("/Column")

    while stack:
        raw = stack.pop()
        el = _deref(raw)
        if isinstance(el, (list, ArrayObject)):
            stack.extend(reversed(el))
        elif isinstance(el, DictionaryObject):
            if id(el) in visited:
                continue
            visited.add(id(el))
            role = str(_deref(el.get("/S", "")))
            if role and role_map is not None:
                role = str(_deref(role_map.get(role, role)))
            if role == "/TH":
                attr = _deref(el.get("/A"))
                if isinstance(attr, DictionaryObject):
                    if str(_deref(attr.get("/O", ""))) == "/Table":
                        if "/Scope" not in attr:
                            attr[NameObject("/Scope")] = col_scope
                            updated += 1
                    else:
                        el[NameObject("/A")] = ArrayObject(
                            [el["/A"], DictionaryObject({NameObject("/O"): table_owner, NameObject("/Scope"): col_scope})]
                        )
                        updated += 1
                elif isinstance(attr, (list, ArrayObject)):
                    has_table_scope = False
                    for item in attr:
                        item_dict = _deref(item)
                        if isinstance(item_dict, DictionaryObject) and str(_deref(item_dict.get("/O", ""))) == "/Table":
                            if "/Scope" not in item_dict:
                                item_dict[NameObject("/Scope")] = col_scope
                                updated += 1
                            has_table_scope = True
                            break
                    if not has_table_scope:
                        attr.append(DictionaryObject({NameObject("/O"): table_owner, NameObject("/Scope"): col_scope}))
                        updated += 1
                else:
                    el[NameObject("/A")] = DictionaryObject(
                        {NameObject("/O"): table_owner, NameObject("/Scope"): col_scope}
                    )
                    updated += 1
            if "/K" in el:
                stack.append(el["/K"])
    return updated


def _apply_accessibility_metadata(raw_pdf: Path, output_pdf: Path, doc: ArchivalDocument) -> None:
    reader = PdfReader(str(raw_pdf))
    writer = PdfWriter(clone_from=reader)

    root = writer.root_object
    root[NameObject("/Lang")] = TextStringObject(doc.lang)
    root[NameObject("/MarkInfo")] = DictionaryObject({NameObject("/Marked"): BooleanObject(True)})

    vp = _deref(root.get("/ViewerPreferences"))
    if not isinstance(vp, DictionaryObject):
        vp = DictionaryObject()
        root[NameObject("/ViewerPreferences")] = vp
    vp[NameObject("/DisplayDocTitle")] = BooleanObject(True)

    for page in writer.pages:
        page[NameObject("/Tabs")] = NameObject("/S")

    struct_root = _deref(root.get("/StructTreeRoot"))
    if isinstance(struct_root, DictionaryObject):
        _ensure_table_header_scope(struct_root)

    writer.add_metadata(
        {
            "/Title": doc.title,
            "/Author": doc.author,
            "/Subject": doc.subject,
        }
    )

    output_pdf.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".archival-pdf-", suffix=".pdf", dir=str(output_pdf.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        with tmp_path.open("wb") as fh:
            writer.write(fh)
        os.replace(tmp_path, output_pdf)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def build_documents(selected_slugs: list[str] | None = None) -> None:
    docs = ARCHIVAL_DOCUMENTS
    if selected_slugs:
        wanted = set(selected_slugs)
        known = {d.slug for d in ARCHIVAL_DOCUMENTS}
        unknown = sorted(wanted - known)
        if unknown:
            raise ValueError(f"Unknown document slug(s): {', '.join(unknown)}")
        docs = tuple(d for d in ARCHIVAL_DOCUMENTS if d.slug in wanted)

    chrome_path = _find_chrome()
    with sync_playwright() as p:
        launch_kwargs: dict[str, Any] = {"args": ["--no-sandbox"]}
        if chrome_path:
            launch_kwargs["executable_path"] = chrome_path
        browser = p.chromium.launch(**launch_kwargs)
        try:
            page = browser.new_page()
            for doc in docs:
                template_path = TEMPLATES_DIR / doc.template
                if not template_path.is_file():
                    raise FileNotFoundError(f"Template not found: {template_path}")
                output_path = REPO_ROOT / doc.output

                with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
                    raw_pdf_path = Path(tmp.name)
                try:
                    page.goto(template_path.resolve().as_uri(), wait_until="networkidle")
                    page.pdf(
                        path=str(raw_pdf_path),
                        format="Letter",
                        print_background=True,
                        prefer_css_page_size=True,
                        tagged=True,
                    )
                    _apply_accessibility_metadata(raw_pdf_path, output_path, doc)
                finally:
                    raw_pdf_path.unlink(missing_ok=True)

                print(f"Built tagged archival PDF: {doc.output} ({output_path.stat().st_size:,} bytes)")
        finally:
            browser.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build WCAG 2.2 Level A tagged archival PDFs from scripts/pdf-templates/*.html."
    )
    parser.add_argument(
        "--doc",
        action="append",
        default=[],
        help="Optional document slug(s) to build (defaults to all archival documents).",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List configured archival document slugs and target paths.",
    )
    args = parser.parse_args()

    if args.list:
        for doc in ARCHIVAL_DOCUMENTS:
            print(f"{doc.slug:34s} {doc.template:40s} -> {doc.output}")
        return 0

    build_documents(args.doc or None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
