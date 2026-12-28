#!/usr/bin/env python3
"""Generate and validate static accessible gallery HTML pages from a curated manifest.

Usage:
    python3 scripts/build-galleries.py          # Regenerate all gallery HTML files
    python3 scripts/build-galleries.py --check  # Validate manifest and verify HTML is up to date
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path

FORBIDDEN_EXT_RE = re.compile(r"\.(?:png|jpe?g|svg|pdf|webp|mp4|gif|dpi)\b", re.IGNORECASE)
FORBIDDEN_COPY_RE = re.compile(r"\bcopy\s+of\b", re.IGNORECASE)
FORBIDDEN_STOCK_ID_RE = re.compile(r"\b\d{6,}\b")
FORBIDDEN_RAW_SLUG_RE = re.compile(
    r"(?:2000px|dpi_\d+|xmasivytrans|wri12|rd4print|300x148|250x250|139x300|10801080|--\d+-)",
    re.IGNORECASE,
)


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip().lower())


def validate_text_field(gallery_slug: str, src: str, field: str, value: str, errors: list[str]) -> None:
    if not isinstance(value, str) or not value.strip():
        errors.append(f"{gallery_slug}/{src}: {field} must be a non-empty string")
        return
    if FORBIDDEN_EXT_RE.search(value):
        errors.append(f"{gallery_slug}/{src}: {field} contains a file extension ({value!r})")
    if FORBIDDEN_COPY_RE.search(value):
        errors.append(f"{gallery_slug}/{src}: {field} contains 'Copy of' prefix ({value!r})")
    if FORBIDDEN_STOCK_ID_RE.search(value):
        errors.append(f"{gallery_slug}/{src}: {field} contains a numeric stock ID ({value!r})")
    if FORBIDDEN_RAW_SLUG_RE.search(value):
        errors.append(f"{gallery_slug}/{src}: {field} contains raw filename artifact ({value!r})")


def validate_manifest(repo_root: Path, manifest: dict) -> list[str]:
    errors: list[str] = []
    galleries = manifest.get("galleries")
    if not isinstance(galleries, list) or not galleries:
        return ["Manifest must contain a non-empty 'galleries' list."]

    for gallery in galleries:
        slug = gallery.get("slug", "")
        if not slug:
            errors.append("Gallery entry missing 'slug'")
            continue
        gallery_dir = repo_root / "galleries" / slug
        if not gallery_dir.is_dir():
            errors.append(f"Gallery directory does not exist: {gallery_dir}")
            continue

        for req in ("title", "description", "canonical", "og_image", "heading_html"):
            if not gallery.get(req):
                errors.append(f"{slug}: missing required metadata field {req!r}")

        items = gallery.get("items", [])
        if not items:
            errors.append(f"{slug}: gallery has no items")
            continue

        seen_srcs: set[str] = set()
        for item in items:
            item_type = item.get("type")
            src = item.get("src", "")
            title = item.get("title", "")
            alt = item.get("alt", "")

            if item_type not in {"image", "video", "pdf"}:
                errors.append(f"{slug}/{src}: unsupported item type {item_type!r}")
                continue
            if not src:
                errors.append(f"{slug}: item missing 'src'")
                continue
            if src in seen_srcs:
                errors.append(f"{slug}/{src}: duplicate asset src in manifest")
            seen_srcs.add(src)

            asset_path = gallery_dir / src
            if not asset_path.is_file():
                errors.append(f"{slug}/{src}: referenced asset file does not exist")

            validate_text_field(slug, src, "title", title, errors)

            if item_type == "image":
                thumb = item.get("thumb", "")
                if not thumb or not (gallery_dir / thumb).is_file():
                    errors.append(f"{slug}/{src}: thumbnail missing on disk ({thumb!r})")
                validate_text_field(slug, src, "alt", alt, errors)
                if normalize_text(alt) == normalize_text(title):
                    errors.append(
                        f"{slug}/{src}: image alt duplicates visible title ({title!r})"
                    )
            elif item_type == "video":
                validate_text_field(slug, src, "alt", alt, errors)

    return errors


def render_item(item: dict) -> str:
    item_type = item["type"]
    src = html.escape(item["src"], quote=True)
    title = html.escape(item["title"])

    if item_type == "image":
        thumb = html.escape(item["thumb"], quote=True)
        alt = html.escape(item["alt"], quote=True)
        return (
            f'    <figure><a class="card-link" href="{src}" target="_blank" rel="noopener">'
            f'<img loading="lazy" src="{thumb}" alt="{alt}" decoding="async">'
            f'<span class="card-caption">{title}</span></a></figure>'
        )
    if item_type == "video":
        aria_label = html.escape(item["alt"], quote=True)
        return (
            f'    <figure><video controls preload="none" src="{src}" '
            f'aria-label="{aria_label}"></video>'
            f'<figcaption>{title}</figcaption></figure>'
        )
    # PDF document card with readable title and format indicator inside <a> (WCAG SC 2.4.4)
    return (
        f'    <div class="doc-card"><a href="{src}" target="_blank" rel="noopener">'
        f'{title} <span class="doc-type">(PDF)</span></a></div>'
    )


def render_gallery_html(gallery: dict) -> str:
    title = html.escape(gallery["title"])
    description = html.escape(gallery["description"], quote=True)
    canonical = html.escape(gallery["canonical"], quote=True)
    og_image = html.escape(gallery["og_image"], quote=True)
    heading_html = gallery["heading_html"]
    items = gallery["items"]
    count = len(items)

    intro_text = gallery.get("intro_text")
    if intro_text:
        intro_line = f"  <p>{html.escape(intro_text)} ({count} items)</p>\n"
    else:
        intro_line = ""

    rendered_items = "\n".join(render_item(item) for item in items)

    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "<head>\n"
        '  <meta charset="utf-8">\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"  <title>{title}</title>\n"
        '  <link rel="icon" href="../../favicon.svg" type="image/svg+xml">\n'
        '  <link rel="icon" href="../../favicon.ico" sizes="any">\n'
        '  <link rel="apple-touch-icon" sizes="180x180" href="../../apple-touch-icon.png">\n'
        f'  <meta name="description" content="{description}">\n'
        f'  <link rel="canonical" href="{canonical}">\n'
        '  <meta property="og:type" content="website">\n'
        f'  <meta property="og:title" content="{title}">\n'
        f'  <meta property="og:description" content="{description}">\n'
        f'  <meta property="og:url" content="{canonical}">\n'
        f'  <meta property="og:image" content="{og_image}">\n'
        '  <meta name="twitter:card" content="summary_large_image">\n'
        f'  <meta name="twitter:title" content="{title}">\n'
        f'  <meta name="twitter:description" content="{description}">\n'
        "  <style>\n"
        "    body{margin:0;background:#0e1116;color:#e6edf3;font-family:system-ui,sans-serif;padding:2rem}\n"
        "    a{color:#79c0ff}\n"
        "    h1{text-wrap:balance}\n"
        "    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:1rem;margin-top:1.5rem}\n"
        "    figure,.doc-card{margin:0;background:#161b22;border:1px solid #30363d;border-radius:8px;padding:.75rem}\n"
        "    img,video{width:100%;max-width:100%;height:180px;object-fit:contain;background:#0b0d10;border-radius:4px;display:block}\n"
        "    .card-link{display:block;color:inherit;text-decoration:none}\n"
        "    .card-link:hover .card-caption{text-decoration:underline}\n"
        "    .card-caption,figcaption,.doc-card a{display:block;margin-top:.5rem;font-size:.85rem;word-break:break-word;overflow-wrap:anywhere}\n"
        "    .doc-card a{margin-top:0;min-height:24px}\n"
        "    .doc-type{display:inline-block;margin-left:.25rem;font-size:.75rem;color:#8b949e}\n"
        "  </style>\n"
        '  <link rel="stylesheet" href="../../Ian-Wood/accessibility.css">\n'
        "</head>\n"
        "<body>\n"
        '<a class="iw-skip" href="#iw-main-content">Skip to main content</a>\n'
        '  <nav aria-label="Portfolio navigation"><p><a href="../../index.html">← Back to Portfolio</a></p></nav>\n'
        '  <main id="iw-main-content" tabindex="-1">\n'
        f"  <h1>{heading_html}</h1>\n"
        f"{intro_line}"
        '  <div class="grid">\n'
        f"{rendered_items}\n"
        "  </div>\n"
        "  </main>\n"
        "</body>\n"
        "</html>\n"
    )


def validate_generated_html(slug: str, rendered: str, expected_count: int) -> list[str]:
    errors: list[str] = []
    if rendered.count('<div class="grid">') != 1:
        errors.append(f"{slug}: expected exactly one .grid container")
    if rendered.count("</div>") != 1 + rendered.count('<div class="doc-card">'):
        errors.append(f"{slug}: unbalanced or stray </div> tags detected")

    # Verify every <a> has non-empty accessible text and no empty-alt sole image child
    for match in re.finditer(r"<a\b[^>]*>(.*?)</a>", rendered, re.S):
        inner = match.group(1)
        visible_text = re.sub(r"<[^>]+>", "", inner).strip()
        if not visible_text:
            errors.append(f"{slug}: link has empty visible text: {match.group(0)[:80]!r}")

    # Verify every doc-card link has (PDF) inside <a>
    for match in re.finditer(r'<div class="doc-card"><a\b[^>]*>(.*?)</a></div>', rendered, re.S):
        if "(PDF)" not in match.group(1):
            errors.append(f"{slug}: PDF doc-card link missing '(PDF)' context inside <a>")

    card_count = len(re.findall(r"<figure>|<div class=\"doc-card\">", rendered))
    if card_count != expected_count:
        errors.append(f"{slug}: expected {expected_count} cards, got {card_count}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build and validate static accessible gallery HTML pages from manifest."
    )
    parser.add_argument(
        "--manifest",
        default=str(Path(__file__).resolve().parent / "gallery-accessibility-manifest.json"),
        help="Path to the gallery accessibility manifest JSON file.",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate manifest and verify generated HTML matches files on disk without writing.",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    manifest_path = Path(args.manifest).resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    errors = validate_manifest(repo_root, manifest)
    if errors:
        print(f"FAIL: Manifest validation failed with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    out_of_sync: list[str] = []
    total_items = 0
    for gallery in manifest["galleries"]:
        slug = gallery["slug"]
        rendered = render_gallery_html(gallery)
        html_errors = validate_generated_html(slug, rendered, len(gallery["items"]))
        if html_errors:
            errors.extend(html_errors)
            continue

        target_path = repo_root / "galleries" / slug / "index.html"
        total_items += len(gallery["items"])
        if args.check:
            existing = target_path.read_text(encoding="utf-8") if target_path.is_file() else ""
            if existing != rendered:
                out_of_sync.append(str(target_path.relative_to(repo_root)))
        else:
            target_path.write_text(rendered, encoding="utf-8")

    if errors:
        print(f"FAIL: Generated HTML validation failed with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    if args.check and out_of_sync:
        print("FAIL: Gallery HTML files are out of sync with manifest:", file=sys.stderr)
        for rel in out_of_sync:
            print(f"  - {rel}", file=sys.stderr)
        return 1

    action = "Validated" if args.check else "Generated"
    print(
        f"PASS: {action} {len(manifest['galleries'])} galleries "
        f"({total_items} curated items) with zero validation errors."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
