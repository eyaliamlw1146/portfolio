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
SECTIONING_CONTENT_TAGS = {"article", "aside", "nav", "section"}
FOOTER_ANCESTOR_TAGS = {"main"} | SECTIONING_CONTENT_TAGS
GENERIC_CONTAINERS = {"div", "span"}
INVALID_LABELLED_ROLES = {"", "generic", "none", "presentation"}
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img",
    "input", "link", "meta", "param", "source", "track", "wbr",
}
TRANSCRIPT_PREFIX = "Ian-Wood/transcripts/"
TRANSCRIPT_REQUIRED_LANDMARKS = ("header", "nav", "main", "footer")
TRANSCRIPT_LOOP_PATTERNS = (
    ("repeated hyphenated single letters", re.compile(r"\b(?:[A-Za-z]-){5,}[A-Za-z]\b")),
    ("repeated dot-separated TLD tokens", re.compile(r"(?:\.[A-Za-z]{2,6}){4,}")),
    ("repeated hyphenated digit groups", re.compile(r"(-\d{2,4})\1{3,}")),
)
TRANSCRIPT_BLOCKED_PHRASES = (
    "Dominican Ecclesio",
    "Dominican Eclizio",
    "Dominican Eclizial",
    "Dominican Acresio",
    "Dominican ecclesia Institute",
    "Looman",
    "Luminoids",
    "deibq.org",
    "diaabq.org",
    "deiadq.org",
    "Sompa Fe",
    "Salpafe",
    "teed.com",
    "Sun buffet",
    "Front-Bate",
    "arts diocese",
    "arts dias",
    "Arts Bishop",
    "Archbishops Out",
    "Gallop Grant",
    "Gallif-Grants",
    "Socoa",
    "Sofroderum",
    "San Matei",
    "Santave",
    "Santa Tae",
    "San Balfe",
    "San Palfe",
    "Saint-Thauffe",
    "Saint-Bauffe",
    "Saint-Pauphpeh",
    "Salfa of Fe",
    "Satsantape",
    "Shabh Santate",
    "Sampafe",
    "Port-Dollis",
    "Port-Dobbis",
    "Port Gomis",
    "Sun Tarrosa",
    "allogene tap",
    "Lumen, Jensium",
    "St.clives",
    "Bila Folk Lortico",
    "the EI discourse",
    "Vult of experience",
    "X-quiz it",
    "Vicar Vicar",
    "Francis Cimedia",
    "Francis Comedia",
    "Francis Conmedia",
    "Francis Commedia",
)
TRANSCRIPT_VERBATIM_CLAIM = "Complete verbatim transcript"
TRANSCRIPT_DOUBLED_WORD = re.compile(
    r"(?<![A-Za-z'])\b([A-Za-z]+)\s+\1\b(?![A-Za-z'])", re.I
)
TRANSCRIPT_DOUBLED_WORD_ALLOWLIST = {
    "that", "had", "is", "very", "really", "many", "etc", "etcetera",
}
PARITY_DATA_FILES = (
    "Ian-Wood/knowledge.js",
    "Ian-Wood/sphere-items-v2.js",
    "Ian-Wood/design-collections.json",
)
PARITY_PATTERNS = (
    ("non-standard 'DEI Bookclub' naming (use 'DEI Book Club')", re.compile(r"\bDEI\s+Bookclub\b", re.I)),
    ("British 'programme' spelling (use 'program')", re.compile(r"\bprogrammes?\b", re.I)),
    ("unaccented 'Andre Bessette Chronicle' (use 'André Bessette Chronicle')", re.compile(r"\bAndre\s+Bessette\s+Chronicle\b", re.I)),
)
DESIGN_LABEL_DISALLOWED = (
    ("raw 'Copy of' export prefix", re.compile(r"\bCopy\s+of\b", re.I)),
    ("raw '[Original size]' export tag", re.compile(r"\[Original\s+size\]", re.I)),
    ("internal 'Lexar variant' drive tag", re.compile(r"\bLexar\s+variant\b", re.I)),
    ("raw DPI export token", re.compile(r"(?:\b\d*DPI(?:_\d+)?\b|DPI_)", re.I)),
    ("misspelled 'Stationary' (use 'Stationery')", re.compile(r"\bStationary\b", re.I)),
    ("misspelled 'Anniverssary' (use 'Anniversary')", re.compile(r"\bAnniverssary\b", re.I)),
    ("raw 'TandC' abbreviation (use 'Terms and Conditions')", re.compile(r"\bTandC\b")),
    ("unspaced 'wordcloud' (use 'Word Cloud')", re.compile(r"\bwordcloud\b")),
    ("trailing copy counter like '(1)' or '(002)'", re.compile(r"\(\d+\)\s*$")),
    ("concatenated year/word token", re.compile(r"\b\d{4}[A-Z][a-z]")),
    ("concatenated filename artifact", re.compile(r"\b(?:IWHomeSourceLogo|Brochurefinalpage\d+)\b", re.I)),
)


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
        self.scripts = []
        self.has_refresh = False
        self.audios = []
        self.audio_ids = set()
        self.audio_controls = []
        self.labels = []
        self.id_text = {}
        self.id_stack = []
        self.broadcast_entries = []
        self._bc_entry = None
        self._bc_article_depth = 0
        self._bc_in_h2 = False
        self._bc_in_seek_label = False
        self._bc_in_seek_sr = False
        self._bc_seek_sr_depth = 0
        self.header_roles = []
        self.footers_in_main = []
        self.unroled_labelled_generics = []
        self.ancestor_stack = []
        self.landmarks = set()
        self.line_text = {}
        self.external = set()
        self.in_style = False
        self.in_script = False
        self.style_chunks = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in TRANSCRIPT_REQUIRED_LANDMARKS:
            self.landmarks.add(tag)
        if tag == "style":
            self.in_style = True
            self.style_chunks = []
        if tag == "meta" and (a.get("http-equiv") or "").strip().lower() == "refresh":
            self.has_refresh = True
        if tag == "script":
            self.in_script = True
            if a.get("src"):
                self.scripts.append((self.getpos()[0], a["src"].strip(), "defer" in a))
        for url in css_urls(a.get("style") or ""):
            self.active.append((self.getpos()[0], "inline CSS", url))
        if a.get("id"):
            self.ids[a["id"]] += 1
            if tag not in VOID_TAGS:
                self.id_text.setdefault(a["id"], [])
                self.id_stack.append((tag, a["id"]))
        if tag == "label" and (a.get("for") or "").strip():
            self.labels.append((self.getpos()[0], a["for"].strip()))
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
        if tag == "footer":
            for ancestor in reversed(self.ancestor_stack):
                if ancestor in SECTIONING_CONTENT_TAGS:
                    break
                if ancestor == "main":
                    self.footers_in_main.append(self.getpos()[0])
                    break
        if tag in FOOTER_ANCESTOR_TAGS:
            self.ancestor_stack.append(tag)
        if tag in GENERIC_CONTAINERS and ("aria-label" in a or "aria-labelledby" in a):
            raw_role = (a.get("role") or "").strip()
            roles = [r for r in raw_role.lower().split() if r]
            if not roles or all(r in INVALID_LABELLED_ROLES for r in roles):
                self.unroled_labelled_generics.append((self.getpos()[0], tag, raw_role))
        if tag == "audio":
            self.audios.append((
                self.getpos()[0],
                (a.get("preload") or "").strip().lower(),
                a.get("id") or a.get("src") or "<audio>",
            ))
            audio_id = (a.get("id") or "").strip()
            if audio_id:
                self.audio_ids.add(audio_id)
            if "controls" in a:
                self.audio_controls.append((
                    self.getpos()[0],
                    audio_id or a.get("src") or "<audio>",
                    (a.get("aria-label") or "").strip(),
                    (a.get("aria-labelledby") or "").strip(),
                    (a.get("title") or "").strip(),
                ))
        classes = set((a.get("class") or "").split())
        if self._bc_entry is None:
            if tag == "article" and "broadcast-entry" in classes:
                self._bc_entry = {
                    "line": self.getpos()[0],
                    "key": (a.get("data-key") or "").strip(),
                    "h2": [],
                    "audio_label": None,
                    "seek_sr": None,
                    "seek_label": None,
                    "play_label": None,
                }
                self._bc_article_depth = 1
        else:
            if tag == "article":
                self._bc_article_depth += 1
            if tag == "h2" and not self._bc_entry["h2"]:
                self._bc_in_h2 = True
            if tag == "audio" and self._bc_entry["audio_label"] is None:
                self._bc_entry["audio_label"] = (a.get("aria-label") or "").strip()
            if tag == "label" and "seek-label" in classes:
                self._bc_in_seek_label = True
            if self._bc_in_seek_label and "sr-only" in classes and tag not in VOID_TAGS:
                self._bc_in_seek_sr = True
                self._bc_seek_sr_depth = 1
                self._bc_entry["seek_sr"] = []
            elif self._bc_in_seek_sr and tag not in VOID_TAGS:
                self._bc_seek_sr_depth += 1
            if tag == "input" and "seek" in classes:
                self._bc_entry["seek_label"] = (a.get("aria-label") or "").strip()
            if tag == "button" and "play" in classes:
                self._bc_entry["play_label"] = (a.get("aria-label") or "").strip()
        if tag in {"img", "source"} and a.get("srcset"):
            # Data-URI candidates contain commas and are not external HTTP loads.
            if not a["srcset"].lstrip().startswith("data:"):
                for candidate in a["srcset"].split(","):
                    if candidate.strip():
                        self.active.append((self.getpos()[0], tag, candidate.strip().split()[0]))

    def handle_data(self, data):
        if self.in_style:
            self.style_chunks.append(data)
        elif not self.in_script and data:
            line = self.getpos()[0]
            self.line_text.setdefault(line, []).append(data)
            for _, elem_id in self.id_stack:
                self.id_text[elem_id].append(data)
            if self._bc_in_h2:
                self._bc_entry["h2"].append(data)
            if self._bc_in_seek_sr:
                self._bc_entry["seek_sr"].append(data)

    def handle_endtag(self, tag):
        if tag == "style" and self.in_style:
            for url in css_urls("".join(self.style_chunks)):
                self.active.append((self.getpos()[0], "embedded CSS", url))
            self.in_style = False
        if tag == "script" and self.in_script:
            self.in_script = False
        if tag in FOOTER_ANCESTOR_TAGS and tag in self.ancestor_stack:
            idx = len(self.ancestor_stack) - 1 - self.ancestor_stack[::-1].index(tag)
            del self.ancestor_stack[idx:]
        for idx in range(len(self.id_stack) - 1, -1, -1):
            if self.id_stack[idx][0] == tag:
                del self.id_stack[idx]
                break
        if self._bc_entry is not None:
            if tag == "h2":
                self._bc_in_h2 = False
            if self._bc_in_seek_sr:
                self._bc_seek_sr_depth -= 1
                if self._bc_seek_sr_depth <= 0:
                    self._bc_in_seek_sr = False
            if tag == "label":
                self._bc_in_seek_label = False
            if tag == "article":
                self._bc_article_depth -= 1
                if self._bc_article_depth <= 0:
                    self.broadcast_entries.append(self._bc_entry)
                    self._bc_entry = None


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
        for line, for_id in page.labels:
            if for_id in page.audio_ids:
                errors.append(
                    f"{src}:{line}: <label for={for_id!r}> targets non-labelable <audio>; use aria-labelledby or aria-label instead"
                )
        for line, ident, aria_label, aria_labelledby, title_attr in page.audio_controls:
            has_valid_name = bool(aria_label or title_attr)
            if not has_valid_name and aria_labelledby:
                ref_ids = aria_labelledby.split()
                if ref_ids and all(rid in page.ids for rid in ref_ids):
                    ref_text = " ".join(
                        " ".join("".join(page.id_text.get(rid, [])).split())
                        for rid in ref_ids
                    ).strip()
                    has_valid_name = bool(ref_text)
            if not has_valid_name:
                errors.append(
                    f"{src}:{line}: <audio controls> {ident!r} lacks a valid accessible name (aria-label, aria-labelledby, or title)"
                )
        for entry in page.broadcast_entries:
            entry_line = entry["line"]
            key = entry["key"] or "<unknown>"
            title = " ".join("".join(entry["h2"]).split())
            if not title:
                errors.append(f"{src}:{entry_line}: .broadcast-entry {key!r} is missing an <h2> title")
                continue
            expected_seek = f"Seek within {title}"
            expected_play = f"Play {title}"
            if entry["audio_label"] != title:
                errors.append(
                    f"{src}:{entry_line}: .broadcast-entry {key!r} <audio aria-label> {entry['audio_label']!r} != {title!r}"
                )
            seek_sr = " ".join("".join(entry["seek_sr"] or []).split())
            if seek_sr != expected_seek:
                errors.append(
                    f"{src}:{entry_line}: .broadcast-entry {key!r} .seek-label .sr-only {seek_sr!r} != {expected_seek!r}"
                )
            if entry["seek_label"] != expected_seek:
                errors.append(
                    f"{src}:{entry_line}: .broadcast-entry {key!r} .seek aria-label {entry['seek_label']!r} != {expected_seek!r}"
                )
            if entry["play_label"] != expected_play:
                errors.append(
                    f"{src}:{entry_line}: .broadcast-entry {key!r} .play aria-label {entry['play_label']!r} != {expected_play!r}"
                )
        for line, role in page.header_roles:
            errors.append(
                f"{src}:{line}: <header> has disallowed landmark role={role!r}; nest a landmark element inside <header> instead"
            )
        for line in page.footers_in_main:
            errors.append(
                f"{src}:{line}: <footer> is nested inside <main> without a closer sectioning-content ancestor; move <footer> outside <main> to preserve its contentinfo landmark role"
            )
        for line, tag, role in page.unroled_labelled_generics:
            role_desc = f"role={role!r}" if role else "no role"
            errors.append(
                f"{src}:{line}: <{tag}> sets aria-label/aria-labelledby with {role_desc}; add a valid non-generic ARIA role (such as role='region')"
            )
        if src.startswith(TRANSCRIPT_PREFIX) and src.endswith(".html"):
            missing_landmarks = [
                tag for tag in TRANSCRIPT_REQUIRED_LANDMARKS if tag not in page.landmarks
            ]
            if missing_landmarks:
                missing_str = ", ".join(f"<{tag}>" for tag in missing_landmarks)
                errors.append(f"{src}: missing required transcript landmark(s): {missing_str}")
            for line, chunks in sorted(page.line_text.items()):
                text = "".join(chunks)
                for label, pattern in TRANSCRIPT_LOOP_PATTERNS:
                    match = pattern.search(text)
                    if match:
                        sample = match.group(0)[:60]
                        errors.append(
                            f"{src}:{line}: transcript ASR repetition loop ({label}): {sample!r}"
                        )
                lower = text.lower()
                if TRANSCRIPT_VERBATIM_CLAIM.lower() in lower:
                    errors.append(
                        f"{src}:{line}: misleading verbatim transcript claim {TRANSCRIPT_VERBATIM_CLAIM!r}; use an edited-transcript disclosure"
                    )
                for phrase in TRANSCRIPT_BLOCKED_PHRASES:
                    if phrase.lower() in lower:
                        errors.append(
                            f"{src}:{line}: blocked transcript ASR misspelling {phrase!r}"
                        )
                for match in TRANSCRIPT_DOUBLED_WORD.finditer(text):
                    if match.group(1).lower() not in TRANSCRIPT_DOUBLED_WORD_ALLOWLIST:
                        errors.append(
                            f"{src}:{line}: unintended transcript doubled word {match.group(0)!r}"
                        )
    # Cross-page copy parity checks (constellation static count, resume template link, spelling/diacritics).
    constellation_path = root / "Ian-Wood/constellation.html"
    if constellation_path.is_file():
        constellation_html = constellation_path.read_text(encoding="utf-8-sig")
        status_match = re.search(
            r'<p[^>]*\bid="status"[^>]*>(\d+)\s+selected works\b', constellation_html
        )
        projects_match = re.search(
            r'<div[^>]*\bclass="projects"[^>]*>(.*?)</div>', constellation_html, re.S
        )
        if status_match and projects_match:
            static_count = int(status_match.group(1))
            article_count = len(re.findall(r"<article\b", projects_match.group(1)))
            if static_count != article_count:
                errors.append(
                    f"Ian-Wood/constellation.html: static #status count ({static_count} selected works) "
                    f"does not match rendered .projects <article> count ({article_count})"
                )
    resume_tpl_path = root / "scripts/resume-template.html"
    if resume_tpl_path.is_file():
        resume_tpl = resume_tpl_path.read_text(encoding="utf-8-sig")
        if re.search(
            r'<a\s+[^>]*href="[^"]*employers\.html"[^>]*>\s*Selected work\s*</a>',
            resume_tpl,
            re.I,
        ):
            errors.append(
                "scripts/resume-template.html: 'Selected work' footer link points to employers.html instead of work.html"
            )
    for src, page in pages.items():
        if not src.startswith("Ian-Wood/"):
            continue
        raw_html = (root / src).read_text(encoding="utf-8-sig")
        for line_no, raw_line in enumerate(raw_html.splitlines(), 1):
            for desc, pat in PARITY_PATTERNS:
                if pat.search(raw_line):
                    errors.append(f"{src}:{line_no}: copy parity violation: {desc}")
    for rel_data in PARITY_DATA_FILES:
        data_path = root / rel_data
        if not data_path.is_file():
            continue
        for line_no, raw_line in enumerate(data_path.read_text(encoding="utf-8-sig").splitlines(), 1):
            for desc, pat in PARITY_PATTERNS:
                if pat.search(raw_line):
                    errors.append(f"{rel_data}:{line_no}: copy parity violation: {desc}")
    design_catalog_path = root / "Ian-Wood/design-collections.json"
    if design_catalog_path.is_file():
        collections = json.loads(design_catalog_path.read_text(encoding="utf-8-sig"))
        for col in collections:
            slug = col.get("slug") or col.get("name") or "<unknown>"
            seen_labels = {}
            for item in col.get("items", []):
                item_id = item.get("id") or "<unknown>"
                label = item.get("label")
                if not isinstance(label, str) or not label.strip():
                    errors.append(
                        f"Ian-Wood/design-collections.json ({slug}/{item_id}): missing or empty design label"
                    )
                    continue
                norm = label.strip().lower()
                if norm in seen_labels:
                    errors.append(
                        f"Ian-Wood/design-collections.json ({slug}/{item_id}): duplicate design label {label!r} "
                        f"(already used by {seen_labels[norm]})"
                    )
                else:
                    seen_labels[norm] = item_id
                for desc, pat in DESIGN_LABEL_DISALLOWED:
                    if pat.search(label):
                        errors.append(
                            f"Ian-Wood/design-collections.json ({slug}/{item_id}): unpolished design label {label!r} ({desc})"
                        )
    css_count = 0
    # Analytics script parity and statistics preferences link check across all tracked pages.
    metrics_versions = {}
    tracked_pages = 0
    for src, page in pages.items():
        if src.startswith("Ian-Wood/") and "/" not in src.removeprefix("Ian-Wood/") and not page.has_refresh:
            expected_prefix = "metrics.js?v="
        elif src.startswith(TRANSCRIPT_PREFIX) and src.endswith(".html"):
            expected_prefix = "../metrics.js?v="
        elif re.fullmatch(r"galleries/[^/]+/index\.html", src):
            expected_prefix = "../../Ian-Wood/metrics.js?v="
        else:
            continue
        tracked_pages += 1
        matched_metrics = []
        for line, script_src, has_defer in page.scripts:
            if "metrics.js" in script_src:
                matched_metrics.append((line, script_src, has_defer))
        if len(matched_metrics) != 1:
            errors.append(
                f"{src}: expected exactly 1 metrics.js <script> tag, found {len(matched_metrics)}"
            )
        else:
            line, script_src, has_defer = matched_metrics[0]
            if not has_defer:
                errors.append(f"{src}:{line}: metrics.js <script> must include defer attribute")
            if not script_src.startswith(expected_prefix):
                errors.append(
                    f"{src}:{line}: expected metrics.js src starting with {expected_prefix!r}, got {script_src!r}"
                )
            else:
                ver = script_src.removeprefix(expected_prefix)
                if not re.fullmatch(r"[A-Za-z0-9._-]+", ver):
                    errors.append(f"{src}:{line}: invalid metrics.js version query {script_src!r}")
                else:
                    metrics_versions[src] = ver
        has_prefs_link = False
        for _, href in page.anchors:
            target, full = relative_html(src, href)
            if target == "Ian-Wood/cookies.html" and unquote(full.fragment) == "iw-preferences":
                has_prefs_link = True
                break
        if not has_prefs_link:
            errors.append(f"{src}: missing link to cookies.html#iw-preferences")
    unique_versions = sorted(set(metrics_versions.values()))
    if len(unique_versions) > 1:
        counts = Counter(metrics_versions.values())
        summary = ", ".join(f"v={v} ({n})" for v, n in sorted(counts.items()))
        errors.append(f"metrics.js version skew across tracked pages: {summary}")
    print(f"Checked {tracked_pages} tracked pages for metrics.js parity ({', '.join('v=' + v for v in unique_versions) or 'none'}).")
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
    for path, name in duplicate_ids:
        errors.append(f"{path}: duplicate id {name!r}")
    for error in errors:
        print("FAIL:", error)
    if errors:
        print(f"FAIL: {len(errors)} HTML quality defect(s).")
        return 1
    print("PASS: Static HTML fragment targets and active-resource HTTPS checks.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path(__file__).resolve().parents[1])
    raise SystemExit(audit(parser.parse_args().root.resolve()))
