#!/usr/bin/env python3
"""Verify local asset references and detect unreferenced CSS, JS, and JSON files.

Uses only the Python standard library so it can be run with zero setup:
    python3 scripts/check-references.py
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from collections import deque
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

# Legacy gallery assets intentionally preserved outside active Ian-Wood/ pages.
PRESERVED_LEGACY_ASSETS = {
    "assets/css/styles.css",
    "assets/js/main.js",
}

SKIP_DIRS = {".git", "scripts", "__pycache__", "node_modules"}
EXTERNAL_SCHEMES = ("http://", "https://", "//", "mailto:", "tel:", "javascript:", "data:", "blob:", "about:")

CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
CSS_URL_RE = re.compile(r"url\(\s*['\"]?([^'\"\)]+?)['\"]?\s*\)", re.IGNORECASE)
CSS_IMPORT_RE = re.compile(
    r"@import\s+(?:url\(\s*)?['\"]([^'\"]+)['\"]\s*\)?",
    re.IGNORECASE,
)
META_REFRESH_URL_RE = re.compile(r"url\s*=\s*['\"]?([^'\"\s;]+)['\"]?", re.IGNORECASE)
JS_CODE_REF_RE = re.compile(
    r"['\"]([^'\"\s<>]+\.(?:css|js|json)(?:\?[^'\"\s<>]*)?)['\"]"
)


class HtmlReferenceParser(HTMLParser):
    """Extract local asset references from HTML attributes and <style> blocks."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.refs: list[tuple[str, str]] = []
        self._in_style = False
        self._style_chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        for attr in ("href", "src", "poster", "data"):
            val = attr_map.get(attr, "").strip()
            if val:
                self.refs.append((f"<{tag} {attr}>", val))

        srcset = attr_map.get("srcset", "").strip()
        if srcset:
            for candidate in srcset.split(","):
                parts = candidate.strip().split()
                if parts:
                    self.refs.append((f"<{tag} srcset>", parts[0]))

        inline_style = attr_map.get("style", "")
        if inline_style:
            for match in CSS_URL_RE.finditer(inline_style):
                self.refs.append((f"<{tag} style>", match.group(1)))

        if tag.lower() == "meta" and attr_map.get("http-equiv", "").lower() == "refresh":
            content = attr_map.get("content", "")
            match = META_REFRESH_URL_RE.search(content)
            if match:
                self.refs.append(("<meta refresh>", match.group(1)))

        if tag.lower() == "style":
            self._in_style = True
            self._style_chunks = []

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "style" and self._in_style:
            css_text = CSS_COMMENT_RE.sub("", "".join(self._style_chunks))
            for match in CSS_URL_RE.finditer(css_text):
                self.refs.append(("<style> url()", match.group(1)))
            for match in CSS_IMPORT_RE.finditer(css_text):
                self.refs.append(("<style> @import", match.group(1)))
            self._in_style = False
            self._style_chunks = []

    def handle_data(self, data: str) -> None:
        if self._in_style:
            self._style_chunks.append(data)


def resolve_local_path(repo_root: Path, source_rel: str, raw_ref: str) -> str | None:
    """Resolve a local reference to a repo-relative POSIX path, or None if external/anchor."""
    ref = raw_ref.strip()
    if not ref or ref.startswith("#"):
        return None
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


def extract_js_code_refs(js_text: str) -> list[tuple[str, str]]:
    refs: list[tuple[str, str]] = []
    for match in JS_CODE_REF_RE.finditer(js_text):
        refs.append(("js reference", match.group(1)))
    return refs


def check_repository(repo_root: Path) -> int:
    html_files: list[str] = []
    code_files: set[str] = set()

    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            full_path = Path(dirpath) / filename
            rel = full_path.relative_to(repo_root).as_posix()
            suffix = full_path.suffix.lower()
            if suffix == ".html":
                html_files.append(rel)
            elif suffix in {".css", ".js", ".json"}:
                code_files.add(rel)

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
            if target_path.is_file() and target_path.suffix.lower() in {".css", ".js", ".json"}:
                if target not in queued:
                    queued.add(target)
                    queue.append(target)
        elif strict_missing:
            broken_refs.append((source_rel, context, raw_ref, target))

    # 1. Parse all HTML entry points.
    for html_rel in html_files:
        text = (repo_root / html_rel).read_text(encoding="utf-8", errors="replace")
        parser = HtmlReferenceParser()
        parser.feed(text)
        for context, raw_ref in parser.refs:
            record_target(html_rel, context, raw_ref, strict_missing=True)

    # 2. Traverse referenced CSS and JS files.
    while queue:
        current = queue.popleft()
        cur_path = repo_root / current
        text = cur_path.read_text(encoding="utf-8", errors="replace")
        suffix = cur_path.suffix.lower()
        if suffix == ".css":
            for context, raw_ref in extract_css_refs(text):
                record_target(current, context, raw_ref, strict_missing=True)
        elif suffix == ".js":
            for context, raw_ref in extract_js_code_refs(text):
                record_target(current, context, raw_ref, strict_missing=False)

    unreferenced = sorted(code_files - referenced - PRESERVED_LEGACY_ASSETS)

    print(
        f"Checked {len(html_files)} HTML files, {len(code_files)} CSS/JS/JSON files, "
        f"and {total_refs_checked} local references."
    )

    if broken_refs:
        print(f"\nFAIL: Found {len(broken_refs)} broken local reference(s):", file=sys.stderr)
        for source_rel, context, raw_ref, target in broken_refs:
            print(f"  - {source_rel} ({context}): {raw_ref!r} -> missing {target}", file=sys.stderr)

    if unreferenced:
        print(f"\nFAIL: Found {len(unreferenced)} unreferenced CSS/JS/JSON file(s):", file=sys.stderr)
        for rel in unreferenced:
            print(f"  - {rel}", file=sys.stderr)

    if broken_refs or unreferenced:
        return 1

    print("PASS: Zero broken local references and zero unreferenced CSS/JS/JSON files.")
    return 0


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Check local asset references and unreferenced CSS/JS/JSON files."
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
