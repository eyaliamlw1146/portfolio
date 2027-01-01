# Portfolio — Ian Wood

Operations, communications, and technical builder based in Eden Prairie, MN. Static portfolio site for [eyaliamlw1146.github.io/portfolio](https://eyaliamlw1146.github.io/portfolio/), showcasing website design, brand systems, and media across a unified multi-site ecosystem.

- **Verified Credentials:** B.S., Earth & Planetary Sciences (distributed minor) and Graduate Certificate, Peace & Justice Studies (Economic, Social, and Cultural Rights), University of New Mexico.

## Featured Ecosystem & Galleries
- **IW HomeSource** ([galleries/iw-homesource/index.html](galleries/iw-homesource/index.html)) — 15 curated assets (brand marks, QR collateral, web identity).
- **IW Home Community** ([galleries/iw-community/index.html](galleries/iw-community/index.html)) — 7 curated assets (community engagement graphics and logo variants).
- **DEI Ecosystem** ([galleries/dei-ecosystem/index.html](galleries/dei-ecosystem/index.html)) — 198 curated assets spanning the ~10 uniformly branded Dominican Ecclesial Institute sites, logos, print collateral, and media.
- **St. André** ([galleries/st-andre/index.html](galleries/st-andre/index.html)) — 6 curated assets (standalone identity).
- **Standalone Greetings** ([galleries/greeting-cards/index.html](galleries/greeting-cards/index.html)) — 39 independent holiday, birthday, and invitation assets kept separate from the web-ecosystem galleries.

## Selected Research & Media
- 44th LPSC presentation on *Exploring the crust of 4 Vesta: Examination of magmatic clasts in Howardite NWA6817* (2013).
- *Savories & Sweets* anthology (ISBN 978-164316218-8), *D+E+I DISCOURSE*, and *André Bessette Chronicle*.
- *Archbishop's Hour* (Catholic Radio, including 2017-12-11, 2018-02-06, and 2018-03-06 archive recordings) and *Good Day New Mexico* (KRQE) appearances.

## Quantified Site Value Over Time
*Pending verified baseline metrics — add audited traffic, conversion, or valuation snapshots per property before publishing final figures:*
- IW HomeSource: baseline pending
- IW Home Community: baseline pending
- Dominican Ecclesial Institute (~10 unified sites): baseline pending

## Staging & Exclusions
- Raw Canva exports, `.pptx` decks, font archives, zip bundles, credit/tax forms, and unassigned staging files stay outside Git under `C:\Users\Ian W\Staging\`.
- IW HomeSource, Inc. Fall 2021 commercial/residential outreach stationery and *Maintenance on a Budget* notes are scrubbed of legacy street addresses and phone numbers.
- Windows of Hope Services is intentionally omitted from this repository.

## Maintenance & Verification
Before publishing updates, run the repository verification suite (also enforced automatically on pushes and pull requests to `main` via [`.github/workflows/ci.yml`](.github/workflows/ci.yml)):

```bash
# Image and sitemap validation dependencies
python3 -m pip install pillow defusedxml==0.7.1
python3 scripts/check-references.py
python3 scripts/check-html-quality.py
python3 scripts/check-image-budgets.py
python3 scripts/sync_social_meta.py --check
python3 scripts/sync_structured_data.py --check
python3 scripts/build-galleries.py --check
python3 -m py_compile scripts/*.py

# JavaScript syntax check across all .js and .cjs files
find . -path './.git' -prune -o -path './node_modules' -prune -o \( -name '*.js' -o -name '*.cjs' \) -type f -print0 | xargs -0 -n1 node --check

# Recruiter Q&A routing and guardrails check
node scripts/check-qa-recruiter.cjs

# PDF accessibility structure and metadata audit (requires pypdf)
python3 scripts/check-pdf-accessibility.py

# Browser runtime, reflow, axe accessibility, and transfer budget checks (requires Chrome, puppeteer-core, and axe-core)
node scripts/check-browser.cjs
```

When updating the curated gallery manifest, regenerate the static gallery pages and verify metadata sync:

```bash
python3 scripts/build-galleries.py
python3 scripts/build-galleries.py --check
```