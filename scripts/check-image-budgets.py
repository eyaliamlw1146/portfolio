#!/usr/bin/env python3
"""Audit card cover image budgets, modal deferral, and constellation/collection thumbnails.

Uses only the Python standard library so it can be run with zero setup:
    python3 scripts/check-image-budgets.py
"""

from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from html.parser import HTMLParser
from pathlib import Path


FORBIDDEN_CARD_SRCS = {
    "media/dei-2018-outside.png",
    "media/jun17.jpg",
    "media/may17.jpg",
    "media/savories-sweets.png",
    "../media/thumbs/ambassador-news-november-2024.jpg",
}

COVER_PAGES = [
    "Ian-Wood/editorial.html",
    "Ian-Wood/work.html",
    "Ian-Wood/confirmed-evidence.html",
    "Ian-Wood/community.html",
    "Ian-Wood/discourse.html",
    "Ian-Wood/design.html",
    "Ian-Wood/experience.html",
    "Ian-Wood/research.html",
    "Ian-Wood/savories-sweets-back.html",
]

# Tight per-file budgets for generated card thumbnails and zoomable covers
GENERATED_COVER_BUDGETS = {
    "media/thumbs/vesta-paper.jpg": (140 * 1024, 750),
    "Ian-Wood/media/jun17-thumb.jpg": (140 * 1024, 750),
    "Ian-Wood/media/may17-thumb.jpg": (140 * 1024, 750),
    "Ian-Wood/media/savories-sweets-thumb.webp": (120 * 1024, 750),
    "Ian-Wood/media/savories-back.webp": (150 * 1024, 1800),
    "Ian-Wood/media/newsletter-covers/2024-02.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-03.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-05.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-06.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-07.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-08.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-11.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2024-12.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2025-02.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2025-03.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2025-05.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2025-06.webp": (55 * 1024, 560),
    "Ian-Wood/media/newsletter-covers/2025-08.webp": (55 * 1024, 560),
    "Ian-Wood/media/archival-designs/bulletin-prototype-cover.webp": (35 * 1024, 560),
    "Ian-Wood/media/archival-designs/advent-scripture-reflections-2017-thumb.webp": (40 * 1024, 560),
    "Ian-Wood/media/archival-dei/seeing-jesus-6-thumb.webp": (45 * 1024, 750),
    "Ian-Wood/media/archival-dei/lumen-2017-25-thumb.webp": (35 * 1024, 750),
    "Ian-Wood/media/archival-dei/membership-2018-33-thumb.webp": (30 * 1024, 560),
    "Ian-Wood/media/unm-celebration-thumb.webp": (90 * 1024, 950),
    "Ian-Wood/media/missions-thumb.webp": (80 * 1024, 560),
    "Ian-Wood/media/portraits/studio-suit-thumb.webp": (45 * 1024, 750),
    "Ian-Wood/media/portraits/fall-2017-thumb.webp": (35 * 1024, 750),
    "Ian-Wood/media/lumen-thumb.webp": (45 * 1024, 560),
    "Ian-Wood/media/cbf-network-thumb.webp": (25 * 1024, 600),
    "Ian-Wood/media/dialogues-thumb.webp": (45 * 1024, 560),
    "Ian-Wood/media/marketplace-thumb.webp": (45 * 1024, 560),
    "Ian-Wood/media/portraits/ian-wood-uniform-thumb.webp": (30 * 1024, 700),
    "Ian-Wood/collection/thumbs/book-club.webp": (40 * 1024, 750),
    "Ian-Wood/media/unm-campus-thumb.webp": (95 * 1024, 750),
}

HERO_PORTRAIT_BUDGETS = {
    "Ian-Wood/living-wide.webp": 80 * 1024,
    "Ian-Wood/living-mobile.webp": 40 * 1024,
    "Ian-Wood/media/portrait-wide.webp": 80 * 1024,
    "Ian-Wood/media/portrait-mobile.webp": 40 * 1024,
}

HERO_FETCHPRIORITY_PAGES = {
    "Ian-Wood/index.html": {"living-wide.webp", "living-wide-bg.webp"},
    "Ian-Wood/classic.html": {"media/portrait-wide.webp"},
    "Ian-Wood/about.html": {"media/portrait-wide.webp"},
}

GALLERY_THUMB_BUDGETS = {
    "dei-ecosystem": 2800 * 1024,
    "greeting-cards": 800 * 1024,
    "iw-homesource": 170 * 1024,
    "iw-community": 85 * 1024,
    "st-andre": 130 * 1024,
}
GALLERY_MAX_THUMB_BYTES = 75 * 1024


def read_image_dimensions(path: Path) -> tuple[int, int]:
    """Read (width, height) of PNG, JPEG, or WebP using only stdlib."""
    data = path.read_bytes()
    if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
        return struct.unpack(">II", data[16:24])

    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8 " and len(data) >= 30:
            w, h = struct.unpack("<HH", data[26:30])
            return (w & 0x3FFF, h & 0x3FFF)
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            return ((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1)
        if chunk == b"VP8X" and len(data) >= 30:
            w = int.from_bytes(data[24:27], "little") + 1
            h = int.from_bytes(data[27:30], "little") + 1
            return (w, h)

    if data[:2] == b"\xff\xd8":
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
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                h, w = struct.unpack(">HH", data[i + 3 : i + 7])
                return (w, h)
            i += seg_len

    raise ValueError(f"Unsupported or unreadable image header: {path}")


def read_webp_encoding(path: Path) -> str | None:
    """Return 'lossy', 'lossless', or None if not WebP (stdlib-only RIFF/WEBP parser)."""
    data = path.read_bytes()
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or len(data) < 16:
        return None
    chunk = data[12:16]
    if chunk == b"VP8 ":
        return "lossy"
    if chunk == b"VP8L":
        return "lossless"
    if chunk == b"VP8X":
        pos = 12
        has_vp8 = False
        has_vp8l = False
        while pos + 8 <= len(data):
            tag = data[pos : pos + 4]
            sz = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
            if tag == b"VP8 ":
                has_vp8 = True
            elif tag == b"VP8L":
                has_vp8l = True
            pos += 8 + sz + (sz % 2)
        if has_vp8l:
            return "lossless"
        if has_vp8:
            return "lossy"
    return "unknown"


class ImgTagParser(HTMLParser):
    """Collect <img> tags along with whether they sit inside <dialog id='iw-book'>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.imgs: list[tuple[dict[str, str], bool]] = []
        self._in_iw_book = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if tag.lower() == "dialog" and attr_map.get("id") == "iw-book":
            self._in_iw_book = True
        elif tag.lower() == "img":
            self.imgs.append((attr_map, self._in_iw_book))

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "dialog" and self._in_iw_book:
            self._in_iw_book = False


def check_cover_pages(repo_root: Path, errors: list[str]) -> None:
    for rel in COVER_PAGES:
        page_path = repo_root / rel
        if not page_path.is_file():
            errors.append(f"Missing page: {rel}")
            continue
        parser = ImgTagParser()
        parser.feed(page_path.read_text(encoding="utf-8"))

        for attrs, in_book in parser.imgs:
            src = attrs.get("src", "").strip()
            data_src = attrs.get("data-src", "").strip()

            if in_book:
                if src:
                    errors.append(f"{rel}: closed #iw-book <img> must defer loading via data-src, not src={src!r}")
                if not data_src:
                    errors.append(f"{rel}: closed #iw-book <img> missing data-src")
                else:
                    target = (page_path.parent / data_src).resolve()
                    if not target.is_file():
                        errors.append(f"{rel}: #iw-book data-src target missing: {data_src}")
                continue

            if not src:
                continue

            if src in FORBIDDEN_CARD_SRCS or src.endswith("/001.jpg"):
                errors.append(f"{rel}: card <img> references oversized/full-res scan {src!r}")

            target = (page_path.parent / src).resolve()
            if not target.is_file():
                errors.append(f"{rel}: missing image {src!r}")
                continue

            target_rel = target.relative_to(repo_root.resolve()).as_posix()
            size_bytes = target.stat().st_size
            w, h = read_image_dimensions(target)
            longest = max(w, h)

            if target_rel in GENERATED_COVER_BUDGETS:
                max_bytes, max_px = GENERATED_COVER_BUDGETS[target_rel]
                if size_bytes > max_bytes:
                    errors.append(
                        f"{rel}: {target_rel} is {size_bytes / 1024:.1f} KiB (budget <= {max_bytes / 1024:.0f} KiB)"
                    )
                if longest > max_px:
                    errors.append(f"{rel}: {target_rel} is {w}x{h} (budget <= {max_px}px max edge)")
            else:
                # All cover/card slots across all 9 pages must stay compact
                if size_bytes > 280 * 1024:
                    errors.append(
                        f"{rel}: card image {target_rel} is {size_bytes / 1024:.1f} KiB (budget <= 280 KiB)"
                    )
                if longest > 1100:
                    errors.append(f"{rel}: card image {target_rel} is {w}x{h} (budget <= 1100px max edge)")

    # Verify cover.js does not eagerly assign rear.src on initial execution
    cover_js = (repo_root / "Ian-Wood/cover.js").read_text(encoding="utf-8")
    if re.search(r"const\s+rear\s*=\s*new\s+Image\(\)\s*;\s*rear\.src\s*=", cover_js):
        errors.append("Ian-Wood/cover.js: eagerly assigns rear.src during initial script execution")


def check_constellation(repo_root: Path, errors: list[str]) -> None:
    html = (repo_root / "Ian-Wood/constellation.html").read_text(encoding="utf-8")
    srcs = re.findall(r'<img\s+[^>]*src="([^"]+)"', html)
    if len(srcs) != 148:
        errors.append(f"Ian-Wood/constellation.html: expected 148 <img> cards, found {len(srcs)}")
        return

    for idx, src in enumerate(srcs, start=1):
        expected = f"tiles/{idx:02d}.webp" if idx <= 48 else f"tiles/{idx}.webp"
        if src != expected:
            errors.append(f"Ian-Wood/constellation.html: card {idx} has src={src!r}, expected {expected!r}")
            continue
        tile_path = repo_root / "Ian-Wood" / src
        if not tile_path.is_file():
            errors.append(f"Ian-Wood/constellation.html: missing tile file {src}")
            continue
        w, h = read_image_dimensions(tile_path)
        if max(w, h) > 300:
            errors.append(f"Ian-Wood/{src}: dimensions {w}x{h} exceed 300px max edge")


def check_collection(repo_root: Path, errors: list[str]) -> None:
    data_js = (repo_root / "Ian-Wood/collection-data.js").read_text(encoding="utf-8")
    match = re.search(r"const works=(\[.*\]);", data_js, re.S)
    if not match:
        errors.append("Ian-Wood/collection-data.js: could not parse works array")
        return

    works = json.loads(match.group(1))
    for w in works:
        thumb = repo_root / "Ian-Wood/collection/thumbs" / f"{w['id']}.webp"
        if not thumb.is_file():
            errors.append(f"Missing collection thumbnail: Ian-Wood/collection/thumbs/{w['id']}.webp")
            continue
        width, height = read_image_dimensions(thumb)
        if max(width, height) > 740:
            errors.append(
                f"Ian-Wood/collection/thumbs/{w['id']}.webp: dimensions {width}x{height} exceed 740px max edge"
            )

    coll_js = (repo_root / "Ian-Wood/collection.js").read_text(encoding="utf-8")
    if "thumbPath" not in coll_js or "img.src=thumbPath(w)" not in coll_js:
        errors.append("Ian-Wood/collection.js: grid tiles must load thumbnails via thumbPath(w)")
    if "img.src=zoom.href=imgPath(w.pages[page])" not in coll_js:
        errors.append("Ian-Wood/collection.js: lightbox viewer must preserve full-resolution imgPath(w.pages[page])")


def check_hero_portraits(repo_root: Path, errors: list[str]) -> None:
    """Validate landing-page hero portraits: lossy WebP encoding, tight byte budgets, and fetchpriority='high'."""
    for rel, max_bytes in HERO_PORTRAIT_BUDGETS.items():
        path = repo_root / rel
        if not path.is_file():
            errors.append(f"Hero portrait missing: {rel}")
            continue
        size_bytes = path.stat().st_size
        if size_bytes > max_bytes:
            errors.append(
                f"Hero portrait {rel} is {size_bytes / 1024:.2f} KiB (budget <= {max_bytes / 1024:.0f} KiB)"
            )
        encoding = read_webp_encoding(path)
        if encoding != "lossy":
            errors.append(f"Hero portrait {rel} must use lossy WebP (VP8 ), found {encoding!r}")
        w, h = read_image_dimensions(path)
        if min(w, h) < 2:
            errors.append(f"Hero portrait {rel}: invalid dimensions {w}x{h}")

    for page_rel, expected_srcs in HERO_FETCHPRIORITY_PAGES.items():
        page_path = repo_root / page_rel
        if not page_path.is_file():
            errors.append(f"Missing hero page: {page_rel}")
            continue
        parser = ImgTagParser()
        parser.feed(page_path.read_text(encoding="utf-8"))
        found: dict[str, dict[str, str]] = {}
        for attrs, _ in parser.imgs:
            src = attrs.get("src", "").strip()
            if src in expected_srcs:
                found[src] = attrs
        for expected_src in sorted(expected_srcs):
            if expected_src not in found:
                errors.append(f"{page_rel}: missing hero <img> src={expected_src!r}")
            elif found[expected_src].get("fetchpriority", "").strip().lower() != "high":
                errors.append(f"{page_rel}: hero <img> {expected_src!r} missing fetchpriority='high'")


def check_galleries(repo_root: Path, errors: list[str]) -> None:
    """Validate thumbnails across all 5 galleries: format, per-file/per-gallery budgets, and zero orphans."""
    for slug, max_total_bytes in GALLERY_THUMB_BUDGETS.items():
        root = repo_root / "galleries" / slug
        index_path = root / "index.html"
        if not index_path.is_file():
            errors.append(f"Gallery {slug}: missing index.html")
            continue
        parser = ImgTagParser()
        parser.feed(index_path.read_text(encoding="utf-8"))
        seen: set[str] = set()
        total = 0
        for attrs, _ in parser.imgs:
            src = attrs.get("src", "")
            if not src.startswith("thumbs/") or not src:
                errors.append(f"Gallery {slug}: non-thumbnail image source {src!r}")
                continue
            if src in seen:
                continue
            seen.add(src)
            image = root / src
            if not image.is_file():
                errors.append(f"Gallery {slug}: missing thumbnail {src}")
                continue
            ext = image.suffix.lower()
            if ext == ".webp":
                encoding = read_webp_encoding(image)
                if encoding != "lossy":
                    errors.append(
                        f"Gallery {slug}: thumbnail {src} must use lossy WebP (VP8 ), found {encoding!r}"
                    )
            elif ext not in (".jpg", ".jpeg"):
                errors.append(
                    f"Gallery {slug}: thumbnail {src} uses disallowed format {ext!r} (expected lossy .webp or .jpg)"
                )
            w, h = read_image_dimensions(image)
            if min(w, h) < 2:
                errors.append(f"Gallery {slug}: unusable {w}x{h} thumbnail {src}")
            size_bytes = image.stat().st_size
            if size_bytes > GALLERY_MAX_THUMB_BYTES:
                errors.append(
                    f"Gallery {slug}: thumbnail {src} is {size_bytes / 1024:.1f} KiB "
                    f"(budget <= {GALLERY_MAX_THUMB_BYTES / 1024:.0f} KiB)"
                )
            total += size_bytes

        thumbs_dir = root / "thumbs"
        if thumbs_dir.is_dir():
            referenced_names = {Path(s).name for s in seen}
            for entry in sorted(thumbs_dir.iterdir()):
                if entry.is_file() and entry.name not in referenced_names:
                    errors.append(f"Gallery {slug}: unreferenced orphan file thumbs/{entry.name}")

        if total > max_total_bytes:
            errors.append(
                f"Gallery {slug}: referenced thumbnails total {total / 1024:.1f} KiB "
                f"(budget <= {max_total_bytes / 1024:.0f} KiB)"
            )
        print(f"Gallery {slug}: {len(seen)} referenced thumbnails, {total} bytes ({total / 1024:.1f} KiB).")


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Verify cover image budgets and grid thumbnails.")
    parser.add_argument("root", nargs="?", default=str(default_root))
    args = parser.parse_args()
    repo_root = Path(args.root).resolve()

    errors: list[str] = []
    check_cover_pages(repo_root, errors)
    check_hero_portraits(repo_root, errors)
    check_constellation(repo_root, errors)
    check_collection(repo_root, errors)
    check_galleries(repo_root, errors)

    if errors:
        print(f"FAIL: {len(errors)} image-budget violation(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"PASS: All {len(COVER_PAGES)} cover pages, 4 hero portraits, #iw-book modal deferral, "
        "148 constellation tiles (<=300px), 111 collection thumbnails (<=740px), "
        f"and all {len(GALLERY_THUMB_BUDGETS)} galleries meet image budgets."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
