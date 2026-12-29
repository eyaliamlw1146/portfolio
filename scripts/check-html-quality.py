#!/usr/bin/env python3
"""Check same-site fragment targets and insecure active HTML resource URLs.

This is a deterministic, offline regression gate. External link availability,
additional JavaScript-created routes, runtime network requests and security
headers require separate review; a pass is not a security certification.
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

ORIGIN = "https://eyaliamlw1146.github.io"
SITE = ORIGIN + "/portfolio/"
SKIP = {".git", "node_modules", "scripts", "__pycache__"}
ACTIVE = {
    "script": ("src",), "iframe": ("src",), "embed": ("src",),
    "object": ("data",), "img": ("src",), "source": ("src",),
    "video": ("src", "poster"), "audio": ("src",), "track": ("src",),
}
CSS_COMMENT = re.compile(r"/\*.*?\*/", re.S)
CSS_URL = re.compile(r"url\(\s*['\"]?([^'\")]+?)['\"]?\s*\)", re.I)
CSS_IMPORT = re.compile(r"@import\s+['\"]([^'\"]+)['\"]", re.I)
DISALLOWED_HEADER_ROLES = {
    "navigation", "main", "complementary", "contentinfo", "search", "region", "form",
}


def css_urls(text):
    clean = CSS_COMMENT.sub("", text)
    yield from (m.group(1).strip() for m in CSS_URL.finditer(clean))
    yield from (m.group(1).strip() for m in CSS_IMPORT.finditer(clean))


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids = Counter()
        self.anchors = []
        self.active = []
        self.audios = []
        self.header_roles = []
        self.external = set()
        self.in_style = False
        self.style_chunks = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "style":
            self.in_style = True
            self.style_chunks = []
        for url in css_urls(a.get("style") or ""):
            self.active.append((self.getpos()[0], "inline CSS", url))
        if a.get("id"):
            self.ids[a["id"]] += 1
        if tag == "a" and a.get("name") and a.get("name") != a.get("id"):
            self.ids[a["name"]] += 1
        if tag in {"a", "area"} and a.get("href"):
            self.anchors.append((self.getpos()[0], a["href"].strip()))
        keys = ACTIVE.get(tag, ())
        if tag == "link" and set((a.get("rel") or "").lower().split()) & {
            "stylesheet", "modulepreload", "preload"
        }:
            keys = ("href",)
        for key in keys:
            if a.get(key):
                self.active.append((self.getpos()[0], tag, a[key].strip()))
        if tag == "header" and a.get("role"):
            for role in a["role"].lower().split():
                if role in DISALLOWED_HEADER_ROLES:
                    self.header_roles.append((self.getpos()[0], role))
        if tag == "audio":
            self.audios.append((
                self.getpos()[0],
                (a.get("preload") or "").strip().lower(),
                a.get("id") or a.get("src") or "<audio>",
            ))
        if tag in {"img", "source"} and a.get("srcset"):
            # Data-URI candidates contain commas and are not external HTTP loads.
            if not a["srcset"].lstrip().startswith("data:"):
                for candidate in a["srcset"].split(","):
                    if candidate.strip():
                        self.active.append((self.getpos()[0], tag, candidate.strip().split()[0]))

    def handle_data(self, data):
        if self.in_style:
            self.style_chunks.append(data)

    def handle_endtag(self, tag):
        if tag == "style" and self.in_style:
            for url in css_urls("".join(self.style_chunks)):
                self.active.append((self.getpos()[0], "embedded CSS", url))
            self.in_style = False


def relative_html(source, href):
    full = urlsplit(urljoin(SITE + source, href))
    if full.netloc != urlsplit(ORIGIN).netloc or full.scheme not in {"https", "http"}:
        return None, full
    path = unquote(full.path)
    if path == "/portfolio":
        path = "/portfolio/"
    if not path.startswith("/portfolio/"):
        return None, full
    rel = path.removeprefix("/portfolio/")
    if not rel or rel.endswith("/"):
        rel += "index.html"
    return rel, full


def audit(root):
    pages = {}
    for path in sorted(root.rglob("*.html")):
        rel = path.relative_to(root)
        if SKIP.intersection(rel.parts):
            continue
        item = Page()
        item.feed(path.read_text(encoding="utf-8-sig"))
        pages[rel.as_posix()] = item
    errors = []
    duplicate_ids = []
    external_origins = set()
    active_origins = set()
    checked = 0
    dynamic_checked = 0
    # These two explicit routers use data-backed hash routes rather than DOM
    # IDs. Validate against their current source data, not a blanket exemption.
    dynamic = {}
    collection = root / "Ian-Wood/collection.html"
    if collection.is_file():
        data = (root / "Ian-Wood/collection-data.js").read_text(encoding="utf-8-sig")
        match = re.search(r"const works=(\[.*\]);", data, re.S)
        if not match:
            raise ValueError("Collection route data format changed; review the router.")
        items = json.loads(match.group(1))
        dynamic["Ian-Wood/collection.html"] = {
            value for item in items for value in (str(item["group"]), f'{item["group"]}/{item["id"]}')
        }
    discourse = root / "Ian-Wood/discourse.html"
    if discourse.is_file():
        match = re.search(r"const issues=Object\.fromEntries\((\[.*?\])\.map\(", discourse.read_text(encoding="utf-8-sig"), re.S)
        if not match:
            raise ValueError("Discourse issue route data format changed; review the router.")
        dynamic["Ian-Wood/discourse.html"] = {str(issue[0]) for issue in json.loads(match.group(1))}
    for src, page in pages.items():
        duplicate_ids.extend((src, name) for name, n in page.ids.items() if n > 1)
        for line, href in page.anchors:
            if not href or href.startswith(("mailto:", "tel:", "sms:", "javascript:", "data:")):
                continue
            target, full = relative_html(src, href)
            if target is None:
                if full.scheme in {"http", "https"} and full.netloc:
                    external_origins.add(full.netloc)
                continue
            if target not in pages and target + "/index.html" in pages:
                target += "/index.html"
            frag = unquote(full.fragment).split(":~:text=", 1)[0]
            if not frag or frag.lower() == "top":
                continue
            if target not in pages:
                # Asset-specific fragments (PDF page, SVG ID, video time) are
                # governed by their own formats, not HTML element IDs.
                if not target.lower().endswith(".html"):
                    continue
                errors.append(f"{src}:{line}: missing HTML fragment page {href!r}")
                continue
            checked += 1
            if frag not in pages[target].ids:
                if frag in dynamic.get(target, set()):
                    dynamic_checked += 1
                else:
                    errors.append(f"{src}:{line}: missing #{frag} on {target}")
        for line, tag, url in page.active:
            parts = urlsplit(urljoin(SITE + src, url))
            if parts.scheme == "http":
                errors.append(f"{src}:{line}: insecure HTTP {tag} resource {url!r}")
            if parts.scheme in {"http", "https"} and parts.netloc != urlsplit(ORIGIN).netloc:
                active_origins.add(parts.netloc)
        for line, preload, ident in page.audios:
            if preload != "none":
                errors.append(
                    f"{src}:{line}: <audio> {ident!r} has preload={preload!r}; expected 'none' to prevent cold-load transfer"
                )
        for line, role in page.header_roles:
            errors.append(
                f"{src}:{line}: <header> has disallowed landmark role={role!r}; nest a landmark element inside <header> instead"
            )
    css_count = 0
    for path in sorted(root.rglob("*.css")):
        rel = path.relative_to(root)
        if SKIP.intersection(rel.parts):
            continue
        css_count += 1
        for url in css_urls(path.read_text(encoding="utf-8-sig")):
            parts = urlsplit(urljoin(SITE + rel.as_posix(), url))
            if parts.scheme == "http":
                errors.append(f"{rel}: insecure HTTP CSS resource {url!r}")
            if parts.scheme in {"http", "https"} and parts.netloc != urlsplit(ORIGIN).netloc:
                active_origins.add(parts.netloc)
    print(f"Checked {len(pages)} HTML files and {checked} same-site fragment targets "
          f"({dynamic_checked} data-backed routes).")
    print(f"Checked {css_count} stylesheets for insecure active resources.")
    print(f"External navigation origins for separate availability review: {len(external_origins)}.")
    print("External active HTML/CSS origins: " + (", ".join(sorted(active_origins)) or "none"))
    if duplicate_ids:
        print(f"REVIEW: {len(duplicate_ids)} duplicate IDs (may affect dynamic controls).")
        for path, name in duplicate_ids[:20]:
            print(f"  {path}: {name}")
    for error in errors:
        print("FAIL:", error)
    if errors:
        print(f"FAIL: {len(errors)} fragment or insecure-resource defect(s).")
        return 1
    print("PASS: Static HTML fragment targets and active-resource HTTPS checks.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path(__file__).resolve().parents[1])
    raise SystemExit(audit(parser.parse_args().root.resolve()))
