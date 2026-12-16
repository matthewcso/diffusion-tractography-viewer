import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
from pathlib import Path
import numpy as np, nibabel as nb, scipy.ndimage as ndi

import sys, subprocess

case = sys.argv[1]
assert case in ("05", "02", "03", "06", "15")
out = Path("results/intermediate") / case
out.mkdir(exist_ok=True, parents=True)
src = Path(os.environ.get("MRI_SOURCE", "data/raw/ds004910"))
pre = src / f"derivatives/dwipreproc/sub-{case}/ses-01/dwi"
stem = str(pre / f"sub-{case}_ses-01_dwi")
img = nb.load(stem + ".nii.gz")
mask = nb.load(stem + "_mask.nii.gz").get_fdata(dtype="f4") > 0
b = np.loadtxt(stem + ".bvals")
g = np.loadtxt(stem + ".bvecs").T
assert len(b) == len(g) == img.shape[-1] and np.linalg.det(img.affine[:3, :3]) < 0
print(
    "mask",
    mask.sum(),
    np.argwhere(mask).min(0),
    np.argwhere(mask).max(0),
    np.unique(b, return_counts=True),
)


def save(x, n):
    im = nb.Nifti1Image(x, img.affine)
    im.header.set_xyzt_units("mm")
    nb.save(im, out / (n + ".nii.gz"))


if not all(
    (out / k).exists() for k in ["data.npy", "Mean_b0.nii.gz", "Mean_DWI_b800.nii.gz"]
):
    a = np.asanyarray(img.dataobj)
    for v, n in [(b < 50, "Mean_b0"), (b == 800, "Mean_DWI_b800")]:
        m = a[..., v].mean(-1)
        save(m, n)
        print(n, np.percentile(m[mask], [0, 1, 10, 50, 90, 99, 100]))
    np.save(out / "data.npy", a[mask])
    del a
data = np.load(out / "data.npy")
sel = b <= 1601
b[b < 50] = 0
x, y, z = g[sel].T
X = np.c_[
    np.ones(len(x)),
    -b[sel, None]
    * np.stack([x * x, y * y, z * z, 2 * x * y, 2 * x * z, 2 * y * z], 1)
    * 0.001,
]
print("design", X.shape, np.linalg.matrix_rank(X), np.linalg.cond(X))
fa = np.zeros(mask.shape, "f4")
v = np.zeros((*mask.shape, 3), "f4")
w = np.zeros((mask.sum(), 3), "f4")
vec = np.zeros_like(w)
for start in range(0, len(data), 12000):
    sl = slice(start, start + 12000)
    logs = np.log(np.maximum(data[sl][:, sel], 1.0)).astype("f8")
    pred = logs @ np.linalg.pinv(X).T @ X.T
    wt = np.exp(2 * (pred - pred.max(1, keepdims=True)))
    xtw = X.T * wt[:, None, :]
    co = np.linalg.solve(xtw @ X, xtw @ logs[..., None])[..., 0]
    t = co[:, [[1, 4, 5], [4, 2, 6], [5, 6, 3]]]
    a, u = np.linalg.eigh(t)
    w[sl] = a.clip(0)
    vec[sl] = u[:, :, 2]
fa[mask] = np.sqrt(
    1.5
    * ((w - w.mean(1, keepdims=True)) ** 2).sum(1)
    / np.maximum((w * w).sum(1), 1.0e-12)
)
v[mask] = vec
md = np.zeros_like(fa)
md[mask] = w.mean(1)
print(
    "fa",
    np.percentile(fa[mask], [1, 25, 50, 75, 90, 99, 100]),
    "md",
    np.percentile(md[mask], [1, 25, 50, 75, 90, 99, 100]),
)
save(fa, "FA")
save(md * 0.001, "MD_mm2_per_s")
np.save(out / "v.npy", v)
np.save(out / "mask.npy", mask)
rgb = np.rint(255 * np.abs(v) * fa[..., None]).astype("u1")
color = (
    np.ascontiguousarray(rgb)
    .view([("R", "u1"), ("G", "u1"), ("B", "u1")])
    .reshape(mask.shape)
)
save(color, "Direction_FA")
p = np.argwhere((fa > 0.38) & (md < 1.2))[::3]
unit = v[tuple(p.T)]
for sign in [[1, 1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, -1]]:
    q = unit * sign
    vals = []
    for k in [-2, 2]:
        ix = (p + q * k).T
        vec2 = np.array(
            [ndi.map_coordinates(v[..., i] * fa, ix, order=0) for i in range(3)]
        ).T
        vals.extend(np.abs((unit * vec2).sum(1)))
    print("alignment", sign, np.mean(vals))

for name, values in [("AD", w[:, 2]), ("RD", w[:, :2].mean(1))]:
    mm = np.zeros_like(fa)
    mm[mask] = values * 0.001
    save(mm, name + "_mm2_per_s")
assert np.allclose(w.mean(1), (w[:, 2] + 2 * w[:, :2].mean(1)) / 3, atol=1e-5)
assert mask.shape == (160, 160, 96) and nb.aff2axcodes(img.affine) == ("L", "A", "S")
del data
nd = ndi
n = nb


def read(s):
    return n.load(out / (s + ".nii.gz")).get_fdata(dtype="f4")


f = read("FA").clip(0, 1)
m = np.load(out / "mask.npy")
v = np.load(out / "v.npy")
b = read("Mean_b0")
d = read("MD_mm2_per_s") * 1000
valid = (
    nd.binary_erosion(m, iterations=2)
    & (b > 150)
    & (d > 0.38)
    & (d < 1.28)
    & (f < 0.99)
)
ix = np.where(valid)
tensor = np.empty((len(ix[0]), 3, 3), "f4")
for j in range(3):
    for k in range(j + 1):
        tensor[:, j, k] = tensor[:, k, j] = nd.gaussian_filter(
            v[..., j] * v[..., k] * valid * f, 0.70
        )[ix]
w, u = np.linalg.eigh(tensor)
p = np.zeros_like(v)
p[ix] = u[:, :, 2]
sf = nd.gaussian_filter(f * valid, 0.70)
coh = (w[:, 2] - w[:, 1]) / np.maximum(w.sum(1), 1.0e-6)
sf[~valid] = 0
sf[ix] *= np.clip(coh / 0.43, 0, 1)
print("seed voxels", np.sum(sf >= 0.34), "tracking voxels", np.sum(sf >= 0.2))
np.concatenate([p, sf[..., None]], -1).astype("<f4").tofile(out / "field.bin")

exe = Path("results/intermediate/track.exe").resolve()
subprocess.run([exe], cwd=out, check=True)
