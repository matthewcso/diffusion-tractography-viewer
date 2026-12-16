[Open the live demo on GitHub Pages](https://matthewcso.github.io/diffusion-tractography-viewer/)

# Diffusion MRI and tractography

Visualization of white matter tracts in the human brain. For mostly personal use; I take no responsibility.

The tract segmentation was performed by [TractSeg](https://github.com/MIC-DKFZ/TractSeg) ([Wasserthal, Neher & Maier-Hein, 2018](https://doi.org/10.1016/j.neuroimage.2018.07.070)) with structural segmentation by [SynthSeg](https://github.com/BBillot/SynthSeg) ([Billot et al., 2023](https://doi.org/10.1016/j.media.2023.102789)). Nonstandard anatomy is intentionally included for visualization purposes and may be incorrect (for example, ds004910 has a large meningioma abutting the right cerebellar hemisphere).

Otherwise, the remainder of this demo and README was created by an AI coding tool (GPT 6.3 Astra) and may contain errors.

![Simultaneous SynthSeg and segmented fiber overlays](docs/preview.png)

## Open the viewer

GitHub Pages publishes the viewer and five processed OpenNeuro examples listed in [the deployment workflow](.github/workflows/pages.yml). Changes to the viewer on `main` redeploy automatically. The initial download contains FLAIR and the paths used by the three tractography modes. Other images, anatomical labels and bundle masks load as you use them.

To run a local copy, serve the `docs` directory with `python -m http.server 8000 --directory docs` and open [localhost on port 8000](http://localhost:8000). For a single file you can open offline, run `python 07_offline.py` and open `results/final/MRI_viewer.html`. The offline file contains all five scans and unpacks layers as you use them.

## Explore a scan

Choose a scan and view in the top bar. Click a location to move the other planes and identify the anatomical region and tract at the crosshairs. Scroll or drag vertically to change slices. Right-drag adjusts brightness. Drag the tractogram to rotate it and scroll to zoom. On phones the default view is Axial; larger screens default to MPR + 3D.

- **Image** switches among FLAIR, mean DWI at b = 800, b0, direction-encoded color FA, FA, MD, AD and RD. These are display images. Quantitative maps are retained locally.
- **Tractography** and **SynthSeg** have independent visibility and opacity. The default is 40% tract opacity. Enable SynthSeg to add anatomical labels at 30% opacity.
- **Tract segmentation** starts selected, with a minimum length of 65 mm. Hover over a path on a slice or in 3D to see the bundle name and side. Left and right counterparts share a color. Select a bundle to isolate its paths and center the slices on its mask. “Mask only” means no sampled path has that assignment.
- **RGB tracts** colors each segment by direction. Red indicates left–right, green anterior–posterior and blue superior–inferior.
- **RGB voxel** combines the directions of all sampled paths passing through each 1.5 mm cell. Its color shows the dominant axis and its brightness reflects directional agreement. Changing the minimum length updates both the slice overlays and the 3D view in all three modes.

## Data and provenance

This dataset was obtained from the OpenNeuro database. Ye Wu, Xiaoming Liu, Yunzhi Huang, Tao Zhou and Fan Zhang released [ds004910 v1.0.1](https://doi.org/10.18112/openneuro.ds004910.v1.0.1) under CC0. See the [study and preprocessing methods](https://doi.org/10.1038/s41597-024-03013-9). These five public examples are sub-05, sub-02, sub-03, sub-06 and sub-15, all session 01. The viewer takes each diagnosis or healthy control designation from the group column of the [OpenNeuro participant table](https://s3.amazonaws.com/openneuro.org/ds004910/participants.tsv?versionId=c78hPl9OCISGfsELifI95x_CR0LZmrMA). The models do not infer diagnoses.

The viewer displays the original FLAIR intensities without skull stripping and retains the study’s anonymization. It uses the registered FLAIR geometry and the authors’ SynthSeg labels. Reconstruction uses the corrected DWI, rotated gradients and diffusion mask. The viewer uses a 192 mm cube aligned to the FLAIR axes, with labels sampled by nearest neighbor. Slice numbers start at 1 on this display grid. Viewer packages contain 8-bit images, bit-packed masks and sampled streamlines. They omit original imaging headers, raw scans and demographic tables.

The visual design and anatomical color table are adapted from the supplied FLAIR viewer. The project follows the supplied manuscript repo kit. Word templates and local study data remain outside Git. The matching blank original and working Word files were initialized by the kit. The viewer does not require a manuscript.

## Reconstruction and inference

1. A weighted linear fit of log signal estimates the tensor using the four near-zero volumes and 20 diffusion directions through 1,600 s/mm². The MD, AD and RD volumes use mm²/s. The direction map uses the absolute principal eigenvector weighted by FA. Tracking uses a smoothed, FA-weighted orientation field, bidirectional midpoint integration, 0.75 mm steps, a 30° turn limit and a 30–210 mm length window.
2. Stage 03 estimates up to three peaks using a custom regularized multi-shell spherical deconvolution with even harmonic degrees through 4. All 36 diffusion-weighted volumes contribute. The peak vectors are represented in RAS physical axes on the LAS diffusion grid.
3. Stage 04 exports the [TractSeg 2.10](https://github.com/MIC-DKFZ/TractSeg) deep-supervision U-Net with [official pretrained weights](https://zenodo.org/records/3518348). Stage 05 runs 144 × 144 slices along all three axes using ONNX Runtime QNN and the Hexagon HTP backend. It averages the sigmoid probabilities and thresholds at 0.5. The code checks the runtime profile for CPU fallback. See [execution evidence](docs/inference.json). A PyTorch reference slice checks numerical agreement only. SynthSeg was supplied by the dataset, and tensor fitting, peak generation and tracking use the CPU.
4. TractSeg predicts 72 overlapping masks. A separate display rule assigns the bundle covering the largest fraction of a streamline, requiring at least 60% coverage. Commissural assignments require a midline crossing. Specific callosal subdivisions take precedence over the aggregate label. RGB tracts and RGB voxel use the same sample of 12,000 paths per scan. Segmentation adds extra paths to improve visibility of small bundles. Sampling uses seed 382.
5. RGB voxel estimates the principal axis of the local streamline tangents by summing their outer products. This gives identical results for forward and reverse directions. The largest eigenvalue divided by the trace controls brightness. Color FA uses the diffusion tensor directly and remains available in the Image menu.

**Research use only.** Crossing fibers, pathology, partial coverage and registration error can affect predictions. A colored path is an estimate, and a missing path does not establish anatomical absence. This adaptation has no clinical validation.

## Reproduce the local project

The viewer needs no Python installation. The processing workflow was tested with Python 3.12 on Windows ARM64, a Snapdragon X Plus NPU and MinGW g++. The published weights, Python dependencies and original MRI files are downloaded separately. Use the project root as the working directory.

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
.venv/Scripts/python.exe -m pip install --no-deps TractSeg==2.10
.venv/Scripts/python.exe 00_build_combined_data.py
.venv/Scripts/python.exe 01_download.py
New-Item -ItemType Directory -Force results/intermediate
g++.exe -static -O3 utils/track.cpp -o results/intermediate/track.exe
foreach ($id in '05','02','03','06','15') {
  .venv/Scripts/python.exe 02_reconstruct.py $id
  .venv/Scripts/python.exe 03_peaks.py $id
}
.venv/Scripts/python.exe 04_export.py
.venv/Scripts/python.exe 05_segment.py
foreach ($id in '05','02','03','06','15') {
  .venv/Scripts/python.exe 06_package.py $id
}
Copy-Item results/intermediate/evidence.json docs/inference.json
.venv/Scripts/python.exe 07_offline.py
.venv/Scripts/python.exe 08_imaging_exports.py
.venv/Scripts/python.exe -m pytest -q
```

Stage 00 runs the kit’s offline Shush scan on the public manifest. Stage 01 verifies file checksums. The optional `MRI_SOURCE` environment variable overrides `data/raw/ds004910`. Use a clean intermediate folder when changing the source dataset. For browser regression testing, install Playwright 1.66.0 with Chromium and run `python tests/browser_check.py`. The optional variables `CHROMIUM_PATH` and `VIEWER_HTML` select the browser executable and a portable HTML build. Set `VIEWER_URL` to test a hosted copy.

## Scientific files

Stage 08 writes each case to `results/final/imaging/sub-XX/` on the corrected diffusion grid. Open `Tracts.trk` with the matching `Mean_b0.nii.gz` or `FLAIR.nii.gz`. The scalar streamline property `bundle_id` uses 0 for unassigned paths and 1–72 in the order of `bundles.json`. The last axis of `TractSeg_72.nii.gz` follows that same list. `SynthSeg.nii.gz` uses the label values in [the color table](docs/lut.json). `RGB_voxel_65mm.nii.gz` uses every reconstructed path at least 65 mm long on the diffusion grid. It can differ from the interactive map, which uses sampled paths on the display grid. The full-resolution files, checkpoints, execution traces and manuscript copies stay local and are excluded from the repository.
