# Diffusion MRI and tractography

**[Open the live five-scan demo](https://matthewcso.github.io/diffusion-tractography-viewer/)**

GitHub Pages publishes the four browser files and five processed OpenNeuro examples listed in [the deployment workflow](.github/workflows/pages.yml). The site is public. Changes to the viewer on `main` redeploy automatically.

Open **[docs/index.html](docs/index.html)** from a local checkout in a recent browser. Keep the files in `docs/examples/` beside the viewer. The viewer works offline and loads one scan at a time. To create a portable HTML file containing all five scans, run `python 07_offline.py`. The default output is `results/final/MRI_viewer.html`.

![Simultaneous SynthSeg and segmented fiber overlays](docs/preview.png)

## Explore a scan

Choose a scan and view in the top bar. Click a location to move the other planes and identify the anatomical region. Scroll or drag vertically to change slices. Right-drag adjusts brightness. Drag the tractogram to rotate it and scroll to zoom.

- **Image** switches among FLAIR, mean DWI at b = 800, b0, direction-encoded color FA, FA, MD, AD and RD. These are display images. Quantitative maps are retained locally.
- **Tractography** and **SynthSeg** have independent visibility and opacity. The default is 40% tract opacity. Enable SynthSeg to add anatomical labels at 30% opacity.
- **Standard** colors streamlines by local direction. Red indicates left–right, green anterior–posterior and blue superior–inferior.
- **Tract segmentation** colors paths by assigned bundle. Select a bundle to isolate the paths, center the slices on its mask and toggle the mask. “Mask only” means no eligible streamline was assigned. Minimum length affects the displayed paths in all views.

## Data and provenance

This dataset was obtained from the OpenNeuro database. Ye Wu, Xiaoming Liu, Yunzhi Huang, Tao Zhou and Fan Zhang released [ds004910 v1.0.1](https://doi.org/10.18112/openneuro.ds004910.v1.0.1) under CC0. See the [study and preprocessing methods](https://doi.org/10.1038/s41597-024-03013-9). These five public examples are sub-05, sub-02, sub-03, sub-06 and sub-15, all session 01. The collection includes both clinical participants and healthy volunteers. This is a demonstration sample with no clinical outcome analysis.

The viewer uses the authors’ corrected DWI, rotated gradients, diffusion mask, brain-extracted FLAIR and [SynthSeg](https://surfer.nmr.mgh.harvard.edu/fswiki/SynthSeg) labels. FLAIR and SynthSeg are aligned through the published derivative affines. The viewer uses a 192 mm cube aligned to the FLAIR axes, with labels sampled by nearest neighbor. Slice numbers start at 1 on this display grid. Viewer packages contain 8-bit images, bit-packed masks and sampled streamlines. They omit original imaging headers, raw scans and demographic tables.

The visual design and anatomical color table are adapted from the supplied FLAIR viewer. The project follows the supplied manuscript repo kit. Word templates and local study data remain outside Git. The matching blank original and working Word files were initialized by the kit. The viewer does not require a manuscript.

## Reconstruction and inference

1. A weighted linear fit of log signal estimates the tensor using the four near-zero volumes and 20 diffusion directions through 1,600 s/mm². The MD, AD and RD volumes use mm²/s. The direction map uses the absolute principal eigenvector weighted by FA. Tracking uses a smoothed, FA-weighted orientation field, bidirectional midpoint integration, 0.75 mm steps, a 30° turn limit and a 30–210 mm length window.
2. Stage 03 estimates up to three peaks using a custom regularized multi-shell spherical deconvolution with even harmonic degrees through 4. All 36 diffusion-weighted volumes contribute. The peak vectors are represented in RAS physical axes on the LAS diffusion grid.
3. Stage 04 exports the [TractSeg 2.10](https://github.com/MIC-DKFZ/TractSeg) deep-supervision U-Net with [official pretrained weights](https://zenodo.org/records/3518348). Stage 05 runs 144 × 144 slices along all three axes using ONNX Runtime QNN and the Hexagon HTP backend. It averages the sigmoid probabilities and thresholds at 0.5. The code checks the runtime profile for CPU fallback. See [execution evidence](docs/inference.json). A PyTorch reference slice checks numerical agreement only. SynthSeg was supplied by the dataset, and tensor fitting, peak generation and tracking use the CPU.
4. TractSeg predicts 72 overlapping masks. A separate display rule assigns the bundle covering the largest fraction of a streamline, requiring at least 60% coverage. Commissural assignments require a midline crossing. Specific callosal subdivisions take precedence over the aggregate label. Standard view samples 12,000 paths per scan. Segmentation adds extra paths to improve visibility of small bundles. Sampling uses seed 382.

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

Stage 00 runs the kit’s offline Shush scan on the public manifest. Stage 01 verifies file checksums. The optional `MRI_SOURCE` environment variable overrides `data/raw/ds004910`. Use a clean intermediate folder when changing the source dataset. For browser regression testing, install Playwright 1.66.0 with Chromium and run `python tests/browser_check.py`. The optional variables `CHROMIUM_PATH` and `VIEWER_HTML` select the browser executable and a portable HTML build.

## Scientific files

Stage 08 writes each case to `results/final/imaging/sub-XX/` on the corrected diffusion grid. Open `Tracts.trk` with the matching `Mean_b0.nii.gz` or `FLAIR.nii.gz`. The scalar streamline property `bundle_id` uses 0 for unassigned paths and 1–72 in the order of `bundles.json`. The last axis of `TractSeg_72.nii.gz` follows that same list. `SynthSeg.nii.gz` uses the label values in [the color table](docs/lut.json). The full-resolution files, checkpoints, execution traces and manuscript copies stay local and are excluded from the repository.
