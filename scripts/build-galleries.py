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

from PIL import Image

SCRIPT_DIR = str(Path(__file__).resolve().parent)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import sync_social_meta
import sync_structured_data

ALLOWED_BACKDROPS = {"light", "dark"}
TRANSPARENT_RATIO_THRESHOLD = 0.05
DARK_INK_LUMINANCE_THRESHOLD = 120.0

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
                if "backdrop" in item and item["backdrop"] is not None:
                    if item["backdrop"] not in ALLOWED_BACKDROPS:
                        errors.append(
                            f"{slug}/{src}: backdrop must be 'light' or 'dark' (got {item['backdrop']!r})"
                        )
                validate_text_field(slug, src, "alt", alt, errors)
                if normalize_text(alt) == normalize_text(title):
                    errors.append(
                        f"{slug}/{src}: image alt duplicates visible title ({title!r})"
                    )
            elif item_type == "video":
                validate_text_field(slug, src, "alt", alt, errors)
                transcript = item.get("transcript")
                if not isinstance(transcript, dict):
                    errors.append(f"{slug}/{src}: video item must include a 'transcript' object")
                else:
                    validate_text_field(slug, src, "transcript.visual", transcript.get("visual", ""), errors)
                    for opt_field in ("audio", "onScreenText"):
                        if opt_field in transcript and transcript[opt_field] is not None:
                            validate_text_field(
                                slug, src, f"transcript.{opt_field}", transcript[opt_field], errors
                            )

    return errors


def classify_image_backdrop(thumb_path: Path) -> str:
    """Return 'light' for transparent dark-ink thumbnails, else 'dark'."""
    with Image.open(thumb_path) as im:
        rgba = im.convert("RGBA")
        data = rgba.tobytes()
    total = len(data) // 4
    if total == 0:
        return "dark"
    transparent = 0
    opaque = 0
    lum_sum = 0.0
    for idx in range(0, len(data), 4):
        alpha = data[idx + 3]
        if alpha < 240:
            transparent += 1
        if alpha >= 128:
            opaque += 1
            lum_sum += 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]
    if (transparent / total) < TRANSPARENT_RATIO_THRESHOLD or opaque == 0:
        return "dark"
    return "light" if (lum_sum / opaque) < DARK_INK_LUMINANCE_THRESHOLD else "dark"


def render_item(item: dict, gallery_dir: Path) -> str:
    item_type = item["type"]
    src = html.escape(item["src"], quote=True)
    title = html.escape(item["title"])

    if item_type == "image":
        thumb = html.escape(item["thumb"], quote=True)
        alt = html.escape(item["alt"], quote=True)
        backdrop = item.get("backdrop") or classify_image_backdrop(gallery_dir / item["thumb"])
        img_class = ' class="tile-light"' if backdrop == "light" else ""
        return (
            f'    <figure><a class="card-link" href="{src}" target="_blank" rel="noopener" data-backdrop="{backdrop}">'
            f'<img{img_class} loading="lazy" src="{thumb}" alt="{alt}" decoding="async">'
            f'<span class="card-caption">{title}</span></a></figure>'
        )
    if item_type == "video":
        aria_label = html.escape(item["alt"], quote=True)
        transcript = item.get("transcript") or {}
        parts: list[str] = []
        audio_note = (transcript.get("audio") or "").strip()
        visual_desc = (transcript.get("visual") or "").strip()
        on_screen = (transcript.get("onScreenText") or "").strip()
        if audio_note:
            parts.append(f'<p class="iw-transcript-note"><strong>Audio:</strong> {html.escape(audio_note)}</p>')
        if visual_desc:
            parts.append(f'<p><strong>Visual description:</strong> {html.escape(visual_desc)}</p>')
        if on_screen:
            parts.append(f'<p><strong>On-screen text:</strong> {html.escape(on_screen)}</p>')
        transcript_label = html.escape(f"Transcript for {item['title']}", quote=True)
        transcript_html = (
            '<details class="iw-transcript">'
            '<summary>'
            '<span class="iw-transcript-label-closed">Show visual description &amp; transcript</span>'
            '<span class="iw-transcript-label-open">Hide visual description &amp; transcript</span>'
            '<svg class="iw-transcript-chevron" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">'
            '<path d="M9 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
            '</summary>'
            f'<div class="iw-transcript-body" tabindex="0" role="region" aria-label="{transcript_label}">{"".join(parts)}</div>'
            '</details>'
        )
        return (
            f'    <figure><video controls preload="none" src="{src}" '
            f'aria-label="{aria_label}"></video>'
            f'<figcaption>{title}</figcaption>{transcript_html}</figure>'
        )
    # PDF document card with readable title and format indicator inside <a> (WCAG SC 2.4.4)
    return (
        f'    <div class="doc-card"><a href="{src}" target="_blank" rel="noopener">'
        f'{title} <span class="doc-type">(PDF)</span></a></div>'
    )


SITE_NAME = sync_social_meta.SITE_NAME
THEME_COLOR = sync_social_meta.THEME_COLOR

GALLERY_LIGHTBOX_SCRIPT = (
    "<script>\n"
    "(() => {\n"
    "  const dialog = document.getElementById('iw-lightbox');\n"
    "  if (!dialog || typeof dialog.showModal !== 'function') return;\n"
    "  const links = Array.from(document.querySelectorAll('.grid a.card-link'));\n"
    "  if (!links.length) return;\n"
    "  const stage = document.getElementById('iw-lb-stage');\n"
    "  const titleEl = document.getElementById('iw-lb-title');\n"
    "  const counterEl = document.getElementById('iw-lb-counter');\n"
    "  const rawLink = document.getElementById('iw-lb-raw');\n"
    "  const prevBtn = document.getElementById('iw-lb-prev');\n"
    "  const nextBtn = document.getElementById('iw-lb-next');\n"
    "  const closeBtn = document.getElementById('iw-lb-close');\n"
    "  let currentIndex = 0;\n"
    "  let opener = null;\n"
    "  function render(index) {\n"
    "    currentIndex = (index + links.length) % links.length;\n"
    "    const link = links[currentIndex];\n"
    "    const thumb = link.querySelector('img');\n"
    "    const caption = link.querySelector('.card-caption');\n"
    "    const title = caption ? caption.textContent.trim() : '';\n"
    "    const alt = thumb ? (thumb.getAttribute('alt') || title) : title;\n"
    "    const backdrop = link.dataset.backdrop === 'light' ? 'light' : 'dark';\n"
    "    const href = link.getAttribute('href') || '';\n"
    "    titleEl.textContent = title;\n"
    "    counterEl.textContent = (currentIndex + 1) + ' of ' + links.length;\n"
    "    rawLink.setAttribute('href', href);\n"
    "    stage.dataset.backdrop = backdrop;\n"
    "    const img = document.createElement('img');\n"
    "    img.src = href;\n"
    "    img.alt = alt;\n"
    "    img.decoding = 'async';\n"
    "    if (backdrop === 'light') img.className = 'tile-light';\n"
    "    stage.replaceChildren(img);\n"
    "    dialog.scrollTop = 0;\n"
    "  }\n"
    "  links.forEach((link, idx) => {\n"
    "    link.addEventListener('click', (event) => {\n"
    "      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;\n"
    "      event.preventDefault();\n"
    "      opener = link;\n"
    "      render(idx);\n"
    "      if (!dialog.open) dialog.showModal();\n"
    "      closeBtn.focus({ preventScroll: true });\n"
    "    });\n"
    "  });\n"
    "  prevBtn.addEventListener('click', () => render(currentIndex - 1));\n"
    "  nextBtn.addEventListener('click', () => render(currentIndex + 1));\n"
    "  closeBtn.addEventListener('click', () => dialog.close());\n"
    "  dialog.addEventListener('click', (event) => {\n"
    "    if (event.target === dialog) dialog.close();\n"
    "  });\n"
    "  dialog.addEventListener('keydown', (event) => {\n"
    "    if (event.key === 'ArrowLeft') { event.preventDefault(); render(currentIndex - 1); }\n"
    "    else if (event.key === 'ArrowRight') { event.preventDefault(); render(currentIndex + 1); }\n"
    "    else if (event.key === 'Home') { event.preventDefault(); render(0); }\n"
    "    else if (event.key === 'End') { event.preventDefault(); render(links.length - 1); }\n"
    "  });\n"
    "  dialog.addEventListener('close', () => {\n"
    "    stage.replaceChildren();\n"
    "    if (opener && typeof opener.focus === 'function') opener.focus({ preventScroll: true });\n"
    "  });\n"
    "})();\n"
    "</script>\n"
)

GALLERY_LABELS = {
    "dei-ecosystem": "Dominican Ecclesial Institute",
    "iw-homesource": "IW HomeSource",
    "iw-community": "IW HomeCommunity",
    "st-andre": "St. André Bessette",
    "greeting-cards": "Standalone Greetings",
}

GALLERY_NEXT = {
    "dei-ecosystem": "iw-homesource",
    "iw-homesource": "iw-community",
    "iw-community": "st-andre",
    "st-andre": "greeting-cards",
    "greeting-cards": "dei-ecosystem",
}


def render_gallery_html(gallery: dict, repo_root: Path) -> str:
    slug = gallery["slug"]
    rel_path = f"galleries/{slug}/index.html"
    gallery_dir = repo_root / "galleries" / slug
    title = html.escape(gallery["title"])
    description = html.escape(gallery["description"], quote=True)
    canonical = html.escape(gallery["canonical"], quote=True)
    card_url, card_alt = sync_social_meta.select_card_for(rel_path)
    social_card_url = html.escape(card_url, quote=True)
    social_card_alt = html.escape(card_alt, quote=True)
    manifest_href = html.escape(sync_social_meta.relative_manifest_href(rel_path), quote=True)
    site_name = html.escape(SITE_NAME, quote=True)
    heading_html = gallery["heading_html"]
    items = gallery["items"]
    count = len(items)

    next_slug = GALLERY_NEXT.get(slug, "dei-ecosystem")
    next_label = html.escape(GALLERY_LABELS.get(next_slug, next_slug))

    intro_text = gallery.get("intro_text")
    if intro_text:
        intro_line = f'  <p class="gallery-intro">{html.escape(intro_text)} ({count} items)</p>\n'
    else:
        intro_line = ""

    rendered_items = "\n".join(render_item(item, gallery_dir) for item in items)

    rendered = (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "<head>\n"
        '  <meta charset="utf-8">\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"  <title>{title}</title>\n"
        f'  <meta name="description" content="{description}">\n'
        f'  <link rel="canonical" href="{canonical}">\n'
        '  <meta property="og:type" content="website">\n'
        f'  <meta property="og:site_name" content="{site_name}">\n'
        f'  <meta property="og:title" content="{title}">\n'
        f'  <meta property="og:description" content="{description}">\n'
        f'  <meta property="og:url" content="{canonical}">\n'
        f'  <meta property="og:image" content="{social_card_url}">\n'
        '  <meta property="og:image:width" content="1200">\n'
        '  <meta property="og:image:height" content="630">\n'
        f'  <meta property="og:image:alt" content="{social_card_alt}">\n'
        '  <meta name="twitter:card" content="summary_large_image">\n'
        f'  <meta name="twitter:title" content="{title}">\n'
        f'  <meta name="twitter:description" content="{description}">\n'
        f'  <meta name="twitter:image" content="{social_card_url}">\n'
        f'  <meta name="twitter:image:alt" content="{social_card_alt}">\n'
        f'  <meta name="theme-color" content="{THEME_COLOR}">\n'
        f'  <link rel="manifest" href="{manifest_href}">\n'
        '  <link rel="icon" href="../../favicon.svg" type="image/svg+xml">\n'
        '  <link rel="icon" href="../../favicon.ico" sizes="any">\n'
        '  <link rel="apple-touch-icon" sizes="180x180" href="../../apple-touch-icon.png">\n'
        "  <style>\n"
        "    :root{color-scheme:dark;--bg:#100d0b;--surface:#171512;--surface-alt:#24201a;--text:#f5ebdf;--muted:#c9b29a;--gold:#e3b681;--line:#504538;--parchment:#f7f4eb}\n"
        "    *{box-sizing:border-box}\n"
        "    body{margin:0;background:var(--bg);color:var(--text);font:1rem/1.55 system-ui,-apple-system,sans-serif}\n"
        "    body:has(dialog[open]){overflow:hidden}\n"
        "    a{color:var(--gold)}\n"
        "    header.iw-return{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:10px clamp(12px,3vw,36px);padding:12px 5%;background:#100d0b;border-bottom:1px solid var(--line);color:#f6dfbc;font:11px/1.4 Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase}\n"
        "    header.iw-return a{color:inherit;text-decoration:none;display:inline-flex;align-items:center;min-height:44px}\n"
        "    header.iw-return a:first-child{margin-right:auto;font:italic 26px/1 Georgia,serif;letter-spacing:-.08em;text-transform:none}\n"
        "    header.iw-return a:hover{color:var(--gold);text-decoration:underline}\n"
        "    main,.gallery-footer{max-width:1440px;margin:0 auto;padding:clamp(1.5rem,4vw,2.5rem) clamp(1.25rem,4vw,2.5rem)}\n"
        "    .gallery-footer{padding-top:0}\n"
        "    h1{margin:0 0 .5rem;font:400 clamp(1.9rem,3.5vw,2.75rem)/1.12 Georgia,Cambria,'Times New Roman',serif;letter-spacing:-.025em;color:var(--text);text-wrap:balance;overflow-wrap:anywhere;hyphens:auto}\n"
        "    .gallery-intro{margin:0;color:var(--muted);font-size:.95rem;max-width:72ch}\n"
        "    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:1.25rem;margin-top:1.75rem}\n"
        "    figure,.doc-card{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:.75rem;transition:border-color .18s ease,background-color .18s ease}\n"
        "    figure:hover,.doc-card:hover{border-color:var(--gold);background:var(--surface-alt)}\n"
        "    .grid img,.grid video{width:100%;max-width:100%;height:180px;object-fit:contain;background:#100d0b;border-radius:4px;display:block}\n"
        "    img.tile-light{background:var(--parchment);padding:.65rem}\n"
        "    .card-link{display:block;color:inherit;text-decoration:none}\n"
        "    .card-link:hover .card-caption{color:var(--gold);text-decoration:underline}\n"
        "    .card-caption,figcaption,.doc-card a{display:block;margin-top:.65rem;font-size:.85rem;line-height:1.4;color:var(--text);word-break:break-word;overflow-wrap:anywhere}\n"
        "    .doc-card a{margin-top:0;min-height:24px;color:var(--gold);text-decoration:none}\n"
        "    .doc-card a:hover{color:var(--text);text-decoration:underline}\n"
        "    .doc-type{display:inline-block;margin-left:.25rem;font-size:.75rem;color:var(--muted)}\n"
        "    dialog.iw-lightbox{padding:0;width:min(1120px,96vw);max-width:none;max-height:94dvh;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--text);overflow-y:auto}\n"
        "    dialog.iw-lightbox::backdrop{background:rgba(8,6,5,.88)}\n"
        "    .iw-lb-panel{display:flex;flex-direction:column;gap:.85rem;padding:clamp(.85rem,2vw,1.25rem)}\n"
        "    .iw-lb-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.5rem 1rem;border-bottom:1px solid var(--line);padding-bottom:.65rem}\n"
        "    .iw-lb-title{margin:0;font:400 clamp(1.05rem,2vw,1.35rem)/1.25 Georgia,Cambria,'Times New Roman',serif;color:var(--text);flex:1 1 220px}\n"
        "    .iw-lb-controls{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem}\n"
        "    .iw-lb-counter{font-size:.85rem;color:var(--muted);padding:0 .35rem;font-variant-numeric:tabular-nums}\n"
        "    .iw-lb-btn{appearance:none;border:1px solid var(--iw-control-border,#8e775d);background:var(--surface-alt);color:var(--text);border-radius:6px;padding:.45rem .85rem;min-height:44px;min-width:44px;font:600 .875rem/1.2 system-ui,-apple-system,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:border-color .15s ease,color .15s ease,background-color .15s ease}\n"
        "    .iw-lb-btn:hover{border-color:var(--gold);color:var(--gold)}\n"
        "    .iw-lb-stage{display:grid;place-items:center;min-height:220px;padding:clamp(.5rem,1.5vw,1rem);background:#100d0b;border:1px solid var(--line);border-radius:8px}\n"
        "    .iw-lb-stage[data-backdrop='light']{background:var(--parchment)}\n"
        "    .iw-lb-stage img{display:block;max-width:100%;max-height:70dvh;width:auto;height:auto;object-fit:contain;border-radius:4px}\n"
        "    .iw-lb-stage img.tile-light{background:var(--parchment);padding:clamp(.5rem,1.5vw,1rem)}\n"
        "    .iw-lb-foot{display:flex;align-items:center;justify-content:flex-end;gap:.75rem;flex-wrap:wrap}\n"
        "    .iw-lb-raw{display:inline-flex;align-items:center;min-height:44px;color:var(--gold);font-size:.9rem;text-decoration:none}\n"
        "    .iw-lb-raw:hover{color:var(--text);text-decoration:underline}\n"
        "    @media(max-width:420px){header.iw-return{padding:8px 3%;gap:4px 10px;font-size:10px;letter-spacing:.04em}header.iw-return a:first-child{font-size:21px}}\n"
        "    @media(forced-colors:active){dialog.iw-lightbox,.iw-lb-btn{border-color:ButtonBorder}.iw-lb-btn:hover{background-color:Highlight;color:HighlightText;border-color:Highlight;forced-color-adjust:none}}\n"
        "    @media(prefers-reduced-motion:reduce){figure,.doc-card,.iw-lb-btn{transition:none}}\n"
        "  </style>\n"
        '  <link rel="stylesheet" href="../../Ian-Wood/accessibility.css">\n'
        "</head>\n"
        "<body>\n"
        '<a class="iw-skip" href="#iw-main-content">Skip to main content</a>\n'
        '  <header class="iw-return">\n'
        '    <nav aria-label="Portfolio navigation">\n'
        '      <a href="../../Ian-Wood/#portrait" aria-label="IW — Return to portrait"><i>IW</i></a>\n'
        '      <a href="../../Ian-Wood/#sphere">Collections</a>\n'
        '      <a href="../../Ian-Wood/conversation.html">Meet Ian</a>\n'
        '      <a href="../../Ian-Wood/contact.html">Contact</a>\n'
        "    </nav>\n"
        "  </header>\n"
        '  <main id="iw-main-content" tabindex="-1">\n'
        f"  <h1>{heading_html}</h1>\n"
        f"{intro_line}"
        '  <div class="grid">\n'
        f"{rendered_items}\n"
        "  </div>\n"
        "  </main>\n"
        '  <footer class="gallery-footer">\n'
        '    <nav class="iw-browse-loop" aria-label="Continue exploring">\n'
        '      <div class="iw-loop-group">\n'
        '        <span class="iw-loop-label">Next / Related</span>\n'
        f'        <a class="iw-loop-primary" href="../{next_slug}/">Next gallery: {next_label} &rarr;</a>\n'
        "      </div>\n"
        '      <div class="iw-loop-group">\n'
        '        <a href="../../Ian-Wood/work.html">&larr; Back to Work</a>\n'
        '        <a href="../../Ian-Wood/contact.html">Contact</a>\n'
        '        <a href="../../Ian-Wood/cookies.html#iw-preferences">Site statistics choices</a>\n'
        "      </div>\n"
        "    </nav>\n"
        "  </footer>\n"
        '  <dialog class="iw-lightbox" id="iw-lightbox" aria-labelledby="iw-lb-title">\n'
        '    <div class="iw-lb-panel">\n'
        '      <div class="iw-lb-bar">\n'
        '        <h2 class="iw-lb-title" id="iw-lb-title">Artwork preview</h2>\n'
        '        <div class="iw-lb-controls">\n'
        '          <output class="iw-lb-counter" id="iw-lb-counter" aria-live="polite"></output>\n'
        '          <button type="button" class="iw-lb-btn" id="iw-lb-prev" aria-label="Previous artwork">&larr; Previous</button>\n'
        '          <button type="button" class="iw-lb-btn" id="iw-lb-next" aria-label="Next artwork">Next &rarr;</button>\n'
        '          <button type="button" class="iw-lb-btn" id="iw-lb-close" aria-label="Close lightbox">Close &times;</button>\n'
        "        </div>\n"
        "      </div>\n"
        '      <div class="iw-lb-stage" id="iw-lb-stage" data-backdrop="dark"></div>\n'
        '      <div class="iw-lb-foot">\n'
        '        <a class="iw-lb-raw" id="iw-lb-raw" href="#iw-main-content" target="_blank" rel="noopener">Open full-size file &#8599;</a>\n'
        "      </div>\n"
        "    </div>\n"
        "  </dialog>\n"
        f"{GALLERY_LIGHTBOX_SCRIPT}"
        '  <script defer src="../../Ian-Wood/metrics.js?v=4"></script>\n'
        "</body>\n"
        "</html>\n"
    )
    head_info = sync_structured_data.parse_head_info(rendered)
    jsonld = sync_structured_data.build_structured_data(rel_path, head_info)
    return sync_structured_data.sync_html_jsonld(rendered, jsonld)


def validate_generated_html(slug: str, rendered: str, expected_count: int) -> list[str]:
    errors: list[str] = []
    if rendered.count('<div class="grid">') != 1:
        errors.append(f"{slug}: expected exactly one .grid container")
    if rendered.count('<dialog class="iw-lightbox" id="iw-lightbox"') != 1:
        errors.append(f"{slug}: expected exactly one native <dialog class='iw-lightbox' id='iw-lightbox'> container")
    if rendered.count("</div>") != (
        1
        + rendered.count('<div class="doc-card">')
        + rendered.count('<div class="iw-transcript-body"')
        + rendered.count('<div class="iw-loop-group">')
        + rendered.count('<div class="iw-lb-panel">')
        + rendered.count('<div class="iw-lb-bar">')
        + rendered.count('<div class="iw-lb-controls">')
        + rendered.count('<div class="iw-lb-stage"')
        + rendered.count('<div class="iw-lb-foot">')
    ):
        errors.append(f"{slug}: unbalanced or stray </div> tags detected")

    card_link_count = rendered.count('<a class="card-link"')
    backdrop_attr_count = len(re.findall(r'<a class="card-link"[^>]*data-backdrop="(?:light|dark)"', rendered))
    if card_link_count != backdrop_attr_count:
        errors.append(
            f"{slug}: expected every .card-link ({card_link_count}) to declare data-backdrop (found {backdrop_attr_count})"
        )

    video_count = rendered.count("<video ")
    transcript_count = rendered.count('<details class="iw-transcript">')
    if transcript_count < video_count:
        errors.append(
            f"{slug}: expected at least {video_count} video transcript block(s), got {transcript_count}"
        )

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

    if '<script defer src="../../Ian-Wood/metrics.js?v=4"></script>' not in rendered:
        errors.append(f"{slug}: missing '../../Ian-Wood/metrics.js?v=4' script tag")
    if 'href="../../Ian-Wood/cookies.html#iw-preferences"' not in rendered:
        errors.append(f"{slug}: missing '../../Ian-Wood/cookies.html#iw-preferences' footer link")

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
        rendered = render_gallery_html(gallery, repo_root)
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
