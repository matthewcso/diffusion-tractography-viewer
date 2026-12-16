"""Repository output and ignore tests."""
from __future__ import annotations
from pathlib import Path


def test_zero_csvs_in_final_dir(repo_root: Path | None = None) -> None:
    root = repo_root or Path(__file__).resolve().parents[1]
    final_dir = root / "results" / "final"
    if final_dir.exists():
        csvs = list(final_dir.rglob("*.csv"))
        assert csvs == [], f"Unexpected CSVs in results/final/: {csvs}"


def test_gitignore_blocks_local_data_and_intermediates(
    repo_root: Path | None = None,
) -> None:
    root = repo_root or Path(__file__).resolve().parents[1]
    gi = (root / ".gitignore").read_text(encoding="utf-8")
    for required in (
        "data/",
        "results/intermediate/",
        "results/final/imaging/",
        "*.nii.gz",
    ):
        assert required in gi, f"Missing {required} in .gitignore"
