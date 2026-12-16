"""Garde-fous statiques (ruff + détection AST des définitions dupliquées)."""
import ast
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", ".venv", "venv", "node_modules", "frontend", "worker", "__pycache__"}


class LintTests(unittest.TestCase):
    def test_ruff_critical_rules(self):
        res = subprocess.run(
            [sys.executable, "-m", "ruff", "check", "."],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, f"ruff check failed:\n{res.stdout}\n{res.stderr}")

    def test_no_duplicate_top_level_definitions(self):
        dups = []
        for path in sorted(ROOT.rglob("*.py")):
            if any(part in SKIP_DIRS or part.startswith(".") for part in path.parts):
                continue
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            seen: dict[str, int] = {}
            for node in tree.body:
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    if node.name in seen:
                        rel = path.relative_to(ROOT)
                        dups.append(f"{rel}: {node.name} (lines {seen[node.name]} and {node.lineno})")
                    seen[node.name] = node.lineno
        self.assertEqual(dups, [], "Duplicate top-level definitions found:\n" + "\n".join(dups))


if __name__ == "__main__":
    unittest.main()
