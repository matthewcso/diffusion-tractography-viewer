"""Create an optional single-file viewer from the checked-in site."""

import base64
import json
import re
import sys
from pathlib import Path

from utils.viewer_assets import ASSETS, CASES, PREVIEW_ASSET

root = Path(__file__).resolve().parent
docs = root / "docs"
html = (docs / "index.html").read_text(encoding="utf-8-sig")
styles = ("medview-core.css", "viewer.css")
script_names = ("metadata.js", "medview-core.js", "viewer.js")

for name in styles:
    style = (docs / name).read_text(encoding="utf-8-sig")
    html, count = re.subn(
        rf'<link\s+rel="stylesheet"\s+href="{re.escape(name)}(?:\?[^"]*)?"\s*/?>',
        lambda _: "<style>" + style + "</style>",
        html,
    )
    if count != 1:
        raise ValueError(
            f"Expected a stylesheet reference to {name} in docs/index.html"
        )

scans = {
    case: {
        key: base64.b64encode(
            (docs / "examples" / f"sub-{case}" / (key + ".bin")).read_bytes()
        ).decode("ascii")
        for key in ("core", *ASSETS, PREVIEW_ASSET)
    }
    for case in CASES
}
scripts = ["window.embeddedScans=" + json.dumps(scans, separators=(",", ":")) + ";"]
for name in script_names:
    html, count = re.subn(
        rf'<script defer src="{re.escape(name)}(?:\?[^"]*)?"></script>', "", html
    )
    if count != 1:
        raise ValueError(f"Expected a script reference to {name} in docs/index.html")
    scripts.append((docs / name).read_text(encoding="utf-8-sig"))
html = html.replace("</body>", "<script>" + "\n".join(scripts) + "</script></body>")
dest = (
    Path(sys.argv[1]) if len(sys.argv) > 1 else root / "results/final/MRI_viewer.html"
)
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(html, encoding="utf-8")
print(dest, dest.stat().st_size)
