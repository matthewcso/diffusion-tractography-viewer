"""Create an optional single-file viewer from the checked-in site."""

import base64, json, re, sys
from utils.viewer_assets import ASSETS, CASES
from pathlib import Path

root = Path(__file__).resolve().parent
docs = root / "docs"
html = (docs / "index.html").read_text(encoding="utf-8-sig")
style = (docs / "viewer.css").read_text(encoding="utf-8-sig")
html = re.sub(
    r'<link\s+rel="stylesheet"\s+href="viewer\.css(?:\?[^"]*)?"\s*/?>',
    lambda m: "<style>" + style + "</style>",
    html,
)
scans = {
    case: {
        key: base64.b64encode(
            (docs / "examples" / f"sub-{case}" / (key + ".bin")).read_bytes()
        ).decode("ascii")
        for key in ("core", *ASSETS)
    }
    for case in CASES
}
html = re.sub(
    r'<script defer src="(?:metadata|viewer)\.js(?:\?[^"]*)?"></script>', "", html
)
scripts = "window.embeddedScans=" + json.dumps(scans, separators=(",", ":")) + ";\n"
for name in ("metadata.js", "viewer.js"):
    scripts += (docs / name).read_text(encoding="utf-8-sig") + "\n"
html = html.replace("</body>", "<script>" + scripts + "</script></body>")
assert 'src="viewer.js' not in html and 'href="viewer.css' not in html
dest = (
    Path(sys.argv[1]) if len(sys.argv) > 1 else root / "results/final/MRI_viewer.html"
)
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(html, encoding="utf-8")
print(dest, dest.stat().st_size)
