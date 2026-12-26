"""Static AST Firewall Tests: Enforce 3-Way Anti-Inverse-Crime Boundary.

Guarantees that NO training module inside `models/` (including `v_phys.py`)
ever imports any firewalled held-out oracle:
  - physics.sim_test_oom_a
  - physics.solver_mujoco_fp64_b
  - physics.solver_event_fp64_b

Also verifies strict glyph-pool disjointness between Track A train & OOM test.
"""

from __future__ import annotations

import ast
from pathlib import Path

from physics.stroke_generator import OOM_SHARP_GLYPHS, TRAIN_GLYPHS


FORBIDDEN_ORACLE_MODULES = {
    "sim_test_oom_a",
    "solver_mujoco_fp64_b",
    "solver_event_fp64_b",
}


def _imported_names(py_path: Path) -> set[str]:
    tree = ast.parse(py_path.read_text(encoding="utf-8"), filename=str(py_path))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found.add(alias.name)
                found.update(alias.name.split("."))
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            found.add(mod)
            found.update(mod.split("."))
            for alias in node.names:
                found.add(alias.name)
    return found


def test_models_never_import_firewalled_oracles() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    models_dir = repo_root / "models"
    py_files = sorted(models_dir.glob("*.py"))
    assert len(py_files) >= 4, "Expected core model files under models/"

    violations: list[str] = []
    for f in py_files:
        imports = _imported_names(f)
        bad = imports.intersection(FORBIDDEN_ORACLE_MODULES)
        if bad:
            violations.append(f"{f.name} imports forbidden held-out oracle(s): {sorted(bad)}")

    assert not violations, "3-Way Physics Firewall VIOLATED:\n" + "\n".join(violations)


def test_track_a_glyph_pools_strictly_disjoint() -> None:
    overlap = set(TRAIN_GLYPHS).intersection(set(OOM_SHARP_GLYPHS))
    assert len(overlap) == 0, f"Train and OOM sharp glyph pools overlap: {overlap}"
    assert len(TRAIN_GLYPHS) >= 10
    assert len(OOM_SHARP_GLYPHS) >= 8
