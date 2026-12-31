#!/usr/bin/env python3
"""Build a WCAG 2.2 / PDF/UA-accessible Ian-Wood/Ian-Wood-Resume.pdf from scripts/resume-template.html.

Usage:
    python3 scripts/build-resume.py

Requires:
    - playwright (with Chromium or /usr/bin/google-chrome)
    - pikepdf
"""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

import pikepdf
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_PATH = REPO_ROOT / "scripts" / "resume-template.html"
OUTPUT_PATH = REPO_ROOT / "Ian-Wood" / "Ian-Wood-Resume.pdf"

DOCUMENT_TITLE = "Ian Wood | Resume V14.0"
DOCUMENT_LANG = "en-US"
DOCUMENT_SUBJECT = "Résumé of Ian Wood — Nonprofit operations, community programs and communications"


def _find_chrome() -> str | None:
    for candidate in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"):
        if Path(candidate).is_file():
            return candidate
    return shutil.which("google-chrome") or shutil.which("chromium")


def build_resume(template: Path = TEMPLATE_PATH, output: Path = OUTPUT_PATH) -> None:
    if not template.is_file():
        raise FileNotFoundError(f"Resume template not found: {template}")

    chrome_path = _find_chrome()
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        raw_pdf_path = Path(tmp.name)

    try:
        with sync_playwright() as p:
            launch_kwargs: dict[str, object] = {"args": ["--no-sandbox"]}
            if chrome_path:
                launch_kwargs["executable_path"] = chrome_path
            browser = p.chromium.launch(**launch_kwargs)
            page = browser.new_page()
            page.goto(template.resolve().as_uri(), wait_until="networkidle")
            page.pdf(
                path=str(raw_pdf_path),
                format="Letter",
                print_background=True,
                prefer_css_page_size=True,
                tagged=True,
            )
            browser.close()

        with pikepdf.open(raw_pdf_path) as pdf:
            root = pdf.Root
            root["/Lang"] = pikepdf.String(DOCUMENT_LANG)
            root["/MarkInfo"] = pikepdf.Dictionary({"/Marked": True})
            vp = root.get("/ViewerPreferences")
            if not isinstance(vp, pikepdf.Dictionary):
                vp = pikepdf.Dictionary()
                root["/ViewerPreferences"] = vp
            vp["/DisplayDocTitle"] = True

            for page in pdf.pages:
                page["/Tabs"] = pikepdf.Name("/S")

            pdf.docinfo["/Title"] = DOCUMENT_TITLE
            pdf.docinfo["/Author"] = "Ian Wood"
            pdf.docinfo["/Subject"] = DOCUMENT_SUBJECT

            with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
                meta["dc:title"] = DOCUMENT_TITLE
                meta["dc:creator"] = ["Ian Wood"]
                meta["dc:description"] = DOCUMENT_SUBJECT
                meta["pdfuaid:part"] = "1"

            output.parent.mkdir(parents=True, exist_ok=True)
            pdf.save(output)
    finally:
        raw_pdf_path.unlink(missing_ok=True)

    print(f"Built tagged résumé PDF: {output} ({output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build_resume()
