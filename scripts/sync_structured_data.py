#!/usr/bin/env python3
"""Sync and validate Schema.org JSON-LD structured data across all canonical sitemap pages.

Requires defusedxml for safe sitemap parsing.
    python3 scripts/sync_structured_data.py --write
    python3 scripts/sync_structured_data.py --check
"""

from __future__ import annotations

import argparse
from functools import lru_cache
import json
import os
import re
import sys
from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

SITE_BASE_URL = "https://eyaliamlw1146.github.io/portfolio/"
PORTFOLIO_HOME_URL = f"{SITE_BASE_URL}Ian-Wood/"
WORK_URL = f"{PORTFOLIO_HOME_URL}work.html"
EDITORIAL_URL = f"{PORTFOLIO_HOME_URL}editorial.html"

PERSON_ID = f"{PORTFOLIO_HOME_URL}#person"
WEBSITE_ID = f"{PORTFOLIO_HOME_URL}#website"

PERSON_NAME = "Ian Alen Wood"
PERSON_ALTERNATE_NAME = "Ian Wood"
PERSON_JOB_TITLE = "Nonprofit Operations, Communications & Technology Leader"
PERSON_HOME_LOCATION = "Minneapolis, Minnesota"
PERSON_SAME_AS = ["https://www.linkedin.com/in/iamlw/"]

VALID_SOCIAL_CARD_URLS = {
    f"{SITE_BASE_URL}Ian-Wood/media/social/portfolio-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/employers-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/galleries-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/writing-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/broadcast-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/design-card.jpg",
    f"{SITE_BASE_URL}Ian-Wood/media/social/work-card.jpg",
}

MAX_GALLERY_ASSOCIATED_MEDIA = 12
GALLERY_MANIFEST_PATH = Path(__file__).resolve().parent / "gallery-accessibility-manifest.json"

SITEMAP_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
SKIP_DIRS = {".git", "scripts", "__pycache__", "node_modules"}

EXTRA_STRUCTURED_DATA_PAGES = ("Ian-Wood/classic.html",)

PERSON_PAGES = {
    "Ian-Wood/index.html",
    "Ian-Wood/classic.html",
    "Ian-Wood/about.html",
    "Ian-Wood/contact.html",
    "Ian-Wood/employers.html",
}

ARTICLE_META: dict[str, tuple[str, str]] = {
    "Ian-Wood/writing-hear-the-cry.html": (
        "Poverty Awareness Month: Hear The Cry Of The Poor.",
        "2015",
    ),
    "Ian-Wood/writing-holy-door.html": (
        "The Holy Door is Open!",
        "2015",
    ),
    "Ian-Wood/writing-poverty-awareness.html": (
        "January is Poverty Awareness Month",
        "2016",
    ),
    "Ian-Wood/writing-remember-the-poor.html": (
        "Remember the Poor at Christmas",
        "2015",
    ),
    "Ian-Wood/writing-solidarity.html": (
        "Solidarity with the Shepherds!",
        "2015",
    ),
    "Ian-Wood/writing-to-praise.html": (
        "To Praise, To Bless, To Preach!",
        "2015",
    ),
}

WORK_HAS_PART = [
    {"@type": "Collection", "name": "Editorial & Publishing", "url": f"{PORTFOLIO_HOME_URL}editorial.html"},
    {"@type": "Collection", "name": "Identity & Visual Design", "url": f"{PORTFOLIO_HOME_URL}design.html"},
    {"@type": "Collection", "name": "Leadership & Community", "url": f"{PORTFOLIO_HOME_URL}community.html"},
    {"@type": "Collection", "name": "Research & Scholarship", "url": f"{PORTFOLIO_HOME_URL}research.html"},
    {"@type": "Collection", "name": "Technology & Systems", "url": f"{PORTFOLIO_HOME_URL}technology.html"},
]

# Mapping for the 25 previously uncovered canonical pages in sitemap.xml:
# rel_path -> (schema_type, entity_relation, breadcrumb_parent, breadcrumb_label)
# breadcrumb_parent is None for top-level pages under Home, or "work" for pages under Selected Work.
UNCOVERED_PAGE_CONFIG: dict[str, tuple[str, str, str | None, str]] = {
    # Recruiter pages
    "Ian-Wood/experience.html": ("ProfilePage", "mainEntity", None, "Experience & Skills"),
    "Ian-Wood/skills.html": ("ProfilePage", "mainEntity", None, "Skills & Competencies"),
    "Ian-Wood/endorsements.html": ("WebPage", "about", None, "Academic Endorsements"),
    "Ian-Wood/conversation.html": ("WebPage", "about", None, "Meet Ian"),
    "Ian-Wood/confirmed-evidence.html": ("WebPage", "about", None, "Publishing & Communications Evidence"),
    # Discipline hubs
    "Ian-Wood/editorial.html": ("CollectionPage", "author", "work", "Editorial & Publishing"),
    "Ian-Wood/design.html": ("CollectionPage", "author", "work", "Identity & Visual Design"),
    "Ian-Wood/community.html": ("CollectionPage", "author", "work", "Leadership & Community"),
    "Ian-Wood/research.html": ("CollectionPage", "author", "work", "Research & Scholarship"),
    "Ian-Wood/technology.html": ("CollectionPage", "author", "work", "Technology & Systems"),
    "Ian-Wood/broadcast.html": ("CollectionPage", "author", "work", "Broadcast & Media"),
    "Ian-Wood/collection.html": ("CollectionPage", "author", "work", "Film & Design Collection"),
    "Ian-Wood/constellation.html": ("CollectionPage", "author", "work", "Constellation of Work"),
    "Ian-Wood/discourse.html": ("CollectionPage", "author", "work", "D+E+I Discourse"),
    "Ian-Wood/greeting-cards.html": ("CollectionPage", "author", "work", "Greeting Cards"),
    "Ian-Wood/savories-sweets-back.html": ("CollectionPage", "author", "work", "Savories & Sweets"),
    # Galleries
    "galleries/dei-ecosystem/index.html": ("ImageGallery", "author", "work", "Dominican Ecclesial Institute Gallery"),
    "galleries/greeting-cards/index.html": ("ImageGallery", "author", "work", "Standalone Greetings Gallery"),
    "galleries/iw-community/index.html": ("ImageGallery", "author", "work", "IW HomeCommunity Gallery"),
    "galleries/iw-homesource/index.html": ("ImageGallery", "author", "work", "IW HomeSource Gallery"),
    "galleries/st-andre/index.html": ("ImageGallery", "author", "work", "St. André Bessette Gallery"),
    # Policy pages
    "Ian-Wood/privacy.html": ("WebPage", "author", None, "Privacy Notice"),
    "Ian-Wood/cookies.html": ("WebPage", "author", None, "Cookies & Site Preferences"),
    "Ian-Wood/terms.html": ("WebPage", "author", None, "Terms of Use"),
    "Ian-Wood/rights.html": ("WebPage", "author", None, "Copyright & Credits"),
}

HEAD_SPAN_RE = re.compile(r"(<head\b[^>]*>)(.*?)(</head>)", re.IGNORECASE | re.DOTALL)
JSONLD_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\btype\s*=\s*["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
META_REFRESH_URL_RE = re.compile(r"url\s*=\s*['\"]?([^'\"\s;]+)['\"]?", re.IGNORECASE)
JS_REDIRECT_RE = re.compile(r'location\.replace\(\s*["\']([^"\']+)["\']', re.IGNORECASE)
HEAD_INDENT_RE = re.compile(r"(?:^|\n)([ \t]*)<(?:meta|link|title)\b", re.IGNORECASE)


@dataclass
class PageHeadInfo:
    title: str
    description: str
    canonical: str
    og_url: str
    og_image: str
    has_main: bool
    refresh_content: str


class HeadInfoParser(HTMLParser):
    """Parse <head> metadata, canonical, og tags, refresh, and <main> presence."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._in_title = False
        self._title_chunks: list[str] = []
        self.has_main = False
        self.canonical = ""
        self.refresh_content = ""
        self.metas: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        d = {k.lower(): (v or "") for k, v in attrs}
        if t == "title":
            self._in_title = True
        elif t == "main":
            self.has_main = True
        elif t == "link" and "canonical" in d.get("rel", "").lower().split():
            self.canonical = d.get("href", "").strip()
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
            self._title_chunks.append(data)

    def to_info(self) -> PageHeadInfo:
        title = re.sub(r"\s+", " ", "".join(self._title_chunks)).strip()
        return PageHeadInfo(
            title=title,
            description=self.metas.get("description", ""),
            canonical=self.canonical,
            og_url=self.metas.get("og:url", ""),
            og_image=self.metas.get("og:image", ""),
            has_main=self.has_main,
            refresh_content=self.refresh_content,
        )


def parse_head_info(text: str) -> PageHeadInfo:
    parser = HeadInfoParser()
    parser.feed(text)
    return parser.to_info()


def discover_html_files(repo_root: Path) -> list[str]:
    files: list[str] = []
    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            if filename.lower().endswith(".html"):
                files.append((Path(dirpath) / filename).relative_to(repo_root).as_posix())
    return sorted(files)


def is_redirect_stub(text: str, info: PageHeadInfo) -> bool:
    if info.has_main:
        return False
    if info.refresh_content and META_REFRESH_URL_RE.search(info.refresh_content):
        return True
    if JS_REDIRECT_RE.search(text):
        return True
    return False


def sitemap_rel_paths(repo_root: Path, errors: list[str]) -> list[str]:
    """Return repo-relative HTML file paths for all <loc> entries in sitemap.xml."""
    sitemap_path = repo_root / "sitemap.xml"
    if not sitemap_path.is_file():
        errors.append("Missing sitemap.xml at repository root")
        return []
    try:
        tree = ET.parse(sitemap_path, forbid_dtd=True)
    except (ET.ParseError, DefusedXmlException) as exc:
        errors.append(f"sitemap.xml: XML parse error: {exc}")
        return []

    paths: list[str] = []
    for url_el in tree.getroot().findall("sm:url", SITEMAP_NS):
        loc_el = url_el.find("sm:loc", SITEMAP_NS)
        loc = (loc_el.text or "").strip() if loc_el is not None else ""
        if not loc.startswith(SITE_BASE_URL):
            errors.append(f"sitemap.xml: URL outside site base: {loc!r}")
            continue
        rel = unquote(urlsplit(loc).path)
        if rel.startswith("/portfolio/"):
            rel = rel[len("/portfolio/") :]
        else:
            rel = loc[len(SITE_BASE_URL) :]
        if not rel or rel.endswith("/"):
            rel += "index.html"
        if not (repo_root / rel).is_file():
            errors.append(f"sitemap.xml: mapped file does not exist: {rel} (from {loc})")
            continue
        paths.append(rel)
    return paths


def build_person_entity(
    *,
    description: str | None = None,
    image: str | None = None,
    alumni_of: str | None = None,
    address: dict[str, str] | None = None,
    knows_about: list[str] | None = None,
) -> dict[str, Any]:
    person: dict[str, Any] = {
        "@type": "Person",
        "@id": PERSON_ID,
        "name": PERSON_NAME,
        "alternateName": PERSON_ALTERNATE_NAME,
        "jobTitle": PERSON_JOB_TITLE,
        "url": PORTFOLIO_HOME_URL,
        "sameAs": PERSON_SAME_AS,
        "homeLocation": {"@type": "Place", "name": PERSON_HOME_LOCATION},
    }
    if description:
        person["description"] = description
    if image:
        person["image"] = image
    if alumni_of:
        person["alumniOf"] = {"@type": "CollegeOrUniversity", "name": alumni_of}
    if address:
        person["address"] = address
    if knows_about:
        person["knowsAbout"] = knows_about
    return person


def build_person_stub() -> dict[str, Any]:
    return {
        "@type": "Person",
        "@id": PERSON_ID,
        "name": PERSON_NAME,
        "url": PORTFOLIO_HOME_URL,
    }


def build_website_stub() -> dict[str, Any]:
    return {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        "url": PORTFOLIO_HOME_URL,
        "name": "Ian Alen Wood | Professional Portfolio",
    }


@lru_cache(maxsize=1)
def load_gallery_manifest_by_rel() -> dict[str, dict[str, Any]]:
    if not GALLERY_MANIFEST_PATH.is_file():
        return {}
    raw = json.loads(GALLERY_MANIFEST_PATH.read_text(encoding="utf-8"))
    by_rel: dict[str, dict[str, Any]] = {}
    for gallery in raw.get("galleries", []):
        slug = gallery.get("slug")
        if slug:
            by_rel[f"galleries/{slug}/index.html"] = gallery
    return by_rel


def build_gallery_media(rel_path: str, canonical: str) -> tuple[str | None, list[dict[str, Any]]]:
    gallery = load_gallery_manifest_by_rel().get(rel_path)
    if not gallery:
        return (None, [])
    primary_url = gallery.get("og_image") or None
    media_items: list[dict[str, Any]] = []
    for item in gallery.get("items", []):
        if item.get("type") != "image":
            continue
        src = item.get("src", "").strip()
        thumb = item.get("thumb", "").strip()
        if not src or not thumb:
            continue
        media_items.append(
            {
                "@type": "ImageObject",
                "name": item.get("title", ""),
                "description": item.get("alt", ""),
                "contentUrl": f"{canonical}{src}",
                "thumbnailUrl": f"{canonical}{thumb}",
            }
        )
        if len(media_items) >= MAX_GALLERY_ASSOCIATED_MEDIA:
            break
    if not primary_url and media_items:
        primary_url = media_items[0]["thumbnailUrl"]
    return (primary_url, media_items)


def build_website_entity(description: str) -> dict[str, Any]:
    return {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        "url": PORTFOLIO_HOME_URL,
        "name": "Ian Alen Wood | Professional Portfolio",
        "description": description,
        "inLanguage": "en",
        "author": {"@id": PERSON_ID},
        "publisher": {"@id": PERSON_ID},
    }


def build_breadcrumb_node(canonical: str, crumbs: list[tuple[str, str]]) -> dict[str, Any]:
    return {
        "@type": "BreadcrumbList",
        "@id": f"{canonical}#breadcrumb",
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": idx,
                "name": label,
                "item": url,
            }
            for idx, (label, url) in enumerate(crumbs, start=1)
        ],
    }


def build_structured_data(rel_path: str, info: PageHeadInfo) -> dict[str, Any]:
    canonical = info.canonical
    title = info.title
    description = info.description
    og_image = info.og_image
    primary_image = {"@type": "ImageObject", "url": og_image}

    if rel_path in {"Ian-Wood/index.html", "Ian-Wood/classic.html"}:
        person = build_person_entity(
            description=description,
            image=f"{PORTFOLIO_HOME_URL}media/portrait-wide.webp",
            knows_about=[
                "Nonprofit leadership",
                "Communications",
                "Editorial publishing",
                "Visual design",
                "Earth and planetary sciences",
                "Applied technology",
            ],
        )
        website = build_website_entity(description)
        profile_page = {
            "@type": "ProfilePage",
            "@id": f"{canonical}#profilepage",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            "mainEntity": {"@id": PERSON_ID},
            "primaryImageOfPage": primary_image,
        }
        return {"@context": "https://schema.org", "@graph": [person, website, profile_page]}

    if rel_path == "Ian-Wood/about.html":
        person = build_person_entity(
            description=(
                "Operations, communications, and technical builder with academic training in "
                "Earth and Planetary Sciences, Peace and Justice Studies, and graduate theological studies."
            ),
            image=f"{PORTFOLIO_HOME_URL}media/portrait-wide.webp",
            alumni_of="University of New Mexico",
            address={
                "@type": "PostalAddress",
                "addressLocality": "Eden Prairie",
                "addressRegion": "MN",
                "addressCountry": "US",
            },
            knows_about=[
                "Earth and Planetary Sciences",
                "Peace and Justice Studies",
                "Nonprofit administration",
                "Editorial publishing",
                "Visual communication",
                "Applied artificial intelligence and automation",
            ],
        )
        page_node = {
            "@type": "ProfilePage",
            "@id": f"{canonical}#profilepage",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            "primaryImageOfPage": primary_image,
            "mainEntity": {"@id": PERSON_ID},
            "breadcrumb": {"@id": f"{canonical}#breadcrumb"},
        }
        breadcrumb = build_breadcrumb_node(
            canonical,
            [(PERSON_NAME, PORTFOLIO_HOME_URL), ("About Ian", canonical)],
        )
        return {
            "@context": "https://schema.org",
            "@graph": [person, build_website_stub(), page_node, breadcrumb],
        }

    if rel_path == "Ian-Wood/employers.html":
        person = build_person_entity(
            description=(
                "Nonprofit program management, volunteer training, editorial publishing, "
                "and operations leadership based in the Twin Cities, Minnesota."
            ),
            image=f"{PORTFOLIO_HOME_URL}media/portraits/formal.jpg",
            alumni_of="University of New Mexico",
            knows_about=[
                "Volunteer program coordination",
                "Editorial direction",
                "Public programs and facilitation",
                "Business operations",
            ],
        )
        page_node = {
            "@type": "ProfilePage",
            "@id": f"{canonical}#profilepage",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            "primaryImageOfPage": primary_image,
            "mainEntity": {"@id": PERSON_ID},
            "breadcrumb": {"@id": f"{canonical}#breadcrumb"},
        }
        breadcrumb = build_breadcrumb_node(
            canonical,
            [(PERSON_NAME, PORTFOLIO_HOME_URL), ("For Employers", canonical)],
        )
        return {
            "@context": "https://schema.org",
            "@graph": [person, build_website_stub(), page_node, breadcrumb],
        }

    if rel_path == "Ian-Wood/contact.html":
        person = build_person_entity()
        page_node = {
            "@type": "ContactPage",
            "@id": f"{canonical}#contactpage",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            "primaryImageOfPage": primary_image,
            "mainEntity": {"@id": PERSON_ID},
            "breadcrumb": {"@id": f"{canonical}#breadcrumb"},
        }
        breadcrumb = build_breadcrumb_node(
            canonical,
            [(PERSON_NAME, PORTFOLIO_HOME_URL), ("Contact", canonical)],
        )
        return {
            "@context": "https://schema.org",
            "@graph": [person, build_website_stub(), page_node, breadcrumb],
        }

    if rel_path == "Ian-Wood/work.html":
        page_node = {
            "@type": "CollectionPage",
            "@id": f"{canonical}#collectionpage",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            "author": {"@id": PERSON_ID},
            "primaryImageOfPage": primary_image,
            "hasPart": WORK_HAS_PART,
            "breadcrumb": {"@id": f"{canonical}#breadcrumb"},
        }
        breadcrumb = build_breadcrumb_node(
            canonical,
            [(PERSON_NAME, PORTFOLIO_HOME_URL), ("Selected Work", canonical)],
        )
        return {
            "@context": "https://schema.org",
            "@graph": [build_person_stub(), build_website_stub(), page_node, breadcrumb],
        }

    if rel_path in ARTICLE_META:
        headline, date_published = ARTICLE_META[rel_path]
        article_node = {
            "@type": "Article",
            "@id": f"{canonical}#article",
            "url": canonical,
            "mainEntityOfPage": canonical,
            "headline": headline,
            "description": description,
            "inLanguage": "en",
            "datePublished": date_published,
            "image": og_image,
            "author": {"@id": PERSON_ID},
            "publisher": {"@id": PERSON_ID},
            "isPartOf": {"@id": WEBSITE_ID},
        }
        breadcrumb = build_breadcrumb_node(
            canonical,
            [
                (PERSON_NAME, PORTFOLIO_HOME_URL),
                ("Selected Work", WORK_URL),
                ("Editorial & Publishing", EDITORIAL_URL),
                (headline, canonical),
            ],
        )
        return {
            "@context": "https://schema.org",
            "@graph": [build_person_stub(), build_website_stub(), article_node, breadcrumb],
        }

    if rel_path in UNCOVERED_PAGE_CONFIG:
        schema_type, entity_rel, parent, label = UNCOVERED_PAGE_CONFIG[rel_path]
        fragment = schema_type.lower()
        page_primary_image = primary_image
        associated_media: list[dict[str, Any]] = []
        if schema_type == "ImageGallery":
            gallery_primary_url, associated_media = build_gallery_media(rel_path, canonical)
            if gallery_primary_url:
                page_primary_image = {"@type": "ImageObject", "url": gallery_primary_url}

        page_node: dict[str, Any] = {
            "@type": schema_type,
            "@id": f"{canonical}#{fragment}",
            "url": canonical,
            "name": title,
            "description": description,
            "inLanguage": "en",
            "isPartOf": {"@id": WEBSITE_ID},
            entity_rel: {"@id": PERSON_ID},
            "primaryImageOfPage": page_primary_image,
            "breadcrumb": {"@id": f"{canonical}#breadcrumb"},
        }
        if associated_media:
            page_node["associatedMedia"] = associated_media

        crumbs: list[tuple[str, str]] = [(PERSON_NAME, PORTFOLIO_HOME_URL)]
        if parent == "work":
            crumbs.append(("Selected Work", WORK_URL))
        crumbs.append((label, canonical))
        breadcrumb = build_breadcrumb_node(canonical, crumbs)

        person_node = (
            build_person_entity()
            if schema_type in {"ProfilePage", "ContactPage"}
            else build_person_stub()
        )
        return {
            "@context": "https://schema.org",
            "@graph": [person_node, build_website_stub(), page_node, breadcrumb],
        }

    raise ValueError(f"No structured data template configured for {rel_path}")


def serialize_jsonld(data: dict[str, Any]) -> str:
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return raw.replace("</", "<\\/")


def sync_html_jsonld(original_text: str, data: dict[str, Any]) -> str:
    """Insert or replace the JSON-LD script block inside <head>, preserving formatting."""
    head_m = HEAD_SPAN_RE.search(original_text)
    if not head_m:
        raise ValueError("Could not locate <head>...</head> block")

    head_open, head_inner, head_close = head_m.group(1), head_m.group(2), head_m.group(3)
    script_tag = f'<script type="application/ld+json">{serialize_jsonld(data)}</script>'

    existing = list(JSONLD_SCRIPT_RE.finditer(head_inner))
    if existing:
        first = existing[0]
        new_inner = head_inner[: first.start()] + script_tag + head_inner[first.end() :]
        # Remove any unexpected extra JSON-LD blocks if present
        if len(existing) > 1:
            parts = [head_inner[: first.start()], script_tag]
            cursor = first.end()
            for extra in existing[1:]:
                parts.append(head_inner[cursor : extra.start()])
                cursor = extra.end()
            parts.append(head_inner[cursor:])
            new_inner = "".join(parts)
    else:
        multiline = "\n" in head_inner
        if multiline:
            indent_m = HEAD_INDENT_RE.search(head_inner)
            indent = indent_m.group(1) if indent_m else ""
            if head_inner.endswith("\n"):
                new_inner = f"{head_inner}{indent}{script_tag}\n"
            else:
                new_inner = f"{head_inner}\n{indent}{script_tag}\n"
        else:
            new_inner = head_inner + script_tag

    return original_text[: head_m.start()] + head_open + new_inner + head_close + original_text[head_m.end() :]


def validate_page_jsonld(
    rel_path: str,
    text: str,
    info: PageHeadInfo,
    errors: list[str],
) -> None:
    """Independently validate JSON-LD syntax, canonical alignment, and required schema fields."""
    head_m = HEAD_SPAN_RE.search(text)
    if not head_m:
        errors.append(f"{rel_path}: missing <head> block")
        return

    matches = list(JSONLD_SCRIPT_RE.finditer(head_m.group(2)))
    if len(matches) != 1:
        errors.append(f"{rel_path}: expected exactly 1 JSON-LD script block, found {len(matches)}")
        return

    try:
        payload = json.loads(matches[0].group(1))
    except json.JSONDecodeError as exc:
        errors.append(f"{rel_path}: invalid JSON-LD syntax: {exc}")
        return

    if not isinstance(payload, dict) or payload.get("@context") != "https://schema.org":
        errors.append(f"{rel_path}: JSON-LD missing @context 'https://schema.org'")
        return

    nodes = payload.get("@graph") if isinstance(payload.get("@graph"), list) else [payload]

    # Locate primary page/article node
    primary_types = {"ProfilePage", "ContactPage", "CollectionPage", "ImageGallery", "WebPage", "Article"}
    primary_nodes = [n for n in nodes if isinstance(n, dict) and n.get("@type") in primary_types]
    if not primary_nodes:
        errors.append(f"{rel_path}: JSON-LD missing primary page/article node")
        return

    primary = primary_nodes[0]
    if primary.get("url") != info.canonical:
        errors.append(
            f"{rel_path}: JSON-LD url {primary.get('url')!r} != canonical {info.canonical!r}"
        )
    if info.og_url and primary.get("url") != info.og_url:
        errors.append(
            f"{rel_path}: JSON-LD url {primary.get('url')!r} != og:url {info.og_url!r}"
        )
    if not str(primary.get("@id", "")).startswith(info.canonical):
        errors.append(
            f"{rel_path}: JSON-LD @id {primary.get('@id')!r} does not start with canonical {info.canonical!r}"
        )

    # Verify every local @id reference resolves to a typed node in the same @graph
    defined_ids: dict[str, dict[str, Any]] = {}
    referenced_ids: list[tuple[str, str]] = []

    def walk_node(obj: Any, rel_key: str = "") -> None:
        if isinstance(obj, dict):
            obj_id = obj.get("@id")
            obj_type = obj.get("@type")
            if isinstance(obj_id, str) and obj_id:
                if obj_type:
                    defined_ids[obj_id] = obj
                else:
                    referenced_ids.append((rel_key or "@id", obj_id))
            for k, v in obj.items():
                if k in {"mainEntity", "author", "about", "publisher", "isPartOf", "breadcrumb"}:
                    if isinstance(v, dict) and isinstance(v.get("@id"), str) and not v.get("@type"):
                        referenced_ids.append((k, v["@id"]))
                    else:
                        walk_node(v, k)
                elif isinstance(v, (dict, list)):
                    walk_node(v, k)
        elif isinstance(obj, list):
            for item in obj:
                walk_node(item, rel_key)

    for node in nodes:
        walk_node(node)

    seen_unresolved: set[tuple[str, str]] = set()
    for rel_key, ref_id in referenced_ids:
        if ref_id not in defined_ids and (rel_key, ref_id) not in seen_unresolved:
            seen_unresolved.add((rel_key, ref_id))
            errors.append(
                f"{rel_path}: unresolved JSON-LD @id reference {ref_id!r} in {rel_key!r} (no matching typed node in @graph)"
            )

    # Validate full Person entity on every ProfilePage and ContactPage
    if primary.get("@type") in {"ProfilePage", "ContactPage"} or rel_path in PERSON_PAGES:
        person_node: dict[str, Any] | None = defined_ids.get(PERSON_ID)
        if person_node is None or person_node.get("@type") != "Person":
            errors.append(f"{rel_path}: missing resolvable Person entity ({PERSON_ID!r}) in JSON-LD @graph")
        else:
            if person_node.get("@id") != PERSON_ID:
                errors.append(f"{rel_path}: Person @id {person_node.get('@id')!r} != {PERSON_ID!r}")
            if not person_node.get("name"):
                errors.append(f"{rel_path}: Person missing name")
            if not person_node.get("jobTitle"):
                errors.append(f"{rel_path}: Person missing jobTitle")
            home_loc = person_node.get("homeLocation")
            if not isinstance(home_loc, dict) or home_loc.get("name") != PERSON_HOME_LOCATION:
                errors.append(
                    f"{rel_path}: Person homeLocation.name != {PERSON_HOME_LOCATION!r}, got {home_loc!r}"
                )

    # Validate ImageGallery media and gallery-specific thumbnail
    if primary.get("@type") == "ImageGallery":
        assoc = primary.get("associatedMedia")
        if not isinstance(assoc, list) or not assoc:
            errors.append(f"{rel_path}: ImageGallery missing non-empty associatedMedia items")
        else:
            for idx, media in enumerate(assoc, start=1):
                if (
                    not isinstance(media, dict)
                    or media.get("@type") != "ImageObject"
                    or not media.get("contentUrl")
                    or not media.get("thumbnailUrl")
                ):
                    errors.append(
                        f"{rel_path}: ImageGallery associatedMedia[{idx}] must be an ImageObject with contentUrl and thumbnailUrl"
                    )
                    break
        prim_img = primary.get("primaryImageOfPage")
        prim_url = prim_img.get("url", "") if isinstance(prim_img, dict) else ""
        if not prim_url or not prim_url.startswith(info.canonical):
            errors.append(
                f"{rel_path}: ImageGallery primaryImageOfPage must reference a gallery-specific image under {info.canonical!r}, got {prim_url!r}"
            )

    # Validate Article entity on writing pages
    if rel_path in ARTICLE_META:
        if primary.get("@type") != "Article":
            errors.append(f"{rel_path}: expected Article node, got {primary.get('@type')!r}")
        else:
            if primary.get("image") not in VALID_SOCIAL_CARD_URLS:
                errors.append(
                    f"{rel_path}: Article image {primary.get('image')!r} is not a validated 1200x630 social card URL"
                )
            pub = primary.get("publisher")
            if not isinstance(pub, dict) or pub.get("@id") != PERSON_ID:
                errors.append(f"{rel_path}: Article publisher must reference {PERSON_ID!r}")
            headline = str(primary.get("headline", ""))
            if not headline:
                errors.append(f"{rel_path}: Article missing headline")
            if "To Bless,To Preach" in headline:
                errors.append(f"{rel_path}: Article headline still contains missing-space typo: {headline!r}")

    # Validate BreadcrumbList on all non-home pages
    if rel_path not in {"Ian-Wood/index.html", "Ian-Wood/classic.html"}:
        breadcrumbs = [n for n in nodes if isinstance(n, dict) and n.get("@type") == "BreadcrumbList"]
        if not breadcrumbs or not breadcrumbs[0].get("itemListElement"):
            errors.append(f"{rel_path}: missing BreadcrumbList node with itemListElement")


def run_sync(repo_root: Path, *, write: bool) -> int:
    errors: list[str] = []
    sitemap_pages = sitemap_rel_paths(repo_root, errors)
    target_pages: list[str] = list(dict.fromkeys(sitemap_pages + list(EXTRA_STRUCTURED_DATA_PAGES)))

    # Ensure no redirect stub has JSON-LD
    all_html = discover_html_files(repo_root)
    redirect_count = 0
    for rel in all_html:
        text = (repo_root / rel).read_text(encoding="utf-8")
        info = parse_head_info(text)
        if is_redirect_stub(text, info):
            redirect_count += 1
            if JSONLD_SCRIPT_RE.search(text):
                errors.append(f"{rel}: redirect stub must not contain JSON-LD")

    changed_files: list[str] = []
    for rel in target_pages:
        path = repo_root / rel
        if not path.is_file():
            errors.append(f"{rel}: target page not found")
            continue
        original_text = path.read_text(encoding="utf-8")
        info = parse_head_info(original_text)
        if not info.canonical.startswith(SITE_BASE_URL):
            errors.append(f"{rel}: missing valid canonical URL")
            continue
        if info.og_image not in VALID_SOCIAL_CARD_URLS:
            errors.append(f"{rel}: og:image {info.og_image!r} is not a validated 1200x630 social card URL")
            continue

        try:
            expected_data = build_structured_data(rel, info)
            expected_text = sync_html_jsonld(original_text, expected_data)
        except ValueError as exc:
            errors.append(f"{rel}: {exc}")
            continue

        if write:
            if expected_text != original_text:
                path.write_text(expected_text, encoding="utf-8")
                changed_files.append(rel)
            validate_page_jsonld(rel, expected_text, info, errors)
        else:
            if expected_text != original_text:
                changed_files.append(rel)
            validate_page_jsonld(rel, original_text, info, errors)

    if write:
        if errors:
            print(f"FAIL: {len(errors)} structured data error(s) after syncing:", file=sys.stderr)
            for err in errors:
                print(f"  - {err}", file=sys.stderr)
            return 1
        print(
            f"SYNCED: Updated {len(changed_files)} of {len(target_pages)} structured-data HTML pages "
            f"({len(sitemap_pages)} sitemap pages + {len(EXTRA_STRUCTURED_DATA_PAGES)} classic alias; "
            f"{redirect_count} redirect stubs verified clean)."
        )
        return 0

    if changed_files:
        errors.append(
            f"{len(changed_files)} HTML file(s) out of sync with structured data template "
            f"(run `python3 scripts/sync_structured_data.py --write`): "
            + ", ".join(changed_files[:10])
            + ("..." if len(changed_files) > 10 else "")
        )

    if errors:
        print(f"FAIL: {len(errors)} structured data violation(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"PASS: Verified JSON-LD structured data on {len(target_pages)} pages "
        f"({len(sitemap_pages)}/36 sitemap.xml pages + classic.html; "
        f"{redirect_count} redirect stubs verified clean)."
    )
    return 0


def main() -> int:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Sync and validate Schema.org JSON-LD structured data across canonical pages."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--write",
        action="store_true",
        help="Update all canonical sitemap HTML files and classic.html in-place with synced JSON-LD.",
    )
    mode.add_argument(
        "--check",
        action="store_true",
        help="Verify all canonical sitemap HTML files and classic.html without modifying files (default).",
    )
    parser.add_argument(
        "root",
        nargs="?",
        default=str(default_root),
        help="Repository root directory (defaults to parent of scripts/).",
    )
    args = parser.parse_args()
    return run_sync(Path(args.root).resolve(), write=args.write)


if __name__ == "__main__":
    raise SystemExit(main())
