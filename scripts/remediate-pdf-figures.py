#!/usr/bin/env python3
"""Deterministically remediate PDF /Figure structure elements from scripts/pdf-figure-manifest.json.

Applies WCAG 2.2 SC 1.1.1 techniques:
  - PDF1: Writes human-authored /Alt text onto every informative /Figure node in /StructTreeRoot.
  - PDF4: Converts every decorative /Figure node and empty Canva /Figure placeholder (lacking /K)
          into /Artifact in page/XObject content streams and removes it from /StructTreeRoot while
          preserving parent /P pointers, /Pg references, and /ParentTree MCID indices.

Usage:
    python3 scripts/remediate-pdf-figures.py
    python3 scripts/remediate-pdf-figures.py --pdf media/exploring-the-crust-of-4-vesta.pdf
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import pikepdf

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MANIFEST = REPO_ROOT / "scripts" / "pdf-figure-manifest.json"


def _same_obj(a: Any, b: Any) -> bool:
    if isinstance(a, pikepdf.Object) and isinstance(b, pikepdf.Object):
        if a.is_indirect and b.is_indirect:
            return a.objgen == b.objgen
    return a is b


def _collect_figures(
    struct_root: pikepdf.Dictionary,
) -> list[tuple[pikepdf.Dictionary, pikepdf.Dictionary, pikepdf.Object | None]]:
    """Return (figure_dict, parent_dict, inherited_pg) in deterministic pre-order."""
    role_map = struct_root.get("/RoleMap")
    results: list[tuple[pikepdf.Dictionary, pikepdf.Dictionary, pikepdf.Object | None]] = []
    visited: set[Any] = set()

    def walk(
        obj: Any,
        parent: pikepdf.Dictionary,
        inherited_pg: pikepdf.Object | None,
    ) -> None:
        if isinstance(obj, pikepdf.Array):
            for item in list(obj):
                walk(item, parent, inherited_pg)
        elif isinstance(obj, pikepdf.Dictionary):
            oid = obj.objgen if obj.is_indirect else id(obj)
            if oid in visited:
                return
            visited.add(oid)
            pg = obj.get("/Pg", inherited_pg)
            role = str(obj.get("/S", ""))
            if role and isinstance(role_map, pikepdf.Dictionary) and role in role_map:
                role = str(role_map[role])
            if role == "/Figure":
                results.append((obj, parent, pg))
            if "/K" in obj:
                walk(obj["/K"], obj, pg)

    if "/K" in struct_root:
        walk(struct_root["/K"], struct_root, None)
    return results


def _collect_figure_mcids(
    fig: pikepdf.Dictionary,
    inherited_pg: pikepdf.Object | None,
) -> list[tuple[pikepdf.Object, int]]:
    """Collect (page_obj, mcid) pairs owned by a /Figure structure element."""
    pg = fig.get("/Pg", inherited_pg)
    k = fig.get("/K")
    pairs: list[tuple[pikepdf.Object, int]] = []

    def walk(item: Any, cur_pg: pikepdf.Object | None) -> None:
        if isinstance(item, int):
            if cur_pg is not None:
                pairs.append((cur_pg, int(item)))
        elif isinstance(item, pikepdf.Array):
            for sub in item:
                walk(sub, cur_pg)
        elif isinstance(item, pikepdf.Dictionary):
            if str(item.get("/Type", "")) == "/MCR":
                mp = item.get("/Pg", cur_pg)
                if mp is not None and "/MCID" in item:
                    pairs.append((mp, int(item["/MCID"])))
            elif "/K" in item:
                walk(item["/K"], item.get("/Pg", cur_pg))

    if k is not None:
        walk(k, pg)
    return pairs


def _rewrite_stream_mcids_to_artifact(stream_owner: pikepdf.Object, target_mcids: set[int]) -> bool:
    """Replace BDC blocks matching target_mcids with /Artifact BMC in a page or Form XObject."""
    if not target_mcids:
        return False
    try:
        instructions = list(pikepdf.parse_content_stream(stream_owner))
    except Exception:
        return False

    changed = False
    new_instructions: list[tuple[list[Any], pikepdf.Operator]] = []
    bdc_op = pikepdf.Operator("BDC")
    bmc_op = pikepdf.Operator("BMC")
    artifact_name = pikepdf.Name("/Artifact")

    for operands, operator in instructions:
        if operator == bdc_op and len(operands) >= 2 and isinstance(operands[1], pikepdf.Dictionary):
            props = operands[1]
            if "/MCID" in props:
                try:
                    mcid = int(props["/MCID"])
                except Exception:
                    mcid = None
                if mcid in target_mcids:
                    new_instructions.append(([artifact_name], bmc_op))
                    changed = True
                    continue
        new_instructions.append((operands, operator))

    if changed:
        new_bytes = pikepdf.unparse_content_stream(new_instructions)
        if isinstance(stream_owner, pikepdf.Page):
            stream_owner.Contents = stream_owner.obj.get_parent_pdf().make_stream(new_bytes) if hasattr(stream_owner.obj, "get_parent_pdf") else None
        elif isinstance(stream_owner, pikepdf.Stream):
            stream_owner.write(new_bytes)
    return changed


def _rewrite_page_and_xobjects(pdf: pikepdf.Pdf, page: pikepdf.Page, target_mcids: set[int]) -> int:
    """Rewrite matching MCIDs to /Artifact BMC on page content stream and nested Form XObjects."""
    rewritten = 0
    try:
        instructions = list(pikepdf.parse_content_stream(page))
    except Exception:
        instructions = []

    bdc_op = pikepdf.Operator("BDC")
    bmc_op = pikepdf.Operator("BMC")
    artifact_name = pikepdf.Name("/Artifact")

    if instructions:
        changed = False
        new_instructions: list[tuple[list[Any], pikepdf.Operator]] = []
        for operands, operator in instructions:
            if operator == bdc_op and len(operands) >= 2 and isinstance(operands[1], pikepdf.Dictionary):
                props = operands[1]
                if "/MCID" in props:
                    try:
                        mcid = int(props["/MCID"])
                    except Exception:
                        mcid = None
                    if mcid in target_mcids:
                        new_instructions.append(([artifact_name], bmc_op))
                        changed = True
                        rewritten += 1
                        continue
            new_instructions.append((operands, operator))
        if changed:
            page.Contents = pdf.make_stream(pikepdf.unparse_content_stream(new_instructions))

    visited_xobjs: set[Any] = set()

    def walk_resources(res: Any) -> None:
        nonlocal rewritten
        if not isinstance(res, pikepdf.Dictionary):
            return
        xobjs = res.get("/XObject")
        if not isinstance(xobjs, pikepdf.Dictionary):
            return
        for _, xobj in xobjs.items():
            if not isinstance(xobj, pikepdf.Stream):
                continue
            oid = xobj.objgen if xobj.is_indirect else id(xobj)
            if oid in visited_xobjs:
                continue
            visited_xobjs.add(oid)
            if xobj.get("/Subtype") == pikepdf.Name("/Form"):
                if _rewrite_stream_mcids_to_artifact(xobj, target_mcids):
                    rewritten += 1
                walk_resources(xobj.get("/Resources"))

    walk_resources(page.get("/Resources"))
    return rewritten


def _nullify_parent_tree_entries(
    struct_root: pikepdf.Dictionary,
    struct_parents_mcids: dict[int, set[int]],
    removed_objgens: set[tuple[int, int]],
) -> None:
    """Replace removed MCID references in /ParentTree with PDF null without shifting indices."""
    parent_tree = struct_root.get("/ParentTree")
    if not isinstance(parent_tree, pikepdf.Dictionary):
        return

    def walk_num_tree(node: pikepdf.Dictionary) -> None:
        nums = node.get("/Nums")
        if isinstance(nums, pikepdf.Array):
            for i in range(0, len(nums) - 1, 2):
                key = int(nums[i])
                val = nums[i + 1]
                if isinstance(val, pikepdf.Array):
                    target_mcids = struct_parents_mcids.get(key, set())
                    for idx in range(len(val)):
                        item = val[idx]
                        if idx in target_mcids or (
                            isinstance(item, pikepdf.Object)
                            and item.is_indirect
                            and item.objgen in removed_objgens
                        ):
                            val[idx] = None
                elif (
                    isinstance(val, pikepdf.Object)
                    and val.is_indirect
                    and val.objgen in removed_objgens
                ):
                    nums[i + 1] = None
        kids = node.get("/Kids")
        if isinstance(kids, pikepdf.Array):
            for kid in kids:
                if isinstance(kid, pikepdf.Dictionary):
                    walk_num_tree(kid)

    walk_num_tree(parent_tree)


def _remove_child_from_parent(parent: pikepdf.Dictionary, child: pikepdf.Dictionary) -> bool:
    """Remove a /Figure child from its parent's /K entry while preserving siblings and /P."""
    if "/K" not in parent:
        return False
    k = parent["/K"]
    if isinstance(k, pikepdf.Array):
        for i in range(len(k) - 1, -1, -1):
            if _same_obj(k[i], child):
                del k[i]
                return True
        return False
    if _same_obj(k, child):
        del parent["/K"]
        return True
    return False


def remediate_pdf(pdf_path: Path, figure_entries: list[dict[str, Any]]) -> dict[str, int]:
    """Apply manifest figure classifications to a single PDF in place."""
    informative_entries = [e for e in figure_entries if e["classification"] == "informative"]
    stats = {"informative": 0, "decorative_removed": 0, "mcids_artifacted": 0}

    with pikepdf.open(pdf_path, allow_overwriting_input=True) as pdf:
        struct_root = pdf.Root.get("/StructTreeRoot")
        if not isinstance(struct_root, pikepdf.Dictionary):
            raise RuntimeError(f"{pdf_path}: missing /StructTreeRoot")

        figures = _collect_figures(struct_root)
        if len(figures) == len(figure_entries):
            paired = list(zip(figures, figure_entries))
        elif len(figures) == len(informative_entries):
            # Already remediated (decorative figures were previously removed)
            paired = list(zip(figures, informative_entries))
        else:
            raise RuntimeError(
                f"{pdf_path}: expected {len(figure_entries)} (or {len(informative_entries)} remediated) "
                f"/Figure nodes, found {len(figures)}"
            )

        page_by_objgen = {p.obj.objgen: p for p in pdf.pages if p.obj.is_indirect}
        mcids_by_page_objgen: dict[tuple[int, int], set[int]] = {}
        struct_parents_mcids: dict[int, set[int]] = {}
        removed_objgens: set[tuple[int, int]] = set()
        to_remove: list[tuple[pikepdf.Dictionary, pikepdf.Dictionary]] = []

        for (fig_node, parent_node, inherited_pg), entry in paired:
            classification = entry["classification"]
            has_k = "/K" in fig_node and fig_node["/K"] is not None
            if isinstance(fig_node.get("/K"), pikepdf.Array) and len(fig_node["/K"]) == 0:
                has_k = False

            if classification == "informative" and has_k:
                alt_text = str(entry["alt"]).strip()
                if not alt_text:
                    raise ValueError(f"{pdf_path}: empty alt for informative figure index {entry['index']}")
                fig_node["/Alt"] = pikepdf.String(alt_text)
                stats["informative"] += 1
            else:
                # Decorative figure or empty Canva /Figure placeholder lacking /K
                for pg_obj, mcid in _collect_figure_mcids(fig_node, inherited_pg):
                    if pg_obj.is_indirect and pg_obj.objgen in page_by_objgen:
                        mcids_by_page_objgen.setdefault(pg_obj.objgen, set()).add(mcid)
                        page = page_by_objgen[pg_obj.objgen]
                        if "/StructParents" in page:
                            sp = int(page["/StructParents"])
                            struct_parents_mcids.setdefault(sp, set()).add(mcid)
                if fig_node.is_indirect:
                    removed_objgens.add(fig_node.objgen)
                to_remove.append((parent_node, fig_node))

        # 1. Rewrite content streams for decorative MCIDs
        for pg_objgen, target_mcids in mcids_by_page_objgen.items():
            page = page_by_objgen[pg_objgen]
            stats["mcids_artifacted"] += _rewrite_page_and_xobjects(pdf, page, target_mcids)

        # 2. Remove decorative /Figure nodes from /StructTreeRoot
        for parent_node, fig_node in to_remove:
            if _remove_child_from_parent(parent_node, fig_node):
                stats["decorative_removed"] += 1

        # 3. Nullify removed entries in /ParentTree without shifting indices
        if struct_parents_mcids or removed_objgens:
            _nullify_parent_tree_entries(struct_root, struct_parents_mcids, removed_objgens)

        pdf.save(pdf_path)

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Remediate /Figure structure elements across repository PDFs using pdf-figure-manifest.json."
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help="Path to pdf-figure-manifest.json",
    )
    parser.add_argument(
        "--pdf",
        action="append",
        default=[],
        help="Optional relative PDF path(s) to remediate (defaults to all PDFs in manifest).",
    )
    args = parser.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    selected = set(args.pdf)

    # Apply file replacements first (e.g. replacing image-only 2017 annual report with selectable-text version)
    for dest_rel, src_rel in manifest.get("replacements", {}).items():
        if selected and dest_rel not in selected:
            continue
        src_path = REPO_ROOT / src_rel
        dest_path = REPO_ROOT / dest_rel
        if not src_path.is_file():
            raise FileNotFoundError(f"Replacement source not found: {src_path}")
        shutil.copy2(src_path, dest_path)
        print(f"Replaced {dest_rel} from {src_rel}")

    totals = {"pdfs": 0, "informative": 0, "decorative_removed": 0, "mcids_artifacted": 0}
    for item in manifest["pdfs"]:
        rel = item["path"]
        if selected and rel not in selected:
            continue
        pdf_path = REPO_ROOT / rel
        if not pdf_path.is_file():
            raise FileNotFoundError(f"Manifest PDF not found: {pdf_path}")
        stats = remediate_pdf(pdf_path, item["figures"])
        totals["pdfs"] += 1
        totals["informative"] += stats["informative"]
        totals["decorative_removed"] += stats["decorative_removed"]
        totals["mcids_artifacted"] += stats["mcids_artifacted"]
        print(
            f"Remediated {rel}: {stats['informative']} informative /Alt, "
            f"{stats['decorative_removed']} decorative -> /Artifact"
        )

    print(
        f"\nDone: {totals['pdfs']} PDF(s) remediated "
        f"({totals['informative']} informative /Alt written, "
        f"{totals['decorative_removed']} decorative /Figure nodes removed, "
        f"{totals['mcids_artifacted']} content-stream MCIDs marked /Artifact)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
