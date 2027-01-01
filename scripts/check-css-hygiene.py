#!/usr/bin/env python3
"""Static CSS hygiene audit for the portfolio repository.

Verifies:
1. No verbatim duplicated inline <style> blocks across hand-authored HTML pages
   (and no inline copies of review-extra.css or duplicated header.iw-return blocks).
2. No pruned dead selectors or undefined CSS custom properties (e.g. var(--h))
   reappear in the audited stylesheets.
3. No newly orphaned class/ID selectors in the audited stylesheets that are absent
   from all linked HTML pages and JavaScript sources.
"""
from __future__ import annotations

import re
import sys
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "node_modules", "scripts", "__pycache__"}

AUDITED_STYLESHEETS = (
    "Ian-Wood/launch.css",
    "Ian-Wood/folio.css",
    "Ian-Wood/casework.css",
    "Ian-Wood/light.css",
    "Ian-Wood/ask.css",
    "Ian-Wood/content.css",
    "Ian-Wood/skills.css",
    "Ian-Wood/living.css",
    "Ian-Wood/review-extra.css",
    "Ian-Wood/writing.css",
)

# Pruned dead selectors that must not return to these stylesheets.
FORBIDDEN_SELECTORS: dict[str, tuple[str, ...]] = {
    "Ian-Wood/launch.css": (".metrics-choice", ".stat", ".intro-player", ".voice-active"),
    "Ian-Wood/folio.css": (".hero-covers", ".edition-gallery", ".edition-grid", ".logo"),
    "Ian-Wood/casework.css": (".church-examples", ".wave-visual"),
    "Ian-Wood/light.css": (".emitter", ".lede", ".replay"),
    "Ian-Wood/ask.css": ("#hearIan", ".emitter", "#voiceHint"),
    "Ian-Wood/content.css": (".content-nav",),
    "Ian-Wood/skills.css": (".skip",),
    "Ian-Wood/living.css": (".skip",),
}

# Selectors intentionally kept for runtime/dynamic state or shared stylesheet reuse.
DYNAMIC_SELECTOR_ALLOWLIST = {
    ".playing",
    ".still",
    ".lit",
    ".hot",
    ".upper",
    ".traveller",
    ".near",
    ".on",
    ".visible",
    ".active",
    ".assembling",
    ".arrival-shard",
    ".shard-portrait",
    ".zoomed",
    ".editorial",
    ".group",
    ".group-body",
    ".skill",
    ".evidence",
    ".status",
    ".count",
    ".full",
    ".speaking",
    ".nav",
    ".media-extra",
    ".entry-marker",
    ".jump-ian",
    ".launch-button",
    ".secondary",
    ".greeting-card-feature",
    ".site-footer",
    ".site-legal-links",
    ".copyright-notice",
    ".radio-panel",
    ".case-panel",
    ".workflow",
    ".work-text",
    ".smallcap",
    ".brand",
    ".sources",
    ".voice-controls",
    ".ask-row",
    "#portrait-transfer",
    "#previous",
    "#asked",
    "#origin",
    "#heard",
    "#notice",
    "#topics",
    "#prompts",
    "#reset",
    "#history",
    "#writingMode",
    "#modelStatus",
}

STYLE_TAG_RE = re.compile(r"<style([^>]*)>(.*?)</style>", re.S | re.I)
LINK_CSS_RE = re.compile(r"""<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']|<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["']""", re.I)
CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
SELECTOR_TOKEN_RE = re.compile(r"([.#][A-Za-z_][A-Za-z0-9_-]*)")
HEADING_SELECTOR_RE = re.compile(r"(?<![.#A-Za-z0-9_-])h[1-6](?![A-Za-z0-9_-])", re.I)
HYPHENS_AUTO_RE = re.compile(r"(?:^|[;\s])(?:-webkit-)?hyphens\s*:\s*auto\b", re.I)


class HtmlAttrCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.classes: set[str] = set()
        self.ids: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for k, v in attrs:
            if k == "class" and v:
                self.classes.update(v.split())
            elif k == "id" and v:
                self.ids.add(v.strip())


def iter_html_files(root: Path) -> list[Path]:
    files: list[Path] = []
    for p in sorted(root.rglob("*.html")):
        if any(part in SKIP_DIRS for part in p.relative_to(root).parts):
            continue
        files.append(p)
    return files


def extract_css_selector_tokens(css_text: str) -> set[str]:
    """Extract top-level class/ID tokens from selector blocks (ignoring declaration bodies)."""
    cleaned = CSS_COMMENT_RE.sub("", css_text)
    tokens: set[str] = set()
    buf: list[str] = []
    depth = 0
    in_at_rule_header = False
    i = 0
    n = len(cleaned)
    while i < n:
        ch = cleaned[i]
        if ch == "@" and depth == 0:
            in_at_rule_header = True
            buf.clear()
        elif ch == "{":
            header = "".join(buf).strip()
            buf.clear()
            if in_at_rule_header or header.startswith("@"):
                # Recurse into @media / @supports blocks without collecting @-rule tokens
                in_at_rule_header = False
                if header.startswith("@keyframes") or header.startswith("@page"):
                    # Skip block contents completely
                    depth += 1
                else:
                    # Stay at selector level for nested rules
                    pass
            else:
                if depth == 0:
                    for tok in SELECTOR_TOKEN_RE.findall(header):
                        tokens.add(tok)
                depth += 1
        elif ch == "}":
            buf.clear()
            if depth > 0:
                depth -= 1
        elif ch == ";" and depth == 0:
            buf.clear()
            in_at_rule_header = False
        else:
            if depth == 0:
                buf.append(ch)
        i += 1
    return tokens


def extract_css_rules(css_text: str) -> list[tuple[str, str]]:
    """Extract (selector, declaration_body) pairs from CSS, recursing into @media/@supports."""
    cleaned = CSS_COMMENT_RE.sub("", css_text)
    rules: list[tuple[str, str]] = []
    i = 0
    n = len(cleaned)
    while i < n:
        while i < n and cleaned[i].isspace():
            i += 1
        if i >= n:
            break
        start = i
        while i < n and cleaned[i] not in "{;}":
            i += 1
        if i >= n:
            break
        if cleaned[i] in ";}":
            i += 1
            continue
        header = cleaned[start:i].strip()
        # Find matching closing brace
        depth = 1
        body_start = i + 1
        i += 1
        while i < n and depth > 0:
            if cleaned[i] == "{":
                depth += 1
            elif cleaned[i] == "}":
                depth -= 1
            i += 1
        body = cleaned[body_start : i - 1]
        if header.startswith("@"):
            if header.startswith(("@media", "@supports", "@layer", "@container")):
                rules.extend(extract_css_rules(body))
        else:
            rules.append((header, body))
    return rules


def find_heading_hyphens_auto(css_text: str) -> list[str]:
    """Return selectors that declare hyphens: auto on any heading element (h1-h6)."""
    bad: list[str] = []
    for selector, body in extract_css_rules(css_text):
        if HYPHENS_AUTO_RE.search(body) and HEADING_SELECTOR_RE.search(selector):
            bad.append(selector)
    return bad


def main() -> int:
    failures: list[str] = []
    html_files = iter_html_files(ROOT)

    # Collect HTML classes, IDs, CSS links, and inline <style> blocks
    page_classes: dict[str, set[str]] = {}
    page_ids: dict[str, set[str]] = {}
    css_to_pages: dict[str, list[str]] = defaultdict(list)
    inline_blocks: dict[str, list[str]] = defaultdict(list)

    for hf in html_files:
        rel = str(hf.relative_to(ROOT))
        text = hf.read_text(encoding="utf-8")

        collector = HtmlAttrCollector()
        collector.feed(text)
        page_classes[rel] = collector.classes
        page_ids[rel] = collector.ids

        for m in LINK_CSS_RE.finditer(text):
            href = (m.group(1) or m.group(2) or "").split("?")[0]
            if not href or href.startswith("http"):
                continue
            if href.startswith("/portfolio/"):
                target = (ROOT / href[len("/portfolio/"):]).resolve()
            else:
                target = (hf.parent / href).resolve()
            if target.exists():
                try:
                    css_to_pages[str(target.relative_to(ROOT))].append(rel)
                except ValueError:
                    pass

        # Skip generated gallery pages for inline style duplication check
        if rel.startswith("galleries/"):
            continue

        for m in STYLE_TAG_RE.finditer(text):
            attrs, body = m.group(1), m.group(2).strip()
            if 'data-source="review-extra.css"' in attrs:
                failures.append(f"{rel}: inline review-extra.css block found (link review-extra.css instead)")
            if "header.iw-return{" in body and "launch.css" in text:
                failures.append(f"{rel}: duplicated inline header.iw-return rules on a page that already loads launch.css")
            if body:
                inline_blocks[body].append(rel)

    # 1. Flag verbatim duplicated inline <style> blocks across 3+ hand-authored pages
    for body, pages in inline_blocks.items():
        if len(pages) >= 3:
            preview = body[:80].replace("\n", " ")
            failures.append(
                f"Verbatim duplicated inline <style> ({len(body)} B) across {len(pages)} pages "
                f"({', '.join(pages[:4])}{'...' if len(pages) > 4 else ''}): {preview!r}"
            )

    # Collect all JS text under Ian-Wood/ for dynamic selector checks
    js_corpus = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore")
        for p in sorted((ROOT / "Ian-Wood").rglob("*.js"))
    )

    # 2. Check audited stylesheets for forbidden dead selectors, undefined var(--h), and orphaned selectors
    for css_rel in AUDITED_STYLESHEETS:
        css_path = ROOT / css_rel
        if not css_path.exists():
            failures.append(f"Missing expected stylesheet: {css_rel}")
            continue
        css_text = css_path.read_text(encoding="utf-8")
        tokens = extract_css_selector_tokens(css_text)

        if "var(--h)" in css_text:
            failures.append(f"{css_rel}: references undefined custom property var(--h)")

        for bad_sel in find_heading_hyphens_auto(css_text):
            failures.append(f"{css_rel}: heading selector {bad_sel!r} declares hyphens: auto (use hyphens: none)")

        for forbidden in FORBIDDEN_SELECTORS.get(css_rel, ()):
            if forbidden in tokens:
                failures.append(f"{css_rel}: pruned dead selector {forbidden!r} reappeared")

        linked_pages = sorted(set(css_to_pages.get(css_rel, [])))
        if not linked_pages:
            failures.append(f"{css_rel}: stylesheet is not linked by any HTML page")
            continue

        all_classes = set().union(*(page_classes[p] for p in linked_pages))
        all_ids = set().union(*(page_ids[p] for p in linked_pages))

        for tok in sorted(tokens):
            if tok in DYNAMIC_SELECTOR_ALLOWLIST:
                continue
            name = tok[1:]
            if tok.startswith("."):
                used = name in all_classes or bool(re.search(rf"['\"`\s.]{re.escape(name)}(?:['\"`\s.,;)]|$)", js_corpus))
            else:
                used = name in all_ids or bool(re.search(rf"['\"`#]{re.escape(name)}['\"`]", js_corpus))
            if not used:
                failures.append(f"{css_rel}: orphaned selector {tok!r} not found in linked HTML or JS")

    # 3. Ensure shared accessibility.css does not declare hyphens: auto on heading selectors
    a11y_css = ROOT / "Ian-Wood/accessibility.css"
    if a11y_css.exists():
        for bad_sel in find_heading_hyphens_auto(a11y_css.read_text(encoding="utf-8")):
            failures.append(
                f"Ian-Wood/accessibility.css: heading selector {bad_sel!r} declares hyphens: auto (use hyphens: none)"
            )

    if failures:
        for f in failures:
            print(f"FAIL: {f}", file=sys.stderr)
        return 1

    print(
        f"PASS: CSS hygiene verified across {len(AUDITED_STYLESHEETS)} stylesheets and "
        f"{len(html_files)} HTML pages (0 dead/orphaned selectors, 0 verbatim inline duplicates)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
