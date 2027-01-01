#!/usr/bin/env python3
"""Generate 1200x630 JPEG social preview cards under Ian-Wood/media/social/.

Requires Pillow (PIL). Run when updating source portraits or card styling:
    python3 scripts/generate_social_cards.py
"""

from __future__ import annotations

import argparse
from html.parser import HTMLParser
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

CARD_WIDTH = 1200
CARD_HEIGHT = 630
MAX_BYTES = 200 * 1024  # 200 KiB budget

SERIF_BOLD_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf",
]
SERIF_REGULAR_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerif.ttf",
]
SANS_BOLD_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
]
SANS_REGULAR_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
]


def load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in candidates:
        if Path(path).is_file():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def save_jpeg_under_budget(img: Image.Image, dest: Path, max_bytes: int = MAX_BYTES) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    rgb = img.convert("RGB")
    for quality in (88, 84, 80, 76, 72, 68):
        rgb.save(dest, format="JPEG", quality=quality, optimize=True, progressive=True)
        size = dest.stat().st_size
        if size <= max_bytes:
            return size
    raise RuntimeError(f"Could not compress {dest} under {max_bytes} bytes")


def draw_tracked_text(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int] | tuple[int, int, int, int],
    tracking: float = 0.0,
) -> None:
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        bbox = draw.textbbox((0, 0), ch, font=font)
        x += (bbox[2] - bbox[0]) + tracking


def build_portfolio_card(repo_root: Path, dest: Path) -> int:
    """Create the default 1200x630 portfolio social card from portrait-wide.webp."""
    src_path = repo_root / "Ian-Wood/media/portrait-wide.webp"
    src = Image.open(src_path).convert("RGB")

    # Source is 1672x941 (16:9). Scale to width=1200 -> height=675, then crop top-biased
    # (y=12..642) so Ian's head has generous headroom and shoulders remain cleanly framed.
    scale = CARD_WIDTH / src.width
    resized_h = round(src.height * scale)
    resized = src.resize((CARD_WIDTH, resized_h), Image.Resampling.LANCZOS)
    top = max(0, min(14, resized_h - CARD_HEIGHT))
    canvas = resized.crop((0, top, CARD_WIDTH, top + CARD_HEIGHT)).convert("RGBA")

    # Add a subtle horizontal dark gradient scrim on the left half for crisp text legibility.
    scrim = Image.new("RGBA", (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    scrim_draw = ImageDraw.Draw(scrim)
    for x in range(740):
        t = x / 740.0
        # Smooth cubic ease-out from alpha 215 on the far left to 0 at x=740
        alpha = int(215 * ((1.0 - t) ** 1.8))
        scrim_draw.line([(x, 0), (x, CARD_HEIGHT)], fill=(15, 12, 10, alpha))
    canvas = Image.alpha_composite(canvas, scrim)

    draw = ImageDraw.Draw(canvas)

    # Subtle outer frame inset
    frame_color = (237, 193, 142, 70)
    draw.rectangle([28, 28, CARD_WIDTH - 29, CARD_HEIGHT - 29], outline=frame_color, width=1)

    eyebrow_font = load_font(SANS_BOLD_CANDIDATES, 17)
    title_font = load_font(SERIF_REGULAR_CANDIDATES, 82)
    subtitle_font = load_font(SANS_REGULAR_CANDIDATES, 26)
    footer_font = load_font(SANS_REGULAR_CANDIDATES, 18)

    left_x = 76
    # Eyebrow with small warm-gold accent bar
    draw.rectangle([left_x, 152, left_x + 34, 155], fill=(237, 193, 142, 230))
    draw_tracked_text(
        draw,
        (left_x + 48, 143),
        "PROFESSIONAL PORTFOLIO",
        eyebrow_font,
        fill=(237, 193, 142, 255),
        tracking=3.0,
    )

    # Display name
    draw.text((left_x, 192), "Ian Alen", font=title_font, fill=(255, 245, 231, 255))
    draw.text((left_x, 280), "Wood", font=title_font, fill=(243, 209, 157, 255))

    # Divider line
    draw.rectangle([left_x, 392, left_x + 120, 394], fill=(204, 168, 112, 200))

    # Subtitle lines
    draw.text(
        (left_x, 418),
        "Nonprofit Leadership · Communications",
        font=subtitle_font,
        fill=(232, 222, 208, 255),
    )
    draw.text(
        (left_x, 454),
        "Editorial Design · Applied Technology",
        font=subtitle_font,
        fill=(232, 222, 208, 255),
    )

    # Subtle URL footer
    draw.text(
        (left_x, 540),
        "eyaliamlw1146.github.io/portfolio",
        font=footer_font,
        fill=(196, 178, 154, 220),
    )

    return save_jpeg_under_budget(canvas, dest)


def build_employers_card(repo_root: Path, dest: Path) -> int:
    """Create the 1200x630 employer social card cleanly framed from formal.jpg."""
    src_path = repo_root / "Ian-Wood/media/portraits/formal.jpg"
    portrait = Image.open(src_path).convert("RGB")

    # Dark editorial canvas matching Ian-Wood/employers.html (#13110f)
    canvas = Image.new("RGBA", (CARD_WIDTH, CARD_HEIGHT), (19, 17, 15, 255))

    # Subtle warm radial glow behind the right-side portrait using true alpha compositing
    glow = Image.new("RGBA", (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    cx, cy = 940.0, 315.0
    max_r = 420.0
    glow_px = glow.load()
    for y in range(CARD_HEIGHT):
        dy = y - cy
        dy2 = dy * dy
        for x in range(520, CARD_WIDTH):
            dx = x - cx
            dist = (dx * dx + dy2) ** 0.5
            if dist < max_r:
                frac = 1.0 - (dist / max_r)
                alpha = int(58 * (frac ** 2.2))
                if alpha > 0:
                    glow_px[x, y] = (148, 104, 58, alpha)
    canvas = Image.alpha_composite(canvas, glow)
    bg_draw = ImageDraw.Draw(canvas)

    # Frame border matching employers.html (#564433)
    bg_draw.rectangle([28, 28, CARD_WIDTH - 29, CARD_HEIGHT - 29], outline=(86, 68, 51, 220), width=1)

    # Right-side portrait frame: 360x510 arched/rounded frame preserving full head & shoulders
    frame_w, frame_h = 360, 510
    frame_x = CARD_WIDTH - frame_w - 76
    frame_y = (CARD_HEIGHT - frame_h) // 2

    # Scale portrait (748x1100) to cover 360x510 with zero head/chin clipping
    scale = max(frame_w / portrait.width, frame_h / portrait.height)
    pw = round(portrait.width * scale)
    ph = round(portrait.height * scale)
    portrait_resized = portrait.resize((pw, ph), Image.Resampling.LANCZOS)
    px = (pw - frame_w) // 2
    py = max(0, int((ph - frame_h) * 0.15))
    portrait_crop = portrait_resized.crop((px, py, px + frame_w, py + frame_h)).convert("RGBA")

    # Create 4x-supersampled arched top mask matching employers.html's `.hero img`
    ss = 4
    hi_w, hi_h = frame_w * ss, frame_h * ss
    arch_r = frame_w // 2
    hi_arch_r = arch_r * ss
    mask_hi = Image.new("L", (hi_w, hi_h), 0)
    mask_draw = ImageDraw.Draw(mask_hi)
    mask_draw.pieslice([0, 0, hi_w - 1, hi_w - 1], 180, 360, fill=255)
    mask_draw.rectangle([0, hi_arch_r, hi_w - 1, hi_h - 1], fill=255)
    mask = mask_hi.resize((frame_w, frame_h), Image.Resampling.LANCZOS)

    # Composite portrait onto canvas using anti-aliased arch mask
    canvas.paste(portrait_crop, (frame_x, frame_y), mask)

    # Draw 4x-supersampled 2px warm-gold outline around the arched portrait frame
    border_w = 2 * ss
    border_mask_hi = mask_hi.copy()
    inner_draw = ImageDraw.Draw(border_mask_hi)
    inner_draw.pieslice(
        [border_w, border_w, hi_w - 1 - border_w, hi_w - 1 - border_w],
        180,
        360,
        fill=0,
    )
    inner_draw.rectangle(
        [border_w, hi_arch_r, hi_w - 1 - border_w, hi_h - 1 - border_w],
        fill=0,
    )
    border_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    border_hi.paste((204, 168, 112, 160), (0, 0), border_mask_hi)
    border = border_hi.resize((frame_w, frame_h), Image.Resampling.LANCZOS)
    canvas.alpha_composite(border, (frame_x, frame_y))

    # Left-side typography
    draw = ImageDraw.Draw(canvas)
    eyebrow_font = load_font(SANS_BOLD_CANDIDATES, 17)
    title_font = load_font(SERIF_REGULAR_CANDIDATES, 92)
    subtitle_font = load_font(SANS_REGULAR_CANDIDATES, 28)
    detail_font = load_font(SANS_REGULAR_CANDIDATES, 22)
    footer_font = load_font(SANS_REGULAR_CANDIDATES, 18)

    left_x = 78
    draw.rectangle([left_x, 128, left_x + 34, 131], fill=(237, 193, 142, 240))
    draw_tracked_text(
        draw,
        (left_x + 48, 119),
        "FOR EMPLOYERS  /  TWIN CITIES, MN",
        eyebrow_font,
        fill=(237, 193, 142, 255),
        tracking=2.4,
    )

    draw.text((left_x, 174), "Ian Wood", font=title_font, fill=(255, 245, 231, 255))

    draw.rectangle([left_x, 294, left_x + 140, 296], fill=(204, 168, 112, 210))

    draw.text(
        (left_x, 326),
        "Nonprofit Operations, Outreach",
        font=subtitle_font,
        fill=(243, 209, 157, 255),
    )
    draw.text(
        (left_x, 364),
        "& Communications",
        font=subtitle_font,
        fill=(243, 209, 157, 255),
    )

    draw.text(
        (left_x, 428),
        "Programs · Volunteer Coordination · Publishing",
        font=detail_font,
        fill=(224, 214, 203, 235),
    )

    draw.text(
        (left_x, 536),
        "eyaliamlw1146.github.io/portfolio/Ian-Wood/employers.html",
        font=footer_font,
        fill=(196, 178, 154, 220),
    )

    return save_jpeg_under_budget(canvas, dest)


def build_section_card(
    repo_root: Path,
    dest: Path,
    *,
    src_rel: str,
    eyebrow: str,
    title_lines: tuple[str, ...],
    subtitle_lines: tuple[str, ...],
    detail_line: str,
    footer_url: str,
    panel_size: tuple[int, int] = (430, 470),
    crop_bias_y: float = 0.25,
) -> int:
    """Create a 1200x630 editorial section card featuring repository artwork on the right."""
    src_path = repo_root / src_rel
    artwork = Image.open(src_path).convert("RGB")

    canvas = Image.new("RGBA", (CARD_WIDTH, CARD_HEIGHT), (19, 17, 15, 255))

    # Subtle warm radial glow behind the right-side showcase panel
    glow = Image.new("RGBA", (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    cx, cy = 910.0, 315.0
    max_r = 430.0
    glow_px = glow.load()
    for y in range(CARD_HEIGHT):
        dy = y - cy
        dy2 = dy * dy
        for x in range(480, CARD_WIDTH):
            dx = x - cx
            dist = (dx * dx + dy2) ** 0.5
            if dist < max_r:
                frac = 1.0 - (dist / max_r)
                alpha = int(54 * (frac ** 2.1))
                if alpha > 0:
                    glow_px[x, y] = (148, 104, 58, alpha)
    canvas = Image.alpha_composite(canvas, glow)
    bg_draw = ImageDraw.Draw(canvas)

    # Outer editorial inset border
    bg_draw.rectangle([28, 28, CARD_WIDTH - 29, CARD_HEIGHT - 29], outline=(86, 68, 51, 220), width=1)

    # Right-side framed artwork panel
    frame_w, frame_h = panel_size
    frame_x = CARD_WIDTH - frame_w - 68
    frame_y = (CARD_HEIGHT - frame_h) // 2

    scale = max(frame_w / artwork.width, frame_h / artwork.height)
    pw = round(artwork.width * scale)
    ph = round(artwork.height * scale)
    art_resized = artwork.resize((pw, ph), Image.Resampling.LANCZOS)
    px = (pw - frame_w) // 2
    py = max(0, min(ph - frame_h, int((ph - frame_h) * crop_bias_y)))
    art_crop = art_resized.crop((px, py, px + frame_w, py + frame_h)).convert("RGBA")

    # 4x-supersampled rounded rectangle mask and 2px border for crisp anti-aliased framing
    ss = 4
    hi_w, hi_h = frame_w * ss, frame_h * ss
    radius = 14
    mask_hi = Image.new("L", (hi_w, hi_h), 0)
    ImageDraw.Draw(mask_hi).rounded_rectangle(
        [0, 0, hi_w - 1, hi_h - 1], radius=radius * ss, fill=255
    )
    mask = mask_hi.resize((frame_w, frame_h), Image.Resampling.LANCZOS)
    canvas.paste(art_crop, (frame_x, frame_y), mask)

    # Warm gold frame outline
    border_hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    ImageDraw.Draw(border_hi).rounded_rectangle(
        [0, 0, hi_w - 1, hi_h - 1],
        radius=radius * ss,
        outline=(204, 168, 112, 180),
        width=2 * ss,
    )
    border = border_hi.resize((frame_w, frame_h), Image.Resampling.LANCZOS)
    canvas.alpha_composite(border, (frame_x, frame_y))

    # Left-side editorial typography
    draw = ImageDraw.Draw(canvas)
    eyebrow_font = load_font(SANS_BOLD_CANDIDATES, 17)
    title_font = load_font(SERIF_REGULAR_CANDIDATES, 74 if len(title_lines) > 1 else 84)
    subtitle_font = load_font(SANS_REGULAR_CANDIDATES, 26)
    detail_font = load_font(SANS_REGULAR_CANDIDATES, 20)
    footer_font = load_font(SANS_REGULAR_CANDIDATES, 18)

    left_x = 74
    draw.rectangle([left_x, 116, left_x + 34, 119], fill=(237, 193, 142, 240))
    draw_tracked_text(
        draw,
        (left_x + 48, 107),
        eyebrow,
        eyebrow_font,
        fill=(237, 193, 142, 255),
        tracking=2.4,
    )

    y_cursor = 160
    for idx, line in enumerate(title_lines):
        color = (255, 245, 231, 255) if idx == 0 else (243, 209, 157, 255)
        draw.text((left_x, y_cursor), line, font=title_font, fill=color)
        y_cursor += 82

    divider_y = y_cursor + 14
    draw.rectangle([left_x, divider_y, left_x + 132, divider_y + 2], fill=(204, 168, 112, 210))

    sub_y = divider_y + 26
    for line in subtitle_lines:
        draw.text((left_x, sub_y), line, font=subtitle_font, fill=(232, 222, 208, 255))
        sub_y += 36

    draw.text((left_x, sub_y + 16), detail_line, font=detail_font, fill=(204, 186, 162, 235))

    draw.text((left_x, 540), footer_url, font=footer_font, fill=(196, 178, 154, 220))

    return save_jpeg_under_budget(canvas, dest)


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


def count_linked_broadcast_transcripts(repo_root: Path) -> int:
    broadcast_path = repo_root / "Ian-Wood" / "broadcast.html"
    if not broadcast_path.is_file():
        raise FileNotFoundError(f"Missing broadcast page: {broadcast_path}")
    parser = _BroadcastTranscriptParser()
    parser.feed(broadcast_path.read_text(encoding="utf-8"))
    count = len(parser.sources)
    if count <= 0:
        raise ValueError(f"No linked details.iw-transcript[data-src] entries found in {broadcast_path}")
    return count


def generate_all_cards(repo_root: Path) -> list[tuple[Path, int]]:
    social_dir = repo_root / "Ian-Wood/media/social"
    results: list[tuple[Path, int]] = []
    broadcast_transcript_count = count_linked_broadcast_transcripts(repo_root)

    portfolio_dest = social_dir / "portfolio-card.jpg"
    results.append((portfolio_dest, build_portfolio_card(repo_root, portfolio_dest)))

    employers_dest = social_dir / "employers-card.jpg"
    results.append((employers_dest, build_employers_card(repo_root, employers_dest)))

    section_specs = [
        (
            "galleries-card.jpg",
            dict(
                src_rel="Ian-Wood/media/archival-dei/seeing-jesus-6.jpg",
                eyebrow="VISUAL ARCHIVE  /  FIVE GALLERIES",
                title_lines=("Curated", "Galleries"),
                subtitle_lines=(
                    "Logos, print collateral & greeting cards",
                    "across five institutional archives",
                ),
                detail_line="Ian Alen Wood · Visual Design Archive",
                footer_url="eyaliamlw1146.github.io/portfolio",
                panel_size=(480, 270),
                crop_bias_y=0.5,
            ),
        ),
        (
            "writing-card.jpg",
            dict(
                src_rel="Ian-Wood/media/jun17.jpg",
                eyebrow="EDITORIAL & PUBLISHED WRITING",
                title_lines=("Essays &", "Publishing"),
                subtitle_lines=(
                    "Published essays, Discourse editions",
                    "& original editorial direction",
                ),
                detail_line="Ian Alen Wood · Editorial & Research",
                footer_url="eyaliamlw1146.github.io/portfolio",
                panel_size=(390, 490),
                crop_bias_y=0.0,
            ),
        ),
        (
            "broadcast-card.jpg",
            dict(
                src_rel="Ian-Wood/media/kob-interview.webp",
                eyebrow="BROADCAST & TRANSCRIPTS",
                title_lines=("Broadcast", "& Media"),
                subtitle_lines=(
                    "Archbishop’s Hour radio broadcasts",
                    f"& {broadcast_transcript_count} searchable episode transcripts",
                ),
                detail_line="Ian Alen Wood · Public Communications",
                footer_url="eyaliamlw1146.github.io/portfolio",
                panel_size=(460, 264),
                crop_bias_y=0.5,
            ),
        ),
        (
            "design-card.jpg",
            dict(
                src_rel="Ian-Wood/media/lumen.webp",
                eyebrow="IDENTITY & VISUAL DESIGN",
                title_lines=("Visual", "Design"),
                subtitle_lines=(
                    "Brand systems, greeting cards,",
                    "brochures & print collateral",
                ),
                detail_line="Ian Alen Wood · Design & Collection",
                footer_url="eyaliamlw1146.github.io/portfolio",
                panel_size=(320, 495),
                crop_bias_y=0.0,
            ),
        ),
        (
            "work-card.jpg",
            dict(
                src_rel="Ian-Wood/media/unm-campus.webp",
                eyebrow="EXPERIENCE, SKILLS & SYSTEMS",
                title_lines=("Selected", "Work"),
                subtitle_lines=(
                    "Nonprofit leadership, operations,",
                    "technology & documented impact",
                ),
                detail_line="Ian Alen Wood · Portfolio Hubs",
                footer_url="eyaliamlw1146.github.io/portfolio",
                panel_size=(450, 370),
                crop_bias_y=0.45,
            ),
        ),
    ]

    for filename, kwargs in section_specs:
        dest = social_dir / filename
        results.append((dest, build_section_card(repo_root, dest, **kwargs)))

    return results


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Generate 1200x630 JPEG social preview cards under Ian-Wood/media/social/."
    )
    parser.add_argument(
        "root",
        nargs="?",
        default=str(default_root),
        help="Repository root directory (defaults to parent of scripts/).",
    )
    args = parser.parse_args()
    repo_root = Path(args.root).resolve()

    results = generate_all_cards(repo_root)
    for path, size in results:
        rel = path.relative_to(repo_root).as_posix()
        with Image.open(path) as im:
            w, h = im.size
        print(f"Generated {rel}: {w}x{h}, {size / 1024:.1f} KiB ({size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
