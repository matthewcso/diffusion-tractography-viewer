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
async function unpack(str) {
  const bin = atob(str),
    u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  const out = new Blob([u])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}
function paths(image, mode, quick = false) {
  const w = image.width,
    data = image.data,
    zbuf = new Float32Array(w * w);
  zbuf.fill(-500);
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
function draw3(quick = false) {
  let ctx = canvas.getContext("2d"),
    im = ctx.createImageData(800, 800);
  new Uint32Array(im.data.buffer).fill(0xff080502);
  paths(im, 3, quick);
  ctx.putImageData(im, 0, 0);
  $("angle").textContent =
    (Math.round(((az % 360) + 360) % 360) % 360) +
    "° / " +
    Math.round(el) +
    "°";
}
let ready = false,
  segmented = false,
  chosen = 0,
  handle = 0,
  view = "multi_3d",
  ticket = 0,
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
  const h = (i * 137.508) % 360;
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
  return [tractNames[stem] || stem, ...rest.map((t) => regions[t] || t)].join(
    " · ",
  );
}
function refreshBundle() {
  chosen = Number($("bundle").value);
  $("bundleBox").hidden = !segmented;
  $("legend").hidden = segmented;
  $("standard").classList.toggle("active", !segmented);
  $("segmented").classList.toggle("active", segmented);
  $("standard").setAttribute("aria-pressed", String(!segmented));
  $("segmented").setAttribute("aria-pressed", String(segmented));
  $("maskLabel").hidden = !chosen;
  $("key").hidden = !!chosen;
  $("swatch").hidden = !chosen;
  $("swatch").style.background = rgb(chosen);
  $("modelTitle").textContent = segmented
    ? chosen
      ? BUNDLES[chosen - 1].replaceAll("_", " ")
      : "Tract segmentation"
    : "3D tracts";
  $("bundle").title = chosen
    ? longName(BUNDLES[chosen - 1])
    : "All labeled streamlines";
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
    base = $("base").value,
    arr = vol[base],
    m = vol.transform;
  const q = pos.slice(),
    alpha = isOn("master") && isOn("synth") ? +$("anatomy").value : 0;
  const fiber = isOn("master") && isOn("tract") ? +$("opacity").value : 0;
  const mask = fiber > 0 && segmented && chosen && $("showMask").checked,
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
      const lab = vol.labels[k];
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
        const h =
          ((Math.round(X) * 160 + Math.round(Y)) * 96 + Math.round(Z)) * 9;
        if (vol.masks[h + ((chosen - 1) >> 3)] & (128 >> ((chosen - 1) % 8))) {
          r += (clr[0] - r) * fiber;
          g += (clr[1] - g) * fiber;
          b += (clr[2] - b) * fiber;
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
  if (fiber > 0) {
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
function slices() {
  if (!ready) return;
  for (let i = 0; i < 3; i++) {
    if (!$(views[i]).parentNode.hidden) drawSlice(i);
    $(cols[i]).textContent = pos[i] + 1 + " / 192";
    $("r" + i).value = pos[i];
    $("o" + i).value = pos[i] + 1;
  }
  const lab = vol.labels[(pos[0] * 192 + pos[1]) * 192 + pos[2]];
  $("region").textContent =
    (lab ? lmap[lab].name : "Outside labeled anatomy") +
    "  ·  " +
    $("base").selectedOptions[0].text.split(" · ")[0];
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
function setLayout(name) {
  view = name;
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
  $("length").value = 30;
  $("base").value = "flair";
  $("opacity").value = 0.4;
  $("anatomy").value = 0.3;
  $("cross").setAttribute("aria-pressed", "true");
  $("showMask").checked = false;
  toggle("master", true);
  toggle("tract", true);
  toggle("synth", false);
  segmented = false;
  $("bundle").value = "0";
  refreshBundle();
  setLayout("multi_3d");
}
function loadScan() {
  const name = $("scan").value;
  ticket++;
  ready = false;
  $("loading").hidden = false;
  $("loading").textContent = "Loading sub-" + name + "…";
  if (window.embeddedScans) {
    window.acceptScan(window.embeddedScans[name]);
    return;
  }
  const js = document.createElement("script");
  js.src = "examples/sub-" + name + ".js";
  js.onload = () => js.remove();
  js.onerror = () => {
    if ($("scan").value === name)
      $("loading").textContent =
        "Scan data unavailable. Keep the examples folder beside index.html.";
  };
  document.head.append(js);
}
window.acceptScan = async (packet) => {
  if (packet.id !== $("scan").value) return;
  const expected = ticket;
  try {
    const data = {
      standard: packet.standard,
      transform: packet.transform,
      counts: packet.counts,
      id: packet.id,
    };
    for (const key of [
      "flair",
      "labels",
      "dec",
      "dwi",
      "b0",
      "md",
      "fa",
      "ad",
      "rd",
      "masks",
      "lines",
    ]) {
      data[key] = await unpack(packet[key]);
      if (expected !== ticket) return;
    }
    vol = data;
    tr = new Uint16Array(vol.lines.buffer);
    starts = [];
    ranges = [];
    for (let p = 0; p < tr.length;) {
      starts.push(p);
      const n = tr[p],
        r = [999, 0, 999, 0, 999, 0];
      p += 3;
      for (let j = 0; j < n; j++)
        for (let h = 0; h < 3; h++) {
          const f = tr[p++] / 128;
          r[2 * h] = Math.min(r[2 * h], f);
          r[2 * h + 1] = Math.max(r[2 * h + 1], f);
        }
      ranges.push(...r);
    }
    if (starts.length !== vol.counts.reduce((a, b) => a + b, 0))
      throw Error("Invalid path count");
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
        '<em style="background:' +
        rgb(i) +
        '"></em>' +
        name.replaceAll("_", " ");
      el.title = longName(name);
      el.onclick = () => {
        $("bundle").value = i;
        $("bundle").onchange();
      };
      $("key").append(el);
    });
    $("bundle").value = selected;
    if (selected !== "0" && !vol.counts[+selected])
      $("showMask").checked = true;
    pos = [96, 96, 106];
    contrast = 1;
    ready = true;
    refreshBundle();
    if (segmented && chosen) $("bundle").onchange();
    else render();
    $("loading").hidden = true;
  } catch (err) {
    $("loading").textContent = "Could not load the local scan. " + err.message;
    console.error(err);
  }
};

function bind() {
  for (const s of scans) $("scan").add(new Option("ds004910  /  sub-" + s, s));
  $("scan").onchange = loadScan;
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
      pos[i] = +e.target.value;
      slices();
    };
    c.onwheel = (e) => {
      e.preventDefault();
      pos[i] = clamp(pos[i] + Math.sign(e.deltaY), 0, 191);
      slices();
    };
    let drag;
    c.oncontextmenu = (e) => e.preventDefault();
    c.onpointerdown = (e) => {
      c.setPointerCapture(e.pointerId);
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
    slices();
  };
  for (const id of ["opacity", "anatomy"])
    $(id).oninput = () => {
      cancelAnimationFrame(handle);
      handle = requestAnimationFrame(slices);
    };
  $("length").oninput = render;
  $("standard").onclick = () => {
    segmented = false;
    refreshBundle();
    render();
  };
  $("segmented").onclick = () => {
    segmented = true;
    refreshBundle();
    render();
  };
  $("bundle").onchange = () => {
    refreshBundle();
    if (chosen) {
      $("showMask").checked = true;
      toggle("master", true);
      toggle("tract", true);
      // Jump to a contained voxel near the centroid of the selected probability mask.
      const m = vol.transform,
        bit = 128 >> ((chosen - 1) % 8),
        byte = (chosen - 1) >> 3;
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
            if (vol.masks[((a * 160 + b) * 96 + d) * 9 + byte] & bit) {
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
    render();
  };
  $("showMask").onchange = slices;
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
      $("viewerTab").classList.toggle("active", id === "viewerTab");
      $("methodsTab").classList.toggle("active", id === "methodsTab");
      $("app").hidden = id === "methodsTab";
      $("methods").hidden = id !== "methodsTab";
      window.scrollTo(0, 0);
    };
  loadScan();
}
bind();
