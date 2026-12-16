"use strict";
const $ = (id) => document.getElementById(id),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let pos = [96, 96, 106],
  az = 55,
  el = 15,
  zoom = 1,
  tr,
  vol = {},
  starts = [],
  ranges = [],
  views = ["sa", "co", "ax"],
  planes = ["Sagittal", "Coronal", "Axial"],
  cols = ["ns", "nc", "na"];
const canvas = $("three"),
  rad = Math.PI / 180;
async function unpack(bytes) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// Keep the picking buffer in the same pixel grid as the depth-tested renderer.
const picks = [0, 1, 2, 3].map(
  (i) => new Uint8Array(i === 3 ? 800 * 800 : 576 * 576),
);
function hideTip() {
  $("tractTip").hidden = true;
}
function hoverBundle(e, mode) {
  const tip = $("tractTip");
  if (
    !ready ||
    !segmented ||
    e.buttons ||
    (mode !== 3 &&
      (!isOn("master") || !isOn("tract") || +$("opacity").value === 0))
  )
    return hideTip();
  const c = e.currentTarget,
    rect = c.getBoundingClientRect(),
    size = Math.min(rect.width, rect.height);
  const x =
    ((e.clientX - rect.left - (rect.width - size) / 2) * c.width) / size;
  const y =
    ((e.clientY - rect.top - (rect.height - size) / 2) * c.height) / size;
  if (x < 0 || y < 0 || x >= c.width || y >= c.height) return hideTip();
  const map = picks[mode],
    radius = Math.ceil((c.width / size) * 2);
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
      const lab = map[yy * c.width + xx],
        dist = (xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2;
      if (lab && dist < best) {
        id = lab;
        best = dist;
      }
    }
  if (!id) return hideTip();
  tip.textContent = longName(BUNDLES[id - 1]);
  tip.style.setProperty("--bundle", rgb(id));
  tip.hidden = false;
  tip.style.left =
    Math.max(6, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)) +
    "px";
  tip.style.top =
    (e.clientY + tip.offsetHeight + 24 > innerHeight
      ? e.clientY - tip.offsetHeight - 12
      : e.clientY + 16) + "px";
}
function paths(image, mode, quick = false) {
  const w = image.width,
    data = image.data,
    zbuf = new Float32Array(w * w);
  zbuf.fill(-500);
  const hit = picks[mode];
  hit.fill(0);
  const a = az * rad,
    b = el * rad,
    sa = Math.sin(a),
    ca = Math.cos(a),
    sb = Math.sin(b),
    cb = Math.cos(b),
    scale = (w / 192) * (mode === 3 ? zoom : 1);
  let count = 0,
    cut = +$("length").value;
  for (let idx = 0; idx < starts.length; idx += quick ? 4 : 1) {
    let off = starts[idx],
      n = tr[off],
      len = tr[off + 1] * 0.75,
      lab = tr[off + 2];
    if (!segmented && idx >= vol.standard) break;
    if (segmented && (!lab || (chosen && chosen !== lab))) continue;
    if (
      len < cut ||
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
      if (j && (mode === 3 || (Math.min(d, D) <= 3 && Math.max(d, D) >= -3))) {
        let dx = Math.abs(X - x),
          dy = Math.abs(Y - y),
          dz = Math.abs(Z - z),
          s = 238 / Math.sqrt(dx * dx + dy * dy + dz * dz + 0.00001);
        let cr = dx * s + 14,
          cg = dy * s + dz * s * 0.18 + 11,
          cb1 = dz * s + dy * s * 0.12 + 12;
        if (segmented) [cr, cg, cb1] = palette[lab];
        let steps = Math.ceil(Math.max(Math.abs(U - u), Math.abs(V - v))) || 1;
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
  if (mode === 3 && !quick)
    $("modelHint").textContent = count
      ? "Drag to rotate · Scroll to zoom"
      : "No matching paths · Try a shorter length or select the mask";
}
// A voxel represents an axis, not a signed vector. Form the second moment
// of unit tangents before computing the principal direction, so reverse paths agree.
let voxelCache = null;
function buildVoxelField() {
  const cut = +$("length").value;
  if (voxelCache?.cut === cut && voxelCache.id === vol.id) return;
  const side = 128,
    lookup = new Uint32Array(side ** 3),
    active = [];
  const moments = new Float32Array(6 * side ** 3);
  for (let i = 0; i < vol.standard; i++) {
    const off = starts[i],
      n = tr[off];
    if (tr[off + 1] * 0.75 < cut) continue;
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
  voxelCache = { id: vol.id, cut, rgb, active };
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
  const scale = (w / 192) * zoom,
    half = 0.75 * scale;
  for (const k of active) {
    const x = (k >> 14) * 1.5 + 0.25 - 96,
      y = ((k >> 7) & 127) * 1.5 + 0.25 - 96,
      z = (k & 127) * 1.5 + 0.25 - 98;
    const u = w * 0.5 + scale * (-ca * x - sa * y),
      v = w * 0.5 - scale * (sa * sb * x - ca * sb * y + cb * z),
      depth = -sa * cb * x + ca * cb * y + sb * z;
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
  $("modelHint").textContent = active.length
    ? "Dominant direction · Drag to rotate"
    : "No voxels at this minimum length";
}
function draw3(quick = false) {
  let ctx = canvas.getContext("2d"),
    im = ctx.createImageData(800, 800);
  new Uint32Array(im.data.buffer).fill(0xff080502);
  if (voxelMode) drawVoxelCloud(im);
  else paths(im, 3, quick);
  ctx.putImageData(im, 0, 0);
  $("angle").textContent =
    (Math.round(((az % 360) + 360) % 360) % 360) +
    "° / " +
    Math.round(el) +
    "°";
}
let ready = false,
  segmented = true,
  voxelMode = false,
  chosen = 0,
  handle = 0,
  activePlane = 2,
  view = "multi_3d",
  contrast = 1;
const scans = ["05", "02", "03", "06", "15"],
  lmap = {},
  palette = [[0, 0, 0]];
for (let i = 0; i < LUT.I.length; i++)
  lmap[LUT.I[i]] = {
    name: LUT.labels[i].replaceAll("-", " ").replace("*", ""),
    rgb: [LUT.R[i], LUT.G[i], LUT.B[i]],
  };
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
const rgb = (i) => "rgb(" + palette[i].join(",") + ")",
  isOn = (id) => $(id).getAttribute("aria-checked") === "true";
function toggle(id, value) {
  const b = $(id);
  b.setAttribute("aria-checked", String(value));
  b.classList.toggle(id === "master" ? "on" : "active", value);
  b.querySelector(".toggle-switch")?.classList.toggle("on", value);
}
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
const tractSearchTokens = (text) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const bundleSearchIndex = BUNDLES.map((name) => {
  const tokens = new Set();
  for (const text of [name, name.replaceAll("_", " "), longName(name)]) {
    const parts = tractSearchTokens(text);
    for (const token of parts) tokens.add(token);
    if (parts.length) tokens.add(parts.join(""));
  }
  return [...tokens];
});
const bundleQuery = () => tractSearchTokens($("bundleSearch").value);
function bundleMatches(index, query) {
  if (!query.length) return true;
  const tokens = bundleSearchIndex[index - 1];
  return query.every((part) => tokens.some((token) => token.startsWith(part)));
}
function applyBundleFilter() {
  const query = bundleQuery(),
    searching = query.length > 0,
    chosenValue = Number($("bundle").value) || 0;
  let matches = 0;
  [...$("bundle").options].forEach((option, i) => {
    if (!i) {
      option.hidden = false;
      return;
    }
    const matched = !searching || bundleMatches(i, query);
    if (searching && matched) matches++;
    option.hidden = searching && i !== chosenValue && !matched;
  });
  [...$("key").children].forEach((button, i) => {
    const matched = !searching || bundleMatches(i + 1, query);
    button.hidden = searching && !matched;
  });
  $("key").hidden = !!chosen && !searching;
  $("bundleResults").textContent = searching
    ? matches
      ? matches + (matches === 1 ? " matching tract" : " matching tracts")
      : "No matching tracts"
    : "";
}
function refreshBundle() {
  chosen = Number($("bundle").value);
  $("bundleBox").hidden = !segmented;
  $("legend").hidden = segmented;
  hideTip();
  $("standard").classList.toggle("active", !segmented && !voxelMode);
  $("voxel").classList.toggle("active", voxelMode);
  $("voxel").setAttribute("aria-pressed", String(voxelMode));
  $("tractStyle").textContent = voxelMode
    ? "Dominant direction · 1.5 mm voxels"
    : "Streamlines · 6 mm slab";
  $("segmented").classList.toggle("active", segmented);
  $("standard").setAttribute("aria-pressed", String(!segmented && !voxelMode));
  $("segmented").setAttribute("aria-pressed", String(segmented));
  $("maskLabel").hidden = !chosen;
  $("swatch").hidden = !chosen;
  $("swatch").style.background = rgb(chosen);
  $("modelTitle").textContent = segmented
    ? chosen
      ? BUNDLES[chosen - 1].replaceAll("_", " ")
      : "Tract segmentation"
    : voxelMode
      ? "RGB voxel"
      : "RGB tracts";
  $("bundle").title = chosen
    ? longName(BUNDLES[chosen - 1])
    : "All labeled streamlines";
  applyBundleFilter();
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
function drawSlice(i) {
  const c = $(views[i]),
    ctx = c.getContext("2d", { willReadFrequently: true }),
    u = i === 0 ? 1 : 0,
    v = i === 2 ? 1 : 2;
  const img = small.createImageData(192, 192),
    data = img.data,
    base = vol[$("base").value] ? $("base").value : "flair",
    arr = vol[base],
    m = vol.transform;
  picks[i].fill(0);
  const q = pos.slice(),
    alpha = isOn("master") && isOn("synth") ? +$("anatomy").value : 0;
  const fiber = isOn("master") && isOn("tract") ? +$("opacity").value : 0;
  const mask =
      fiber > 0 &&
      segmented &&
      chosen &&
      $("showMask").checked &&
      vol[bundleMaskKey(chosen)],
    clr = palette[chosen];
  for (let row = 0; row < 192; row++) {
    q[v] = 191 - row;
    for (let col = 0; col < 192; col++) {
      q[u] = 191 - col;
      const [x, y, z] = q,
        k = (x * 192 + y) * 192 + z,
        p = (row * 192 + col) * 4;
      let X, Y, Z, r, g, b;
      if (base !== "flair" || mask) {
        X = m[0] * x + m[1] * y + m[2] * z + m[3];
        Y = m[4] * x + m[5] * y + m[6] * z + m[7];
        Z = m[8] * x + m[9] * y + m[10] * z + m[11];
      }
      if (base === "dec") {
        r = tri(X, Y, Z, arr, 3, 0);
        g = tri(X, Y, Z, arr, 3, 1);
        b = tri(X, Y, Z, arr, 3, 2);
      } else {
        r = g = b = base === "flair" ? arr[k] : tri(X, Y, Z, arr, 1, 0);
      }
      r *= contrast;
      g *= contrast;
      b *= contrast;
      const lab = alpha && vol.labels?.[k];
      if (alpha && lab) {
        const a = lmap[lab].rgb;
        r += alpha * (a[0] - r);
        g += alpha * (a[1] - g);
        b += alpha * (a[2] - b);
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
      if (voxelMode && fiber) {
        const index =
            ((Math.floor((x + 0.5) / 1.5) * 128 + Math.floor((y + 0.5) / 1.5)) *
              128 +
              Math.floor((z + 0.5) / 1.5)) *
            3,
          field = voxelCache.rgb;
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
  ctx.drawImage(scratch, 0, 0, 576, 576);
  if (fiber > 0 && !voxelMode) {
    const big = ctx.getImageData(0, 0, 576, 576),
      d = big.data,
      orig = d.slice();
    paths(big, i);
    if (fiber < 1)
      for (let j = 0; j < d.length; j++)
        d[j] = orig[j] + fiber * (d[j] - orig[j]);
    ctx.putImageData(big, 0, 0);
  }
  if ($("cross").getAttribute("aria-pressed") === "true") {
    const x = (191.5 - pos[u]) * 3,
      y = (191.5 - pos[v]) * 3;
    ctx.strokeStyle = "#80d4e394";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, y - 9);
    ctx.moveTo(x, y + 9);
    ctx.lineTo(x, 576);
    ctx.moveTo(0, y);
    ctx.lineTo(x - 9, y);
    ctx.moveTo(x + 9, y);
    ctx.lineTo(576, y);
    ctx.stroke();
  }
}
function tractAtCrosshair() {
  const order = [activePlane, 0, 1, 2],
    seen = new Set();
  for (const i of order) {
    if (seen.has(i)) continue;
    seen.add(i);
    if ($(views[i]).parentNode.hidden) continue;
    const u = i === 0 ? 1 : 0,
      v = i === 2 ? 1 : 2,
      x = Math.round((191.5 - pos[u]) * 3),
      y = Math.round((191.5 - pos[v]) * 3),
      map = picks[i],
      radius = 2;
    let best = 0,
      bestDist = Infinity;
    for (let yy = Math.max(0, y - radius); yy <= Math.min(575, y + radius); yy++)
      for (
        let xx = Math.max(0, x - radius);
        xx <= Math.min(575, x + radius);
        xx++
      ) {
        const label = map[yy * 576 + xx];
        if (!label) continue;
        const dist = (xx - x) ** 2 + (yy - y) ** 2;
        if (dist < bestDist) {
          best = label;
          bestDist = dist;
        }
      }
    if (best) return best;
  }
  return 0;
}
function slices() {
  hideTip();
  if (!ready) return;
  if (voxelMode) buildVoxelField();
  for (let i = 0; i < 3; i++) {
    if (!$(views[i]).parentNode.hidden) drawSlice(i);
    $(cols[i]).textContent = pos[i] + 1 + " / 192";
    $("r" + i).value = pos[i];
    $("o" + i).value = pos[i] + 1;
  }
  const lab = vol.labels?.[(pos[0] * 192 + pos[1]) * 192 + pos[2]];
  const image = vol[$("base").value]
    ? $("base").selectedOptions[0].text.split(" · ")[0]
    : "FLAIR";
  const tractShown =
    isOn("master") &&
    isOn("tract") &&
    +$("opacity").value > 0 &&
    !voxelMode &&
    [0, 1, 2].some((i) => !$(views[i]).parentNode.hidden);
  const tract = tractShown ? tractAtCrosshair() : 0;
  const parts = [];
  if (vol.labels)
    parts.push(lab ? lmap[lab].name : "Outside labeled anatomy");
  if (tractShown)
    parts.push(tract ? longName(BUNDLES[tract - 1]) : "No labeled tract");
  parts.push(image);
  $("region").textContent = parts.join("  ·  ");
  $("opVal").value = Math.round(100 * $("opacity").value) + "%";
  $("anVal").value = Math.round(100 * $("anatomy").value) + "%";
  $("opacity").disabled = !isOn("tract") || !isOn("master");
  $("anatomy").disabled = !isOn("synth") || !isOn("master");
  $("lengthVal").value = $("length").value + " mm";
}
function render() {
  if (!ready) return;
  cancelAnimationFrame(handle);
  handle = requestAnimationFrame(() => {
    if (!ready) return;
    if (!$("model").hidden) draw3();
    slices();
  });
}
const mobileQuery = matchMedia("(max-width: 640px)");
const defaultLayout = () => (mobileQuery.matches ? "axial" : "multi_3d");
function setLayout(name) {
  view = name;
  if (name === "sagittal") activePlane = 0;
  else if (name === "coronal") activePlane = 1;
  else if (name === "axial") activePlane = 2;
  $("stage").className = name;
  for (const p of $("stage").children)
    p.hidden = !(
      name === "multi_3d" ||
      (name === "multi_row" && p.id !== "model") ||
      name === p.id ||
      (name === "three" && p.id === "model")
    );
  document.querySelectorAll("[data-plane]").forEach((b) => {
    b.classList.toggle("active", b.dataset.plane === name);
    b.setAttribute("aria-pressed", String(b.dataset.plane === name));
  });
  $("help").textContent =
    name === "three"
      ? "Drag to rotate · Scroll to zoom"
      : "Click to locate · Drag or scroll to change slice";
  render();
}
function reset() {
  pos = [96, 96, 106];
  az = 55;
  el = 15;
  zoom = contrast = 1;
  $("length").value = 65;
  $("base").value = "flair";
  $("opacity").value = 0.4;
  $("anatomy").value = 0.3;
  $("cross").setAttribute("aria-pressed", "true");
  $("showMask").checked = false;
  toggle("master", true);
  toggle("tract", true);
  toggle("synth", false);
  segmented = true;
  voxelMode = false;
  $("bundle").value = "0";
  refreshBundle();
  activePlane = 2;
  setLayout(defaultLayout());
}
// Keep current and recently viewed scans decoded so switching back is fast.
const scanCache = new Map();
const activeLoads = new Map();
const failedLoads = new Map();
let scanRequest;
const bundleMaskKey = (bundle) => "mask-" + String(bundle).padStart(2, "0");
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
  const panel = $("loading");
  const job = activeLoads.values().next().value;
  const failure = failedLoads.values().next().value;
  panel.hidden = !job && !failure;
  panel.classList.toggle("blocking", !ready);
  const bar = $("loadingBar");
  const detail = $("loadingDetail");
  $("retryLoad").hidden = !!job || !failure;
  bar.hidden = !job;
  detail.hidden = !job || !job.reading || !job.total;
  if (!job) {
    if (failure) {
      $("loadingText").textContent = failure.message;
      $("retryLoad").onclick = failure.retry;
    }
    return;
  }
  const text = (job.reading ? "Downloading " : "Preparing ") + job.label + "…";
  if ($("loadingText").textContent !== text)
    $("loadingText").textContent = text;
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
            if (key === "core") loadScan();
            else if (key === bundleMaskKey(chosen)) requestBundleMask(true);
            else requestLayer(key);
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
    throw new Error("Open the standalone HTML or serve this folder over HTTP.");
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
      prefix.set(value.subarray(0, prefix.length - job.received), job.received);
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
  const coordinates = new Uint16Array(data.lines.buffer);
  const offsets = [];
  const extents = [];
  for (let p = 0; p < coordinates.length;) {
    offsets.push(p);
    const n = coordinates[p];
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

function activateScan(scan) {
  vol = scan.data;
  tr = scan.coordinates;
  starts = scan.offsets;
  ranges = scan.extents;
  scanCache.delete(vol.id);
  scanCache.set(vol.id, scan);
  if (scanCache.size > 2) scanCache.delete(scanCache.keys().next().value);

  const selected = $("bundle").value || "0";
  $("bundle").replaceChildren(new Option("All colored bundles", 0));
  $("key").replaceChildren();
  BUNDLES.forEach((name, j) => {
    const i = j + 1;
    $("bundle").add(
      new Option(longName(name) + (vol.counts[i] ? "" : " (mask only)"), i),
    );
    const el = document.createElement("button");
    el.innerHTML =
      '<em style="background:' + rgb(i) + '"></em>' + name.replaceAll("_", " ");
    el.title = longName(name);
    el.onclick = () => {
      $("bundle").value = i;
      $("bundle").onchange();
    };
    $("key").append(el);
  });
  $("bundle").value = selected;
  pos = [96, 96, 106];
  contrast = 1;
  ready = true;
  refreshBundle();
  render();
}

async function loadScan() {
  const id = $("scan").value;
  scanRequest?.abort();
  scanRequest = new AbortController();
  const signal = scanRequest.signal;
  activeLoads.clear();
  failedLoads.clear();
  ready = false;
  hideTip();
  voxelCache = null;
  $("diagnosis").textContent = DIAGNOSES[id];
  const cached = scanCache.get(id);
  if (cached) {
    activateScan(cached);
    updateLoading();
  } else {
    await loadAsset("core", "sub-" + id, 0, async (job, signal) => {
      const scan = await readScan(id, job, signal);
      activateScan(scan);
      await afterPaint();
    });
  }
  if (ready && !signal.aborted) showRequestedLayers(true);
}

function requestLayer(key) {
  if (!ready || vol[key]) return Promise.resolve(ready);
  const data = vol;
  const label =
    key === "labels"
      ? "SynthSeg labels"
      : key.startsWith("mask-")
        ? "bundle mask"
        : $("base").selectedOptions[0].text.split(" · ")[0];
  return loadAsset(key, label, data.sizes[key], async (job, signal) => {
    const bytes = await downloadAsset(data.id, key, job, signal);
    const decoded = await unpack(bytes);
    signal.throwIfAborted();
    data[key] = decoded;
    render();
    await afterPaint();
  });
}

function showRequestedLayers(recenter = false) {
  if (!ready) return;
  requestLayer($("base").value);
  if (isOn("master") && isOn("synth")) requestLayer("labels");
  if (
    isOn("master") &&
    isOn("tract") &&
    segmented &&
    chosen &&
    $("showMask").checked
  )
    requestBundleMask(recenter);
}

function requestBundleMask(recenter) {
  const bundle = chosen;
  const key = bundleMaskKey(bundle);
  const signal = scanRequest.signal;
  const loaded = requestLayer(key);
  if (recenter)
    loaded.then((ok) => {
      if (
        ok &&
        !signal.aborted &&
        segmented &&
        bundle === chosen &&
        $("showMask").checked
      ) {
        centerBundle(vol[key]);
        render();
      }
    });
}

function centerBundle(mask) {
  // Jump to a contained voxel near the centroid of the selected probability mask.
  const m = vol.transform;
  let sum = [0, 0, 0],
    cnt = 0,
    points = [];
  for (let x = 0; x < 192; x += 2)
    for (let y = 0; y < 192; y += 2)
      for (let z = 0; z < 192; z += 2) {
        const a = Math.round(m[0] * x + m[1] * y + m[2] * z + m[3]),
          b = Math.round(m[4] * x + m[5] * y + m[6] * z + m[7]),
          d = Math.round(m[8] * x + m[9] * y + m[10] * z + m[11]);
        if (a < 0 || a >= 160 || b < 0 || b >= 160 || d < 0 || d >= 96)
          continue;
        const index = (a * 160 + b) * 96 + d;
        if (mask[index >> 3] & (128 >> (index & 7))) {
          points.push([x, y, z]);
          sum[0] += x;
          sum[1] += y;
          sum[2] += z;
          cnt++;
        }
      }
  if (cnt) {
    let best = Infinity;
    for (const pt of points) {
      let dist = 0;
      for (let r = 0; r < 3; r++) dist += (pt[r] - sum[r] / cnt) ** 2;
      if (dist < best) {
        best = dist;
        pos = pt;
      }
    }
  }
}

function bind() {
  for (const s of scans) $("scan").add(new Option("sub-" + s, s));
  $("scan").onchange = loadScan;
  [...views, "three"].forEach((id, mode) => {
    const elm = $(id);
    elm.addEventListener("pointermove", (e) => hoverBundle(e, mode));
    for (const evt of ["pointerleave", "pointerdown", "wheel", "pointercancel"])
      elm.addEventListener(evt, hideTip);
  });
  window.addEventListener("scroll", hideTip, true);
  document
    .querySelectorAll("[data-plane]")
    .forEach((el) => (el.onclick = () => setLayout(el.dataset.plane)));
  for (let i of [2, 1, 0]) {
    const c = $(views[i]),
      r = document.createElement("div");
    r.innerHTML =
      '<label for="r' +
      i +
      '">' +
      planes[i] +
      ' <output id="o' +
      i +
      '"></output></label><input type="range" min="0" max="191" id="r' +
      i +
      '">';
    $("sliders").append(r);
    $("r" + i).oninput = (e) => {
      activePlane = i;
      pos[i] = +e.target.value;
      slices();
    };
    c.onwheel = (e) => {
      e.preventDefault();
      activePlane = i;
      pos[i] = clamp(pos[i] + Math.sign(e.deltaY), 0, 191);
      slices();
    };
    let drag;
    c.oncontextmenu = (e) => e.preventDefault();
    c.onpointerdown = (e) => {
      c.setPointerCapture(e.pointerId);
      activePlane = i;
      drag = {
        x: e.clientX,
        y: e.clientY,
        k: pos[i],
        right: e.button === 2,
        t: contrast,
        moved: false,
      };
    };
    c.onpointermove = (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) < 3 && !drag.moved) return;
      drag.moved = true;
      if (drag.right) contrast = clamp(drag.t * Math.exp(-dy * 0.006), 0.25, 3);
      else pos[i] = clamp(drag.k - Math.round(dy / 4), 0, 191);
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(slices);
    };
    c.onpointerup = (e) => {
      if (drag && !drag.right && !drag.moved) {
        const box = c.getBoundingClientRect(),
          w = Math.min(box.width, box.height),
          u = i === 0 ? 1 : 0,
          v = i === 2 ? 1 : 2;
        pos[u] = clamp(
          Math.round(95.5 - ((e.clientX - box.left - box.width / 2) * 192) / w),
          0,
          191,
        );
        pos[v] = clamp(
          Math.round(95.5 - ((e.clientY - box.top - box.height / 2) * 192) / w),
          0,
          191,
        );
        requestLayer("labels");
        slices();
      }
      drag = null;
    };
    c.onlostpointercapture = () => (drag = null);
  }
  for (const id of ["master", "synth", "tract"])
    $(id).onclick = () => {
      toggle(id, !isOn(id));
      if (id !== "master" && isOn(id)) toggle("master", true);
      showRequestedLayers();
      slices();
    };
  $("cross").onclick = () => {
    $("cross").setAttribute(
      "aria-pressed",
      String($("cross").getAttribute("aria-pressed") !== "true"),
    );
    slices();
  };
  $("base").onchange = () => {
    contrast = 1;
    showRequestedLayers();
    slices();
  };
  for (const id of ["opacity", "anatomy"])
    $(id).oninput = () => {
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(slices);
    };
  $("length").oninput = render;
  for (const key of ["standard", "segmented", "voxel"])
    $(key).onclick = () => {
      segmented = key === "segmented";
      voxelMode = key === "voxel";
      toggle("master", true);
      toggle("tract", true);
      refreshBundle();
      showRequestedLayers();
      render();
    };
  $("bundleSearch").oninput = refreshBundle;
  $("bundleSearch").onkeydown = (e) => {
    if (e.key === "Escape" && e.currentTarget.value) {
      e.currentTarget.value = "";
      refreshBundle();
    }
  };
  $("bundle").onchange = () => {
    refreshBundle();
    if (chosen) {
      $("showMask").checked = true;
      toggle("master", true);
      toggle("tract", true);
    }
    showRequestedLayers(true);
    render();
  };
  $("showMask").onchange = () => {
    showRequestedLayers();
    slices();
  };
  document.querySelectorAll("[data-camera]").forEach(
    (b) =>
      (b.onclick = () => {
        [az, el] = b.dataset.camera.split(",").map(Number);
        zoom = 1;
        if ($("model").hidden) setLayout("multi_3d");
        else render();
      }),
  );
  $("reset").onclick = reset;
  let drag = false,
    x,
    y;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = true;
    x = e.clientX;
    y = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!drag || !ready) return;
    az += (e.clientX - x) * 0.55;
    el = clamp(el + (e.clientY - y) * 0.55, -90, 90);
    x = e.clientX;
    y = e.clientY;
    cancelAnimationFrame(handle);
    handle = requestAnimationFrame(() => draw3(true));
  };
  canvas.onlostpointercapture = () => {
    drag = false;
    cancelAnimationFrame(handle);
    if (ready) draw3();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom = clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.65, 3.5);
    if (ready) draw3();
  };
  for (const id of ["viewerTab", "methodsTab"])
    $(id).onclick = () => {
      hideTip();
      $("viewerTab").classList.toggle("active", id === "viewerTab");
      $("methodsTab").classList.toggle("active", id === "methodsTab");
      $("app").hidden = id === "methodsTab";
      $("methods").hidden = id !== "methodsTab";
      window.scrollTo(0, 0);
    };
  mobileQuery.addEventListener("change", () => {
    if (view === "multi_3d" || view === "axial") setLayout(defaultLayout());
  });
  setLayout(defaultLayout());
  loadScan();
}
bind();
