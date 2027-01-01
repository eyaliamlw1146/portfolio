#!/usr/bin/env python3
"""Sync and validate Open Graph, Twitter Card, canonical, and redirect metadata across all HTML pages.

Requires defusedxml for safe sitemap parsing.
    python3 scripts/sync_social_meta.py --write
    python3 scripts/sync_social_meta.py --check
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import struct
import subprocess
import sys
from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException
import zlib
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

SITE_BASE_URL = "https://eyaliamlw1146.github.io/portfolio/"
SITE_NAME = "Ian Alen Wood | Portfolio"
SITEMAP_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
MAX_TITLE_LENGTH = 65
DATE_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SKIP_DIRS = {".git", "scripts", "__pycache__", "node_modules"}

SOCIAL_DIR_REL = "Ian-Wood/media/social"
CARD_WIDTH = 1200
CARD_HEIGHT = 630
MAX_CARD_BYTES = 200 * 1024  # 200 KiB
THEME_COLOR = "#100e0c"
MANIFEST_FILENAME = "site.webmanifest"
APPLE_TOUCH_ICON_REL = "apple-touch-icon.png"
APPLE_TOUCH_ICON_SIZE = (180, 180)
REQUIRED_MANIFEST_PNG_SIZES: tuple[tuple[int, int], ...] = (
    (192, 192),
    (512, 512),
)

DEFAULT_CARD_REL = "Ian-Wood/media/social/portfolio-card.jpg"
DEFAULT_CARD_ALT = (
    "Portrait of Ian Alen Wood against a dark studio background — "
    "Nonprofit Leadership, Communications, Design & Technology"
)

EMPLOYERS_CARD_REL = "Ian-Wood/media/social/employers-card.jpg"
EMPLOYERS_CARD_ALT = (
    "Portrait of Ian Wood in a dark suit and tie — "
    "Nonprofit Operations, Outreach & Communications for Employers"
)

GALLERIES_CARD_REL = "Ian-Wood/media/social/galleries-card.jpg"
GALLERIES_CARD_ALT = (
    "Curated Galleries showcase card featuring institutional visual design, logos, "
    "and print collateral by Ian Alen Wood"
)

WRITING_CARD_REL = "Ian-Wood/media/social/writing-card.jpg"
WRITING_CARD_ALT = (
    "Editorial & Published Writing showcase card featuring publication design, essays, "
    "and Discourse editions by Ian Alen Wood"
)

BROADCAST_CARD_REL = "Ian-Wood/media/social/broadcast-card.jpg"
BROADCAST_CARD_ALT = (
    "Broadcast & Media showcase card featuring Archbishop's Hour radio broadcasts "
    "and searchable interview transcripts with Ian Alen Wood"
)

DESIGN_CARD_REL = "Ian-Wood/media/social/design-card.jpg"
DESIGN_CARD_ALT = (
    "Identity & Visual Design showcase card featuring greeting cards, brand systems, "
    "and print collateral by Ian Alen Wood"
)

WORK_CARD_REL = "Ian-Wood/media/social/work-card.jpg"
WORK_CARD_ALT = (
    "Selected Work showcase card highlighting Ian Alen Wood's nonprofit leadership, "
    "operations, experience, skills, and applied technology"
)

REGISTERED_SOCIAL_CARDS: tuple[tuple[str, str], ...] = (
    (DEFAULT_CARD_REL, DEFAULT_CARD_ALT),
    (EMPLOYERS_CARD_REL, EMPLOYERS_CARD_ALT),
    (GALLERIES_CARD_REL, GALLERIES_CARD_ALT),
    (WRITING_CARD_REL, WRITING_CARD_ALT),
    (BROADCAST_CARD_REL, BROADCAST_CARD_ALT),
    (DESIGN_CARD_REL, DESIGN_CARD_ALT),
    (WORK_CARD_REL, WORK_CARD_ALT),
)

EMPLOYERS_PAGES = {"Ian-Wood/employers.html"}
WRITING_PAGES = {
    "Ian-Wood/editorial.html",
    "Ian-Wood/discourse.html",
    "Ian-Wood/research.html",
    "Ian-Wood/scholarship-accessible.html",
}
BROADCAST_PAGES = {"Ian-Wood/broadcast.html"}
DESIGN_PAGES = {
    "Ian-Wood/design.html",
    "Ian-Wood/greeting-cards.html",
    "Ian-Wood/collection.html",
    "Ian-Wood/constellation.html",
    "Ian-Wood/savories-sweets-back.html",
}
WORK_PAGES = {
    "Ian-Wood/work.html",
    "Ian-Wood/experience.html",
    "Ian-Wood/skills.html",
    "Ian-Wood/technology.html",
    "Ian-Wood/community.html",
    "Ian-Wood/confirmed-evidence.html",
    "Ian-Wood/endorsements.html",
}

FORBIDDEN_SOCIAL_IMAGE_SUFFIXES = (
    "Ian-Wood/media/portrait-wide.webp",
    "Ian-Wood/media/portraits/formal.jpg",
)

REQUIRED_OG_KEYS = (
    "og:type",
    "og:site_name",
    "og:title",
    "og:description",
    "og:url",
    "og:image",
    "og:image:width",
    "og:image:height",
    "og:image:alt",
)

REQUIRED_TWITTER_KEYS = (
    "twitter:card",
    "twitter:title",
    "twitter:description",
    "twitter:image",
    "twitter:image:alt",
)

META_REFRESH_URL_RE = re.compile(r"url\s*=\s*['\"]?([^'\"\s;]+)['\"]?", re.IGNORECASE)
JS_REDIRECT_RE = re.compile(r'location\.replace\(\s*["\']([^"\']+)["\']', re.IGNORECASE)
HEAD_SPAN_RE = re.compile(r"(<head\b[^>]*>)(.*?)(</head>)", re.IGNORECASE | re.DOTALL)
HTML_OPEN_RE = re.compile(r"<html\b[^>]*>", re.IGNORECASE)
TITLE_CLOSE_RE = re.compile(r"</title>", re.IGNORECASE)
TITLE_INDENT_RE = re.compile(r"(?:^|\n)([ \t]*)<title\b", re.IGNORECASE)
STYLE_OR_SCRIPT_RE = re.compile(
    r"<(style|script)\b[^>]*>.*?</\1\s*>", re.IGNORECASE | re.DOTALL
)
TAG_RE = re.compile(r"<(meta|link)\b[^>]*>", re.IGNORECASE)
ATTR_RE = re.compile(
    r'([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'=<>`]+))'
)


@dataclass
class PageMeta:
    description: str
    canonical: str
    og_type: str
    og_site_name: str
    og_title: str
    og_description: str
    og_url: str
    og_image: str
    og_image_width: str
    og_image_height: str
    og_image_alt: str
    twitter_card: str
    twitter_title: str
    twitter_description: str
    twitter_image: str
    twitter_image_alt: str


class HeadParser(HTMLParser):
    """Parse <head> metadata, title, canonical, refresh, and main presence."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title_chunks: list[str] = []
        self._in_title = False
        self.has_main = False
        self.has_apple_touch_icon = False
        self.manifest_href = ""
        self.canonical = ""
        self.refresh_content = ""
        self.metas: dict[str, str] = {}
        self.anchors: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        d = {k.lower(): (v or "") for k, v in attrs}
        if t == "title":
            self._in_title = True
        elif t == "main":
            self.has_main = True
        elif t == "a":
            href = d.get("href", "").strip()
            if href:
                self.anchors.append(href)
        elif t == "link":
            rel_tokens = d.get("rel", "").lower().split()
            if "canonical" in rel_tokens:
                self.canonical = d.get("href", "").strip()
            if "apple-touch-icon" in rel_tokens and d.get("href", "").strip():
                self.has_apple_touch_icon = True
            if "manifest" in rel_tokens and d.get("href", "").strip():
                self.manifest_href = d.get("href", "").strip()
        elif t == "meta":
            if d.get("http-equiv", "").lower() == "refresh":
                self.refresh_content = d.get("content", "").strip()
            key = (d.get("property") or d.get("name") or "").strip().lower()
            if key:
                self.metas[key] = d.get("content", "").strip()

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_chunks.append(data)

    @property
    def title(self) -> str:
        return re.sub(r"\s+", " ", "".join(self.title_chunks)).strip()


def esc_attr(value: str) -> str:
    """Escape a string for use inside a double-quoted HTML attribute."""
    return (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def read_jpeg_dimensions(path: Path) -> tuple[int, int]:
    """Read (width, height) from a JPEG file using only stdlib."""
    data = path.read_bytes()
    if data[:2] != b"\xff\xd8":
        raise ValueError(f"Not a JPEG file: {path}")
    i = 2
    n = len(data)
    while i + 4 < n:
        if data[i] != 0xFF:
            i += 1
            continue
        while i < n and data[i] == 0xFF:
            i += 1
        if i >= n:
            break
        marker = data[i]
        i += 1
        if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
            continue
        if i + 2 > n:
            break
        seg_len = struct.unpack(">H", data[i : i + 2])[0]
        if marker in (
            0xC0,
            0xC1,
            0xC2,
            0xC3,
            0xC5,
            0xC6,
            0xC7,
            0xC9,
            0xCA,
            0xCB,
            0xCD,
            0xCE,
            0xCF,
        ):
            h, w = struct.unpack(">HH", data[i + 3 : i + 7])
            return (w, h)
        i += seg_len
    raise ValueError(f"Could not parse JPEG dimensions: {path}")


def discover_html_files(repo_root: Path) -> list[str]:
    """Return sorted repo-relative POSIX paths of all published HTML files."""
    files: list[str] = []
    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            if filename.lower().endswith(".html"):
                rel = (Path(dirpath) / filename).relative_to(repo_root).as_posix()
                files.append(rel)
    return sorted(files)


def resolve_relative_html_target(repo_root: Path, source_rel: str, raw_target: str) -> str | None:
    """Resolve a local redirect URL to a repo-relative HTML path."""
    target = raw_target.strip()
    if not target:
        return None
    parsed = urlsplit(target)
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
        resolved = ((repo_root / source_rel).parent / path_part).resolve()

    try:
        rel_posix = resolved.relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        return None

    if (repo_root / rel_posix).is_dir():
        candidate = f"{rel_posix}/index.html" if rel_posix != "." else "index.html"
        if (repo_root / candidate).is_file():
            return candidate
    if (repo_root / rel_posix).is_file():
        return rel_posix
    return None


def detect_redirect_target(
    repo_root: Path, rel_path: str, text: str, parsed: HeadParser
) -> tuple[str | None, str | None]:
    """Return (resolved_target_rel, raw_relative_href) if rel_path is a redirect stub."""
    if parsed.has_main:
        return (None, None)

    raw_refresh_url = ""
    if parsed.refresh_content:
        m = META_REFRESH_URL_RE.search(parsed.refresh_content)
        if m:
            raw_refresh_url = m.group(1).strip()

    raw_js_url = ""
    js_m = JS_REDIRECT_RE.search(text)
    if js_m:
        raw_js_url = js_m.group(1).strip()

    raw_url = raw_refresh_url or raw_js_url
    if not raw_url:
        return (None, None)

    resolved = resolve_relative_html_target(repo_root, rel_path, raw_url)
    return (resolved, raw_url)


def normalize_canonical_url(url: str) -> str:
    if url.startswith(SITE_BASE_URL) and url.endswith("/index.html"):
        return url[: -len("index.html")]
    return url


def default_canonical_for(rel_path: str) -> str:
    if rel_path == "index.html":
        return SITE_BASE_URL
    if rel_path.endswith("/index.html"):
        return f"{SITE_BASE_URL}{rel_path[:-len('index.html')]}"
    return f"{SITE_BASE_URL}{rel_path}"


def select_card_for(rel_path: str) -> tuple[str, str]:
    if rel_path in EMPLOYERS_PAGES:
        return (f"{SITE_BASE_URL}{EMPLOYERS_CARD_REL}", EMPLOYERS_CARD_ALT)
    if rel_path.startswith("galleries/"):
        return (f"{SITE_BASE_URL}{GALLERIES_CARD_REL}", GALLERIES_CARD_ALT)
    if rel_path in WRITING_PAGES or rel_path.startswith("Ian-Wood/writing-"):
        return (f"{SITE_BASE_URL}{WRITING_CARD_REL}", WRITING_CARD_ALT)
    if rel_path in BROADCAST_PAGES or rel_path.startswith("Ian-Wood/transcripts/"):
        return (f"{SITE_BASE_URL}{BROADCAST_CARD_REL}", BROADCAST_CARD_ALT)
    if rel_path in DESIGN_PAGES:
        return (f"{SITE_BASE_URL}{DESIGN_CARD_REL}", DESIGN_CARD_ALT)
    if rel_path in WORK_PAGES:
        return (f"{SITE_BASE_URL}{WORK_CARD_REL}", WORK_CARD_ALT)
    return (f"{SITE_BASE_URL}{DEFAULT_CARD_REL}", DEFAULT_CARD_ALT)


def relative_manifest_href(rel_path: str) -> str:
    if rel_path == "404.html":
        return f"/portfolio/{MANIFEST_FILENAME}"
    depth = len(Path(rel_path).parts) - 1
    return ("../" * depth) + MANIFEST_FILENAME


def build_content_meta(rel_path: str, parsed: HeadParser) -> PageMeta:
    canonical = normalize_canonical_url(parsed.canonical)
    if not canonical.startswith(SITE_BASE_URL):
        canonical = default_canonical_for(rel_path)

    title = parsed.title or SITE_NAME
    description = parsed.metas.get("description") or parsed.metas.get("og:description") or title
    og_title = parsed.metas.get("og:title") or title
    og_description = parsed.metas.get("og:description") or description

    existing_og_type = parsed.metas.get("og:type", "").strip().lower()
    if existing_og_type in {"article", "website"}:
        og_type = existing_og_type
    elif rel_path.startswith("Ian-Wood/writing-"):
        og_type = "article"
    else:
        og_type = "website"

    image_url, image_alt = select_card_for(rel_path)

    return PageMeta(
        description=description,
        canonical=canonical,
        og_type=og_type,
        og_site_name=SITE_NAME,
        og_title=og_title,
        og_description=og_description,
        og_url=canonical,
        og_image=image_url,
        og_image_width=str(CARD_WIDTH),
        og_image_height=str(CARD_HEIGHT),
        og_image_alt=image_alt,
        twitter_card="summary_large_image",
        twitter_title=og_title,
        twitter_description=og_description,
        twitter_image=image_url,
        twitter_image_alt=image_alt,
    )


def ensure_explicit_head(text: str) -> str:
    """Wrap implicit head elements in <head>...</head> for compact redirect stubs."""
    if HEAD_SPAN_RE.search(text):
        return text

    html_m = HTML_OPEN_RE.search(text)
    if not html_m:
        return text

    after_html = html_m.end()
    body_m = re.search(r"<body\b", text[after_html:], re.IGNORECASE)
    if body_m:
        split_at = after_html + body_m.start()
        return (
            text[:after_html]
            + "<head>"
            + text[after_html:split_at]
            + "</head>"
            + text[split_at:]
        )

    # No <body> tag: split before the first anchor/paragraph fallback link
    anchor_m = re.search(r"<(?:a|p)\b", text[after_html:], re.IGNORECASE)
    html_close_m = re.search(r"</html\s*>", text[after_html:], re.IGNORECASE)
    if anchor_m and html_close_m:
        split_at = after_html + anchor_m.start()
        end_body = after_html + html_close_m.start()
        return (
            text[:after_html]
            + "<head>"
            + text[after_html:split_at]
            + "</head><body>"
            + text[split_at:end_body]
            + "</body>"
            + text[end_body:]
        )
    return text


def parse_tag_attrs(tag_str: str) -> dict[str, str]:
    attrs: dict[str, str] = {}
    for m in ATTR_RE.finditer(tag_str):
        key = m.group(1).lower()
        val = m.group(2) if m.group(2) is not None else (m.group(3) if m.group(3) is not None else (m.group(4) or ""))
        attrs[key] = val
    return attrs


def is_managed_head_tag(tag_name: str, attrs: dict[str, str]) -> bool:
    t = tag_name.lower()
    if t == "link" and attrs.get("rel", "").strip().lower() in {"canonical", "manifest"}:
        return True
    if t == "meta":
        name = attrs.get("name", "").strip().lower()
        prop = attrs.get("property", "").strip().lower()
        if name in {"description", "theme-color"}:
            return True
        if prop.startswith("og:"):
            return True
        if name.startswith("twitter:"):
            return True
    return False


def render_meta_tags(
    meta: PageMeta,
    missing_refresh_url: str | None = None,
    manifest_href: str | None = None,
) -> list[str]:
    tags = [
        f'<meta name="description" content="{esc_attr(meta.description)}">',
        f'<link rel="canonical" href="{esc_attr(meta.canonical)}">',
        f'<meta property="og:type" content="{esc_attr(meta.og_type)}">',
        f'<meta property="og:site_name" content="{esc_attr(meta.og_site_name)}">',
        f'<meta property="og:title" content="{esc_attr(meta.og_title)}">',
        f'<meta property="og:description" content="{esc_attr(meta.og_description)}">',
        f'<meta property="og:url" content="{esc_attr(meta.og_url)}">',
        f'<meta property="og:image" content="{esc_attr(meta.og_image)}">',
        f'<meta property="og:image:width" content="{esc_attr(meta.og_image_width)}">',
        f'<meta property="og:image:height" content="{esc_attr(meta.og_image_height)}">',
        f'<meta property="og:image:alt" content="{esc_attr(meta.og_image_alt)}">',
        f'<meta name="twitter:card" content="{esc_attr(meta.twitter_card)}">',
        f'<meta name="twitter:title" content="{esc_attr(meta.twitter_title)}">',
        f'<meta name="twitter:description" content="{esc_attr(meta.twitter_description)}">',
        f'<meta name="twitter:image" content="{esc_attr(meta.twitter_image)}">',
        f'<meta name="twitter:image:alt" content="{esc_attr(meta.twitter_image_alt)}">',
    ]
    if manifest_href:
        tags.append(f'<meta name="theme-color" content="{THEME_COLOR}">')
        tags.append(f'<link rel="manifest" href="{esc_attr(manifest_href)}">')
    if missing_refresh_url:
        tags.append(f'<meta http-equiv="refresh" content="0;url={esc_attr(missing_refresh_url)}">')
    return tags


def strip_managed_tags_in_head(head_inner: str, multiline: bool) -> str:
    """Remove managed SEO/social tags from <head> while preserving <style>/<script> verbatim."""
    # Find protected <style> and <script> ranges so we never touch text inside them
    protected: list[tuple[int, int]] = [
        (m.start(), m.end()) for m in STYLE_OR_SCRIPT_RE.finditer(head_inner)
    ]

    def in_protected(pos: int) -> bool:
        return any(s <= pos < e for s, e in protected)

    removals: list[tuple[int, int]] = []
    for m in TAG_RE.finditer(head_inner):
        if in_protected(m.start()):
            continue
        attrs = parse_tag_attrs(m.group(0))
        if is_managed_head_tag(m.group(1), attrs):
            start, end = m.start(), m.end()
            if multiline:
                # If this tag is the only thing on its line, remove the whole line cleanly
                line_start = head_inner.rfind("\n", 0, start)
                line_end = head_inner.find("\n", end)
                prefix = head_inner[line_start + 1 : start]
                suffix = head_inner[end : line_end if line_end != -1 else len(head_inner)]
                if prefix.strip() == "" and suffix.strip() == "":
                    start = line_start + 1 if line_start != -1 else 0
                    end = line_end + 1 if line_end != -1 else len(head_inner)
            removals.append((start, end))

    if not removals:
        return head_inner

    # Merge overlapping removal ranges
    removals.sort()
    merged: list[list[int]] = []
    for s, e in removals:
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])

    out_parts: list[str] = []
    cursor = 0
    for s, e in merged:
        out_parts.append(head_inner[cursor:s])
        cursor = e
    out_parts.append(head_inner[cursor:])
    return "".join(out_parts)


def sync_html_text(
    original_text: str,
    meta: PageMeta,
    missing_refresh_url: str | None = None,
    manifest_href: str | None = None,
) -> str:
    """Return updated HTML text with a single clean managed metadata block in <head>."""
    text = ensure_explicit_head(original_text)
    head_m = HEAD_SPAN_RE.search(text)
    if not head_m:
        raise ValueError("Could not locate <head>...</head> block")

    head_open, head_inner, head_close = head_m.group(1), head_m.group(2), head_m.group(3)
    multiline = "\n" in head_inner
    cleaned_inner = strip_managed_tags_in_head(head_inner, multiline=multiline)

    tags = render_meta_tags(
        meta, missing_refresh_url=missing_refresh_url, manifest_href=manifest_href
    )

    title_close_m = TITLE_CLOSE_RE.search(cleaned_inner)
    if multiline:
        indent_m = TITLE_INDENT_RE.search(cleaned_inner)
        indent = indent_m.group(1) if indent_m else ""
        block = "\n" + "\n".join(f"{indent}{t}" for t in tags)
        if title_close_m:
            insert_at = title_close_m.end()
            # Ensure following content on the same line moves to a new line cleanly
            after = cleaned_inner[insert_at:]
            if after and not after.startswith("\n"):
                block += "\n" + indent
            new_inner = cleaned_inner[:insert_at] + block + after
        else:
            prefix = "" if cleaned_inner.endswith("\n") else "\n"
            new_inner = cleaned_inner + prefix + "\n".join(f"{indent}{t}" for t in tags) + "\n"
    else:
        block = "".join(tags)
        if title_close_m:
            insert_at = title_close_m.end()
            new_inner = cleaned_inner[:insert_at] + block + cleaned_inner[insert_at:]
        else:
            new_inner = cleaned_inner + block

    return text[: head_m.start()] + head_open + new_inner + head_close + text[head_m.end() :]


def validate_opaque_png(
    repo_root: Path,
    rel_path: str,
    expected_size: tuple[int, int],
    errors: list[str],
) -> None:
    """Verify a PNG file matches expected_size and has opaque corners using only stdlib."""
    icon_path = repo_root / rel_path
    if not icon_path.is_file():
        errors.append(f"Missing {rel_path} at repository root")
        return
    data = icon_path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n" or len(data) < 33:
        errors.append(f"{rel_path}: not a valid PNG file")
        return

    w, h, bit_depth, color_type = struct.unpack(">IIBB", data[16:26])
    if (w, h) != expected_size:
        errors.append(
            f"{rel_path}: dimensions {w}x{h} != required "
            f"{expected_size[0]}x{expected_size[1]}"
        )

    pos = 8
    has_trns = False
    idat_chunks: list[bytes] = []
    while pos + 8 <= len(data):
        chunk_len = struct.unpack(">I", data[pos : pos + 4])[0]
        chunk_type = data[pos + 4 : pos + 8]
        chunk_data = data[pos + 8 : pos + 8 + chunk_len]
        if chunk_type == b"tRNS":
            has_trns = True
        elif chunk_type == b"IDAT":
            idat_chunks.append(chunk_data)
        elif chunk_type == b"IEND":
            break
        pos += 12 + chunk_len

    # Color types without alpha channel: 0 (grayscale) and 2 (RGB) with no tRNS chunk are fully opaque.
    if color_type in (0, 2) and not has_trns:
        return
    if color_type not in (4, 6) or bit_depth != 8:
        errors.append(
            f"{rel_path}: PNG color_type={color_type} bit_depth={bit_depth} "
            "must be flattened onto an opaque background"
        )
        return

    # For 8-bit RGBA (6) or Grayscale+Alpha (4), decode scanlines to verify opaque corners.
    bpp = 4 if color_type == 6 else 2
    stride = w * bpp
    try:
        raw = zlib.decompress(b"".join(idat_chunks))
    except zlib.error as exc:
        errors.append(f"{rel_path}: failed to decompress PNG IDAT: {exc}")
        return

    prev_row = bytearray(stride)
    rows: list[bytes] = []
    offset = 0
    for _ in range(h):
        if offset >= len(raw):
            break
        filt = raw[offset]
        offset += 1
        scan = bytearray(raw[offset : offset + stride])
        offset += stride
        if filt == 1:
            for i in range(bpp, stride):
                scan[i] = (scan[i] + scan[i - bpp]) & 0xFF
        elif filt == 2:
            for i in range(stride):
                scan[i] = (scan[i] + prev_row[i]) & 0xFF
        elif filt == 3:
            for i in range(stride):
                left = scan[i - bpp] if i >= bpp else 0
                scan[i] = (scan[i] + ((left + prev_row[i]) >> 1)) & 0xFF
        elif filt == 4:
            for i in range(stride):
                a = scan[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                c = prev_row[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                scan[i] = (scan[i] + pr) & 0xFF
        rows.append(bytes(scan))
        prev_row = scan

    for cx, cy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        if cy < len(rows):
            alpha = rows[cy][cx * bpp + (bpp - 1)]
            if alpha < 255:
                errors.append(
                    f"{rel_path}: transparent corner pixel at ({cx},{cy}) "
                    f"(alpha={alpha}); flatten onto opaque {THEME_COLOR} background"
                )
                break


def validate_apple_touch_icon(repo_root: Path, errors: list[str]) -> None:
    """Verify apple-touch-icon.png is 180x180 and has opaque corners using only stdlib."""
    validate_opaque_png(repo_root, APPLE_TOUCH_ICON_REL, APPLE_TOUCH_ICON_SIZE, errors)


def validate_web_manifest(repo_root: Path, errors: list[str]) -> None:
    """Verify site.webmanifest exists and defines required PWA metadata."""
    manifest_path = repo_root / MANIFEST_FILENAME
    if not manifest_path.is_file():
        errors.append(f"Missing {MANIFEST_FILENAME} at repository root")
        return
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"{MANIFEST_FILENAME}: invalid JSON: {exc}")
        return
    if not isinstance(data, dict):
        errors.append(f"{MANIFEST_FILENAME}: root value must be a JSON object")
        return
    for field in ("name", "short_name", "start_url", "display", "theme_color", "background_color"):
        if not data.get(field):
            errors.append(f"{MANIFEST_FILENAME}: missing required field {field!r}")
    if data.get("theme_color") != THEME_COLOR:
        errors.append(f"{MANIFEST_FILENAME}: theme_color must be {THEME_COLOR!r}")
    if data.get("background_color") != THEME_COLOR:
        errors.append(f"{MANIFEST_FILENAME}: background_color must be {THEME_COLOR!r}")
    icons = data.get("icons")
    if not isinstance(icons, list) or not icons:
        errors.append(f"{MANIFEST_FILENAME}: must declare at least one icon entry")
    else:
        found_png_sizes: set[tuple[int, int]] = set()
        for icon in icons:
            src = icon.get("src", "") if isinstance(icon, dict) else ""
            rel_src = src.lstrip("./")
            if not src or not (repo_root / rel_src).is_file():
                errors.append(f"{MANIFEST_FILENAME}: missing icon asset {src!r}")
                continue
            if isinstance(icon, dict) and icon.get("type") == "image/png":
                sizes_str = str(icon.get("sizes", "")).strip().lower()
                m = re.fullmatch(r"(\d+)x(\d+)", sizes_str)
                if not m:
                    errors.append(
                        f"{MANIFEST_FILENAME}: PNG icon {src!r} has invalid sizes {sizes_str!r}"
                    )
                    continue
                declared_size = (int(m.group(1)), int(m.group(2)))
                found_png_sizes.add(declared_size)
                validate_opaque_png(repo_root, rel_src, declared_size, errors)
        for req_size in REQUIRED_MANIFEST_PNG_SIZES:
            if req_size not in found_png_sizes:
                errors.append(
                    f"{MANIFEST_FILENAME}: missing required {req_size[0]}x{req_size[1]} image/png icon"
                )


def validate_social_assets(repo_root: Path, errors: list[str]) -> dict[str, tuple[int, int, int]]:
    """Validate all committed JPEG social cards under Ian-Wood/media/social/."""
    validated: dict[str, tuple[int, int, int]] = {}
    for rel, _alt in REGISTERED_SOCIAL_CARDS:
        path = repo_root / rel
        if not path.is_file():
            errors.append(f"Missing required social card asset: {rel}")
            continue
        size = path.stat().st_size
        if size > MAX_CARD_BYTES:
            errors.append(
                f"{rel}: file size {size / 1024:.1f} KiB exceeds {MAX_CARD_BYTES // 1024} KiB budget"
            )
        try:
            w, h = read_jpeg_dimensions(path)
        except ValueError as exc:
            errors.append(str(exc))
            continue
        if (w, h) != (CARD_WIDTH, CARD_HEIGHT):
            errors.append(f"{rel}: dimensions {w}x{h} != required {CARD_WIDTH}x{CARD_HEIGHT}")
        validated[f"{SITE_BASE_URL}{rel}"] = (w, h, size)
    return validated


def compute_all_pages(
    repo_root: Path, html_files: list[str]
) -> tuple[
    dict[str, str],
    dict[str, HeadParser],
    dict[str, tuple[str, str]],
    dict[str, PageMeta],
    list[str],
]:
    """Read, classify, and compute expected PageMeta for all HTML files."""
    texts: dict[str, str] = {}
    parsed_map: dict[str, HeadParser] = {}
    immediate_redirects: dict[str, tuple[str, str]] = {}
    errors: list[str] = []

    for rel in html_files:
        text = (repo_root / rel).read_text(encoding="utf-8")
        texts[rel] = text
        parser = HeadParser()
        parser.feed(text)
        parsed_map[rel] = parser
        target_rel, raw_href = detect_redirect_target(repo_root, rel, text, parser)
        if target_rel:
            immediate_redirects[rel] = (target_rel, raw_href or "")

    # Resolve transitive redirect chains and flag multi-hop redirects
    final_redirects: dict[str, tuple[str, str]] = {}
    for rel, (target_rel, raw_href) in immediate_redirects.items():
        cur = target_rel
        seen = {rel}
        hops = 1
        while cur in immediate_redirects:
            if cur in seen:
                errors.append(f"{rel}: circular redirect detected at {cur}")
                break
            seen.add(cur)
            cur = immediate_redirects[cur][0]
            hops += 1
        if hops > 1:
            errors.append(
                f"{rel}: multi-hop redirect ({hops} hops via {target_rel!r}); "
                f"point directly to {cur!r}"
            )
        final_redirects[rel] = (cur, raw_href)

    # Build metadata for content pages first
    meta_map: dict[str, PageMeta] = {}
    for rel in html_files:
        if rel not in final_redirects:
            meta_map[rel] = build_content_meta(rel, parsed_map[rel])

    # Mirror final target metadata onto redirect stubs
    for rel, (final_target, _raw_href) in final_redirects.items():
        if final_target not in meta_map:
            errors.append(f"{rel}: redirect target {final_target!r} is not a content page")
            continue
        meta_map[rel] = meta_map[final_target]

    return texts, parsed_map, final_redirects, meta_map, errors


def check_page_compliance(
    repo_root: Path,
    rel: str,
    text: str,
    expected_meta: PageMeta,
    is_redirect: bool,
    valid_card_urls: dict[str, tuple[int, int, int]],
    errors: list[str],
) -> None:
    """Independently verify all required SEO, OG, Twitter, and redirect invariants on a page."""
    parser = HeadParser()
    parser.feed(text)

    if not parser.metas.get("description"):
        errors.append(f"{rel}: missing <meta name='description'>")

    if not parser.canonical.startswith(SITE_BASE_URL):
        errors.append(f"{rel}: canonical must be absolute under {SITE_BASE_URL}, got {parser.canonical!r}")
    elif parser.canonical.endswith("/index.html"):
        errors.append(f"{rel}: canonical must use trailing slash instead of /index.html: {parser.canonical!r}")

    if is_redirect:
        if not parser.refresh_content:
            errors.append(f"{rel}: redirect stub missing <meta http-equiv='refresh'> fallback")
        if parser.canonical != expected_meta.canonical:
            errors.append(
                f"{rel}: redirect canonical {parser.canonical!r} != target {expected_meta.canonical!r}"
            )
    else:
        if not parser.has_apple_touch_icon:
            errors.append(f"{rel}: missing <link rel='apple-touch-icon'>")
        if parser.metas.get("theme-color", "").lower() != THEME_COLOR:
            errors.append(
                f"{rel}: missing or mismatched <meta name='theme-color' content='{THEME_COLOR}'>"
            )
        expected_manifest = relative_manifest_href(rel)
        if parser.manifest_href != expected_manifest:
            errors.append(
                f"{rel}: <link rel='manifest'> href {parser.manifest_href!r} != {expected_manifest!r}"
            )
        if len(parser.title) > MAX_TITLE_LENGTH:
            errors.append(
                f"{rel}: <title> length {len(parser.title)} exceeds {MAX_TITLE_LENGTH} chars: {parser.title!r}"
            )
        for href in parser.anchors:
            parsed_href = urlsplit(href)
            if parsed_href.scheme in {"http", "https"} and not href.startswith(SITE_BASE_URL):
                continue
            if parsed_href.scheme in {"mailto", "tel", "javascript", "data"}:
                continue
            path_part = parsed_href.path
            if path_part == "index.html" or path_part.endswith("/index.html"):
                errors.append(
                    f"{rel}: internal link {href!r} should use canonical directory path instead of index.html"
                )

    for key in REQUIRED_OG_KEYS + REQUIRED_TWITTER_KEYS:
        if not parser.metas.get(key):
            errors.append(f"{rel}: missing required social tag {key!r}")

    og_image = parser.metas.get("og:image", "")
    tw_image = parser.metas.get("twitter:image", "")
    for img_key, img_url in (("og:image", og_image), ("twitter:image", tw_image)):
        if any(img_url.endswith(bad) for bad in FORBIDDEN_SOCIAL_IMAGE_SUFFIXES):
            errors.append(f"{rel}: {img_key} references forbidden source portrait {img_url!r}")
        if img_url not in valid_card_urls:
            errors.append(f"{rel}: {img_key} does not point to a validated 1200x630 JPEG social card: {img_url!r}")

    if og_image != tw_image:
        errors.append(f"{rel}: og:image ({og_image!r}) != twitter:image ({tw_image!r})")
    if parser.metas.get("og:image:width") != str(CARD_WIDTH):
        errors.append(f"{rel}: og:image:width != {CARD_WIDTH}")
    if parser.metas.get("og:image:height") != str(CARD_HEIGHT):
        errors.append(f"{rel}: og:image:height != {CARD_HEIGHT}")
    if parser.metas.get("twitter:card") != "summary_large_image":
        errors.append(f"{rel}: twitter:card != 'summary_large_image'")


def is_noindex_page(parsed: HeadParser) -> bool:
    robots = parsed.metas.get("robots", "").lower()
    tokens = {tok.strip() for tok in re.split(r"[,\s]+", robots) if tok.strip()}
    return "noindex" in tokens


def validate_sitemap(
    repo_root: Path,
    html_files: list[str],
    parsed_map: dict[str, HeadParser],
    final_redirects: dict[str, tuple[str, str]],
    meta_map: dict[str, PageMeta],
    errors: list[str],
) -> int:
    """Validate sitemap.xml URL parity and YYYY-MM-DD <lastmod> format (shallow-clone-safe)."""
    sitemap_path = repo_root / "sitemap.xml"
    if not sitemap_path.is_file():
        errors.append("Missing sitemap.xml at repository root")
        return 0

    try:
        tree = ET.parse(sitemap_path, forbid_dtd=True)
    except (ET.ParseError, DefusedXmlException) as exc:
        errors.append(f"sitemap.xml: XML parse error: {exc}")
        return 0

    root_el = tree.getroot()
    sitemap_urls: list[str] = []
    seen_urls: set[str] = set()

    for idx, url_el in enumerate(root_el.findall("sm:url", SITEMAP_NS), start=1):
        loc_el = url_el.find("sm:loc", SITEMAP_NS)
        lastmod_el = url_el.find("sm:lastmod", SITEMAP_NS)
        loc = (loc_el.text or "").strip() if loc_el is not None else ""
        lastmod = (lastmod_el.text or "").strip() if lastmod_el is not None else ""

        if not loc:
            errors.append(f"sitemap.xml: entry #{idx} missing <loc>")
            continue
        if not loc.startswith(SITE_BASE_URL):
            errors.append(f"sitemap.xml: <loc> outside site base URL: {loc!r}")
        if loc.endswith("/index.html"):
            errors.append(f"sitemap.xml: <loc> must use trailing slash instead of /index.html: {loc!r}")
        if loc in seen_urls:
            errors.append(f"sitemap.xml: duplicate <loc>: {loc!r}")
        seen_urls.add(loc)
        sitemap_urls.append(loc)

        if not DATE_ISO_RE.match(lastmod):
            errors.append(f"sitemap.xml: <lastmod> for {loc} must be YYYY-MM-DD, got {lastmod!r}")
        else:
            try:
                datetime.date.fromisoformat(lastmod)
            except ValueError:
                errors.append(f"sitemap.xml: invalid calendar date in <lastmod> for {loc}: {lastmod!r}")

    expected_urls: set[str] = set()
    for rel in html_files:
        if rel in final_redirects or rel not in meta_map:
            continue
        if is_noindex_page(parsed_map[rel]):
            continue
        self_canonical = default_canonical_for(rel)
        if meta_map[rel].canonical != self_canonical:
            continue
        expected_urls.add(self_canonical)

    missing = sorted(expected_urls - seen_urls)
    extra = sorted(seen_urls - expected_urls)
    for url in missing:
        errors.append(f"sitemap.xml: missing indexable self-canonical page {url}")
    for url in extra:
        errors.append(f"sitemap.xml: unexpected non-indexable or non-canonical URL {url}")

    return len(sitemap_urls)


class _BroadcastTranscriptParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.sources: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "details":
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        classes = set(attr_map.get("class", "").split())
        data_src = attr_map.get("data-src", "").strip()
        if "iw-transcript" in classes and data_src:
            self.sources.add(data_src)


def validate_script_templates_crawl_protection(repo_root: Path, errors: list[str]) -> None:
    """Verify robots.txt disallows /portfolio/scripts/ and all scripts/**/*.html declare noindex,nofollow."""
    robots_path = repo_root / "robots.txt"
    if not robots_path.is_file():
        errors.append("Missing robots.txt at repository root")
    else:
        lines = [line.strip() for line in robots_path.read_text(encoding="utf-8").splitlines()]
        in_wildcard_group = False
        has_scripts_disallow = False
        for line in lines:
            if not line or line.startswith("#"):
                continue
            lower = line.lower()
            if lower.startswith("user-agent:"):
                agent = line.split(":", 1)[1].strip()
                in_wildcard_group = agent == "*"
            elif in_wildcard_group and lower.startswith("disallow:"):
                rule = line.split(":", 1)[1].strip()
                if rule == "/portfolio/scripts/":
                    has_scripts_disallow = True
        if not has_scripts_disallow:
            errors.append("robots.txt: missing 'Disallow: /portfolio/scripts/' under 'User-agent: *'")

    scripts_dir = repo_root / "scripts"
    if not scripts_dir.is_dir():
        return
    for html_path in sorted(scripts_dir.rglob("*.html")):
        rel = html_path.relative_to(repo_root).as_posix()
        parser = HeadParser()
        parser.feed(html_path.read_text(encoding="utf-8"))
        robots = parser.metas.get("robots", "").lower()
        tokens = {tok.strip() for tok in re.split(r"[,\s]+", robots) if tok.strip()}
        if "noindex" not in tokens or "nofollow" not in tokens:
            errors.append(
                f"{rel}: build HTML template under scripts/ must declare <meta name='robots' content='noindex,nofollow'>"
            )


def validate_broadcast_transcript_count(repo_root: Path, errors: list[str]) -> None:
    """Verify unique linked transcript count in Ian-Wood/broadcast.html matches Ian-Wood/broadcast-data.js."""
    broadcast_html = repo_root / "Ian-Wood" / "broadcast.html"
    broadcast_data_js = repo_root / "Ian-Wood" / "broadcast-data.js"

    if not broadcast_html.is_file():
        errors.append("Missing Ian-Wood/broadcast.html")
        return
    if not broadcast_data_js.is_file():
        errors.append("Missing Ian-Wood/broadcast-data.js")
        return

    parser = _BroadcastTranscriptParser()
    parser.feed(broadcast_html.read_text(encoding="utf-8"))
    html_count = len(parser.sources)
    if html_count <= 0:
        errors.append("Ian-Wood/broadcast.html: no details.iw-transcript[data-src] entries found")
        return

    raw_js = broadcast_data_js.read_text(encoding="utf-8").strip()
    match = re.match(r"^(?:window\.)?broadcastData\s*=\s*(\{.*\})\s*;?\s*$", raw_js, re.DOTALL)
    if not match:
        errors.append("Ian-Wood/broadcast-data.js: unable to parse window.broadcastData JSON object")
        return
    try:
        data_obj = json.loads(match.group(1))
    except json.JSONDecodeError as exc:
        errors.append(f"Ian-Wood/broadcast-data.js: invalid JSON payload: {exc}")
        return
    if not isinstance(data_obj, dict) or not data_obj:
        errors.append("Ian-Wood/broadcast-data.js: expected non-empty JSON object")
        return

    data_count = len(data_obj)
    if html_count != data_count:
        errors.append(
            f"Broadcast transcript count mismatch: Ian-Wood/broadcast.html links {html_count} unique transcript(s), "
            f"but Ian-Wood/broadcast-data.js defines {data_count} key(s)"
        )


def run_sync(repo_root: Path, *, write: bool) -> int:
    errors: list[str] = []
    valid_card_urls = validate_social_assets(repo_root, errors)
    validate_apple_touch_icon(repo_root, errors)
    validate_web_manifest(repo_root, errors)
    validate_script_templates_crawl_protection(repo_root, errors)
    validate_broadcast_transcript_count(repo_root, errors)

    html_files = discover_html_files(repo_root)
    texts, parsed_map, final_redirects, meta_map, compute_errors = compute_all_pages(
        repo_root, html_files
    )
    errors.extend(compute_errors)

    changed_files: list[str] = []
    for rel in html_files:
        if rel not in meta_map:
            continue
        is_redirect = rel in final_redirects
        missing_refresh_url: str | None = None
        if is_redirect and not parsed_map[rel].refresh_content:
            missing_refresh_url = final_redirects[rel][1]
        manifest_href = None if is_redirect else relative_manifest_href(rel)

        expected_text = sync_html_text(
            texts[rel],
            meta_map[rel],
            missing_refresh_url=missing_refresh_url,
            manifest_href=manifest_href,
        )

        if write:
            if expected_text != texts[rel]:
                (repo_root / rel).write_text(expected_text, encoding="utf-8")
                changed_files.append(rel)
            check_page_compliance(
                repo_root,
                rel,
                expected_text,
                meta_map[rel],
                is_redirect,
                valid_card_urls,
                errors,
            )
        else:
            if expected_text != texts[rel]:
                changed_files.append(rel)
            check_page_compliance(
                repo_root,
                rel,
                texts[rel],
                meta_map[rel],
                is_redirect,
                valid_card_urls,
                errors,
            )

    sitemap_count = validate_sitemap(
        repo_root, html_files, parsed_map, final_redirects, meta_map, errors
    )

    content_count = len(html_files) - len(final_redirects)
    if write:
        if errors:
            print(f"FAIL: {len(errors)} error(s) after syncing:", file=sys.stderr)
            for err in errors:
                print(f"  - {err}", file=sys.stderr)
            return 1
        print(
            f"SYNCED: Updated {len(changed_files)} of {len(html_files)} HTML files "
            f"({content_count} content pages, {len(final_redirects)} redirect stubs; "
            f"{sitemap_count} sitemap URLs verified)."
        )
        return 0

    if changed_files:
        errors.append(
            f"{len(changed_files)} HTML file(s) out of sync with metadata template "
            f"(run `python3 scripts/sync_social_meta.py --write`): "
            + ", ".join(changed_files[:10])
            + ("..." if len(changed_files) > 10 else "")
        )

    if errors:
        print(f"FAIL: {len(errors)} social metadata violation(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"PASS: Verified {len(html_files)} HTML files ({content_count} content pages, "
        f"{len(final_redirects)} redirect stubs), {sitemap_count} sitemap URLs, "
        f"and {len(valid_card_urls)} 1200x630 JPEG social cards."
    )
    return 0


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Sync and validate Open Graph, Twitter Card, canonical, and redirect metadata."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--write",
        action="store_true",
        help="Update all HTML files in-place with synced metadata.",
    )
    mode.add_argument(
        "--check",
        action="store_true",
        help="Verify all HTML files and social card assets without modifying files (default).",
    )
    parser.add_argument(
        "--generate-cards",
        action="store_true",
        help="Regenerate 1200x630 JPEG social cards via scripts/generate_social_cards.py first.",
    )
    parser.add_argument(
        "root",
        nargs="?",
        default=str(default_root),
        help="Repository root directory (defaults to parent of scripts/).",
    )
    args = parser.parse_args()
    repo_root = Path(args.root).resolve()

    if args.generate_cards:
        gen_script = Path(__file__).resolve().parent / "generate_social_cards.py"
        subprocess.run([sys.executable, str(gen_script), str(repo_root)], check=True)

    return run_sync(repo_root, write=args.write)


if __name__ == "__main__":
    raise SystemExit(main())
