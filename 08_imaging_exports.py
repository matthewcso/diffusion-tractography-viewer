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
        a = ndi.affine_transform(
            f.get_fdata(dtype="f4"),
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
