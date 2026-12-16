"""Stage 09b: Export only the figures and tables in the selected manuscript."""

from __future__ import annotations

import argparse
from pathlib import Path

from docs.word_pipeline import exports, title_page


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manuscript", required=True, type=Path)
    parser.add_argument("--exports", type=Path)
    parser.add_argument("--author", help="Name of the human editor.")
    args = parser.parse_args()
    title_page.require_manuscript(args.manuscript)
    destination = args.exports or exports.default_destination(args.manuscript)
    if destination is None:
        parser.error("Supply --exports when the selected manuscript is outside tracked_manuscript.")
    count = exports.export(args.manuscript, destination, author=args.author)
    print(f"Verified {count} figure/table Word exports in {destination}.")
    title_page.refresh(args.manuscript, destination, author=args.author)


if __name__ == "__main__":
    main()

