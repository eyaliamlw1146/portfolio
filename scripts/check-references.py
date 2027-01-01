#!/usr/bin/env python3
"""Verify local asset references and detect unreferenced code, media, audio, and PDF files.

Requires defusedxml for safe sitemap parsing.
    python3 scripts/check-references.py
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException
from collections import deque
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

SKIP_DIRS = {".git", "scripts", "__pycache__", "node_modules"}
CODE_EXTS = {".css", ".js", ".json"}
ASSET_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif", ".mp3", ".pdf"}
TRACKED_EXTS = CODE_EXTS | ASSET_EXTS
# Public URLs used outside the website must remain available at these exact paths.
EXTERNAL_USE_ASSETS = {
    "Ian-Wood/media/portraits/ian-wood-signature.jpg": "Email signature portrait",
}
ROOT_BROWSER_ASSETS = {
    "favicon.ico",
    "favicon.svg",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "site.webmanifest",
    "robots.txt",
    "sitemap.xml",
    "404.html",
    ".nojekyll",
}
SITE_PREFIX = "https://eyaliamlw1146.github.io/portfolio/"
EXTERNAL_SCHEMES = (
    "http://",
    "https://",
    "//",
    "mailto:",
    "tel:",
    "javascript:",
    "data:",
    "blob:",
    "about:",
)

CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
CSS_URL_RE = re.compile(r"url\(\s*['\"]?([^'\"\)]+?)['\"]?\s*\)", re.IGNORECASE)
CSS_IMPORT_RE = re.compile(
    r"@import\s+(?:url\(\s*)?['\"]([^'\"]+)['\"]\s*\)?",
    re.IGNORECASE,
)
META_REFRESH_URL_RE = re.compile(r"url\s*=\s*['\"]?([^'\"\s;]+)['\"]?", re.IGNORECASE)
JS_ASSET_REF_RE = re.compile(
    r"['\"]([^'\"\s<>]+\.(?:css|js|json|html|png|jpe?g|webp|svg|gif|mp3|mp4|m4a|pdf|vtt)"
    r"(?:[?#][^'\"\s<>]*)?)['\"]",
    re.IGNORECASE,
)


class HtmlReferenceParser(HTMLParser):
    """Extract local asset references from HTML attributes, <style>, <meta>, and inline <script>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.refs: list[tuple[str, str]] = []
        self.script_refs: list[tuple[str, str]] = []
        self._in_style = False
        self._style_chunks: list[str] = []
        self._in_script = False
        self._script_chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        for attr in ("href", "src", "poster", "data", "data-src"):
            val = attr_map.get(attr, "").strip()
            if val:
                self.refs.append((f"<{tag_lower} {attr}>", val))

        srcset = attr_map.get("srcset", "").strip()
        if srcset:
            for candidate in srcset.split(","):
                parts = candidate.strip().split()
                if parts:
                    self.refs.append((f"<{tag_lower} srcset>", parts[0]))

        inline_style = attr_map.get("style", "")
        if inline_style:
            for match in CSS_URL_RE.finditer(inline_style):
                self.refs.append((f"<{tag_lower} style>", match.group(1)))

        if tag_lower == "meta":
            content = attr_map.get("content", "").strip()
            if attr_map.get("http-equiv", "").lower() == "refresh":
                match = META_REFRESH_URL_RE.search(content)
                if match:
                    self.refs.append(("<meta refresh>", match.group(1)))
            elif content.startswith(SITE_PREFIX):
                self.refs.append(("<meta content>", content))

        if tag_lower == "style":
            self._in_style = True
            self._style_chunks = []
        elif tag_lower == "script":
            self._in_script = True
            self._script_chunks = []

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower == "style" and self._in_style:
            css_text = CSS_COMMENT_RE.sub("", "".join(self._style_chunks))
            for match in CSS_URL_RE.finditer(css_text):
                self.refs.append(("<style> url()", match.group(1)))
            for match in CSS_IMPORT_RE.finditer(css_text):
                self.refs.append(("<style> @import", match.group(1)))
            self._in_style = False
            self._style_chunks = []
        elif tag_lower == "script" and self._in_script:
            script_text = "".join(self._script_chunks)
            for match in JS_ASSET_REF_RE.finditer(script_text):
                self.script_refs.append(("<script>", match.group(1)))
            self._in_script = False
            self._script_chunks = []

    def handle_data(self, data: str) -> None:
        if self._in_style:
            self._style_chunks.append(data)
        if self._in_script:
            self._script_chunks.append(data)


def resolve_local_path(repo_root: Path, source_rel: str, raw_ref: str) -> str | None:
    """Resolve a local or same-site reference to a repo-relative POSIX path, or None if external/anchor."""
    ref = raw_ref.strip()
    if not ref or ref.startswith("#"):
        return None
    if ref.startswith(SITE_PREFIX):
        ref = "/" + ref[len(SITE_PREFIX) :]
    lower = ref.lower()
    if any(lower.startswith(scheme) for scheme in EXTERNAL_SCHEMES):
        return None

    parsed = urlsplit(ref)
    if parsed.scheme or parsed.netloc:
        return None

    path_part = unquote(parsed.path)
    if not path_part:
        return None

    if path_part.startswith("/"):
        rel = path_part.lstrip("/")
        if rel.startswith("portfolio/"):
            rel = rel[len("portfolio/") :]
        resolved = (repo_root / rel).resolve()
    else:
        base_dir = (repo_root / source_rel).parent
        resolved = (base_dir / path_part).resolve()

    try:
        rel_posix = resolved.relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        return os.path.relpath(resolved, repo_root.resolve()).replace("\\", "/")

    if (repo_root / rel_posix).is_dir():
        index_candidate = f"{rel_posix}/index.html" if rel_posix != "." else "index.html"
        if (repo_root / index_candidate).is_file():
            return index_candidate

    return rel_posix


def extract_css_refs(css_text: str) -> list[tuple[str, str]]:
    cleaned = CSS_COMMENT_RE.sub("", css_text)
    refs: list[tuple[str, str]] = []
    for match in CSS_URL_RE.finditer(cleaned):
        refs.append(("css url()", match.group(1)))
    for match in CSS_IMPORT_RE.finditer(cleaned):
        refs.append(("css @import", match.group(1)))
    return refs


def extract_js_asset_refs(text: str) -> list[tuple[str, str]]:
    return [("js reference", match.group(1)) for match in JS_ASSET_REF_RE.finditer(text)]


def extract_dynamic_module_refs(repo_root: Path, rel: str, text: str) -> list[tuple[str, str]]:
    """Extract strict dynamic asset/route references from known JS/JSON data modules."""
    refs: list[tuple[str, str]] = []

    if rel == "Ian-Wood/collection-data.js":
        match = re.search(r"const\s+works\s*=\s*(\[.*\])\s*;", text, re.DOTALL)
        if not match:
            raise ValueError(f"Could not parse works array in {rel}")
        works = json.loads(match.group(1))
        for work in works:
            wid = str(work["id"])
            refs.append(("collection-data thumb", f"collection/thumbs/{wid}.webp"))
            if work.get("captions"):
                refs.append(("collection-data captions", str(work["captions"])))
            if work.get("kind") == "film":
                refs.append(("collection-data poster", f"collection/{wid}.webp"))
                video_ref = (
                    "../galleries/dei-ecosystem/open-door-rosary-mission.mp4"
                    if wid == "1500"
                    else f"collection/{wid}.mp4"
                )
                refs.append(("collection-data film", video_ref))
            else:
                for page in work.get("pages", []):
                    page_str = str(page)
                    page_ref = (
                        page_str
                        if page_str.startswith("../galleries/")
                        else f"collection/{page_str}.webp"
                    )
                    refs.append(("collection-data page", page_ref))

    elif rel == "Ian-Wood/design-collections.json":
        groups = json.loads(text)
        for group in groups:
            for item in group.get("items", []):
                item_id = str(item["id"])
                if item.get("file"):
                    refs.append(("design-collections file", str(item["file"])))
                if item.get("thumb"):
                    refs.append(("design-collections thumb", str(item["thumb"])))
                pages = int(item.get("pages", 1))
                for page_num in range(1, pages + 1):
                    if item_id == "54c4929e6cfa48d1" and page_num == 1:
                        refs.append(("design-collections page", "media/dei-2018-outside.png"))
                        refs.append(("design-collections thumb", "media/dei-2018-thumb.png"))
                    else:
                        refs.append(
                            (
                                "design-collections page",
                                f"../media/collections/{item_id}/{page_num:03d}.jpg",
                            )
                        )

    elif rel == "Ian-Wood/sphere-items-v2.js":
        match = re.search(r"window\.spherePool\s*=\s*(\[.*?\])\s*;", text, re.DOTALL)
        if not match:
            raise ValueError(f"Could not parse window.spherePool in {rel}")
        items = json.loads(match.group(1))
        for item in items:
            if item.get("url"):
                refs.append(("sphere-items url", str(item["url"])))
            if item.get("src"):
                refs.append(("sphere-items src", str(item["src"])))

    elif rel == "Ian-Wood/knowledge.js":
        match = re.search(r"const\s+portfolioFacts\s*=\s*(\[.*\])\s*;", text, re.DOTALL)
        if not match:
            raise ValueError(f"Could not parse portfolioFacts in {rel}")
        facts = json.loads(match.group(1))
        for fact in facts:
            if fact.get("url"):
                refs.append(("knowledge url", str(fact["url"])))

    elif rel == "Ian-Wood/paper.js":
        match = re.search(r"const\s+catalog\s*=\s*(\{.*?\})\s*;", text, re.DOTALL)
        if not match:
            raise ValueError(f"Could not parse catalog in {rel}")
        catalog = json.loads(match.group(1))
        for key, entry in catalog.items():
            cid, _title, pages = entry[0], entry[1], int(entry[2])
            for page_num in range(1, pages + 1):
                if key == "54c4" and page_num == 1:
                    refs.append(("paper catalog page", "media/dei-2018-outside.png"))
                else:
                    refs.append(
                        (
                            "paper catalog page",
                            f"../media/collections/{cid}/{page_num:03d}.jpg",
                        )
                    )

    elif rel == "Ian-Wood/discourse.html":
        match = re.search(
            r"const\s+issues\s*=\s*Object\.fromEntries\((\[.*?\])\.map\(",
            text,
            re.DOTALL,
        )
        if not match:
            raise ValueError(f"Could not parse issues list in {rel}")
        for slug, _title, pages in json.loads(match.group(1)):
            page_count = int(pages)
            if page_count == 1:
                refs.append(("discourse issue cover", f"media/{slug}.jpg"))
            else:
                for page_num in range(1, page_count + 1):
                    refs.append(
                        ("discourse issue page", f"../media/issues/{slug}/{page_num}.jpg")
                    )

    return refs


def check_repository(repo_root: Path) -> int:
    html_files: list[str] = []
    code_files: set[str] = set()
    asset_files: set[str] = set()

    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            full_path = Path(dirpath) / filename
            rel = full_path.relative_to(repo_root).as_posix()
            suffix = full_path.suffix.lower()
            if suffix == ".html":
                html_files.append(rel)
            elif suffix in CODE_EXTS:
                code_files.add(rel)
            elif suffix in ASSET_EXTS:
                asset_files.add(rel)

    referenced: set[str] = set()
    broken_refs: list[tuple[str, str, str, str]] = []
    total_refs_checked = 0

    queue: deque[str] = deque()
    queued: set[str] = set()

    def record_target(source_rel: str, context: str, raw_ref: str, *, strict_missing: bool) -> None:
        nonlocal total_refs_checked
        target = resolve_local_path(repo_root, source_rel, raw_ref)
        if target is None:
            return
        total_refs_checked += 1
        target_path = repo_root / target
        if target_path.exists():
            referenced.add(target)
            if target_path.is_file() and target_path.suffix.lower() in CODE_EXTS:
                if target not in queued:
                    queued.add(target)
                    queue.append(target)
        elif strict_missing:
            broken_refs.append((source_rel, context, raw_ref, target))

    for target, purpose in EXTERNAL_USE_ASSETS.items():
        total_refs_checked += 1
        if target in asset_files:
            referenced.add(target)
        else:
            broken_refs.append(("External use", purpose, target, target))

    # 1. Parse all HTML entry points (and dynamic discourse issue pages).
    for html_rel in html_files:
        text = (repo_root / html_rel).read_text(encoding="utf-8", errors="replace")
        parser = HtmlReferenceParser()
        parser.feed(text)
        for context, raw_ref in parser.refs:
            record_target(html_rel, context, raw_ref, strict_missing=True)
        for context, raw_ref in parser.script_refs:
            record_target(html_rel, context, raw_ref, strict_missing=False)
        if html_rel == "Ian-Wood/discourse.html":
            for context, raw_ref in extract_dynamic_module_refs(repo_root, html_rel, text):
                record_target(html_rel, context, raw_ref, strict_missing=True)

    # 2. Parse sitemap.xml if present.
    sitemap_path = repo_root / "sitemap.xml"
    if sitemap_path.is_file():
        try:
            tree = ET.parse(sitemap_path, forbid_dtd=True)
        except (ET.ParseError, DefusedXmlException) as exc:
            raise SystemExit(f"Invalid sitemap.xml: {exc}") from exc
        for elem in tree.iter():
            if elem.tag.endswith("loc") and elem.text:
                record_target("sitemap.xml", "<loc>", elem.text.strip(), strict_missing=True)

    # 3. Traverse referenced CSS, JS, and JSON files.
    strict_data_modules = {
        "Ian-Wood/collection-data.js",
        "Ian-Wood/design-collections.json",
        "Ian-Wood/sphere-items-v2.js",
        "Ian-Wood/knowledge.js",
        "Ian-Wood/paper.js",
    }
    while queue:
        current = queue.popleft()
        cur_path = repo_root / current
        text = cur_path.read_text(encoding="utf-8", errors="replace")
        suffix = cur_path.suffix.lower()
        if suffix == ".css":
            for context, raw_ref in extract_css_refs(text):
                record_target(current, context, raw_ref, strict_missing=True)
        elif suffix in {".js", ".json"}:
            if current in strict_data_modules:
                for context, raw_ref in extract_dynamic_module_refs(repo_root, current, text):
                    record_target(current, context, raw_ref, strict_missing=True)
            for context, raw_ref in extract_js_asset_refs(text):
                record_target(current, context, raw_ref, strict_missing=False)

    tracked_files = code_files | asset_files
    unreferenced = sorted(tracked_files - referenced - ROOT_BROWSER_ASSETS)

    print(
        f"Checked {len(html_files)} HTML files, {len(code_files)} CSS/JS/JSON files, "
        f"{len(asset_files)} media/audio/PDF files, and {total_refs_checked} local references."
    )

    if broken_refs:
        print(f"\nFAIL: Found {len(broken_refs)} broken local reference(s):", file=sys.stderr)
        for source_rel, context, raw_ref, target in broken_refs:
            print(f"  - {source_rel} ({context}): {raw_ref!r} -> missing {target}", file=sys.stderr)

    if unreferenced:
        print(
            f"\nFAIL: Found {len(unreferenced)} unreferenced code/media/audio/PDF file(s):",
            file=sys.stderr,
        )
        for rel in unreferenced:
            print(f"  - {rel}", file=sys.stderr)

    if broken_refs or unreferenced:
        return 1

    print("PASS: Zero broken local references and zero unreferenced code, media, audio, or PDF files.")
    return 0


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Check local asset references and unreferenced code, media, audio, and PDF files."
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
