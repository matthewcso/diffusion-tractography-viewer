"use strict";

(function () {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rad = Math.PI / 180;

  // State
  let pos = [96, 96, 106]; // [Sagittal X, Coronal Y, Axial Z]
  let az = 55,
    el = 15,
    zoom3d = 1;
  let zoom2d = 1,
    panX = 0,
    panY = 0;
  let contrast = 1.0,
    levelShift = 0;
  let invertGray = false,
    flipH = false,
    flipV = false,
    rot90 = 0;
  let tr,
    vol = {},
    starts = [],
    ranges = [];
  let ready = false,
    handle = 0;
  let activePlane = 2; // 2=axial, 1=coronal, 0=sagittal
  let activeViewport = "axial";
  let segmented = true,
    voxelMode = false;
  let chosenBundle = 0,
    chosenSynthLabel = 0;
  let minLength = 65,
    showMask = false;
  let visiblePathCount = 0;
  let voxelCache = null;

  const views = ["sa", "co", "ax"]; // 0=sagittal, 1=coronal, 2=axial
  const planeIds = ["sagittal", "coronal", "axial"];
  const orientations = [
    ["S", "P", "I", "A"], // top, right, bottom, left in the untransformed view
    ["S", "L", "I", "R"],
    ["A", "L", "P", "R"],
  ];
  const scans = ["05", "02", "03", "06", "15"];

  const BASE_MAPS = [
    { id: "flair", name: "FLAIR" },
    { id: "dec", name: "Color FA" },
    { id: "dwi", name: "DWI" },
    { id: "b0", name: "b0" },
    { id: "fa", name: "FA" },
    { id: "md", name: "MD" },
    { id: "ad", name: "AD" },
    { id: "rd", name: "RD" },
  ];

  // Lookup tables & palettes
  const lmap = {};
  for (let i = 0; i < LUT.I.length; i++) {
    lmap[LUT.I[i]] = {
      name: LUT.labels[i].replaceAll("-", " ").replace("*", ""),
      rgb: [LUT.R[i], LUT.G[i], LUT.B[i]],
    };
  }

  const palette = [[0, 0, 0]];
  for (let i = 1; i <= 72; i++) {
    const sameSide =
      BUNDLES.indexOf(BUNDLES[i - 1].replace(/_right$/, "_left")) + 1;
    const h = (sameSide * 137.508) % 360;
    palette.push(
      [0, 4, 2].map((t) => {
        const k = (t + h / 30) % 12;
        return Math.round(
          255 * (0.62 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
        );
      }),
    );
  }
  const rgbStr = (i) => "rgb(" + palette[i].join(",") + ")";

  const tractNames = {
    AF: "Arcuate fasciculus",
    ATR: "Anterior thalamic radiation",
    CA: "Anterior commissure",
    CC: "Corpus callosum",
    CG: "Cingulum",
    CST: "Corticospinal tract",
    MLF: "Middle longitudinal fasciculus",
    FPT: "Frontopontine tract",
    FX: "Fornix",
    ICP: "Inferior cerebellar peduncle",
    IFO: "Inferior fronto-occipital fasciculus",
    ILF: "Inferior longitudinal fasciculus",
    MCP: "Middle cerebellar peduncle",
    OR: "Optic radiation",
    POPT: "Parieto-occipital pontine tract",
    SCP: "Superior cerebellar peduncle",
    SLF: "Superior longitudinal fasciculus",
    STR: "Superior thalamic radiation",
    UF: "Uncinate fasciculus",
    T: "Thalamic radiation",
    ST: "Striatal projection",
  };
  const regions = {
    PREF: "prefrontal",
    PREM: "premotor",
    PREC: "precentral",
    POSTC: "postcentral",
    PAR: "parietal",
    OCC: "occipital",
    FO: "fronto-orbital",
  };

  function longName(n) {
    let [stem, ...rest] = n.split("_");
    if (stem === "CC" && rest.length) {
      const part = [
        "",
        "Rostrum",
        "Genu",
        "Rostral body",
        "Anterior midbody",
        "Posterior midbody",
        "Isthmus",
        "Splenium",
      ][+rest[0]];
      return "Corpus callosum · " + part + " (CC " + rest[0] + ")";
    }
    return [tractNames[stem] || stem, ...rest.map((t) => regions[t] || t)].join(
      " · ",
    );
  }

  const picks = [0, 1, 2, 3].map(
    (i) => new Uint8Array(i === 3 ? 800 * 800 : 576 * 576),
  );

  async function unpack(bytes) {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // Build MedView Shell
  const tractLabels = BUNDLES.map((name, idx) => ({
    id: idx + 1,
    name: name.replaceAll("_", " "),
    title: longName(name),
    color: rgbStr(idx + 1),
    search: longName(name) + " " + name,
  }));

  const synthLabels = LUT.I.filter((id) => id !== 0).map((id) => ({
    id,
    name: lmap[id].name,
    title: `${id}: ${lmap[id].name}`,
    color: `rgb(${lmap[id].rgb.join(",")})`,
    search: `${id} ${lmap[id].name}`,
  }));

  const TRACT_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 3C14 3 8 21 22 21M2 9C10 9 14 15 22 15M2 21C14 21 9 3 22 3"/></svg>';
  const SYNTH_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4C8 0 4 5 5 8C1 8 1 16 5 16C4 21 9 23 12 19C15 23 20 21 19 16C23 16 23 8 19 8C20 5 16 0 12 4V19"/></svg>';

  const shell = new MedView.MedViewShell({
    root: "#medview-root",
    title: "Diffusion MRI & Tractography",
    modality: "MRI",
    patients: scans.map((s) => ({
      id: s,
      label: "sub-" + s,
      sub: DIAGNOSES[s] || "OpenNeuro ds004910",
    })),
    supportsUpload: false,
    baseMaps: BASE_MAPS,
    segmentations: [
      {
        id: "tract",
        name: "Tractography",
        icon: TRACT_ICON,
        enabled: true,
        opacity: 0.4,
        allowAllOption: true,
        labelSearchPlaceholder: "tracts (e.g. Corticospinal, CC)",
        getLabels: () => tractLabels,
        renderCustom: (slot) => {
          slot.innerHTML = `
            <div class="mv-pill-row" role="group" aria-label="Tractography mode">
              <button type="button" class="mv-mini-pill active" aria-pressed="true" data-tmode="segmented">Tract seg</button>
              <button type="button" class="mv-mini-pill" aria-pressed="false" data-tmode="standard">RGB tracts</button>
              <button type="button" class="mv-mini-pill" aria-pressed="false" data-tmode="voxel">RGB voxel</button>
            </div>
            <div style="margin-top:8px;">
              <div class="mv-field-row">
                <span>Minimum length</span>
                <span class="mv-field-val" id="mv-len-val">65 mm</span>
              </div>
              <input type="range" class="mv-slider" id="mv-len-slider" aria-label="Minimum length in mm" min="30" max="140" step="5" value="65" />
            </div>
            <label class="mv-checkbox-row" style="margin-top:6px;">
              <input type="checkbox" id="mv-show-mask" />
              <span>Show selected bundle mask</span>
            </label>
          `;
          slot.querySelectorAll("[data-tmode]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const mode = btn.dataset.tmode;
              segmented = mode === "segmented";
              voxelMode = mode === "voxel";
              clearLayerSelection("tract");
              enableSegmentation("tract");
              syncTractControls();
              updateModelTitle();
              showRequestedLayers();
              render();
            });
          });
          const lenSlider = slot.querySelector("#mv-len-slider");
          const lenVal = slot.querySelector("#mv-len-val");
          lenSlider.addEventListener("input", () => {
            minLength = +lenSlider.value;
            lenVal.textContent = minLength + " mm";
            render();
          });
          slot
            .querySelector("#mv-show-mask")
            .addEventListener("change", (e) => {
              showMask = e.target.checked;
              showRequestedLayers();
              slices();
            });
        },
      },
      {
        id: "synth",
        name: "SynthSeg",
        icon: SYNTH_ICON,
        enabled: false,
        opacity: 0.4,
        allowAllOption: true,
        singleColLabels: true,
        labelSearchPlaceholder: "regions (e.g. Hippocampus, Cortex)",
        getLabels: () =>
          synthLabels.filter(({ id }) => ready && vol.labelIds?.has(id)),
      },
    ],
    mmPerPixel: (_planeId, minDim) => 192 / Math.max(1, minDim) / zoom2d,
    onPatientChange: (id) => loadScan(id),
    onBaseMapChange: () => {
      contrast = 1;
      levelShift = 0;
      showRequestedLayers();
      render();
    },
    onLayoutChange: (layoutId) => applyStageVisibility(layoutId),
    onCrosshairsChange: () => slices(),
    onWLPreset: (p) => {
      contrast = p.contrast;
      levelShift = p.levelShift;
      slices();
    },
    onTransform: (action) => {
      if (!ready) return;
      if (action === "invert") invertGray = !invertGray;
      else if (action === "flipH") flipH = !flipH;
      else if (action === "flipV") flipV = !flipV;
      else if (action === "rotate90") rot90 = (rot90 + 90) % 360;
      else if (action === "cineStep") {
        pos[activePlane] = (pos[activePlane] + 1) % 192;
      }
      slices();
    },
    onReset: () => resetView(),
    onCapture: () => captureSnapshot(),
    onMasterSegToggle: () => {
      showRequestedLayers();
      slices();
    },
    onSegToggle: (segId, enabled) => {
      if (enabled) enableSegmentation(segId);
      else clearLayerSelection(segId);
      showRequestedLayers();
      updateModelTitle();
      render();
    },
    onSegOpacity: () => {
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(slices);
    },
    onSegLabelSelect: (segId, labelId) => {
      if (labelId) enableSegmentation(segId);
      if (segId === "tract") {
        chosenBundle = labelId ? Number(labelId) : 0;
        showMask = Boolean(chosenBundle);
        if (chosenBundle) {
          segmented = true;
          voxelMode = false;
        }
        syncTractControls();
        updateModelTitle();
      } else {
        chosenSynthLabel = labelId ? Number(labelId) : 0;
      }
      showRequestedLayers(Boolean(labelId));
      render();
    },
    onCameraPreset: (val) => {
      [az, el] = val.split(",").map(Number);
      zoom3d = 1;
      if (document.getElementById("pane-model").hidden)
        shell.setLayout("multi_3d");
      else render();
    },
  });

  // Load methodology content from template
  const tpl = document.getElementById("methodology-template");
  if (tpl) shell.setMethodologyHTML(tpl.innerHTML);

  // Mount 4 viewports in required order: Axial (TL), Coronal (TR), Sagittal (BL), 3D (BR)
  shell.els.stage.innerHTML = `
    <section class="mv-pane active-pane" id="pane-axial" data-pane="axial">
      <div class="mv-pane-canvas-host">
        <canvas class="mv-img-canvas" id="ax" width="576" height="576" aria-label="Axial plane"></canvas>
        <canvas class="mv-annot-canvas" id="annot-ax"></canvas>
        <div class="mv-hud mv-hud-tl"><span class="mv-hud-title">Axial</span><span class="mv-hud-sub" id="hud-base-ax">FLAIR</span></div>
        <div class="mv-hud mv-hud-tr" id="na">107 / 192</div>
        <div class="mv-hud mv-hud-bl" id="wl-ax">W: 255 L: 128</div>
        <span class="mv-orient mv-orient-t">A</span><span class="mv-orient mv-orient-b">P</span>
        <span class="mv-orient mv-orient-l">R</span><span class="mv-orient mv-orient-r">L</span>
      </div>
      <div class="mv-scrubber" id="scrub-ax" title="Drag to scroll Axial slices"><div class="mv-scrubber-track"></div><div class="mv-scrubber-thumb"></div></div>
    </section>

    <section class="mv-pane" id="pane-coronal" data-pane="coronal">
      <div class="mv-pane-canvas-host">
        <canvas class="mv-img-canvas" id="co" width="576" height="576" aria-label="Coronal plane"></canvas>
        <canvas class="mv-annot-canvas" id="annot-co"></canvas>
        <div class="mv-hud mv-hud-tl"><span class="mv-hud-title">Coronal</span><span class="mv-hud-sub" id="hud-base-co">FLAIR</span></div>
        <div class="mv-hud mv-hud-tr" id="nc">97 / 192</div>
        <div class="mv-hud mv-hud-bl" id="wl-co">W: 255 L: 128</div>
        <span class="mv-orient mv-orient-t">S</span><span class="mv-orient mv-orient-b">I</span>
        <span class="mv-orient mv-orient-l">R</span><span class="mv-orient mv-orient-r">L</span>
      </div>
      <div class="mv-scrubber" id="scrub-co" title="Drag to scroll Coronal slices"><div class="mv-scrubber-track"></div><div class="mv-scrubber-thumb"></div></div>
    </section>

    <section class="mv-pane" id="pane-sagittal" data-pane="sagittal">
      <div class="mv-pane-canvas-host">
        <canvas class="mv-img-canvas" id="sa" width="576" height="576" aria-label="Sagittal plane"></canvas>
        <canvas class="mv-annot-canvas" id="annot-sa"></canvas>
        <div class="mv-hud mv-hud-tl"><span class="mv-hud-title">Sagittal</span><span class="mv-hud-sub" id="hud-base-sa">FLAIR</span></div>
        <div class="mv-hud mv-hud-tr" id="ns">97 / 192</div>
        <div class="mv-hud mv-hud-bl" id="wl-sa">W: 255 L: 128</div>
        <span class="mv-orient mv-orient-t">S</span><span class="mv-orient mv-orient-b">I</span>
        <span class="mv-orient mv-orient-l">A</span><span class="mv-orient mv-orient-r">P</span>
      </div>
      <div class="mv-scrubber" id="scrub-sa" title="Drag to scroll Sagittal slices"><div class="mv-scrubber-track"></div><div class="mv-scrubber-thumb"></div></div>
    </section>

    <section class="mv-pane" id="pane-model" data-pane="three">
      <div class="mv-pane-canvas-host">
        <canvas class="mv-img-canvas" id="three" width="800" height="800" aria-label="3D Tractogram"></canvas>
        <div class="mv-hud mv-hud-tl"><span class="mv-hud-title" id="modelTitle">3D Tracts</span></div>
        <div class="mv-hud mv-hud-tr" id="angle">55° / 15°</div>
        <div class="mv-hud mv-hud-br" id="modelHint"></div>
      </div>
    </section>
  `;

  const $ = (id) => document.getElementById(id);
  const canvas3d = $("three");
  const loadingBar = document.createElement("progress");
  loadingBar.id = "loadingBar";
  loadingBar.setAttribute("aria-label", "Scan loading progress");
  const loadingDetail = document.createElement("span");
  loadingDetail.id = "loadingDetail";
  const retryLoad = document.createElement("button");
  retryLoad.id = "retryLoad";
  retryLoad.type = "button";
  retryLoad.className = "mv-mini-pill";
  retryLoad.textContent = "Retry";
  shell.els.loadingText.setAttribute("role", "status");
  shell.els.loading.append(loadingBar, loadingDetail, retryLoad);
  shell.segCards
    .get("synth")
    .card.querySelector(".mv-seg-expand-btn")
    .addEventListener("click", (event) => {
      if (event.currentTarget.getAttribute("aria-expanded") === "true")
        requestLayer("labels");
    });

  // Register annotation canvases
  views.forEach((id, index) => {
    const image = $(id);
    shell.annotations.registerCanvas(
      planeIds[index],
      $("annot-" + id),
      () => pos[index],
      {
        fromCanvasPoint: (point) => annotationToImage(image, point),
        toCanvasPoint: (point) => imageToAnnotation(image, point),
      },
    );
  });

  function applyStageVisibility(layoutId) {
    if (layoutId === "three" || planeIds.includes(layoutId))
      setActiveViewport(layoutId);
    else if (layoutId === "multi_row" && activeViewport === "three")
      setActiveViewport(planeIds[activePlane]);

    const panes = [
      { el: $("pane-axial"), id: "axial" },
      { el: $("pane-coronal"), id: "coronal" },
      { el: $("pane-sagittal"), id: "sagittal" },
      { el: $("pane-model"), id: "three" },
    ];
    panes.forEach((p) => {
      p.el.hidden = !(
        layoutId === "multi_3d" ||
        (layoutId === "multi_row" && p.id !== "three") ||
        layoutId === p.id
      );
    });
    render();
  }

  function updateModelTitle() {
    $("modelTitle").textContent = voxelMode ? "3D Voxels" : "3D Tracts";
  }

  function syncTractControls() {
    const selectedMode = segmented
      ? "segmented"
      : voxelMode
        ? "voxel"
        : "standard";
    document.querySelectorAll("[data-tmode]").forEach((button) => {
      const selected = button.dataset.tmode === selectedMode;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    $("mv-len-slider").value = minLength;
    $("mv-len-val").textContent = minLength + " mm";
    $("mv-show-mask").checked = showMask;
    $("mv-show-mask").disabled = !chosenBundle;
  }

  function clearLayerSelection(id) {
    if (id === "tract") {
      chosenBundle = 0;
      showMask = false;
      syncTractControls();
    } else {
      chosenSynthLabel = 0;
    }
    shell.syncSegState(id, { selectedLabel: null, refreshLabels: true });
  }

  function enableSegmentation(id) {
    const other = id === "tract" ? "synth" : "tract";
    clearLayerSelection(other);
    shell.syncSegState(other, { enabled: false });
    shell.syncSegState(id, { enabled: true });
    if (!shell.state.masterSegOn) shell.els.masterSeg.click();
  }

  function isSegActive(id) {
    return shell.state.masterSegOn && Boolean(shell.segStates.get(id)?.enabled);
  }
  function segOpacity(id) {
    return isSegActive(id) ? (shell.segStates.get(id)?.opacity ?? 0.4) : 0;
  }

  /* ------------------------------------------------------------------------
     Streamline & Voxel 3D/2D Rendering
     ------------------------------------------------------------------------ */
  function paths(image, mode, quick = false) {
    const w = image.width,
      data = image.data,
      zbuf = new Float32Array(w * w);
    zbuf.fill(-500);
    const hit = picks[mode];
    hit.fill(0);
    const a = az * rad,
      b = el * rad;
    const sa = Math.sin(a),
      ca = Math.cos(a),
      sb = Math.sin(b),
      cb = Math.cos(b);
    const scale = (w / 192) * (mode === 3 ? zoom3d : 1);
    let count = 0;

    for (let idx = 0; idx < starts.length; idx += quick ? 4 : 1) {
      let off = starts[idx],
        n = tr[off],
        len = tr[off + 1] * 0.75,
        lab = tr[off + 2];
      if (!segmented && idx >= vol.standard) break;
      if (segmented && (!lab || (chosenBundle && chosenBundle !== lab)))
        continue;
      if (
        len < minLength ||
        (mode !== 3 &&
          (ranges[idx * 6 + mode * 2] > pos[mode] + 3 ||
            ranges[idx * 6 + mode * 2 + 1] < pos[mode] - 3))
      )
        continue;
      count++;
      off += 3;
      let u, v, d, x, y, z;
      for (let j = 0; j < n; j++, off += 3) {
        let X = tr[off] / 128,
          Y = tr[off + 1] / 128,
          Z = tr[off + 2] / 128,
          U,
          V,
          D;
        if (mode === 3) {
          X -= 96;
          Y -= 96;
          Z -= 98;
          U = w / 2 + (-ca * X - sa * Y) * scale;
          V = w / 2 - (sa * sb * X - ca * sb * Y + cb * Z) * scale;
          D = -sa * cb * X + ca * cb * Y + sb * Z;
        } else {
          U = (191.5 - (mode === 0 ? Y : X)) * scale;
          V = (191.5 - (mode === 2 ? Y : Z)) * scale;
          D = (mode === 0 ? X : mode === 1 ? Y : Z) - pos[mode];
        }
        if (
          j &&
          (mode === 3 || (Math.min(d, D) <= 3 && Math.max(d, D) >= -3))
        ) {
          let dx = Math.abs(X - x),
            dy = Math.abs(Y - y),
            dz = Math.abs(Z - z);
          let s = 238 / Math.sqrt(dx * dx + dy * dy + dz * dz + 0.00001);
          let cr = dx * s + 14,
            cg = dy * s + dz * s * 0.18 + 11,
            cb1 = dz * s + dy * s * 0.12 + 12;
          if (segmented) [cr, cg, cb1] = palette[lab];
          let steps =
            Math.ceil(Math.max(Math.abs(U - u), Math.abs(V - v))) || 1;
          for (let k = 0; k <= steps; k++) {
            let t = k / steps,
              p = (u + t * (U - u)) | 0,
              q = (v + t * (V - v)) | 0,
              depth = d + t * (D - d);
            if (
              p < 0 ||
              p >= w - 1 ||
              q < 0 ||
              q >= w - 1 ||
              (mode !== 3 && Math.abs(depth) > 3)
            )
              continue;
            let light = mode === 3 ? 0.78 + depth * 0.004 : 1;
            for (let l = 0; l < 4; l++) {
              let ix = p + q * w + (l & 1) + (l >= 2 ? w : 0);
              if (zbuf[ix] >= depth) continue;
              zbuf[ix] = depth;
              if (lab) hit[ix] = lab;
              let c = ix * 4,
                br = (l === 0 ? 1.13 : l === 3 ? 0.72 : 0.96) * light;
              data[c] = br * cr;
              data[c + 1] = br * cg;
              data[c + 2] = br * cb1;
            }
          }
        }
        x = X;
        y = Y;
        z = Z;
        u = U;
        v = V;
        d = D;
      }
    }
    if (mode === 3 && !quick) {
      visiblePathCount = count;
      $("modelHint").textContent = count ? "" : "No matching paths";
    }
  }

  function buildVoxelField() {
    if (voxelCache?.cut === minLength && voxelCache.id === vol.id) return;
    const side = 128,
      lookup = new Uint32Array(side ** 3),
      active = [];
    const moments = new Float32Array(6 * side ** 3);
    for (let i = 0; i < vol.standard; i++) {
      const off = starts[i],
        n = tr[off];
      if (tr[off + 1] * 0.75 < minLength) continue;
      let h = off + 3;
      for (let j = 1; j < n; j++, h += 3) {
        const x = tr[h] / 128,
          y = tr[h + 1] / 128,
          z = tr[h + 2] / 128;
        let dx = tr[h + 3] / 128 - x,
          dy = tr[h + 4] / 128 - y,
          dz = tr[h + 5] / 128 - z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 0.001) continue;
        const samples = Math.ceil(len / 0.65),
          weight = 1 / (len * samples);
        for (let t = 0; t < samples; t++) {
          const f = (t + 0.5) / samples;
          const a = Math.floor((x + 0.5 + dx * f) / 1.5),
            b = Math.floor((y + 0.5 + dy * f) / 1.5),
            c = Math.floor((z + 0.5 + dz * f) / 1.5);
          if (a < 0 || a >= 128 || b < 0 || b >= 128 || c < 0 || c >= 128)
            continue;
          const key = (a * 128 + b) * 128 + c;
          if (!lookup[key]) {
            active.push(key);
            lookup[key] = active.length;
          }
          const r = 6 * (lookup[key] - 1);
          moments[r] += dx * dx * weight;
          moments[r + 1] += dy * dy * weight;
          moments[r + 2] += dz * dz * weight;
          moments[r + 3] += dx * dy * weight;
          moments[r + 4] += dx * dz * weight;
          moments[r + 5] += dy * dz * weight;
        }
      }
    }
    const rgb = new Uint8ClampedArray(3 * side ** 3);
    for (let i = 0; i < active.length; i++) {
      const o = i * 6,
        a = moments[o],
        b = moments[o + 1],
        c = moments[o + 2],
        d = moments[o + 3],
        e = moments[o + 4],
        f = moments[o + 5];
      let x = a >= b && a >= c ? 1 : 0,
        y = !x && b >= c ? 1 : 0,
        z = 1 - x - y;
      for (let step = 0; step < 12; step++) {
        const X = a * x + d * y + e * z,
          Y = d * x + b * y + f * z,
          Z = e * x + f * y + c * z;
        const q = 1 / Math.max(1e-10, Math.sqrt(X * X + Y * Y + Z * Z));
        x = X * q;
        y = Y * q;
        z = Z * q;
      }
      const gain =
        (255 *
          (x * x * a +
            y * y * b +
            z * z * c +
            2 * (x * y * d + x * z * e + y * z * f))) /
        (a + b + c);
      const k = 3 * active[i];
      rgb[k] = Math.abs(x) * gain;
      rgb[k + 1] = Math.abs(y) * gain;
      rgb[k + 2] = Math.abs(z) * gain;
    }
    voxelCache = { id: vol.id, cut: minLength, rgb, active };
  }

  function drawVoxelCloud(img) {
    buildVoxelField();
    picks[3].fill(0);
    const { rgb, active } = voxelCache,
      w = img.width,
      data = img.data;
    const zbuf = new Float32Array(w * w);
    zbuf.fill(-500);
    const ca = Math.cos(az * rad),
      sa = Math.sin(az * rad),
      cb = Math.cos(el * rad),
      sb = Math.sin(el * rad);
    const scale = (w / 192) * zoom3d,
      half = 0.75 * scale;
    for (const k of active) {
      const x = (k >> 14) * 1.5 + 0.25 - 96,
        y = ((k >> 7) & 127) * 1.5 + 0.25 - 96,
        z = (k & 127) * 1.5 + 0.25 - 98;
      const u = w * 0.5 + scale * (-ca * x - sa * y),
        v = w * 0.5 - scale * (sa * sb * x - ca * sb * y + cb * z);
      const depth = -sa * cb * x + ca * cb * y + sb * z;
      const x1 = Math.min(w - 1, Math.floor(u + half)),
        y1 = Math.min(w - 1, Math.floor(v + half));
      const x0 = Math.max(0, Math.ceil(u - half)),
        y0 = Math.max(0, Math.ceil(v - half));
      const lum = clamp(0.76 + depth * 0.004, 0.45, 1.05);
      for (let py = y0; py <= y1; py++)
        for (let px = x0; px <= x1; px++) {
          const i = py * w + px;
          if (zbuf[i] >= depth) continue;
          zbuf[i] = depth;
          const light = lum * (px === x1 || py === y1 ? 0.83 : 1);
          data[4 * i] = rgb[3 * k] * light;
          data[4 * i + 1] = rgb[3 * k + 1] * light;
          data[4 * i + 2] = rgb[3 * k + 2] * light;
        }
    }
  }

  function draw3(quick = false) {
    const ctx = canvas3d.getContext("2d");
    const im = ctx.createImageData(800, 800);
    new Uint32Array(im.data.buffer).fill(0xff000000);
    if (voxelMode) {
      drawVoxelCloud(im);
      $("modelHint").textContent = voxelCache.active.length
        ? ""
        : "No matching voxels";
    } else {
      paths(im, 3, quick);
    }
    ctx.putImageData(im, 0, 0);
    const angle =
      (Math.round(((az % 360) + 360) % 360) % 360) +
      "°/" +
      Math.round(el) +
      "°";
    $("angle").textContent =
      angle + (zoom3d === 1 ? "" : ` · ${zoom3d.toFixed(1)}×`);
  }

  function tri(X, Y, Z, arr, col, c) {
    if (X < 0 || Y < 0 || Z < 0 || X >= 159 || Y >= 159 || Z >= 95) return 0;
    const x = X | 0,
      y = Y | 0,
      z = Z | 0,
      fx = X - x,
      fy = Y - y,
      fz = Z - z;
    const j = ((x * 160 + y) * 96 + z) * col + c,
      dy = 96 * col,
      dx = 15360 * col;
    const a = arr[j] * (1 - fz) + arr[j + col] * fz,
      b = arr[j + dy] * (1 - fz) + arr[j + dy + col] * fz;
    const d = arr[j + dx] * (1 - fz) + arr[j + dx + col] * fz,
      e = arr[j + dx + dy] * (1 - fz) + arr[j + dx + dy + col] * fz;
    return (a * (1 - fy) + b * fy) * (1 - fx) + (d * (1 - fy) + e * fy) * fx;
  }

  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = 192;
  const small = scratch.getContext("2d");

  const composite = document.createElement("canvas");
  composite.width = composite.height = 576;
  const compCtx = composite.getContext("2d", { willReadFrequently: true });

  const bundleMaskKey = (b) => "mask-" + String(b).padStart(2, "0");

  function drawSlice(i) {
    const c = $(views[i]);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const u = i === 0 ? 1 : 0,
      v = i === 2 ? 1 : 2;
    const img = small.createImageData(192, 192),
      data = img.data;
    const baseKey = shell.state.activeBaseMap;
    const arr = vol[baseKey],
      m = vol.transform;
    if (!arr) {
      ctx.clearRect(0, 0, c.width, c.height);
      picks[i].fill(0);
      return;
    }
    picks[i].fill(0);
    const q = pos.slice();
    const alpha = segOpacity("synth");
    const fiber = segOpacity("tract");
    const mask =
      fiber > 0 &&
      segmented &&
      chosenBundle &&
      showMask &&
      vol[bundleMaskKey(chosenBundle)];
    const clr = palette[chosenBundle];

    for (let row = 0; row < 192; row++) {
      q[v] = 191 - row;
      for (let col = 0; col < 192; col++) {
        q[u] = 191 - col;
        const [x, y, z] = q,
          k = (x * 192 + y) * 192 + z,
          p = (row * 192 + col) * 4;
        let X, Y, Z, r, g, b;
        if (baseKey !== "flair" || mask) {
          X = m[0] * x + m[1] * y + m[2] * z + m[3];
          Y = m[4] * x + m[5] * y + m[6] * z + m[7];
          Z = m[8] * x + m[9] * y + m[10] * z + m[11];
        }
        if (baseKey === "dec") {
          r = tri(X, Y, Z, arr, 3, 0);
          g = tri(X, Y, Z, arr, 3, 1);
          b = tri(X, Y, Z, arr, 3, 2);
        } else {
          r = g = b = baseKey === "flair" ? arr[k] : tri(X, Y, Z, arr, 1, 0);
        }
        r = clamp((r - 128 + levelShift) * contrast + 128, 0, 255);
        g = clamp((g - 128 + levelShift) * contrast + 128, 0, 255);
        b = clamp((b - 128 + levelShift) * contrast + 128, 0, 255);
        if (invertGray && baseKey !== "dec") {
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        }
        const lab = alpha && vol.labels?.[k];
        if (alpha && lab) {
          const a = lmap[lab]?.rgb;
          if (a) {
            const eff =
              !chosenSynthLabel || chosenSynthLabel === lab
                ? alpha
                : alpha * 0.14;
            r += eff * (a[0] - r);
            g += eff * (a[1] - g);
            b += eff * (a[2] - b);
          }
        }
        if (
          mask &&
          X >= 0 &&
          Y >= 0 &&
          Z >= 0 &&
          X < 159.5 &&
          Y < 159.5 &&
          Z < 95.5
        ) {
          const index =
            (Math.round(X) * 160 + Math.round(Y)) * 96 + Math.round(Z);
          if (mask[index >> 3] & (128 >> (index & 7))) {
            r += (clr[0] - r) * fiber;
            g += (clr[1] - g) * fiber;
            b += (clr[2] - b) * fiber;
          }
        }
        if (voxelMode && fiber && voxelCache) {
          const index =
            ((Math.floor((x + 0.5) / 1.5) * 128 + Math.floor((y + 0.5) / 1.5)) *
              128 +
              Math.floor((z + 0.5) / 1.5)) *
            3;
          const field = voxelCache.rgb;
          if (field[index] || field[index + 1] || field[index + 2]) {
            r += fiber * (field[index] - r);
            g += fiber * (field[index + 1] - g);
            b += fiber * (field[index + 2] - b);
          }
        }
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }
    small.putImageData(img, 0, 0);
    compCtx.clearRect(0, 0, 576, 576);
    compCtx.drawImage(scratch, 0, 0, 576, 576);
    if (fiber > 0 && !voxelMode) {
      const big = compCtx.getImageData(0, 0, 576, 576),
        d = big.data,
        orig = d.slice();
      paths(big, i);
      if (fiber < 1)
        for (let j = 0; j < d.length; j++)
          d[j] = orig[j] + fiber * (d[j] - orig[j]);
      compCtx.putImageData(big, 0, 0);
    }

    // Apply zoom/pan/flip/rotate transforms to visible canvas
    ctx.save();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 576, 576);
    ctx.translate(288 + panX, 288 + panY);
    ctx.rotate((rot90 * Math.PI) / 180);
    ctx.scale((flipH ? -1 : 1) * zoom2d, (flipV ? -1 : 1) * zoom2d);
    ctx.drawImage(composite, -288, -288);

    if (shell.state.crosshairs) {
      const x = (191.5 - pos[u]) * 3 - 288;
      const y = (191.5 - pos[v]) * 3 - 288;
      ctx.strokeStyle = "rgba(94, 194, 230, 0.78)";
      ctx.lineWidth = 1.25 / zoom2d;
      ctx.beginPath();
      ctx.moveTo(x, -288);
      ctx.lineTo(x, y - 9);
      ctx.moveTo(x, y + 9);
      ctx.lineTo(x, 288);
      ctx.moveTo(-288, y);
      ctx.lineTo(x - 9, y);
      ctx.moveTo(x + 9, y);
      ctx.lineTo(288, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderBaseThumbnails() {
    let offset = 0;
    const size = 64 * 64;
    for (const { id } of BASE_MAPS) {
      const canvas = shell.thumbCanvases.get(id);
      if (!canvas) continue;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, 64, 64);
      if (vol.thumbnails) {
        const thumbnail = ctx.createImageData(64, 64);
        for (let pixel = 0; pixel < size; pixel++) {
          const rgb = id === "dec";
          const r = vol.thumbnails[offset++];
          const g = rgb ? vol.thumbnails[offset++] : r;
          const b = rgb ? vol.thumbnails[offset++] : r;
          const target = pixel * 4;
          thumbnail.data[target] = r;
          thumbnail.data[target + 1] = g;
          thumbnail.data[target + 2] = b;
          thumbnail.data[target + 3] = 255;
        }
        ctx.putImageData(thumbnail, 0, 0);
      } else if (id === "flair") {
        const thumbnail = ctx.createImageData(64, 64);
        for (let row = 0; row < 64; row++) {
          const y = 191 - row * 3;
          for (let col = 0; col < 64; col++) {
            const x = 191 - col * 3;
            const value = vol.flair[(x * 192 + y) * 192 + 96];
            const target = (row * 64 + col) * 4;
            thumbnail.data[target] =
              thumbnail.data[target + 1] =
              thumbnail.data[target + 2] =
                value;
            thumbnail.data[target + 3] = 255;
          }
        }
        ctx.putImageData(thumbnail, 0, 0);
      }
    }
  }

  async function loadThumbnails(data, signal) {
    if (data.thumbnails) return;
    try {
      const bytes = window.embeddedScans
        ? Uint8Array.from(
            atob(window.embeddedScans[data.id].thumbnails),
            (char) => char.charCodeAt(0),
          )
        : await fetchThumbnails(data.id, signal);
      if (!bytes) return;
      const thumbnails = await unpack(bytes);
      signal.throwIfAborted();
      if (thumbnails.length !== (BASE_MAPS.length + 2) * 64 * 64) return;
      data.thumbnails = thumbnails;
      renderBaseThumbnails();
    } catch {
      // Thumbnails are optional for older packages; the actual series still load on demand.
    }
  }

  async function fetchThumbnails(id, signal) {
    const response = await fetch(`examples/sub-${id}/thumbnails.bin`, {
      signal,
    });
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  }

  function tractAtCrosshair() {
    const order = [activePlane, 2, 1, 0],
      seen = new Set();
    for (const i of order) {
      if (seen.has(i)) continue;
      seen.add(i);
      if ($(views[i]).closest(".mv-pane").hidden) continue;
      const u = i === 0 ? 1 : 0,
        v = i === 2 ? 1 : 2;
      const x = Math.round((191.5 - pos[u]) * 3),
        y = Math.round((191.5 - pos[v]) * 3);
      const map = picks[i],
        radius = 3;
      let best = 0,
        bestDist = Infinity;
      for (
        let yy = Math.max(0, y - radius);
        yy <= Math.min(575, y + radius);
        yy++
      )
        for (
          let xx = Math.max(0, x - radius);
          xx <= Math.min(575, x + radius);
          xx++
        ) {
          const lab = map[yy * 576 + xx];
          if (!lab) continue;
          const dist = (xx - x) ** 2 + (yy - y) ** 2;
          if (dist < bestDist) {
            best = lab;
            bestDist = dist;
          }
        }
      if (best) return best;
    }
    return 0;
  }

  function updateSelectedSegmentFromCrosshair() {
    if (!ready || !shell.state.masterSegOn) {
      shell.setSelectedSegment(null);
      return;
    }
    if (isSegActive("tract") && segmented && segOpacity("tract") > 0) {
      const tid = chosenBundle || tractAtCrosshair();
      if (tid) {
        shell.setSelectedSegment({
          name: longName(BUNDLES[tid - 1]),
          color: rgbStr(tid),
        });
        return;
      }
    }
    if (isSegActive("synth") && vol.labels) {
      const lab =
        chosenSynthLabel || vol.labels[(pos[0] * 192 + pos[1]) * 192 + pos[2]];
      if (lab && lmap[lab]) {
        shell.setSelectedSegment({
          name: lmap[lab].name,
          color: `rgb(${lmap[lab].rgb.join(",")})`,
        });
        return;
      }
    }
    shell.setSelectedSegment(null);
  }

  function transformToImage(x, y) {
    const theta = -rot90 * rad;
    const xx = x - panX,
      yy = y - panY;
    return [
      (xx * Math.cos(theta) - yy * Math.sin(theta)) /
        (flipH ? -zoom2d : zoom2d),
      (xx * Math.sin(theta) + yy * Math.cos(theta)) /
        (flipV ? -zoom2d : zoom2d),
    ];
  }

  function pointerInImage(c, e, is3d = false) {
    const rect = c.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    const x = ((e.clientX - rect.left - rect.width / 2) * c.width) / size;
    const y = ((e.clientY - rect.top - rect.height / 2) * c.height) / size;
    const [xx, yy] = is3d ? [x, y] : transformToImage(x, y);
    return [xx + c.width / 2, yy + c.height / 2];
  }

  function annotationToImage(c, point) {
    const { width, height } = c.getBoundingClientRect();
    const size = Math.min(width, height);
    if (!ready || !size || !vol[shell.state.activeBaseMap]) return null;
    const [x, y] = transformToImage(
      ((point.x - 0.5) * width * c.width) / size,
      ((point.y - 0.5) * height * c.height) / size,
    );
    if (Math.abs(x) > c.width / 2 || Math.abs(y) > c.height / 2) return null;
    return { x, y };
  }

  function imageToAnnotation(c, point) {
    const { width, height } = c.getBoundingClientRect();
    const size = Math.min(width, height);
    if (!ready || !size || !vol[shell.state.activeBaseMap]) return null;
    const theta = rot90 * rad;
    const x = point.x * (flipH ? -zoom2d : zoom2d);
    const y = point.y * (flipV ? -zoom2d : zoom2d);
    return {
      x:
        0.5 +
        ((x * Math.cos(theta) - y * Math.sin(theta) + panX) * size) /
          (width * c.width),
      y:
        0.5 +
        ((x * Math.sin(theta) + y * Math.cos(theta) + panY) * size) /
          (height * c.height),
    };
  }

  function hoverSegment(e, mode) {
    if (!ready || !shell.state.masterSegOn || e.buttons) return;
    const c = e.currentTarget,
      rect = c.getBoundingClientRect(),
      size = Math.min(rect.width, rect.height);
    const [x, y] = pointerInImage(c, e, mode === 3);
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) {
      updateSelectedSegmentFromCrosshair();
      return;
    }
    if (
      isSegActive("tract") &&
      segmented &&
      (mode === 3 || segOpacity("tract") > 0)
    ) {
      const map = picks[mode];
      const radius = Math.ceil(
        (c.width / (size * (mode === 3 ? 1 : zoom2d))) * 2.5,
      );
      let id = 0,
        best = Infinity;
      for (
        let yy = Math.max(0, Math.floor(y) - radius);
        yy <= Math.min(c.height - 1, Math.floor(y) + radius);
        yy++
      )
        for (
          let xx = Math.max(0, Math.floor(x) - radius);
          xx <= Math.min(c.width - 1, Math.floor(x) + radius);
          xx++
        ) {
          const lab = map[yy * c.width + xx];
          if (!lab) continue;
          const dist = (xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2;
          if (dist < best) {
            id = lab;
            best = dist;
          }
        }
      if (id) {
        shell.setSelectedSegment({
          name: longName(BUNDLES[id - 1]),
          color: rgbStr(id),
        });
        return;
      }
    }
    if (mode !== 3 && isSegActive("synth") && vol.labels) {
      const u = mode === 0 ? 1 : 0,
        v = mode === 2 ? 1 : 2;
      const q = pos.slice();
      q[u] = clamp(Math.round(191.5 - x / 3), 0, 191);
      q[v] = clamp(Math.round(191.5 - y / 3), 0, 191);
      const lab = vol.labels[(q[0] * 192 + q[1]) * 192 + q[2]];
      if (lab && lmap[lab]) {
        shell.setSelectedSegment({
          name: lmap[lab].name,
          color: `rgb(${lmap[lab].rgb.join(",")})`,
        });
        return;
      }
    }
    updateSelectedSegmentFromCrosshair();
  }

  function slices() {
    if (!ready) return;
    if (voxelMode && isSegActive("tract")) buildVoxelField();
    const baseObj =
      BASE_MAPS.find((b) => b.id === shell.state.activeBaseMap) || BASE_MAPS[0];
    const wVal = Math.round(255 / contrast);
    const lVal = Math.round(128 - levelShift);
    const wlText =
      `W: ${wVal} L: ${lVal}` +
      (zoom2d === 1 ? "" : ` · ${zoom2d.toFixed(1)}×`);

    const colIds = ["ns", "nc", "na"];
    const scrubIds = ["scrub-sa", "scrub-co", "scrub-ax"];
    const baseHudIds = ["hud-base-sa", "hud-base-co", "hud-base-ax"];
    const wlHudIds = ["wl-sa", "wl-co", "wl-ax"];

    for (let i = 0; i < 3; i++) {
      if (!$(views[i]).closest(".mv-pane").hidden) drawSlice(i);
      $(colIds[i]).textContent = `${pos[i] + 1}/192`;
      $(baseHudIds[i]).textContent = baseObj.name;
      $(wlHudIds[i]).textContent = wlText;
      updateOrientation(i);
      shell.updateScrubberThumb($(scrubIds[i]), pos[i], 0, 191);
    }

    updateSelectedSegmentFromCrosshair();
    shell.annotations.redrawAll();
    updateBottomMetrics();
  }

  function updateOrientation(plane) {
    const pane = $(views[plane]).parentElement;
    const labels = orientations[plane].slice();
    if (flipH) [labels[1], labels[3]] = [labels[3], labels[1]];
    if (flipV) [labels[0], labels[2]] = [labels[2], labels[0]];
    const turns = rot90 / 90;
    ["t", "r", "b", "l"].forEach((edge, index) => {
      pane.querySelector(".mv-orient-" + edge).textContent =
        labels[(index - turns + 4) % 4];
    });
  }

  function updateBottomMetrics() {
    const id = vol.id;
    const activeMap = shell.state.activeBaseMap;
    const tractId =
      isSegActive("tract") && segmented
        ? chosenBundle || tractAtCrosshair()
        : 0;
    const lab =
      isSegActive("synth") && vol.labels
        ? chosenSynthLabel || vol.labels[(pos[0] * 192 + pos[1]) * 192 + pos[2]]
        : 0;
    const extracted = [];
    if (tractId) extracted.push(["Tract", longName(BUNDLES[tractId - 1])]);
    if (lab && lmap[lab]) extracted.push(["SynthSeg ROI", lmap[lab].name]);
    if (!$("pane-model").hidden && !voxelMode) {
      extracted.push([
        "Visible Streamlines",
        visiblePathCount.toLocaleString(),
      ]);
    }
    const columns = [
      {
        title: "Dataset & display grid",
        rows: [
          ["Dataset", "OpenNeuro ds004910"],
          ["Scanner", "3 T Philips"],
          ["Display matrix", "192 × 192 × 192"],
          ["Display voxel size", "1 × 1 × 1 mm"],
        ],
      },
      {
        title: "Subject",
        rows: [
          ["Subject ID", `sub-${id}`],
          ["Diagnosis", DIAGNOSES[id]],
        ],
      },
      {
        title: "Coordinates",
        rows: [
          ["Sagittal (X)", pos[0] + 1],
          ["Coronal (Y)", pos[1] + 1],
          ["Axial (Z)", pos[2] + 1],
        ],
      },
    ];
    if (extracted.length)
      columns.splice(2, 0, { title: "Extracted readout", rows: extracted });
    const seriesStatus = failedLoads.has(activeMap)
      ? "Series unavailable"
      : "Loading series";
    shell.setMetrics(vol[activeMap] ? `sub-${id}` : seriesStatus, columns);
  }

  function render() {
    if (!ready) return;
    cancelAnimationFrame(handle);
    handle = requestAnimationFrame(() => {
      if (!ready) return;
      if (!$("pane-model").hidden) draw3();
      slices();
    });
  }

  function resetView() {
    pos = [96, 96, 106];
    az = 55;
    el = 15;
    zoom3d = 1;
    zoom2d = 1;
    panX = 0;
    panY = 0;
    contrast = 1;
    levelShift = 0;
    invertGray = false;
    flipH = false;
    flipV = false;
    rot90 = 0;
    minLength = 65;
    chosenBundle = 0;
    chosenSynthLabel = 0;
    showMask = false;
    segmented = true;
    voxelMode = false;
    setActiveViewport("axial");
    syncTractControls();
    if (!shell.state.crosshairs) shell.els.crossBtn.click();
    if (!shell.state.masterSegOn) shell.els.masterSeg.click();
    shell.setTool("scroll");
    shell.syncSegState("tract", {
      enabled: true,
      opacity: 0.4,
      selectedLabel: null,
      refreshLabels: true,
    });
    shell.syncSegState("synth", {
      enabled: false,
      opacity: 0.4,
      selectedLabel: null,
      refreshLabels: true,
    });
    shell.setLayout("multi_3d");
    updateModelTitle();
    render();
  }

  function captureSnapshot() {
    if (!ready) return;
    const is3d = activeViewport === "three";
    if (!is3d && !vol[shell.state.activeBaseMap]) return;
    const activeCanvas = is3d ? canvas3d : $(views[activePlane]);
    const imgName = is3d
      ? "tractogram"
      : `${planeIds[activePlane]}_slice${pos[activePlane] + 1}`;
    const link = document.createElement("a");
    link.download = `sub-${vol.id}_${imgName}.png`;
    link.href = activeCanvas.toDataURL("image/png");
    link.click();
    shell.toast("Snapshot saved");
  }

  /* ------------------------------------------------------------------------
     Scan & Layer Loading (preserves original binary format)
     ------------------------------------------------------------------------ */
  const scanCache = new Map();
  const activeLoads = new Map();
  const failedLoads = new Map();
  let scanRequest;
  const afterPaint = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  const displayBytes = (bytes) =>
    bytes >= 1000000
      ? (bytes / 1000000).toFixed(1) + " MB"
      : bytes >= 1000
        ? (bytes / 1000).toFixed(1) + " kB"
        : bytes + " B";

  function updateLoading() {
    const job = activeLoads.values().next().value;
    const failure = failedLoads.values().next().value;
    shell.setLoading(Boolean(job || failure), "", !ready);
    const bar = $("loadingBar");
    const detail = $("loadingDetail");
    $("retryLoad").hidden = !!job || !failure;
    bar.hidden = !job;
    detail.hidden = !job || !job.reading || !job.total;
    if (!job) {
      if (failure) {
        shell.els.loadingText.textContent = failure.message;
        $("retryLoad").onclick = failure.retry;
      }
      return;
    }
    const text =
      (job.reading ? "Downloading " : "Preparing ") + job.label + "…";
    if (shell.els.loadingText.textContent !== text)
      shell.els.loadingText.textContent = text;
    if (job.reading && job.total) {
      bar.max = job.total;
      bar.value = job.received;
      const percent = Math.floor((100 * job.received) / job.total);
      detail.textContent =
        displayBytes(job.received) +
        " / " +
        displayBytes(job.total) +
        " · " +
        percent +
        "%";
    } else {
      bar.removeAttribute("value");
    }
  }

  function loadAsset(key, label, total, operation) {
    if (activeLoads.has(key)) return activeLoads.get(key).promise;
    const signal = scanRequest.signal;
    const job = { label, received: 0, total, reading: !window.embeddedScans };
    activeLoads.set(key, job);
    failedLoads.delete(key);
    updateLoading();
    job.promise = (async () => {
      try {
        await operation(job, signal);
        return !signal.aborted;
      } catch (error) {
        if (!signal.aborted) {
          failedLoads.set(key, {
            message: "Could not load " + label + ". " + error.message,
            retry: () => {
              if (key === "core") loadScan(shell.state.activePatientId);
              else
                requestLayer(key).then((ok) => {
                  if (ok && key === "labels" && chosenSynthLabel)
                    jumpToSynthLabel(chosenSynthLabel);
                  if (ok && key === bundleMaskKey(chosenBundle))
                    jumpToBundle(chosenBundle);
                });
            },
          });
        }
        return false;
      } finally {
        if (!signal.aborted) {
          activeLoads.delete(key);
          updateLoading();
        }
      }
    })();
    return job.promise;
  }

  async function downloadAsset(id, key, job, signal) {
    if (window.embeddedScans) {
      await afterPaint();
      signal.throwIfAborted();
      const encoded = atob(window.embeddedScans[id][key]);
      const bytes = new Uint8Array(encoded.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = encoded.charCodeAt(i);
      return bytes;
    }
    if (location.protocol === "file:")
      throw new Error(
        "Open the standalone HTML or serve this folder over HTTP.",
      );
    const response = await fetch("examples/sub-" + id + "/" + key + ".bin", {
      signal,
    });
    if (!response.ok || !response.body)
      throw new Error("HTTP " + response.status);
    const reader = response.body.getReader();
    const chunks = [];
    const prefix = new Uint8Array(4);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!job.total && job.received < prefix.length) {
        prefix.set(
          value.subarray(0, prefix.length - job.received),
          job.received,
        );
        if (job.received + value.length >= prefix.length)
          job.total = new DataView(prefix.buffer).getUint32(0, true);
      }
      job.received += value.length;
      chunks.push(value);
      updateLoading();
    }
    if (!job.total || job.received !== job.total)
      throw new Error("Incomplete download.");
    job.reading = false;
    updateLoading();
    const bytes = new Uint8Array(job.received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }

  async function readScan(id, job, signal) {
    const bytes = await downloadAsset(id, "core", job, signal);
    const header = new DataView(bytes.buffer);
    if (header.getUint32(0, true) !== bytes.length)
      throw new Error("Unexpected scan size.");
    const start = 8 + header.getUint32(4, true);
    const data = JSON.parse(new TextDecoder().decode(bytes.subarray(8, start)));
    const split = start + data.sizes.flair;
    if (
      data.id !== id ||
      data.version !== 1 ||
      split + data.sizes.lines !== bytes.length
    )
      throw new Error("Unexpected scan data.");
    [data.flair, data.lines] = await Promise.all([
      unpack(bytes.subarray(start, split)),
      unpack(bytes.subarray(split)),
    ]);
    signal.throwIfAborted();
    if (data.flair.length !== 192 ** 3 || data.lines.length % 2)
      throw new Error("Unexpected scan dimensions.");
    const coordinates = new Uint16Array(data.lines.buffer);
    const offsets = [];
    const extents = [];
    for (let p = 0; p < coordinates.length; ) {
      offsets.push(p);
      const n = coordinates[p];
      if (
        n < 2 ||
        p + 3 + n * 3 > coordinates.length ||
        coordinates[p + 2] >= palette.length
      ) {
        throw new Error("Invalid streamline.");
      }
      const bounds = [999, 0, 999, 0, 999, 0];
      p += 3;
      for (let j = 0; j < n; j++) {
        for (let h = 0; h < 3; h++) {
          const f = coordinates[p++] / 128;
          bounds[2 * h] = Math.min(bounds[2 * h], f);
          bounds[2 * h + 1] = Math.max(bounds[2 * h + 1], f);
        }
      }
      extents.push(...bounds);
    }
    if (offsets.length !== data.counts.reduce((a, b) => a + b, 0))
      throw new Error("Invalid path count.");
    return { data, coordinates, offsets, extents };
  }

  async function loadScan(id) {
    scanRequest?.abort();
    scanRequest = new AbortController();
    const signal = scanRequest.signal;
    activeLoads.clear();
    failedLoads.clear();
    ready = false;
    voxelCache = null;
    shell.setSelectedSegment(null);
    shell.setMetrics("Loading subject", []);
    // Annotation coordinates belong to the current subject.
    shell.annotations.annotations = [];
    shell.annotations.undoStack = [];
    shell.annotations.redoStack = [];
    shell.annotations.draft = null;
    shell.annotations.redrawAll();
    shell.syncSegState("synth", { refreshLabels: true });
    const cached = scanCache.get(id);
    if (cached) {
      activateScan(cached);
      updateLoading();
    } else {
      await loadAsset("core", "sub-" + id, 0, async (job, signal) => {
        activateScan(await readScan(id, job, signal));
        await afterPaint();
      });
    }
    if (ready && !signal.aborted) {
      loadThumbnails(vol, signal);
      showRequestedLayers(true);
    }
  }

  function activateScan(scan) {
    vol = scan.data;
    tr = scan.coordinates;
    starts = scan.offsets;
    ranges = scan.extents;
    scanCache.delete(vol.id);
    scanCache.set(vol.id, scan);
    if (scanCache.size > 2) scanCache.delete(scanCache.keys().next().value);
    pos = [96, 96, 106];
    contrast = 1;
    levelShift = 0;
    ready = true;
    renderBaseThumbnails();
    shell.syncSegState("synth", { refreshLabels: true });
    updateModelTitle();
    render();
  }

  function requestLayer(key) {
    if (!ready || vol[key]) return Promise.resolve(ready);
    const data = vol;
    const label =
      key === "labels"
        ? "SynthSeg labels"
        : key.startsWith("mask-")
          ? "bundle mask"
          : BASE_MAPS.find((map) => map.id === key).name;
    return loadAsset(key, label, data.sizes[key], async (job, signal) => {
      const bytes = await downloadAsset(data.id, key, job, signal);
      const decoded = await unpack(bytes);
      signal.throwIfAborted();
      const diffusionSize = 160 * 160 * 96;
      const expectedSize =
        key === "labels"
          ? 192 ** 3
          : key.startsWith("mask-")
            ? diffusionSize / 8
            : key === "dec"
              ? diffusionSize * 3
              : diffusionSize;
      if (decoded.length !== expectedSize)
        throw new Error("Unexpected layer dimensions.");
      data[key] = decoded;
      if (key === "labels") {
        data.labelIds = new Set(decoded);
        shell.syncSegState("synth", { refreshLabels: true });
      }
      render();
      await afterPaint();
    });
  }

  function showRequestedLayers(recenter = false) {
    if (!ready) return;
    const signal = scanRequest.signal;
    const bundle = chosenBundle;
    const synthLabel = chosenSynthLabel;
    requestLayer(shell.state.activeBaseMap);
    if (isSegActive("synth") || shell.segStates.get("synth").open) {
      requestLayer("labels").then((ok) => {
        if (ok && recenter && !signal.aborted) jumpToSynthLabel(synthLabel);
      });
    }
    if (isSegActive("tract") && segmented && bundle && (showMask || recenter)) {
      requestLayer(bundleMaskKey(bundle)).then((ok) => {
        if (ok && recenter && !signal.aborted) jumpToBundle(bundle);
      });
    }
  }

  function centerInRegion(includesVoxel) {
    const sum = [0, 0, 0];
    const points = [];
    for (let x = 0; x < 192; x++)
      for (let y = 0; y < 192; y++)
        for (let z = 0; z < 192; z++) {
          if (!includesVoxel(x, y, z)) continue;
          points.push((x * 192 + y) * 192 + z);
          sum[0] += x;
          sum[1] += y;
          sum[2] += z;
        }
    if (!points.length) return;
    const centroid = sum.map((value) => value / points.length);
    let bestDistance = Infinity;
    for (const point of points) {
      const voxel = [
        Math.floor(point / 192 ** 2),
        Math.floor(point / 192) % 192,
        point % 192,
      ];
      const distance =
        (voxel[0] - centroid[0]) ** 2 +
        (voxel[1] - centroid[1]) ** 2 +
        (voxel[2] - centroid[2]) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        pos = voxel;
      }
    }
  }

  function jumpToBundle(bundle) {
    if (
      !bundle ||
      chosenBundle !== bundle ||
      !segmented ||
      !isSegActive("tract")
    )
      return;
    const mask = vol[bundleMaskKey(bundle)];
    if (!mask) return;
    const m = vol.transform;
    centerInRegion((x, y, z) => {
      const a = Math.round(m[0] * x + m[1] * y + m[2] * z + m[3]);
      const b = Math.round(m[4] * x + m[5] * y + m[6] * z + m[7]);
      const c = Math.round(m[8] * x + m[9] * y + m[10] * z + m[11]);
      if (a < 0 || a >= 160 || b < 0 || b >= 160 || c < 0 || c >= 96)
        return false;
      const index = (a * 160 + b) * 96 + c;
      return mask[index >> 3] & (128 >> (index & 7));
    });
    render();
  }

  function jumpToSynthLabel(label) {
    if (
      !label ||
      chosenSynthLabel !== label ||
      !isSegActive("synth") ||
      !vol.labelIds?.has(label)
    )
      return;
    centerInRegion((x, y, z) => vol.labels[(x * 192 + y) * 192 + z] === label);
    render();
  }

  /* ------------------------------------------------------------------------
     Viewport Interactions (Left-drag scroll default, Right-drag W/L,
     Double-click maximize, Right-edge scrubbers, Crosshair sync)
     ------------------------------------------------------------------------ */
  const scrubIds = ["scrub-sa", "scrub-co", "scrub-ax"];

  [0, 1, 2].forEach((i) => {
    const c = $(views[i]);
    const pane = c.closest(".mv-pane");

    shell.wireScrubber(
      $(scrubIds[i]),
      () => ({ min: 0, max: 191 }),
      (val) => {
        setActiveViewport(planeIds[i]);
        pos[i] = clamp(val, 0, 191);
        slices();
      },
    );

    pane.addEventListener("dblclick", (e) => maximizeFromMouse(e, planeIds[i]));
    if (typeof shell.wireTouchGestures === "function") {
      shell.wireTouchGestures(pane, {
        onDoubleTap: () => shell.toggleMaximize(planeIds[i]),
        onPinchZoom: (factor) => {
          drag = null;
          zoom2d = clamp(zoom2d * factor, 0.5, 4.0);
          cancelAnimationFrame(handle);
          handle = requestAnimationFrame(slices);
        },
      });
    }

    pane.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointermove", (e) => hoverSegment(e, i));
    c.addEventListener("pointerleave", () =>
      updateSelectedSegmentFromCrosshair(),
    );

    pane.addEventListener(
      "wheel",
      (e) => {
        if (!ready) return;
        e.preventDefault();
        setActiveViewport(planeIds[i]);
        pos[i] = clamp(pos[i] + Math.sign(e.deltaY), 0, 191);
        slices();
      },
      { passive: false },
    );

    let drag = null;
    pane.addEventListener(
      "pointerdown",
      (e) => {
        if (e.isPrimary === false) {
          drag = null;
          return;
        }
        if (
          !ready ||
          ![0, 2].includes(e.button) ||
          e.target.closest(".mv-scrubber")
        )
          return;
        setActiveViewport(planeIds[i]);
        if (e.button === 0 && e.target !== c) return;
        if (e.button === 2) {
          e.preventDefault();
          e.stopPropagation();
        }
        pane.setPointerCapture(e.pointerId);
        const box = c.getBoundingClientRect();
        drag = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          k: pos[i],
          tool: e.button === 2 ? "wl" : shell.state.activeTool,
          c0: contrast,
          l0: levelShift,
          z0: zoom2d,
          px0: panX,
          py0: panY,
          scale: c.width / Math.min(box.width, box.height),
          moved: false,
        };
      },
      true,
    );

    pane.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) < 3 && !drag.moved) return;
      drag.moved = true;
      if (drag.tool === "wl") {
        contrast = clamp(drag.c0 * Math.exp(-dy * 0.006), 0.25, 3.5);
        levelShift = clamp(drag.l0 - dx * 0.4, -100, 100);
      } else if (drag.tool === "zoom") {
        zoom2d = clamp(drag.z0 * Math.exp(-dy * 0.005), 0.5, 4.0);
      } else if (drag.tool === "pan") {
        panX = clamp(drag.px0 + dx * drag.scale, -576, 576);
        panY = clamp(drag.py0 + dy * drag.scale, -576, 576);
      } else {
        pos[i] = clamp(drag.k - Math.round(dy / 4), 0, 191);
      }
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(slices);
    });

    pane.addEventListener("pointerup", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.tool === "scroll" && !drag.moved) {
        const [x, y] = pointerInImage(c, e);
        if (x >= 0 && y >= 0 && x < c.width && y < c.height) {
          const u = i === 0 ? 1 : 0,
            v = i === 2 ? 1 : 2;
          pos[u] = clamp(Math.round(191.5 - x / 3), 0, 191);
          pos[v] = clamp(Math.round(191.5 - y / 3), 0, 191);
          slices();
        }
      }
      drag = null;
    });
    pane.addEventListener("lostpointercapture", () => (drag = null));
  });

  function maximizeFromMouse(event, id) {
    // Chromium can emit a compatibility dblclick after the touch handler has maximized the pane.
    if (
      !event.sourceCapabilities?.firesTouchEvents &&
      event.pointerType !== "touch"
    ) {
      shell.toggleMaximize(id);
    }
  }

  function setActiveViewport(id) {
    activeViewport = id;
    const plane = planeIds.indexOf(id);
    if (plane !== -1) activePlane = plane;
    shell.els.stage.querySelectorAll(".mv-pane").forEach((pane) => {
      pane.classList.toggle("active-pane", pane.dataset.pane === id);
    });
  }

  // 3D canvas interactions
  const pane3d = $("pane-model");
  pane3d.addEventListener("dblclick", (e) => maximizeFromMouse(e, "three"));
  if (typeof shell.wireTouchGestures === "function") {
    shell.wireTouchGestures(pane3d, {
      onDoubleTap: () => shell.toggleMaximize("three"),
      onPinchZoom: (factor) => {
        drag3 = false;
        zoom3d = clamp(zoom3d * factor, 0.65, 3.5);
        if (ready) {
          cancelAnimationFrame(handle);
          handle = requestAnimationFrame(() => draw3(true));
        }
      },
    });
  }
  canvas3d.addEventListener("pointermove", (e) => hoverSegment(e, 3));
  canvas3d.addEventListener("pointerleave", () =>
    updateSelectedSegmentFromCrosshair(),
  );

  let drag3 = false,
    lx = 0,
    ly = 0;
  canvas3d.addEventListener("pointerdown", (e) => {
    if (e.isPrimary === false) {
      drag3 = false;
      return;
    }
    if (!ready || e.button !== 0) return;
    setActiveViewport("three");
    canvas3d.setPointerCapture(e.pointerId);
    drag3 = true;
    lx = e.clientX;
    ly = e.clientY;
  });
  canvas3d.addEventListener("pointermove", (e) => {
    if (!drag3 || !ready) return;
    az += (e.clientX - lx) * 0.55;
    el = clamp(el + (e.clientY - ly) * 0.55, -90, 90);
    lx = e.clientX;
    ly = e.clientY;
    cancelAnimationFrame(handle);
    handle = requestAnimationFrame(() => draw3(true));
  });
  canvas3d.addEventListener("lostpointercapture", () => {
    drag3 = false;
    if (ready) draw3();
  });
  canvas3d.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom3d = clamp(zoom3d * Math.exp(-e.deltaY * 0.001), 0.65, 3.5);
      if (ready) draw3();
    },
    { passive: false },
  );

  // Initialize layout & first scan
  syncTractControls();
  new ResizeObserver(() => shell.annotations.redrawAll()).observe(
    shell.els.stage,
  );
  applyStageVisibility(shell.state.layout);
  loadScan(scans[0]);
})();
