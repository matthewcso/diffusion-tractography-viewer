"""Pack display-only derivatives as one offline, lazy-loaded script per case."""

import os, sys, struct, json, base64, gzip
from pathlib import Path
import numpy as np, nibabel as nb, scipy.ndimage as ndi

case = sys.argv[1]
root = Path(os.environ.get("MRI_SOURCE", "data/raw/ds004910"))
out = Path("results/intermediate") / case
anat = root / f"derivatives/anatpreproc/sub-{case}/anat"
fl = nb.load(next(anat.glob("*FLAIR_.nii.gz")))
seg = nb.load(next(anat.glob("*synthseg.nii.gz")))
ref = nb.load(out / "FA.nii.gz")
mask = np.load(out / "mask.npy")
assert nb.aff2axcodes(fl.affine) == ("R", "A", "S")
# Use the anatomical axes and a symmetric field of view centered on brain tissue.
center = nb.affines.apply_affine(ref.affine, ndi.center_of_mass(mask))
H = np.eye(4)
H[:3, :3] = fl.affine[:3, :3] / np.linalg.norm(fl.affine[:3, :3], axis=0)
H[:3, 3] = center - H[:3, :3] @ np.array([96, 96, 97])
to_disp = np.linalg.inv(H) @ ref.affine


def resample(im, order):
    return ndi.affine_transform(
        im.get_fdata(dtype="f4"),
        np.linalg.inv(im.affine) @ H,
        output_shape=(192,) * 3,
        order=order,
    )


# The registered FLAIR derivative retains the acquisition voxel grid and
# supplies the transform to diffusion space. Sample the original intensities.
raw = nb.load(next((root / f"sub-{case}/ses-01/anat").glob("*_FLAIR.nii.gz")))
assert raw.shape == fl.shape and nb.aff2axcodes(raw.affine) == nb.aff2axcodes(fl.affine)
orig = raw.get_fdata(dtype="f4")
registered = fl.get_fdata(dtype="f4")
inside = registered > np.percentile(registered, 97) * 0.1
assert np.corrcoef(orig[inside][::7], registered[inside][::7])[0, 1] > 0.8
F = resample(nb.Nifti1Image(orig, fl.affine), 1)
del orig, registered, inside
L = resample(seg, 0).astype("u1")
assert 0 < np.count_nonzero(L) < 3000000
assert np.isin(np.unique(L), json.loads(Path("docs/lut.json").read_text())["I"]).all()


def norm(x, mx):
    return np.rint(x * (255 / mx)).clip(0, 255).astype("u1")


def encoded(data):
    return base64.b64encode(
        gzip.compress(
            memoryview(np.ascontiguousarray(data)).cast("B"), compresslevel=4, mtime=0
        )
    ).decode("ascii")


pkg = dict(
    id=case,
    flair=encoded(norm(F, np.percentile(F[L > 0], 99.8) * 1.05)),
    labels=encoded(L),
    transform=np.linalg.inv(to_disp)[:3].ravel().tolist(),
)
del F, L
for k, n, mx in [
    ("b0", "Mean_b0", None),
    ("dwi", "Mean_DWI_b800", None),
    ("fa", "FA", 0.85),
    ("md", "MD_mm2_per_s", 0.002),
    ("ad", "AD_mm2_per_s", 0.0025),
    ("rd", "RD_mm2_per_s", 0.002),
]:
    a = nb.load(out / (n + ".nii.gz")).get_fdata(dtype="f4")
    # Keep the original field of view for b0 and mean DWI.
    pkg[k] = encoded(norm(a, mx or np.percentile(a[mask], 99.2) * 1.08))
fa = ref.get_fdata(dtype="f4")
V = np.load(out / "v.npy")
dec = np.abs(V @ (to_disp[:3, :3] / 1.5).T.astype("f4")) * fa[..., None]
pkg["dec"] = encoded(norm(dec, 0.82))
bun = np.load(out / "bundles.npy")
pkg["masks"] = encoded(bun)
p = np.fromfile(out / "tracks.bin", "<f4")
idx = p.view("<i4")
paths = []
i = 0
while i < len(p):
    n = int(idx[i])
    paths.append(p[i + 1 : i + 1 + 3 * n].reshape(n, 3))
    i += 3 * n + 1
labels = np.zeros(len(paths), "u2")
# Assign one display label by path coverage. Avoid generic CC competing with CC subdivisions.
for start in range(0, len(paths), 1500):
    batch = paths[start : start + 1500]
    lens = np.array(list(map(len, batch)))
    ix = np.r_[0, lens.cumsum()[:-1]]
    pp = np.concatenate(batch)
    ijk = np.rint(pp).astype("i4")
    hits = np.unpackbits(bun[tuple(ijk.T)], axis=1)
    coverage = np.add.reduceat(hits, ix, axis=0, dtype="i4") / lens[:, None]
    x = pp[:, 0]
    cross = (np.minimum.reduceat(x, ix) < 77) & (np.maximum.reduceat(x, ix) > 82)
    coverage[~cross, 4:12] = 0
    coverage[~cross, 45] = 0
    coverage[coverage[:, 5:12].max(1) >= 0.60, 45] = 0
    best = coverage.argmax(1)
    confidence = coverage.max(1)
    labels[start : start + len(batch)] = np.where(confidence >= 0.6, best + 1, 0)
np.save(out / "streamline_labels.npy", labels)
rng = np.random.default_rng(382)
standard = rng.permutation(len(paths))[:12000]
# Retain fine bundles in the 3D selection even when they are rare in the full sample.
available = np.ones(len(paths), bool)
available[standard] = False
added = []
for k in range(1, 73):
    candidates = np.where((labels == k) & available)[0]
    added.extend(
        rng.permutation(candidates)[: max(0, 170 - np.sum(labels[standard] == k))]
    )
added = np.asarray(added, dtype=int)
select = np.r_[standard, added]
buf = bytearray()
for j in select:
    path = paths[j]
    n = len(path)
    xy = path[np.r_[0 : n - 1 : 3, n - 1]]
    xyz = xy @ to_disp[:3, :3].T + to_disp[:3, 3]
    assert np.all((xyz > 0) & (xyz < 192))
    buf.extend(struct.pack("<HHH", len(xyz), n - 1, int(labels[j])))
    buf.extend(np.rint(xyz * 128).astype("<u2").tobytes())
pkg["lines"] = encoded(np.frombuffer(buf, "u1"))
pkg["standard"] = len(standard)
pkg["counts"] = np.bincount(labels[select], minlength=73).tolist()
dest = Path(f"docs/examples/sub-{case}.js")
dest.write_text(
    "window.acceptScan(" + json.dumps(pkg, separators=(",", ":")) + ");",
    encoding="utf-8",
)
print(
    case,
    len(paths),
    len(select),
    sum(pkg["counts"][1:]),
    np.count_nonzero(pkg["counts"][1:]),
    dest.stat().st_size,
    flush=True,
)
