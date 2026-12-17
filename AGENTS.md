# Diffusion tractography viewer repo guide

Keep numbered processing stages at the root, shared Python logic under `utils/`, and the public GitHub Pages viewer under `docs/`.

## Processing and reproducibility

- Keep the numbered stages in order: download, reconstruction, peaks, export, segmentation, packaging, offline build, and imaging exports. Raw OpenNeuro downloads stay in `data/` and processed intermediates in `results/intermediate/`; full-resolution imaging exports in `results/final/imaging/` stay local.
- Pin dependencies in `requirements.txt` and preserve deterministic seeds and sampling settings used by the viewer packages.
- The GitHub Pages site publishes only the viewer files and processed public OpenNeuro examples under `docs/`. Keep raw scans, checkpoints, full-resolution derivatives, credentials, and internal notes out of version control.
- Describe data access and licensing in `README.md`. The viewer is for research visualization only and has no clinical validation.

## Viewer changes

- Update the cache-busting query strings in `docs/index.html` when changing viewer JavaScript or CSS. The deployment allowlist and `06_offline.py` must include both MedView Core assets alongside the local viewer adapter.
- Run `pytest` after changing packaging, viewer data, or tests.
- Run `python tests/browser_check.py` after changing the viewer. Use `VIEWER_URL` to check the hosted GitHub Pages copy and `VIEWER_HTML` to check the offline build.
