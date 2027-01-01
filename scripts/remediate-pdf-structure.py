#!/usr/bin/env python3
"""Deterministically remediate PDF /StructTreeRoot semantics from scripts/pdf-structure-manifest.json.

Applies WCAG 2.2 Level A techniques using pypdf (no external system binaries):
  - SC 4.1.2: Prunes empty /Link structure elements (/K absent, null, or empty) while preserving
              valid /Link nodes, /OBJR annotations, parent /P pointers, and /ParentTree integrity.
  - SC 1.3.1 (PDF6): Retags first-row /Table header cells from /TD to /TH and attaches
                     /A << /O /Table /Scope /Column >>.
  - SC 1.3.1 (PDF9): Applies manifest-defined /H1-/H3 heading tags to multi-page PDFs and
                     normalizes skipped or inverted heading hierarchies to sequential levels.

Usage:
    python3 scripts/remediate-pdf-structure.py
    python3 scripts/remediate-pdf-structure.py --pdf media/collections/446435bda565995d/original.pdf
    python3 scripts/remediate-pdf-structure.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DictionaryObject,
    IndirectObject,
    NameObject,
    NullObject,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MANIFEST = REPO_ROOT / "scripts" / "pdf-structure-manifest.json"
HEADING_NUM_RE = re.compile(r"^/H([1-6])$")


def _deref(obj: Any) -> Any:
    if isinstance(obj, IndirectObject):
        return obj.get_object()
    return obj


def _obj_ref_key(obj: Any) -> tuple[str, Any]:
    if isinstance(obj, IndirectObject):
        return ("indirect", obj.idnum, obj.generation)
    ref = getattr(obj, "indirect_reference", None)
    if isinstance(ref, IndirectObject):
        return ("indirect", ref.idnum, ref.generation)
    return ("id", id(obj))


def _resolve_role(element: DictionaryObject, role_map: DictionaryObject | None) -> str:
    role = str(_deref(element.get("/S", "")))
    if role and isinstance(role_map, DictionaryObject):
        role = str(_deref(role_map.get(role, role)))
    return role


def _is_empty_link(element: DictionaryObject) -> bool:
    kids = _deref(element.get("/K"))
    # Integer 0 is a valid MCID; only None, NullObject, or empty list/ArrayObject is empty.
    return kids is None or isinstance(kids, NullObject) or (isinstance(kids, (list, ArrayObject)) and len(kids) == 0)


def normalize_heading_levels(levels: list[int]) -> list[int]:
    """Normalize a heading level sequence so it starts at H1 and never skips > 1 level.

    Uses a stack of (original_level, normalized_level) pairs so sibling headings at the
    same original level map to the same normalized level. The mapping is idempotent.
    """
    stack: list[tuple[int, int]] = []
    normalized: list[int] = []
    for orig in levels:
        while stack and stack[-1][0] > orig:
            stack.pop()
        if stack and stack[-1][0] == orig:
            norm = stack[-1][1]
        elif not stack:
            norm = 1
            stack.append((orig, norm))
        else:
            norm = min(6, stack[-1][1] + 1)
            stack.append((orig, norm))
        normalized.append(norm)
    return normalized


def _walk_structure_preorder(
    struct_root: DictionaryObject,
) -> list[tuple[DictionaryObject, DictionaryObject, Any]]:
    """Return (element_dict, parent_dict, raw_ref) in deterministic pre-order."""
    results: list[tuple[DictionaryObject, DictionaryObject, Any]] = []
    visited: set[tuple[str, Any]] = set()

    def walk(raw: Any, parent: DictionaryObject) -> None:
        obj = _deref(raw)
        if isinstance(obj, (list, ArrayObject)):
            for item in list(obj):
                walk(item, parent)
        elif isinstance(obj, DictionaryObject):
            key = _obj_ref_key(raw if isinstance(raw, IndirectObject) else obj)
            if key in visited:
                return
            visited.add(key)
            results.append((obj, parent, raw))
            if "/K" in obj:
                walk(obj["/K"], obj)

    if "/K" in struct_root:
        walk(struct_root["/K"], struct_root)
    return results


def _remove_child_from_parent(parent: DictionaryObject, target_ref: Any, target_obj: DictionaryObject) -> bool:
    """Remove a child structure element from parent's /K while preserving siblings and /P."""
    if "/K" not in parent:
        return False
    target_keys = {_obj_ref_key(target_ref), _obj_ref_key(target_obj)}
    raw_k = parent["/K"]
    k = _deref(raw_k)
    if isinstance(k, (list, ArrayObject)):
        for i in range(len(k) - 1, -1, -1):
            item = k[i]
            if _obj_ref_key(item) in target_keys or _obj_ref_key(_deref(item)) in target_keys:
                del k[i]
                return True
        return False
    if _obj_ref_key(raw_k) in target_keys or _obj_ref_key(k) in target_keys:
        del parent["/K"]
        return True
    return False


def _nullify_parent_tree_refs(struct_root: DictionaryObject, removed_keys: set[tuple[str, Any]]) -> None:
    """Replace removed indirect references in /ParentTree with NullObject without shifting indices."""
    parent_tree = _deref(struct_root.get("/ParentTree"))
    if not isinstance(parent_tree, DictionaryObject) or not removed_keys:
        return

    def walk_num_tree(node: DictionaryObject) -> None:
        nums = _deref(node.get("/Nums"))
        if isinstance(nums, (list, ArrayObject)):
            for i in range(0, len(nums) - 1, 2):
                val = _deref(nums[i + 1])
                if isinstance(val, (list, ArrayObject)):
                    for idx in range(len(val)):
                        item = val[idx]
                        if _obj_ref_key(item) in removed_keys:
                            val[idx] = NullObject()
                elif _obj_ref_key(nums[i + 1]) in removed_keys:
                    nums[i + 1] = NullObject()
        kids = _deref(node.get("/Kids"))
        if isinstance(kids, (list, ArrayObject)):
            for kid in kids:
                kid_dict = _deref(kid)
                if isinstance(kid_dict, DictionaryObject):
                    walk_num_tree(kid_dict)

    walk_num_tree(parent_tree)


def _prune_empty_links(struct_root: DictionaryObject, role_map: DictionaryObject | None) -> int:
    """Remove all empty /Link nodes from /StructTreeRoot."""
    nodes = _walk_structure_preorder(struct_root)
    to_remove: list[tuple[DictionaryObject, Any, DictionaryObject]] = []
    removed_keys: set[tuple[str, Any]] = set()
    for elem, parent, raw_ref in nodes:
        if _resolve_role(elem, role_map) == "/Link" and _is_empty_link(elem):
            to_remove.append((parent, raw_ref, elem))
            removed_keys.add(_obj_ref_key(raw_ref))
            removed_keys.add(_obj_ref_key(elem))

    removed = 0
    for parent, raw_ref, elem in to_remove:
        if _remove_child_from_parent(parent, raw_ref, elem):
            removed += 1

    if removed:
        _nullify_parent_tree_refs(struct_root, removed_keys)
    return removed


def _ensure_table_scope(cell: DictionaryObject, scope: str) -> bool:
    """Ensure a /TH cell has /A << /O /Table /Scope /<scope> >>."""
    scope_name = NameObject(f"/{scope.lstrip('/')}")
    table_owner = NameObject("/Table")
    attr = _deref(cell.get("/A"))

    if isinstance(attr, DictionaryObject):
        if str(_deref(attr.get("/O", ""))) == "/Table":
            if str(_deref(attr.get("/Scope", ""))) == str(scope_name):
                return False
            attr[NameObject("/Scope")] = scope_name
            return True
        new_table_attr = DictionaryObject({NameObject("/O"): table_owner, NameObject("/Scope"): scope_name})
        cell[NameObject("/A")] = ArrayObject([cell["/A"], new_table_attr])
        return True

    if isinstance(attr, (list, ArrayObject)):
        for item in attr:
            item_dict = _deref(item)
            if isinstance(item_dict, DictionaryObject) and str(_deref(item_dict.get("/O", ""))) == "/Table":
                if str(_deref(item_dict.get("/Scope", ""))) == str(scope_name):
                    return False
                item_dict[NameObject("/Scope")] = scope_name
                return True
        attr.append(DictionaryObject({NameObject("/O"): table_owner, NameObject("/Scope"): scope_name}))
        return True

    cell[NameObject("/A")] = DictionaryObject({NameObject("/O"): table_owner, NameObject("/Scope"): scope_name})
    return True


def _find_first_tr(table_elem: DictionaryObject, role_map: DictionaryObject | None) -> DictionaryObject | None:
    """Find the first /TR descendant of a /Table (skipping nested tables)."""
    stack: list[Any] = [table_elem.get("/K")]
    visited: set[tuple[str, Any]] = set()
    while stack:
        raw = stack.pop()
        obj = _deref(raw)
        if isinstance(obj, (list, ArrayObject)):
            stack.extend(reversed(obj))
        elif isinstance(obj, DictionaryObject):
            key = _obj_ref_key(obj)
            if key in visited:
                continue
            visited.add(key)
            role = _resolve_role(obj, role_map)
            if role == "/TR":
                return obj
            if role == "/Table":
                continue
            if "/K" in obj:
                stack.append(obj["/K"])
    return None


def _remediate_table_headers(
    struct_root: DictionaryObject,
    role_map: DictionaryObject | None,
    scope: str = "Column",
) -> int:
    """Retag first-row /TD cells to /TH and attach /O /Table /Scope /<scope>."""
    updated = 0
    for elem, _, _ in _walk_structure_preorder(struct_root):
        if _resolve_role(elem, role_map) != "/Table":
            continue
        first_tr = _find_first_tr(elem, role_map)
        if first_tr is None or "/K" not in first_tr:
            continue
        row_kids = _deref(first_tr["/K"])
        items = list(row_kids) if isinstance(row_kids, (list, ArrayObject)) else [row_kids]
        for raw_cell in items:
            cell = _deref(raw_cell)
            if not isinstance(cell, DictionaryObject):
                continue
            cell_role = _resolve_role(cell, role_map)
            if cell_role not in {"/TD", "/TH"}:
                continue
            cell_changed = False
            if cell_role == "/TD":
                cell[NameObject("/S")] = NameObject("/TH")
                cell_changed = True
            if _ensure_table_scope(cell, scope):
                cell_changed = True
            if cell_changed:
                updated += 1
    return updated


def _apply_heading_targets(
    struct_root: DictionaryObject,
    role_map: DictionaryObject | None,
    heading_targets: list[dict[str, Any]],
) -> int:
    """Apply manifest-defined /H1-/H3 roles to structure nodes by pre-order index."""
    nodes = _walk_structure_preorder(struct_root)
    updated = 0
    for target in heading_targets:
        idx = int(target["node_index"])
        desired_role = str(target["role"])
        if not (0 <= idx < len(nodes)):
            raise IndexError(f"heading target node_index {idx} out of range (total nodes: {len(nodes)})")
        elem = nodes[idx][0]
        if _resolve_role(elem, role_map) != desired_role:
            elem[NameObject("/S")] = NameObject(desired_role)
            updated += 1
    return updated


def _normalize_headings(
    struct_root: DictionaryObject,
    role_map: DictionaryObject | None,
    manifest_levels: list[str] | None = None,
) -> int:
    """Normalize heading elements (/H1-/H6) in pre-order to sequential levels."""
    heading_nodes: list[tuple[DictionaryObject, int]] = []
    for elem, _, _ in _walk_structure_preorder(struct_root):
        role = _resolve_role(elem, role_map)
        match = HEADING_NUM_RE.match(role)
        if match:
            heading_nodes.append((elem, int(match.group(1))))

    if not heading_nodes:
        return 0

    if manifest_levels is not None and len(manifest_levels) == len(heading_nodes):
        target_roles = manifest_levels
    else:
        norm = normalize_heading_levels([lvl for _, lvl in heading_nodes])
        target_roles = [f"/H{lvl}" for lvl in norm]

    updated = 0
    for (elem, cur_lvl), target_role in zip(heading_nodes, target_roles):
        if f"/H{cur_lvl}" != target_role:
            elem[NameObject("/S")] = NameObject(target_role)
            updated += 1
    return updated


def remediate_pdf(pdf_path: Path, entry: dict[str, Any], dry_run: bool = False) -> dict[str, int]:
    """Apply structure remediation rules from a manifest entry to a single PDF."""
    stats = {
        "empty_links_pruned": 0,
        "table_headers_updated": 0,
        "headings_tagged": 0,
        "headings_normalized": 0,
        "written": 0,
    }

    reader = PdfReader(str(pdf_path))
    writer = PdfWriter(clone_from=reader)
    struct_root = _deref(writer.root_object.get("/StructTreeRoot"))
    if not isinstance(struct_root, DictionaryObject):
        raise RuntimeError(f"{pdf_path}: missing /StructTreeRoot")
    role_map = _deref(struct_root.get("/RoleMap"))
    if not isinstance(role_map, DictionaryObject):
        role_map = None

    if entry.get("prune_empty_links"):
        stats["empty_links_pruned"] = _prune_empty_links(struct_root, role_map)

    if entry.get("table_headers"):
        scope = str(entry["table_headers"].get("scope", "Column"))
        stats["table_headers_updated"] = _remediate_table_headers(struct_root, role_map, scope=scope)

    if entry.get("heading_targets"):
        stats["headings_tagged"] = _apply_heading_targets(struct_root, role_map, entry["heading_targets"])

    if entry.get("normalize_headings") or entry.get("heading_levels"):
        stats["headings_normalized"] = _normalize_headings(
            struct_root,
            role_map,
            manifest_levels=entry.get("heading_levels"),
        )

    changed = any(
        stats[k] > 0
        for k in ("empty_links_pruned", "table_headers_updated", "headings_tagged", "headings_normalized")
    )

    if changed and not dry_run:
        fd, tmp_name = tempfile.mkstemp(prefix=".remediate-struct-", suffix=".pdf", dir=str(pdf_path.parent))
        os.close(fd)
        tmp_path = Path(tmp_name)
        try:
            with tmp_path.open("wb") as fh:
                writer.write(fh)
            os.replace(tmp_path, pdf_path)
            stats["written"] = 1
        except Exception:
            if tmp_path.exists():
                tmp_path.unlink()
            raise

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Remediate PDF /StructTreeRoot links, table headers, and headings using pdf-structure-manifest.json."
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help="Path to pdf-structure-manifest.json",
    )
    parser.add_argument(
        "--pdf",
        action="append",
        default=[],
        help="Optional relative PDF path(s) to remediate (defaults to all PDFs in manifest).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Inspect and report changes without modifying PDFs on disk.",
    )
    args = parser.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    selected = set(args.pdf)
    totals = {
        "pdfs": 0,
        "written": 0,
        "empty_links_pruned": 0,
        "table_headers_updated": 0,
        "headings_tagged": 0,
        "headings_normalized": 0,
    }

    for entry in manifest["pdfs"]:
        rel = entry["path"]
        if selected and rel not in selected:
            continue
        pdf_path = REPO_ROOT / rel
        if not pdf_path.is_file():
            raise FileNotFoundError(f"Manifest PDF not found: {pdf_path}")
        stats = remediate_pdf(pdf_path, entry, dry_run=args.dry_run)
        totals["pdfs"] += 1
        for k in ("written", "empty_links_pruned", "table_headers_updated", "headings_tagged", "headings_normalized"):
            totals[k] += stats[k]
        print(
            f"{rel}: pruned_links={stats['empty_links_pruned']}, "
            f"table_th={stats['table_headers_updated']}, "
            f"headings_tagged={stats['headings_tagged']}, "
            f"headings_normalized={stats['headings_normalized']}"
            + (" [dry-run]" if args.dry_run else (" [updated]" if stats["written"] else " [unchanged]"))
        )

    print(
        f"\nDone: {totals['pdfs']} PDF(s) checked, {totals['written']} written "
        f"(pruned_links={totals['empty_links_pruned']}, table_th={totals['table_headers_updated']}, "
        f"headings_tagged={totals['headings_tagged']}, headings_normalized={totals['headings_normalized']})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
