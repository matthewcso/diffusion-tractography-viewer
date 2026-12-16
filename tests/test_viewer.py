"""Validate all packed examples without a browser or a local model installation."""

from pathlib import Path
import base64, json, gzip, struct
import numpy as np, pytest
from utils.shush_audit import assert_shush_clean
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
IDS = ["05", "02", "03", "06", "15"]


def test_qnn_evidence():
    r = json.loads((DOCS / "inference.json").read_text())
    assert r["cases"] == IDS and r["providers"] == ["QNNExecutionProvider"]
    assert (
        r["backend"] == "QnnHtp.dll" and r["calls"] > 1000 and r["mean_error"] < 0.005
    )


def test_public_cases():
    rows = json.loads((ROOT / "source-files.json").read_text())
    assert len(rows) == 60
    assert_shush_clean(pd.DataFrame({"accession": [r[0] for r in rows]}))
    assert len(json.loads((DOCS / "bundles.json").read_text())) == 72


@pytest.mark.parametrize("case", IDS)
def test_data(case):
    s = (DOCS / f"examples/sub-{case}.js").read_text()
    assert s.startswith("window.acceptScan(") and s.endswith(");")
    d = json.loads(s[18:-2])
    assert set(d) == {
        "id",
        "flair",
        "labels",
        "transform",
        "b0",
        "dwi",
        "fa",
        "md",
        "ad",
        "rd",
        "dec",
        "masks",
        "lines",
        "standard",
        "counts",
    }
    assert d["id"] == case and d["standard"] == 12000
    assert np.isfinite(d["transform"]).all()

    def get(key):
        return np.frombuffer(
            gzip.decompress(base64.b64decode(d[key], validate=True)), dtype="u1"
        )

    for k in ["b0", "dwi", "fa", "md", "ad", "rd", "dec", "flair", "labels"]:
        x = get(k)
        assert len(x) == (
            192**3
            if k in ["labels", "flair"]
            else 160 * 160 * 96 * (3 if k == "dec" else 1)
        )
        assert x.max() > 0
    assert set(np.unique(get("labels"))) <= set(
        json.loads((DOCS / "lut.json").read_text())["I"]
    )
    masks = get("masks").reshape(160, 160, 96, 9)
    assert np.count_nonzero(masks) > 5000
    for l, r in [(0, 1), (14, 15)]:
        centers = [
            np.nonzero(masks[..., i // 8] & (128 >> (i % 8)))[0].mean() for i in (l, r)
        ]
        assert centers[0] > centers[1]  # LAS grid
    a = get("lines").view("<u2")
    offset = 0
    count = np.zeros(73, "i4")
    while offset < len(a):
        n, steps, label = map(int, a[offset : offset + 3])
        assert 40 <= steps <= 280 and 0 <= label <= 72 and n >= 14
        count[label] += 1
        offset += 3
        assert a[offset : offset + n * 3].max() < 192 * 128
        offset += n * 3
    assert offset == len(a) and count.tolist() == d["counts"]
    assert np.count_nonzero(count[1:]) > 60


@pytest.mark.parametrize("case", IDS)
def test_local_maps(case):
    base = ROOT / "results/final/imaging" / ("sub-" + case)
    if not base.exists():
        pytest.skip("Optional native imaging export")
    import nibabel as nb

    def read(n):
        return nb.load(base / (n + ".nii.gz")).get_fdata(dtype="f4")

    assert np.allclose(
        read("MD_mm2_per_s"),
        (read("AD_mm2_per_s") + 2 * read("RD_mm2_per_s")) / 3,
        atol=1e-8,
    )
    assert nb.load(base / "TractSeg_72.nii.gz").shape == (160, 160, 96, 72)
    assert read("FA").max() <= 1.00001
    assert (read("SynthSeg") > 0).sum() > 100000
    color = nb.load(base / "RGB_voxel_65mm.nii.gz")
    assert color.shape == (160, 160, 96) and color.get_data_dtype().names == (
        "R",
        "G",
        "B",
    )
    assert np.allclose(color.affine, nb.load(base / "FLAIR.nii.gz").affine)
    assert all(np.count_nonzero(np.asarray(color.dataobj)[ch]) > 10000 for ch in "RGB")
