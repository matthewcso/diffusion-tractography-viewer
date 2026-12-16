"""Estimate up to three RAS-oriented fODF peaks from the multi-shell DWI."""

import os, sys

os.environ["OPENBLAS_NUM_THREADS"] = "2"
from pathlib import Path
import numpy as np
from scipy.special import sph_harm_y
from scipy.spatial import ConvexHull

case = sys.argv[1]
out = Path("results/intermediate") / case
root = Path(os.environ.get("MRI_SOURCE", "data/raw/ds004910"))
stem = str(root / f"derivatives/dwipreproc/sub-{case}/ses-01/dwi/sub-{case}_ses-01_dwi")
b = np.loadtxt(stem + ".bvals")
g = np.loadtxt(stem + ".bvecs").T
mask = np.load(out / "mask.npy")
signal = np.load(out / "data.npy", mmap_mode="r")


# Symmetric sampling of the sphere. The first half contains one vertex per axis.
def sphere(n):
    z = (np.arange(n) + 0.5) / n
    a = np.arange(n) * 2.399963229728653
    return np.c_[np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z]


def sh(v):
    phi = np.arctan2(v[:, 1], v[:, 0])
    theta = np.arccos(v[:, 2].clip(-1, 1))
    return np.stack(
        [
            sph_harm_y(l, abs(m), theta, phi).imag * np.sqrt(2)
            if m < 0
            else sph_harm_y(l, m, theta, phi).real * (np.sqrt(2) if m else 1)
            for l in [0, 2, 4]
            for m in range(-l, l + 1)
        ],
        1,
    )


u = sphere(724)
Y = sh(u)
dw = b > 50
# Axisymmetric response with axial/radial diffusivities of 1.7/0.25 x 10^-3 mm²/s.
R = np.exp(-b[dw, None] * (0.00025 + 0.00145 * (g[dw] @ u.T) ** 2))
A = R @ Y / len(u)
reg = np.diag([0.0001] + [0.001] * 5 + [0.003] * 9)
op = np.linalg.solve(A.T @ A + reg, A.T)
v = sphere(200)
B = sh(v)
edges = ConvexHull(np.r_[v, -v]).simplices % len(v)
neighbours = [set() for _ in v]
for tri in edges:
    for j in tri:
        neighbours[j].update(set(tri) - {j})
idx = np.array(
    [
        list(x) + [j] * (max(map(len, neighbours)) - len(x))
        for j, x in enumerate(neighbours)
    ]
)
# Iterative nonnegativity regularization in spherical harmonic space.
P = sh(sphere(60))
penalty = np.linalg.inv(A.T @ A + reg + 0.030 * (P.T @ P) / len(P))
peaks = np.zeros((len(signal), 9), "f4")
for a in range(0, len(signal), 4096):
    sl = slice(a, a + 4096)
    sig = signal[sl]
    base = sig[:, ~dw].mean(1, keepdims=True)
    S = np.clip(sig[:, dw] / np.maximum(base, 60), 0, 1.1)
    c = S @ op.T
    rhs = S @ A
    for it in range(7):
        c = (rhs + 0.030 / len(P) * np.maximum(c @ P.T, 0) @ P) @ penalty
    fod = c @ B.T
    local = np.ones_like(fod, dtype=bool)
    for ix in idx.T:
        local &= fod >= fod[:, ix]
    amp = np.maximum(0, fod - c[:, 0:1] * 0.282095)
    amp[~local] = 0
    mx = amp.max(1)
    for k in range(3):
        ix = amp.argmax(1)
        val = amp[np.arange(len(ix)), ix]
        conf = np.where(
            (val >= 0.16 * mx) & (val > 0.10) & (base[:, 0] > 100),
            np.minimum(val / 3, 1.4),
            0,
        )
        peaks[sl, k * 3 : k * 3 + 3] = v[ix] * conf[:, None] * [-1, 1, 1]
        amp[np.abs(v[ix] @ v.T) > 0.82] = 0
data = np.zeros(mask.shape + (9,), "f4")
data[mask] = peaks
np.save(out / "peaks.npy", data)
print(case, "peaks", np.count_nonzero(peaks[:, ::3], axis=0), flush=True)
