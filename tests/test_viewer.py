"""Validate all packed examples without a browser or a local model installation."""

from pathlib import Path
import json, gzip, struct
from utils.viewer_assets import ASSETS, MASKS, PREVIEW_ASSET, PREVIEW_MAPS, read_core
import numpy as np, pytest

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
    assert all(
        r[0].startswith(("sub-", "derivatives/")) and ".." not in r[0] for r in rows
    )
    assert len(json.loads((DOCS / "bundles.json").read_text())) == 72


@pytest.mark.parametrize("case", IDS)
def test_data(case):
    folder = DOCS / f"examples/sub-{case}"
    d, core = read_core(folder / "core.bin")
    assert set(d) == {"id", "transform", "standard", "counts", "sizes", "version"}
    assert d["id"] == case and d["standard"] == 12000 and d["version"] == 1
    assert np.isfinite(d["transform"]).all()
    assert set(d["sizes"]) == {"flair", "lines", *ASSETS}

    def get(key):
        packed = core[key] if key in core else (folder / (key + ".bin")).read_bytes()
        assert len(packed) == d["sizes"][key]
        return np.frombuffer(gzip.decompress(packed), dtype="u1")

    for k in ["b0", "dwi", "fa", "md", "ad", "rd", "dec", "flair", "labels"]:
        x = get(k)
        assert len(x) == (
            192**3
            if k in ["labels", "flair"]
            else 160 * 160 * 96 * (3 if k == "dec" else 1)
        )
        assert x.max() > 0
    preview = np.frombuffer(
        gzip.decompress((folder / f"{PREVIEW_ASSET}.bin").read_bytes()), dtype="u1"
    )
    sizes = [64**2 * (3 if name == "dec" else 1) for name in PREVIEW_MAPS]
    frames = np.split(preview, np.cumsum(sizes)[:-1])
    assert len(preview) == sum(sizes) and all(frame.max() > 0 for frame in frames)
    axis = 191 - 3 * np.arange(64)
    x, y = np.meshgrid(axis, axis)
    assert np.array_equal(frames[0], get("flair").reshape((192,) * 3)[x, y, 96].ravel())
    assert set(np.unique(get("labels"))) <= set(
        json.loads((DOCS / "lut.json").read_text())["I"]
    )
    centers = {}
    for key in MASKS:
        packed = get(key)
        assert len(packed) == 160 * 160 * 96 // 8
        if key in ("mask-01", "mask-02", "mask-15", "mask-16"):
            mask = np.unpackbits(packed).reshape(160, 160, 96)
            assert np.count_nonzero(mask) > 100
            centers[key] = mask.nonzero()[0].mean()
    for left, right in [("mask-01", "mask-02"), ("mask-15", "mask-16")]:
        assert centers[left] > centers[right]  # LAS grid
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
