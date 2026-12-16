"""Export all paths and all predicted masks in preprocessed DWI coordinates."""

from pathlib import Path
import numpy as np
import nibabel as nb
import scipy.ndimage as ndi
import shutil, os, json, sys
from nibabel.streamlines import Tractogram, TrkFile

root = Path(os.environ.get("MRI_SOURCE", "data/raw/ds004910"))


def export(case):
    out = Path("results/intermediate") / case
    dest = Path("results/final/imaging") / ("sub-" + case)
    dest.mkdir(parents=True, exist_ok=True)
    im = nb.load(out / "FA.nii.gz")
    for f in out.glob("*.nii.gz"):
        shutil.copyfile(f, dest / f.name)
    lab = np.load(out / "bundles.npy")
    anatomy = root / f"derivatives/anatpreproc/sub-{case}/anat"
    for pattern, name, order in [
        ("*synthseg*.gz", "SynthSeg", 0),
        ("*FLAIR_.nii.gz", "FLAIR", 1),
    ]:
        f = nb.load(next(anatomy.glob(pattern)))
        source = (
            nb.load(next((root / f"sub-{case}/ses-01/anat").glob("*_FLAIR.nii.gz")))
            if name == "FLAIR"
            else f
        )
        assert source.shape == f.shape
        a = ndi.affine_transform(
            source.get_fdata(dtype="f4"),
            np.linalg.inv(f.affine) @ im.affine,
            output_shape=im.shape,
            order=order,
        )
        if order == 0:
            a = a.astype("u1")
        nb.save(nb.Nifti1Image(a, im.affine), dest / (name + ".nii.gz"))
    mask = np.unpackbits(lab, axis=3)
    nb.save(nb.Nifti1Image(mask, im.affine), dest / "TractSeg_72.nii.gz")
    assert (mask.sum((0, 1, 2)) == np.load(out / "bundle_counts.npy")).all()
    del mask
    shutil.copyfile("docs/bundles.json", dest / "bundles.json")
    p = np.fromfile(out / "tracks.bin", "<f4")
    idx = p.view("<i4")
    paths = []
    i = 0
    while i < len(p):
        n = int(idx[i])
        paths.append(p[i + 1 : i + 1 + 3 * n].reshape(n, 3))
        i += 3 * n + 1
    # Full-resolution tract orientation image at the default 65 mm cutoff.
    # Tangent outer products are invariant to reversing a streamline.
    axes = nb.load(next(anatomy.glob("*FLAIR_.nii.gz"))).affine[:3, :3]
    R = (axes / np.linalg.norm(axes, axis=0)).T @ im.affine[:3, :3] / 1.5
    moments = np.zeros((*im.shape, 6), dtype="f4")
    for start in range(0, len(paths), 2000):
        lines = [s for s in paths[start : start + 2000] if (len(s) - 1) * 0.75 >= 65]
        if not lines:
            continue
        q = np.concatenate([s[:-1] for s in lines])
        t = np.concatenate([s[1:] for s in lines]) - q
        ind = tuple(np.rint(q + 0.5 * t).astype(int).T)
        x, y, z = (t @ R.T / 0.75).T
        np.add.at(moments, ind, np.stack([x * x, y * y, z * z, x * y, x * z, y * z], 1))
    hit = moments[..., :3].sum(-1) > 0
    T = moments[hit][:, [[0, 3, 4], [3, 1, 5], [4, 5, 2]]]
    vals, vecs = np.linalg.eigh(T)
    rgb = np.zeros((*im.shape, 3), "u1")
    gain = np.clip(vals[:, 2] / vals.sum(1), 0, 1)
    rgb[hit] = np.rint(255 * np.abs(vecs[:, :, 2]) * gain[:, None]).astype("u1")
    packed = rgb.view([("R", "u1"), ("G", "u1"), ("B", "u1")]).reshape(im.shape)
    nb.save(nb.Nifti1Image(packed, im.affine), dest / "RGB_voxel_65mm.nii.gz")
    labels = np.load(out / "streamline_labels.npy")
    h = TrkFile.create_empty_header()
    h["dimensions"] = im.shape
    h["voxel_sizes"] = im.header.get_zooms()
    h["voxel_to_rasmm"] = im.affine
    h["voxel_order"] = "".join(nb.aff2axcodes(im.affine))
    tract = Tractogram(
        paths,
        data_per_streamline={"bundle_id": labels.astype("f4")[:, None]},
        affine_to_rasmm=im.affine,
    )
    file = dest / "Tracts.trk"
    TrkFile(tract, header=h).save(str(file))
    del tract, paths, p
    t = nb.streamlines.load(str(file))
    assert np.array_equal(t.tractogram.data_per_streamline["bundle_id"].ravel(), labels)
    assert np.allclose(t.header["voxel_to_rasmm"], im.affine)
    print(case, len(labels), "paths", np.count_nonzero(labels), "assigned", flush=True)


for case in sys.argv[1:] or ["05", "02", "03", "06", "15"]:
    export(case)
