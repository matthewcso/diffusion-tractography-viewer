# Common Cross-Sectional Medical Imaging Viewer Guide (`MedView Core`)

A reusable, zero-dependency front-end architecture (`medview-core.css` + `medview-core.js`) for CT and MRI cross-sectional imaging demos with first-class automatic segmentation visibility and OHIF-inspired workstation ergonomics.

---

## 1. Key Governance Principles (Mandatory Across All Builds)

Apply these governance principles when integrating MedView Core with an imaging backend.

1. **Modality-Specific Window/Level Presets**:
   - Configure `modality: "MRI"` or `modality: "CT"` on `MedViewShell`.
   - **Never** include CT Hounsfield-unit windows (`CT Brain`, `CT Soft Tissue`, `CT Lung / Airway`, `CT Bone`) in an MRI viewer.
   - **Always** include CT windows in CT viewers (defaulting to the clinically appropriate window, e.g., Lung/Airway for chest/airway CT). Presets provide `window` and `level` in HU. Set the display range to `level ± window / 2` using the scan's HU-scaled values. MRI presets adjust the selected series' own calibrated range.
2. **True Sequences Only — Never Fake Windowings as Series**:
   - The left **`Series`** rail (never titled `"Base Image Maps"`) must list **only actual acquired or derived imaging sequences/maps** present in the dataset (e.g., `FLAIR` alone when only FLAIR exists; `FLAIR`, `Color FA`, `DWI`, `b0`, `FA`, `MD`, `AD`, `RD` for diffusion MRI).
   - **Never** fabricate extra series entries that are merely different window/level settings of the same sequence.
3. **Series Types Only — No Series Descriptions or Badges**:
   - Display **only the concise series type** (e.g., `FLAIR`, `DWI`, `FA`, `CT Chest`) alongside its compact half-height (`~54px`) thumbnail.
   - Do **not** add series description subtitles or decorative modality badges inside `Series` cards.
   - Create each thumbnail from its own series. When full volumes load on demand, ship compact source-derived previews to avoid adding full-volume requests to startup. Collapse Series initially when it contains one image. Allow users to expand it. At tablet and phone widths, display multiple cards in a horizontally scrollable strip so the list leaves room for all four viewports.
4. **Canonical Segmentation Names Only & Mutual Exclusion**:
   - Display **concise canonical names only** on segmentation rows — **never** add subtitle descriptions under segmentation items (e.g., Diffusion MRI: `Tractography`, `SynthSeg`; Regional FLAIR: `Macrostructural Damage`, `Microstructural Integrity`, `SynthSeg`, `Harvard-Oxford`).
   - Primary segmentation overlays are **mutually exclusive**: enabling one segmentation layer automatically disables competing segmentation overlays (e.g., turning `Tractography` ON turns `SynthSeg` OFF, and vice versa) so labels never muddy each other.
   - Texture overlays (such as MAD/MII) are treated identically to segmentations (toggle + right-side options chevron + 40% default opacity + searchable ROI/band list).
5. **Universal Click-to-Highlight-and-Jump for All Segmentation Labels**:
   - Clicking **any** label, bundle, or band in **any** segmentation map MUST:
     1. Auto-enable that segmentation layer (and master toggle) if currently off.
     2. Visually **highlight/isolate** the selected ROI/bundle/band (dimming non-selected labels to ~15% opacity or isolating the bundle/band).
     3. **Jump the crosshair** directly to an in-ROI voxel nearest the 3D centroid of that structure and update `SELECTED SEGMENT` and bottom coordinates.
   - Clicking the active label again (or `All labels`) restores full un-isolated visibility.
6. **Top Bar Placement & Anti-Clutter Chrome**:
   - Place the **Patient Selector Dropdown** at the **top-left** (with `Upload patient` at the bottom of the dropdown if uploads are supported), OHIF tools centered, and the **yellow `Methodology` button** (`#eab308`, dark text) at the **top-right**.
   - **Never** include an OHIF logo/button, forward/backward (Undo/Redo) arrows, or ad-hoc shortcut buttons (`Hipp ROI`, `Scale`, `3D only`, duplicate `Crosshairs`).
   - Patient button text must truncate strictly within its container (`min-width: 0; max-width: 260px`) and the toolbar must wrap cleanly onto a second row below `960px` so subject labels and tools **never** overlap.
7. **Fixed-Position Portal Dropdowns (Never Clip Inside Toolbars)**:
   - The wrapping toolbar uses `overflow-x: auto` at `960px` and below. Mount dropdowns as body-level `position: fixed; z-index: 9999` overlays, anchor them from `triggerBtn.getBoundingClientRect()`, clamp them to an 8px viewport margin, and allow internal scrolling when the available height is shorter than the menu. Verify the anchors after resize and scroll.
8. **Default 4-Pane Layout Everywhere + Mobile Touch Gestures**:
   - Always default to **4-pane (`multi_3d`)** on **both desktop and mobile**: Axial top-left, Coronal top-right, Sagittal bottom-left, 3D bottom-right, with **crosshairs ON**.
   - **Double-click (desktop) / Double-tap (mobile)** any viewport or quadrant maximizes it full-size within the viewer; double-click/tap again restores 4-pane.
   - **Pinch-to-zoom (mobile)** zooms smoothly on both 2D slices and 3D viewports via `shell.wireTouchGestures(...)` with `touch-action: none` on `.mv-pane-canvas-host`, canceling single-finger scroll/rotate whenever a second finger (`e.isPrimary === false`) touches down. Use one gesture owner per viewport and exclude canceled pointers from tap detection.
   - Test touch-generated compatibility mouse events. A synthetic `dblclick` after the touch double-tap must not toggle the layout again.
9. **Smooth Clinical Window/Level on Right-Drag & W/L Tool (No Selection Boxes)**:
   - **Left-click + drag** scrolls slices by default (switches when Zoom, Pan, W/L, or an Annotation/Eraser tool is selected).
   - **Right-click + drag** (and **left-click + drag** when the W/L tool is active) MUST always perform **smooth continuous clinical Window/Level** (horizontal = level/center, vertical = window/width) with `contextmenu` suppressed and live HUD readout updates.
   - **Critical NiiVue rule**: Disable NiiVue's built-in `dragModes.contrast` (which draws a yellow/red ROI selection box instead of smooth window/leveling). Set `dragMode: none` by default and intercept right-click and W/L-tool `mousedown` in the **capture phase** to update `volumes[0].cal_min` / `cal_max` smoothly via `requestAnimationFrame` + `updateGLVolume()`.
   - **Reset** must restore default 4-pane layout, default W/L (`cal_min`/`cal_max`), zoom/pan, and crosshair position.
10. **Minimizable Left (`Series`) & Right (`Segmentations`) Rails**:
    - Both rails must be independently scrollable (`overflow-y: auto`) and minimizable to their respective edges (`34px` vertical strip on desktop with expand chevron at the top; `36px` horizontal header bar on mobile).
    - Clicking anywhere on a collapsed rail re-expands it; the header collapse chevron button MUST call `e.stopPropagation()` so collapsing does not immediately bubble and re-expand the rail.
    - Top slot of `Segmentations` is always **`SELECTED SEGMENT`** (live hover or crosshair readout) — never an `IMAGE -> FLAIR` selector.
11. **Full-Bleed Single-Canvas Host Rule (`singleCanvasHost: true`)**:
    - Backends that render all 4 MPR + 3D quadrants inside a **single WebGL canvas** (such as NiiVue) MUST pass `singleCanvasHost: true`, `backColor: [0, 0, 0, 1]`, `multiplanarEqualSize: true`, `isCornerOrientationText: false`, and attach a `ResizeObserver` calling `resizeListener()`.
    - Never apply a 2×2 CSS grid (`.layout-multi_3d`) onto a single-canvas host — doing so squishes the entire 4-panel viewer into 1/4 of the stage.
12. **Viewport Box Fill, Narrow-Pane HUD Discipline & Text Annotations**:
    - Every viewport tile must fill its box on `#000000` with crisp quadrant dividers and per-pane OHIF HUD overlays (`AXIAL`, `CORONAL`, `SAGITTAL`, `3D TRACTS` / `3D RENDER`, compact slice index `20/46`, W/L).
    - Keep 3D titles concise and slice counters compact (`20/46`, `129/256`) with `9px` mobile HUD typography so top-left titles **never** collide with top-right slice or angle readouts at `960px` split-pane or `390px` mobile.
    - Text annotations (`Annotation` arrow tool) must work via either click or drag on every 2D/MPR viewport using an inline modal (never `window.prompt()`), paired with an **Eraser** tool.
13. **Real Acquisition & Extracted Parameters Only — Zero Extraneous Metrics**:
    - Bottom `IMAGE METRICS` must show genuine **acquisition parameters** (dataset/source, scanner, matrix size, voxel size) and **real extracted/live parameters** (parcellation volumes/Dice, texture biomarkers, crosshair coordinates, targeted ROI/tract).
    - If no additional extracted parameters exist for a dataset or local upload, **do not invent filler rows** (never pad columns with UI state such as active base map, opacity percentages, radiological convention labels, or `"Local NIfTI"` status strings).
   - Use pointer-appropriate gesture hints and let them wrap separately from the metrics status at phone widths.
14. **Preserve Existing 3D Engines & Taste / Anti-Clutter Rule**:
    - Preserve each demo's authentic 3D engine (e.g., 3D tractography streamlines/voxel clouds in Diffusion MRI; NiiVue WebGL volume rendering in FLAIR biomarkers; 3D bronchial tree mesh in airway CT).
    - Never add decorative badges, unrequested marketing copy, or filler cards. Every pixel must serve clinical image inspection, segmentation clarity, or quantitative readout.
   - Verify label focus in the rendered 3D view. A mesh renderer may ignore vertex alpha, so validate the shader behavior or isolate the geometry explicitly. Frame the anatomy at the default camera so branching remains legible.
15. **Data Provenance and Load Failures**
   - Show the original public example or an explicit loading error. Give any synthetic fixture a distinct name and provenance. Serve example assets relative to the deployed entry point and validate the full set of files in the package. A patient or series switch supersedes pending requests for the previous selection. Keep labels and metrics consistent with the image visible on screen.
16. **Data-Driven Labels and Physical Coordinates**
   - Derive the list and available controls from the layers shipped with the active example. Compute the centroid from all voxels in the selected ROI, then select the closest voxel that belongs to it. Use physical distance for anisotropic spacing, and map the voxel using the displayed volume and overlay geometry. If a label has no voxels, surface that state and leave the position unchanged. Register annotations with the patient, series, plane, and slice, and use the renderer's image transform when projecting them across zoom or layout changes. Retain the original per-series acquisition information and upload processing.
17. **Treat Display Data as Text**
   - Put names from manifests and lookup tables, uploaded filenames, annotation text, and metric values into text nodes and validated DOM properties. The Methodology HTML and optional shell icons are for authored markup. Give invalid uploads and unreachable example assets an explicit status, and preserve any local-only data handling.
18. **One Source for Independently Deployable Viewers**
   - Update the shared CSS, JavaScript, and guide in the MedView Core project, then run `python sync_viewers.py` and `python sync_viewers.py --check`. Keep runtime asset versions in each entry point current. Include both runtime assets in the Pages allowlist and portable builds. Use packaged assets and system fonts or packaged fonts so the main viewer can load when only the static host is reachable. Verify each packaging entry point using only the files it will actually ship.

---

## 2. Architecture & Reusable Files

Drop two files into any static demo (`docs/` or `public/`):

| File | Responsibility |
| :--- | :--- |
| `medview-core.css` | Dark-navy OHIF workstation tokens, single sticky top bar, fixed-position overlay dropdowns (`z-index: 9999`), collapsible scrollable `Series` & `Segmentations` rails, 2×2 / 1×3 / 1×1 / single-canvas-host stage grids, right-edge vertical slice scrubbers, responsive narrow-pane HUD sizing, and bottom image metrics strip. |
| `medview-core.js` | `MedView.MedViewShell` (patient dropdown + optional upload, OHIF tools + Eraser, modality-filtered W/L presets, fixed-portal dropdown positioning, layout selector, crosshairs toggle, transforms/cine, yellow top-right `Methodology` button, collapsible rails, selected-segment live banner, searchable labelmaps, `wireTouchGestures` for double-tap & pinch-to-zoom) and `MedView.AnnotationEngine` (2D calibrated measurements + inline text modal + eraser + keyboard undo/redo). |

---

## 3. Programmatic Integration API

```html
<link rel="stylesheet" href="medview-core.css" />
<div id="medview-root"></div>
<script src="medview-core.js"></script>
<script>
const shell = new MedView.MedViewShell({
  root: "#medview-root",
  title: "Diffusion MRI & Tractography",
  modality: "MRI",         // "MRI" (no CT windows) or "CT" (includes CT windows)
  singleCanvasHost: false, // set true for single-canvas WebGL engines like NiiVue
  patients: [
    { id: "05", label: "sub-05", sub: "Healthy control" },
    { id: "02", label: "sub-02", sub: "Glioma · WHO grade II" },
  ],
  supportsUpload: false,   // set true to render "Upload patient" at bottom of patient dropdown
  uploadLabel: "Upload patient (.nii / .nii.gz)",
  baseMaps: [
    { id: "flair", name: "FLAIR" }, // Series type ONLY — no descriptions or badges
    { id: "fa", name: "FA" },
  ],
  segmentations: [
    {
      id: "tract",
      name: "Tractography", // Canonical name ONLY — no subtitle descriptions
      enabled: true,
      opacity: 0.4,         // Mandatory default: 40%
      allowAllOption: true,
      labelSearchPlaceholder: "tracts (e.g. Corticospinal, CC)",
      getLabels: () => myLabels, // [{ id, name, title, color, search }]
      renderCustom: (slotEl, segState) => { /* optional mode toggles, sliders */ },
    },
  ],
  mmPerPixel: (planeId, minDimPx) => 192 / minDimPx,
  onPatientChange: (patientId) => loadPatient(patientId),
  onUploadRequest: () => fileInput.click(),
  onBaseMapChange: (mapId) => switchBaseMap(mapId),
  onLayoutChange: (layoutId) => applyLayout(layoutId),
  onToolChange: (toolId) => { /* scroll | zoom | pan | wl | length | ... | eraser */ },
  onCrosshairsChange: (isOn) => redraw(),
  onWLPreset: (preset) => applyWL(preset.contrast, preset.levelShift),
  onTransform: (action) => { /* invert | flipH | flipV | rotate90 | cineStep */ },
  onReset: () => resetAll(),
  onCapture: () => exportSnapshotPng(),
  onMasterSegToggle: (on) => redraw(),
  onSegToggle: (segId, enabled) => toggleMutuallyExclusiveSeg(segId, enabled),
  onSegOpacity: (segId, opacity) => redraw(),
  onSegLabelSelect: (segId, labelId, labelObj) => highlightAndJumpToROI(segId, labelId, labelObj),
  onCameraPreset: (azEl) => set3DCamera(azEl),
});
</script>
```

### Key Runtime Methods

- `shell.els.stage` — Mount 2D/3D `<section class="mv-pane">` viewports (or a full-bleed single-canvas container when `singleCanvasHost: true`) here.
- `shell.wireScrubber(scrubberEl, () => ({ min, max }), (val) => setSlice(val))` and `shell.updateScrubberThumb(scrubberEl, val, min, max)` — Binds the OHIF-style right-edge vertical slice scrollbar on each 2D pane.
- `shell.annotations.registerCanvas(planeId, annotCanvasEl, () => currentSliceIndex)` — Enables all OHIF measurement tools (`Length`, `Bidirectional`, `Annotation`, `Ellipse`, `Rectangle`, `Circle`, `Freehand ROI`, `Spline ROI`, `Angle`, and `Eraser`) on any 2D viewport.
- For anatomy-aligned annotations, pass `{ fromCanvasPoint, toCanvasPoint }` as a fourth argument. The first converts normalized viewport coordinates to a stable image point and the second projects it back into the current viewport. Return `null` for invalid geometry. Calibrate measurements using the current render scale from `mmPerPixel(planeId, minDimensionPx, widthPx, heightPx)`.
- Set `transformActions` to the action IDs implemented by the backend. Include a display transform only when the backend can keep labels, crosshairs, and measurements aligned. Update orientation letters and use the inverse of the display transform for pointer picking and annotations.
- `shell.wireTouchGestures(el, { onDoubleTap, onPinchZoom })` — Binds mobile double-tap maximize/restore and two-finger pinch-to-zoom on any 2D or 3D viewport.
- `shell.toggleMaximize(paneLayoutId)` — Call on viewport `dblclick` / mobile double-tap to expand any pane full-size and restore on second double-click/tap.
- `shell.setSelectedSegment({ name, color })` — Updates the `SELECTED SEGMENT` readout at the top of the right panel on mouseover or crosshair hit. Pass `null` when nothing is hovered/targeted or segmentations are off.
- `shell.thumbCanvases.get(mapId)` — 64×64 `<canvas>` inside each compact `Series` card for live axial preview rendering.
- `shell.setMetrics(statusText, columns)` — Populates the bottom `IMAGE METRICS` panel.
- `shell.setMethodologyHTML(html)` — Populates the full-page Methodology view toggled by the yellow top-right `Methodology` button.

---

## 4. Adapting Specific Viewer Backends (Known Pitfalls & Solutions)

### A. Custom 2D/3D Canvas Engine (e.g., `diffusion-tractography-viewer`)
- Pass `modality: "MRI"`, `singleCanvasHost: false`.
- Mount 4 `<section class="mv-pane">` elements inside `shell.els.stage` in DOM order: `axial`, `coronal`, `sagittal`, `model` (3D).
- Preserve the existing 3D tractography engine (`draw3` / `paths` / `drawVoxelCloud`) in the bottom-right quadrant.
- In `pointerdown` handlers, guard `if (e.isPrimary === false) { drag = null; return; }` so two-finger pinch-to-zoom never conflicts with single-finger drag-scroll or 3D rotation.
- Enforce mutual exclusion in `onSegToggle` between `Tractography` and `SynthSeg` via `shell.syncSegState(...)`.

### B. NiiVue WebGL Engine (e.g., `rsna2025-flair-biomarkers-demo`)
- Pass `modality: "MRI"`, `singleCanvasHost: true`.
- Initialize NiiVue with `backColor: [0, 0, 0, 1]`, `multiplanarEqualSize: true`, `isCornerOrientationText: false`, `dragAndDropEnabled: false`, `dragMode: niivue.DRAG_MODE ? niivue.DRAG_MODE.none : 0`.
- **Right-click & W/L-tool override**: Never leave `dragMode` on `dragModes.contrast` (it draws a selection box instead of smooth W/L). Suppress `contextmenu` and intercept `mousedown` in the **capture phase** (`true`) on the canvas wrapper for `e.button === 2` or `(e.button === 0 && shell.state.activeTool === "wl")` to smoothly adjust `volumes[0].cal_min` and `cal_max` on `mousemove` (throttled via `requestAnimationFrame` + `nvMain.updateGLVolume()` + HUD refresh).
- **Volume dimensions & coordinate jumps**. Confirm dimension and layout APIs against the installed NiiVue release. Match voxel index order to the loaded data array and convert the chosen voxel from its source grid to displayed fraction and physical coordinates. Verify using a known voxel in each orientation.
- **Custom 2×2 quadrant order**: Enforce Axial TL, Coronal TR, Sagittal BL, 3D Render BR via `nv.setCustomLayout([...])`, paired with a 4-quadrant HTML OHIF HUD overlay and `ResizeObserver` calling `nvMain.resizeListener()`.

### C. CT Airway / Bronchial Tree Demos (e.g., `bronatlas_airway_demo`)
- Pass `modality: "CT"` so CT Brain, Soft Tissue, Lung/Airway, and Bone presets appear automatically in the top-bar W/L menu.
- List only true CT reconstructions in `Series` (series type only, no descriptions).
- List the actual published airway and lobe layers using canonical names and the 40% default opacity. Use searchable labels for present structures, highlight and jump on selection, and keep primary layers mutually exclusive. If an older CT viewer lacks a 3D asset, derive its view from a published segmentation and retain the CT renderer for cross-sections.

---

## 5. Mandatory Pre-Delivery Verification Checklist (For Next Agents)

Before returning any new or migrated viewer to the user, agents MUST run automated headless-browser checks **and** visually inspect screenshots across **4 viewports** (`1440×900` desktop, `960×780` split-pane, `768×1024` tablet, `390×844` mobile):

- [ ] **Zero JS exceptions** and **zero horizontal overflow** (`scrollWidth <= innerWidth + 1`) at all 4 viewports.
- [ ] **Top bar**: Patient selector top-left, tools centered, yellow `Methodology` top-right, zero overlap between top-left / center / top-right at `1440px`, `960px`, `768px`, and `390px`.
- [ ] **Dropdown overlays**: Opening `Layout`, `Window/Level`, `Annotations`, `Reset/Transforms`, and `Patient` at `960×780` (wrapped 2-row toolbar) and `390×844` renders every menu as `position: fixed` floating cleanly over the stage without clipping or off-screen overflow.
- [ ] **Modality W/L check**: MRI viewers contain zero CT presets; CT viewers contain CT presets.
- [ ] **Right-click W/L check**: Right-click + drag smoothly updates W/L values and image contrast with **zero selection box** drawn mid-drag; Reset restores default W/L and 4-pane layout.
- [ ] **Default 4-pane & mobile gestures**: Fresh load at `390×844` opens in 4-pane (`multi_3d`); double-tap maximizes and restores; two-finger pinch zooms cleanly.
- [ ] **Collapsible rails**: Left rail is titled `Series` (zero `"Base Image Maps"` text, no descriptions/badges); both `Series` and `Segmentations` collapse to edge strips (or compact bars on mobile), expand the stage, and re-expand on click.
- [ ] **Panel defaults and resizing**: Start Series collapsed when it contains one image. Keep it expandable. Verify that the Segmentations panel can be resized horizontally using its left edge or keyboard arrows on desktop and touch layouts.
- [ ] **Segmentations**: Zero subtitle descriptions; primary layers are mutually exclusive; clicking any label/bundle/band auto-enables, highlights, and jumps the crosshair to the ROI.
- [ ] **Annotations & HUD**: `Annotation` arrow tool opens the inline text modal and draws labels; `Eraser` removes them; quadrant titles (`AXIAL`, `CORONAL`, `SAGITTAL`, `3D`) never collide with slice or angle readouts on `960px` or `390px`.
- [ ] **Metrics**: Bottom `IMAGE METRICS` contains only real acquisition parameters and real extracted values (zero filler rows).
- [ ] **Assets and patient state**. Test a real packaged example over the expected HTTP entry point and exercise supported uploads and offline builds. Block the network for offline checks. Simulate a missing asset and a quick patient switch to verify image, labels, measurements, and provenance remain consistent. Check a displayed ROI target in the underlying mask.
- [ ] **Annotation geometry**. While an annotation tool is selected, verify right-drag W/L still works. Verify a mark stays on the same image location across layout and zoom and is hidden when viewing a different exam or slice.
