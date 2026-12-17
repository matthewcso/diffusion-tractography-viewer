/* ==========================================================================
   MedView Core — Reusable Cross-Sectional Imaging Workstation Engine
   Handles: Top bar (Methodology yellow btn, Patient dropdown + Upload,
   OHIF tools + Eraser, Layout dropdown, Crosshairs toggle, Reset/Transforms,
   Undo/Redo), Collapsible Scrollable Left/Right Rails, Right-Edge Slice
   Scrubbers, Per-Segmentation Dropdown Options (40% default opacity +
   searchable labelmaps), Selected Segment live readout, Double-Click
   Maximize, and 2D OHIF Annotation Engine.
   ========================================================================== */

(function (global) {
  "use strict";

  const ICONS = {
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
    caret: '<svg class="mv-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    ruler: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 8.7 8.7 21.3c-1 1-2.5 1-3.4 0l-2.6-2.6c-1-1-1-2.5 0-3.4L15.3 2.7c1-1 2.5-1 3.4 0l2.6 2.6c1 1 1 2.5 0 3.4Z"/><path d="m7.5 10.5 2 2"/><path d="m10.5 7.5 2 2"/><path d="m13.5 4.5 2 2"/><path d="m4.5 13.5 2 2"/></svg>',
    scroll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="m8 7 4-4 4 4"/><path d="m8 17 4 4 4-4"/></svg>',
    zoom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/></svg>',
    pan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20"/><path d="m9 5 3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/></svg>',
    wl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    layout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    crosshair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/></svg>',
    eraser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    chevLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    chevRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    chevDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
  };

  const ANNOTATION_TOOLS = [
    { id: "length", label: "Length" },
    { id: "bidirectional", label: "Bidirectional" },
    { id: "arrow", label: "Annotation" },
    { id: "ellipse", label: "Ellipse" },
    { id: "rectangle", label: "Rectangle" },
    { id: "circle", label: "Circle" },
    { id: "freehand", label: "Freehand ROI" },
    { id: "spline", label: "Spline ROI" },
    { id: "angle", label: "Angle" },
    { id: "eraser", label: "Eraser", danger: true },
  ];

  const LAYOUT_OPTIONS = [
    { id: "multi_3d", label: "MPR + 3D (2×2)", sub: "Axial · Coronal · Sagittal · 3D" },
    { id: "multi_row", label: "Multiplanar (1×3)", sub: "Axial · Coronal · Sagittal" },
    { id: "axial", label: "Axial", sub: "Single axial viewport" },
    { id: "coronal", label: "Coronal", sub: "Single coronal viewport" },
    { id: "sagittal", label: "Sagittal", sub: "Single sagittal viewport" },
    { id: "three", label: "3D View", sub: "Single 3D viewport" },
  ];

  const WL_PRESETS = [
    { id: "default", label: "Auto / Default", modality: "MRI/CT", contrast: 1.0, levelShift: 0 },
    { id: "high", label: "High Contrast", modality: "MRI", contrast: 1.45, levelShift: -12 },
    { id: "soft", label: "Soft / Wide", modality: "MRI", contrast: 0.72, levelShift: 10 },
    { id: "ct_brain", label: "CT Brain (W:80 L:40)", modality: "CT", window: 80, level: 40 },
    { id: "ct_soft", label: "CT Soft Tissue (W:400 L:40)", modality: "CT", window: 400, level: 40 },
    { id: "ct_lung", label: "CT Lung / Airway (W:1500 L:-600)", modality: "CT", window: 1500, level: -600 },
    { id: "ct_bone", label: "CT Bone (W:2000 L:300)", modality: "CT", window: 2000, level: 300 },
  ];

  /* ------------------------------------------------------------------------
     2D OHIF Annotation Engine (with Eraser, Undo/Redo, mm calibration)
     ------------------------------------------------------------------------ */
  class AnnotationEngine {
    constructor(options = {}) {
      this.mmPerPixel = options.mmPerPixel || (() => 0.333);
      this.onHistoryChange = options.onHistoryChange || (() => {});
      this.onRequestText = options.onRequestText || null;
      this.annotations = [];
      this.undoStack = [];
      this.redoStack = [];
      this.activeTool = "scroll";
      this.draft = null;
      this.canvases = new Map();
    }

    registerCanvas(planeId, canvas, getSliceIndex, projection = {}) {
      const {
        fromCanvasPoint = (point) => point,
        toCanvasPoint = (point) => point,
      } = projection;
      this.canvases.set(planeId, { canvas, getSliceIndex, toCanvasPoint });
      this._bindCanvas(planeId, canvas, getSliceIndex, fromCanvasPoint, toCanvasPoint);
    }

    setTool(toolId) {
      this.activeTool = toolId;
      this.draft = null;
      const isAnnot = ANNOTATION_TOOLS.some((t) => t.id === toolId);
      for (const { canvas } of this.canvases.values()) {
        canvas.classList.toggle("interactive", isAnnot);
        canvas.style.cursor = toolId === "eraser" ? "not-allowed" : isAnnot ? "crosshair" : "";
      }
      this.redrawAll();
    }

    _pushUndo() {
      this.undoStack.push(JSON.stringify(this.annotations));
      if (this.undoStack.length > 40) this.undoStack.shift();
      this.redoStack = [];
      this.onHistoryChange(this.undoStack.length > 0, false);
    }

    undo() {
      if (!this.undoStack.length) return;
      this.redoStack.push(JSON.stringify(this.annotations));
      this.annotations = JSON.parse(this.undoStack.pop());
      this.onHistoryChange(this.undoStack.length > 0, this.redoStack.length > 0);
      this.redrawAll();
    }

    redo() {
      if (!this.redoStack.length) return;
      this.undoStack.push(JSON.stringify(this.annotations));
      this.annotations = JSON.parse(this.redoStack.pop());
      this.onHistoryChange(this.undoStack.length > 0, this.redoStack.length > 0);
      this.redrawAll();
    }

    clearAll() {
      if (!this.annotations.length) return;
      this._pushUndo();
      this.annotations = [];
      this.redrawAll();
    }

    _normPos(canvas, e) {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) / Math.max(1, r.width),
        y: (e.clientY - r.top) / Math.max(1, r.height),
      };
    }

    _hitTest(planeId, sliceIdx, pt, toCanvasPoint) {
      const tol = 0.035;
      for (let i = this.annotations.length - 1; i >= 0; i--) {
        const a = this.annotations[i];
        if (a.planeId !== planeId || a.sliceIdx !== sliceIdx) continue;
        const points = a.points.map((point) => toCanvasPoint(point));
        if (points.every(Boolean)) {
          for (let j = 0; j < points.length; j++) {
            const p = points[j];
            if (Math.hypot(p.x - pt.x, p.y - pt.y) < tol) return i;
            if (j > 0) {
              const q = points[j - 1];
              const d = this._distToSeg(pt, q, p);
              if (d < tol * 0.75) return i;
            }
          }
          if (a.type === "ellipse" || a.type === "circle" || a.type === "rectangle") {
            const [p0, p1] = points;
            if (p0 && p1) {
              const minX = Math.min(p0.x, p1.x) - tol, maxX = Math.max(p0.x, p1.x) + tol;
              const minY = Math.min(p0.y, p1.y) - tol, maxY = Math.max(p0.y, p1.y) + tol;
              if (pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY) return i;
            }
          }
        }
      }
      return -1;
    }

    _distToSeg(p, v, w) {
      const l2 = (v.x - w.x) ** 2 + (v.y - w.y) ** 2;
      if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
      let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
    }

    _bindCanvas(planeId, canvas, getSliceIndex, fromCanvasPoint, toCanvasPoint) {
      let activePointer = null;
      canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        const tool = this.activeTool;
        if (!ANNOTATION_TOOLS.some((t) => t.id === tool)) return;
        e.stopPropagation();
        const canvasPoint = this._normPos(canvas, e);
        const pt = fromCanvasPoint(canvasPoint);
        const sliceIdx = getSliceIndex();

        if (tool === "eraser") {
          const hit = this._hitTest(planeId, sliceIdx, canvasPoint, toCanvasPoint);
          if (hit >= 0) {
            this._pushUndo();
            this.annotations.splice(hit, 1);
            this.redrawAll();
          }
          return;
        }
        if (!pt) return;

        if (tool === "angle") {
          if (!this.draft || this.draft.planeId !== planeId || this.draft.sliceIdx !== sliceIdx) {
            this.draft = { type: "angle", planeId, sliceIdx, points: [pt, pt] };
          } else if (this.draft.points.length === 2) {
            this.draft.points.push(pt);
          } else {
            this.draft.points[2] = pt;
            this._pushUndo();
            this.annotations.push(this.draft);
            this.draft = null;
          }
          this.redrawAll();
          return;
        }

        canvas.setPointerCapture(e.pointerId);
        activePointer = e.pointerId;
        this.draft = {
          type: tool,
          planeId,
          sliceIdx,
          points: tool === "freehand" || tool === "spline" ? [pt] : [pt, pt],
          text: "",
        };
        this.redrawAll();
      });

      canvas.addEventListener("pointermove", (e) => {
        if (!this.draft || this.draft.planeId !== planeId) return;
        if (this.draft.type !== "angle" && activePointer !== e.pointerId) return;
        const canvasPoint = this._normPos(canvas, e);
        const pt = fromCanvasPoint(canvasPoint);
        if (!pt) return;
        if (this.draft.type === "freehand" || this.draft.type === "spline") {
          const last = toCanvasPoint(this.draft.points.at(-1));
          if (last && Math.hypot(canvasPoint.x - last.x, canvasPoint.y - last.y) > 0.006) {
            this.draft.points.push(pt);
          }
        } else if (this.draft.type === "angle") {
          this.draft.points[this.draft.points.length - 1] = pt;
        } else {
          this.draft.points[1] = pt;
        }
        this.redrawAll();
      });

      canvas.addEventListener("pointerup", (e) => {
        if (activePointer !== e.pointerId) return;
        activePointer = null;
        if (!this.draft || this.draft.planeId !== planeId || this.draft.type === "angle") return;
        const finished = this.draft;
        this.draft = null;
        const [start, end] = finished.points.slice(0, 2).map((point) => toCanvasPoint(point));
        if (start && end) {
          const d = Math.hypot(end.x - start.x, end.y - start.y);
          if (finished.type === "arrow") {
            if (d <= 0.008) {
              const labelPoint = {
                x: start.x + (start.x < 0.8 ? 0.06 : -0.06),
                y: start.y + (start.y > 0.15 ? -0.05 : 0.05),
              };
              finished.points[1] = fromCanvasPoint(labelPoint) || finished.points[0];
            }
            if (this.onRequestText) {
              this.redrawAll();
              this.onRequestText((label) => {
                finished.text = label || "Finding";
                this._pushUndo();
                this.annotations.push(finished);
                this.redrawAll();
              });
              return;
            }
            finished.text = "Finding";
            this._pushUndo();
            this.annotations.push(finished);
          } else if (d > 0.008 || finished.points.length > 3) {
            this._pushUndo();
            this.annotations.push(finished);
          }
        }
        this.redrawAll();
      });
      canvas.addEventListener("pointercancel", (e) => {
        if (activePointer !== e.pointerId) return;
        activePointer = null;
        if (this.draft?.planeId === planeId) {
          this.draft = null;
          this.redrawAll();
        }
      });
    }

    redrawAll() {
      for (const [planeId, { canvas, getSliceIndex, toCanvasPoint }] of this.canvases.entries()) {
        this._drawPlane(planeId, canvas, getSliceIndex(), toCanvasPoint);
      }
    }

    _drawPlane(planeId, canvas, sliceIdx, toCanvasPoint) {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      const mmScale = this.mmPerPixel(planeId, Math.min(w, h), w, h);

      const items = this.annotations.filter(
        (a) => a.planeId === planeId && a.sliceIdx === sliceIdx
      );
      if (this.draft?.planeId === planeId && this.draft.sliceIdx === sliceIdx) items.push(this.draft);

      for (const a of items) {
        const projected = a.points.map((point) => toCanvasPoint(point));
        if (!projected.every(Boolean)) continue;
        const pts = projected.map((p) => ({ x: p.x * w, y: p.y * h }));
        ctx.save();
        ctx.strokeStyle = "#facc15";
        ctx.fillStyle = "#facc15";
        ctx.lineWidth = 1.75;
        ctx.font = '600 11px "JetBrains Mono", monospace';

        if (a.type === "length" && pts.length >= 2) {
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[1].x, pts[1].y);
          ctx.stroke();
          ctx.setLineDash([]);
          this._drawHandles(ctx, pts);
          const distMm = (Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) * mmScale).toFixed(1);
          this._drawLabel(ctx, pts[1].x + 8, pts[1].y - 6, `${distMm} mm`);
        } else if (a.type === "bidirectional" && pts.length >= 2) {
          const [p0, p1] = pts;
          const dx = p1.x - p0.x, dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy);
          const mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2;
          const px = -dy * 0.35, py = dx * 0.35;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
          ctx.moveTo(mx - px, my - py); ctx.lineTo(mx + px, my + py);
          ctx.stroke();
          ctx.setLineDash([]);
          this._drawHandles(ctx, [p0, p1]);
          const l1 = (len * mmScale).toFixed(1);
          const l2 = (len * 0.7 * mmScale).toFixed(1);
          this._drawLabel(ctx, p1.x + 8, p1.y - 6, `${l1} × ${l2} mm`);
        } else if (a.type === "arrow" && pts.length >= 2) {
          const [p0, p1] = pts;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
          const ang = Math.atan2(p0.y - p1.y, p0.x - p1.x);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p0.x - 9 * Math.cos(ang - 0.45), p0.y - 9 * Math.sin(ang - 0.45));
          ctx.lineTo(p0.x - 9 * Math.cos(ang + 0.45), p0.y - 9 * Math.sin(ang + 0.45));
          ctx.closePath();
          ctx.fill();
          this._drawLabel(ctx, p1.x + 6, p1.y - 4, a.text || "Annotation");
        } else if ((a.type === "ellipse" || a.type === "circle") && pts.length >= 2) {
          const [p0, p1] = pts;
          const cx = (p0.x + p1.x) / 2, cy = (p0.y + p1.y) / 2;
          let rx = Math.abs(p1.x - p0.x) / 2, ry = Math.abs(p1.y - p0.y) / 2;
          if (a.type === "circle") rx = ry = Math.max(rx, ry);
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(250, 204, 21, 0.12)";
          ctx.fill();
          ctx.stroke();
          const area = (Math.PI * rx * ry * mmScale * mmScale).toFixed(1);
          this._drawLabel(ctx, cx + rx + 6, cy, `${area} mm²`);
        } else if (a.type === "rectangle" && pts.length >= 2) {
          const [p0, p1] = pts;
          const rx = Math.min(p0.x, p1.x), ry = Math.min(p0.y, p1.y);
          const rw = Math.abs(p1.x - p0.x), rh = Math.abs(p1.y - p0.y);
          ctx.fillStyle = "rgba(250, 204, 21, 0.12)";
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          const area = (rw * rh * mmScale * mmScale).toFixed(1);
          this._drawLabel(ctx, rx + rw + 6, ry + 12, `${area} mm²`);
        } else if ((a.type === "freehand" || a.type === "spline") && pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.closePath();
          ctx.fillStyle = "rgba(250, 204, 21, 0.12)";
          ctx.fill();
          ctx.stroke();
          let areaPx = 0;
          for (let i = 0; i < pts.length; i++) {
            const j = (i + 1) % pts.length;
            areaPx += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
          }
          const area = (Math.abs(areaPx) * 0.5 * mmScale * mmScale).toFixed(1);
          this._drawLabel(ctx, pts[0].x + 6, pts[0].y - 6, `${area} mm²`);
        } else if (a.type === "angle" && pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[1].x, pts[1].y);
          if (pts[2]) ctx.lineTo(pts[2].x, pts[2].y);
          ctx.stroke();
          this._drawHandles(ctx, pts);
          if (pts[2]) {
            const v1x = pts[0].x - pts[1].x, v1y = pts[0].y - pts[1].y;
            const v2x = pts[2].x - pts[1].x, v2y = pts[2].y - pts[1].y;
            const dot = v1x * v2x + v1y * v2y;
            const deg = (Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1)))) * 180 / Math.PI).toFixed(1);
            this._drawLabel(ctx, pts[1].x + 8, pts[1].y - 6, `${deg}°`);
          }
        }
        ctx.restore();
      }
    }

    _drawHandles(ctx, pts) {
      ctx.fillStyle = "#facc15";
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawLabel(ctx, x, y, text) {
      ctx.fillStyle = "rgba(4, 9, 20, 0.82)";
      const m = ctx.measureText(text);
      const bx = Math.max(4, Math.min(ctx.canvas.width - m.width - 12, x));
      const by = Math.max(16, Math.min(ctx.canvas.height - 6, y));
      ctx.fillRect(bx - 4, by - 12, m.width + 8, 16);
      ctx.fillStyle = "#facc15";
      ctx.fillText(text, bx, by);
    }
  }

  /* ------------------------------------------------------------------------
     MedViewShell — Builds & Controls the Common Workstation UI
     ------------------------------------------------------------------------ */
  class MedViewShell {
    constructor(config) {
      this.cfg = Object.assign(
        {
          root: document.body,
          title: "Medical Imaging Viewer",
          modality: "MRI",
          singleCanvasHost: false,
          patients: [],
          supportsUpload: false,
          uploadLabel: "Upload patient (.nii / .nii.gz)",
          baseMaps: [],
          segmentations: [],
          transformActions: null,
          cameraPresets: [
            { label: "Anterior", value: "0,0" },
            { label: "Left", value: "90,0" },
            { label: "Superior", value: "180,90" },
            { label: "Posterior", value: "180,0" },
            { label: "Right", value: "270,0" },
            { label: "Inferior", value: "0,-90" },
          ],
          onPatientChange: () => {},
          onUploadRequest: () => {},
          onBaseMapChange: () => {},
          onLayoutChange: () => {},
          onToolChange: () => {},
          onCrosshairsChange: () => {},
          onWLPreset: () => {},
          onTransform: () => {},
          onReset: () => {},
          onCapture: () => {},
          onMasterSegToggle: () => {},
          onSegToggle: () => {},
          onSegOpacity: () => {},
          onSegLabelSelect: () => {},
          onCameraPreset: () => {},
          onMethodologyToggle: () => {},
        },
        config
      );

      this.state = {
        activeTool: "scroll",
        lastAnnotTool: "length",
        layout: "multi_3d",
        prevLayout: "multi_3d",
        maximizedPane: null,
        crosshairs: true,
        methodologyOpen: false,
        leftCollapsed: false,
        rightCollapsed: false,
        masterSegOn: true,
        activeBaseMap: this.cfg.baseMaps[0]?.id || "flair",
        activePatientId: this.cfg.patients[0]?.id || "",
        cinePlaying: false,
      };

      this.segStates = new Map();
      for (const s of this.cfg.segmentations) {
        this.segStates.set(s.id, {
          enabled: s.enabled !== undefined ? s.enabled : false,
          opacity: s.opacity !== undefined ? s.opacity : 0.4,
          selectedLabel: null,
          open: false,
        });
      }

      this.annotations = new AnnotationEngine({
        mmPerPixel: this.cfg.mmPerPixel,
        onHistoryChange: (canUndo, canRedo) => {
          if (this.els.undoBtn) this.els.undoBtn.disabled = !canUndo;
          if (this.els.redoBtn) this.els.redoBtn.disabled = !canRedo;
        },
        onRequestText: (cb) => this.openTextModal("Annotation Label", cb),
      });

      this.els = {};
      this._openDropdown = null;
      this._cineTimer = null;
      this._build();
      this._wireGlobalEvents();
    }

    _build() {
      const root = typeof this.cfg.root === "string" ? document.querySelector(this.cfg.root) : this.cfg.root;
      root.innerHTML = "";

      // 1. Top Bar
      const topbar = document.createElement("header");
      topbar.className = "mv-topbar";
      topbar.innerHTML = `
        <div class="mv-top-left">
          <div class="mv-dropdown-wrap" id="mv-patient-wrap">
            <button type="button" class="mv-patient-btn" id="mv-patient-btn" aria-expanded="false" aria-controls="mv-patient-menu">
              <span class="mv-patient-text">
                <span class="mv-patient-title" id="mv-patient-title">Select patient</span>
                <span class="mv-patient-sub" id="mv-patient-sub"></span>
              </span>
              ${ICONS.caret}
            </button>
            <div class="mv-dropdown-menu" id="mv-patient-menu" hidden></div>
          </div>
        </div>

        <div class="mv-top-center" role="toolbar" aria-label="Viewer tools">
          <div class="mv-dropdown-wrap mv-tool-group" id="mv-annot-wrap">
            <button type="button" class="mv-tool-btn" id="mv-tool-annot" title="Annotations & Measurements">
              ${ICONS.ruler}
            </button>
            <button type="button" class="mv-tool-btn mv-tool-split-caret" id="mv-annot-caret" title="Select measurement tool" aria-expanded="false" aria-controls="mv-annot-menu">
              ${ICONS.caret}
            </button>
            <div class="mv-dropdown-menu" id="mv-annot-menu" hidden></div>
          </div>

          <button type="button" class="mv-tool-btn active" id="mv-tool-scroll" data-tool="scroll" title="Stack Scroll (Left-drag default)">
            ${ICONS.scroll}
          </button>
          <button type="button" class="mv-tool-btn" id="mv-tool-zoom" data-tool="zoom" title="Zoom (Left-drag)">
            ${ICONS.zoom}
          </button>
          <button type="button" class="mv-tool-btn" id="mv-tool-pan" data-tool="pan" title="Pan (Left-drag)">
            ${ICONS.pan}
          </button>

          <div class="mv-dropdown-wrap mv-tool-group" id="mv-wl-wrap">
            <button type="button" class="mv-tool-btn" id="mv-tool-wl" data-tool="wl" title="Window / Level (Always Right-drag)">
              ${ICONS.wl}
            </button>
            <button type="button" class="mv-tool-btn mv-tool-split-caret" id="mv-wl-caret" title="Window / Level Presets" aria-expanded="false" aria-controls="mv-wl-menu">
              ${ICONS.caret}
            </button>
            <div class="mv-dropdown-menu" id="mv-wl-menu" hidden></div>
          </div>

          <button type="button" class="mv-tool-btn" id="mv-tool-capture" title="Capture Snapshot PNG">
            ${ICONS.camera}
          </button>

          <div class="mv-dropdown-wrap mv-tool-group" id="mv-layout-wrap">
            <button type="button" class="mv-tool-btn" id="mv-layout-btn" title="Viewport Layout" aria-expanded="false" aria-controls="mv-layout-menu">
              ${ICONS.layout}${ICONS.caret}
            </button>
            <div class="mv-dropdown-menu" id="mv-layout-menu" hidden></div>
          </div>

          <button type="button" class="mv-tool-btn toggle-on" id="mv-tool-crosshairs" aria-pressed="true" title="Toggle Crosshairs">
            ${ICONS.crosshair}
          </button>

          <div class="mv-dropdown-wrap mv-tool-group" id="mv-reset-wrap">
            <button type="button" class="mv-tool-btn" id="mv-tool-reset" title="Reset View">
              ${ICONS.reset}
            </button>
            <button type="button" class="mv-tool-btn mv-tool-split-caret" id="mv-reset-caret" title="View Transforms & Cine" aria-expanded="false" aria-controls="mv-reset-menu">
              ${ICONS.caret}
            </button>
            <div class="mv-dropdown-menu align-right" id="mv-reset-menu" hidden></div>
          </div>
        </div>

        <div class="mv-top-right">
          <div id="mv-extra-top-actions" style="display:flex;align-items:center;gap:4px;"></div>
          <button type="button" class="mv-methodology-btn" id="mv-methodology-btn">
            ${ICONS.book}<span>Methodology</span>
          </button>
        </div>
      `;
      root.appendChild(topbar);

      // 2. App Body (Viewer + Methodology)
      const body = document.createElement("div");
      body.className = "mv-app-body";
      body.innerHTML = `
        <div id="mv-viewer-container">
          <div class="mv-workspace">
            <aside class="mv-rail mv-left-rail" id="mv-left-rail" aria-label="Series">
              <div class="mv-rail-header">
                <h2 class="mv-rail-title">Series</h2>
                <div class="mv-rail-header-actions">
                  <button type="button" class="mv-icon-btn" id="mv-left-collapse" title="Minimize Series">${ICONS.chevLeft}</button>
                </div>
              </div>
              <div class="mv-rail-body mv-scroll" id="mv-base-maps-list"></div>
            </aside>

            <main class="mv-stage-wrap" id="mv-stage-wrap">
              <div class="mv-stage ${this.cfg.singleCanvasHost ? "single-canvas-host" : "layout-" + this.state.layout}" id="mv-stage"></div>
              <div class="mv-loading" id="mv-loading" hidden>
                <span id="mv-loading-text">Loading scan…</span>
              </div>
            </main>

            <aside class="mv-rail mv-right-rail" id="mv-right-rail" aria-label="Segmentations">
              <div class="mv-rail-header">
                <h2 class="mv-rail-title">Segmentations</h2>
                <div class="mv-rail-header-actions">
                  <button type="button" class="mv-switch on mv-master-switch" id="mv-master-seg" role="switch" aria-checked="true" title="Toggle all segmentations"></button>
                  <button type="button" class="mv-icon-btn" id="mv-right-collapse" title="Minimize Segmentations">${ICONS.chevRight}</button>
                </div>
              </div>
              <div class="mv-selected-seg-box">
                <div class="mv-selected-seg-label">Selected Segment</div>
                <div class="mv-selected-seg-value" id="mv-selected-seg">
                  <span class="mv-selected-seg-dot" id="mv-selected-seg-dot"></span>
                  <span class="mv-selected-seg-text" id="mv-selected-seg-text">Hover or target a segment</span>
                </div>
              </div>
              <div class="mv-rail-body mv-scroll" id="mv-seg-list"></div>
            </aside>
          </div>

          <section class="mv-metrics-bar" aria-label="Image Metrics">
            <div class="mv-metrics-head">
              <div class="mv-metrics-head-left">
                <h2 class="mv-rail-title">Image Metrics</h2>
                <span class="mv-status-dot"></span>
                <span class="mv-metrics-status" id="mv-metrics-status">READY</span>
              </div>
              <span class="mv-metrics-status" id="mv-metrics-hint">
                <span class="mv-metrics-hint-mouse">Left-drag scroll · Right-drag W/L · Double-click maximize</span>
                <span class="mv-metrics-hint-touch">Drag to scroll · Pinch to zoom · Double-tap to maximize</span>
              </span>
            </div>
            <div class="mv-metrics-grid" id="mv-metrics-grid"></div>
          </section>
        </div>

        <article class="mv-methodology-view" id="mv-methodology-view" hidden></article>
        <div class="mv-toast" id="mv-toast" role="status" aria-live="polite"></div>
      `;
      root.appendChild(body);

      this.els = {
        methodologyBtn: root.querySelector("#mv-methodology-btn"),
        methodologyView: root.querySelector("#mv-methodology-view"),
        viewerContainer: root.querySelector("#mv-viewer-container"),
        patientBtn: root.querySelector("#mv-patient-btn"),
        patientTitle: root.querySelector("#mv-patient-title"),
        patientSub: root.querySelector("#mv-patient-sub"),
        patientMenu: root.querySelector("#mv-patient-menu"),
        annotBtn: root.querySelector("#mv-tool-annot"),
        annotCaret: root.querySelector("#mv-annot-caret"),
        annotMenu: root.querySelector("#mv-annot-menu"),
        wlBtn: root.querySelector("#mv-tool-wl"),
        wlCaret: root.querySelector("#mv-wl-caret"),
        wlMenu: root.querySelector("#mv-wl-menu"),
        layoutBtn: root.querySelector("#mv-layout-btn"),
        layoutMenu: root.querySelector("#mv-layout-menu"),
        crossBtn: root.querySelector("#mv-tool-crosshairs"),
        resetBtn: root.querySelector("#mv-tool-reset"),
        resetCaret: root.querySelector("#mv-reset-caret"),
        resetMenu: root.querySelector("#mv-reset-menu"),
        captureBtn: root.querySelector("#mv-tool-capture"),
        undoBtn: root.querySelector("#mv-undo-btn"),
        redoBtn: root.querySelector("#mv-redo-btn"),
        extraTop: root.querySelector("#mv-extra-top-actions"),
        leftRail: root.querySelector("#mv-left-rail"),
        leftCollapse: root.querySelector("#mv-left-collapse"),
        baseMapsList: root.querySelector("#mv-base-maps-list"),
        stageWrap: root.querySelector("#mv-stage-wrap"),
        stage: root.querySelector("#mv-stage"),
        loading: root.querySelector("#mv-loading"),
        loadingText: root.querySelector("#mv-loading-text"),
        rightRail: root.querySelector("#mv-right-rail"),
        rightCollapse: root.querySelector("#mv-right-collapse"),
        masterSeg: root.querySelector("#mv-master-seg"),
        selectedSegDot: root.querySelector("#mv-selected-seg-dot"),
        selectedSegText: root.querySelector("#mv-selected-seg-text"),
        segList: root.querySelector("#mv-seg-list"),
        metricsStatus: root.querySelector("#mv-metrics-status"),
        metricsGrid: root.querySelector("#mv-metrics-grid"),
        toast: root.querySelector("#mv-toast"),
      };

      for (const menu of [this.els.patientMenu, this.els.annotMenu, this.els.wlMenu,
        this.els.layoutMenu, this.els.resetMenu]) {
        document.body.appendChild(menu);
      }
      this.renderPatients(this.cfg.patients);
      this._renderAnnotMenu();
      this._renderWLMenu();
      this._renderLayoutMenu();
      this._renderResetMenu();
      this.renderBaseMaps(this.cfg.baseMaps);
      this.renderSegmentations(this.cfg.segmentations);
    }

    _positionDropdown(menuEl, triggerBtn) {
      if (!menuEl || !triggerBtn) return;
      const r = triggerBtn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      menuEl.style.left = "0px";
      menuEl.style.top = "0px";
      menuEl.style.maxHeight = "";
      const mw = menuEl.offsetWidth;
      const mh = menuEl.offsetHeight;
      let left = menuEl.classList.contains("align-right") ? r.right - mw : r.left;
      left = Math.max(8, Math.min(vw - mw - 8, left));
      const below = Math.max(0, vh - r.bottom - 14);
      const above = Math.max(0, r.top - 14);
      const openAbove = mh > below && above > below;
      menuEl.style.maxHeight = `${Math.min(mh, openAbove ? above : below)}px`;
      const top = openAbove ? r.top - menuEl.offsetHeight - 6 : r.bottom + 6;
      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(Math.max(8, top))}px`;
    }

    _toggleDropdown(menuEl, triggerBtn, moveFocus) {
      const wasHidden = menuEl.hidden;
      this._closeAllDropdowns();
      if (wasHidden) {
        menuEl.hidden = false;
        this._positionDropdown(menuEl, triggerBtn);
        if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
        this._openDropdown = { menuEl, triggerBtn };
        if (moveFocus) menuEl.querySelector("button:not(:disabled)")?.focus();
      }
    }

    _closeAllDropdowns() {
      if (this._openDropdown) {
        this._openDropdown.menuEl.hidden = true;
        if (this._openDropdown.triggerBtn) {
          this._openDropdown.triggerBtn.setAttribute("aria-expanded", "false");
        }
        this._openDropdown = null;
      }
    }

    _wireGlobalEvents() {
      document.addEventListener("click", (e) => {
        const open = this._openDropdown;
        if (open && !open.menuEl.contains(e.target) && !open.triggerBtn.contains(e.target)) {
          this._closeAllDropdowns();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this._openDropdown) {
          const { triggerBtn } = this._openDropdown;
          this._closeAllDropdowns();
          triggerBtn.focus();
        }
      });
      const reanchorMenu = (event) => {
        const open = this._openDropdown;
        if (open && event.target !== open.menuEl) {
          this._positionDropdown(open.menuEl, open.triggerBtn);
        }
      };
      window.addEventListener("resize", reanchorMenu);
      document.addEventListener("scroll", reanchorMenu, { passive: true, capture: true });

      this.els.methodologyBtn.addEventListener("click", () => {
        this.state.methodologyOpen = !this.state.methodologyOpen;
        this.els.viewerContainer.hidden = this.state.methodologyOpen;
        this.els.methodologyView.hidden = !this.state.methodologyOpen;
        this.els.methodologyBtn.classList.toggle("active", this.state.methodologyOpen);
        this.els.methodologyBtn.innerHTML = this.state.methodologyOpen
          ? `${ICONS.back}<span>Viewer</span>`
          : `${ICONS.book}<span>Methodology</span>`;
        this.cfg.onMethodologyToggle(this.state.methodologyOpen);
      });

      this.els.patientBtn.addEventListener("click", (event) => {
        this._toggleDropdown(this.els.patientMenu, this.els.patientBtn, event.detail === 0);
      });

      this.els.annotBtn.addEventListener("click", () => {
        this.setTool(this.state.lastAnnotTool);
      });
      this.els.annotCaret.addEventListener("click", (event) => {
        this._toggleDropdown(this.els.annotMenu, this.els.annotCaret, event.detail === 0);
      });

      this.els.wlCaret.addEventListener("click", (event) => {
        this._toggleDropdown(this.els.wlMenu, this.els.wlCaret, event.detail === 0);
      });

      this.els.layoutBtn.addEventListener("click", (event) => {
        this._toggleDropdown(this.els.layoutMenu, this.els.layoutBtn, event.detail === 0);
      });

      this.els.resetBtn.addEventListener("click", () => {
        this.resetView();
      });
      this.els.resetCaret.addEventListener("click", (event) => {
        this._toggleDropdown(this.els.resetMenu, this.els.resetCaret, event.detail === 0);
      });

      this.els.captureBtn.addEventListener("click", () => {
        this.cfg.onCapture();
      });

      this.els.crossBtn.addEventListener("click", () => {
        this.state.crosshairs = !this.state.crosshairs;
        this.els.crossBtn.classList.toggle("toggle-on", this.state.crosshairs);
        this.els.crossBtn.setAttribute("aria-pressed", String(this.state.crosshairs));
        this.cfg.onCrosshairsChange(this.state.crosshairs);
      });

      document.querySelectorAll(".mv-tool-btn[data-tool]").forEach((btn) => {
        btn.addEventListener("click", () => this.setTool(btn.dataset.tool));
      });

      document.addEventListener("keydown", (e) => {
        if (e.target.closest?.("input, textarea, [contenteditable]")) return;
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
          this.annotations.undo();
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
          this.annotations.redo();
        }
      });

      const toggleLeftRail = () => {
        this.state.leftCollapsed = !this.state.leftCollapsed;
        this.els.leftRail.classList.toggle("collapsed", this.state.leftCollapsed);
        this.els.leftCollapse.innerHTML = this.state.leftCollapsed ? ICONS.chevRight : ICONS.chevLeft;
        this.els.leftCollapse.title = this.state.leftCollapsed ? "Expand Series" : "Minimize Series";
        window.dispatchEvent(new Event("resize"));
        setTimeout(() => window.dispatchEvent(new Event("resize")), 210);
      };
      this.els.leftCollapse.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleLeftRail();
      });
      this.els.leftRail.addEventListener("click", () => {
        if (this.state.leftCollapsed) toggleLeftRail();
      });

      const toggleRightRail = () => {
        this.state.rightCollapsed = !this.state.rightCollapsed;
        this.els.rightRail.classList.toggle("collapsed", this.state.rightCollapsed);
        this.els.rightCollapse.innerHTML = this.state.rightCollapsed ? ICONS.chevLeft : ICONS.chevRight;
        this.els.rightCollapse.title = this.state.rightCollapsed ? "Expand Segmentations" : "Minimize Segmentations";
        window.dispatchEvent(new Event("resize"));
        setTimeout(() => window.dispatchEvent(new Event("resize")), 210);
      };
      this.els.rightCollapse.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleRightRail();
      });
      this.els.rightRail.addEventListener("click", () => {
        if (this.state.rightCollapsed) toggleRightRail();
      });
      this._wireRailResize();

      this.els.masterSeg.addEventListener("click", () => {
        this.state.masterSegOn = !this.state.masterSegOn;
        this.els.masterSeg.classList.toggle("on", this.state.masterSegOn);
        this.els.masterSeg.setAttribute("aria-checked", String(this.state.masterSegOn));
        if (!this.state.masterSegOn) this.setSelectedSegment(null);
        this.cfg.onMasterSegToggle(this.state.masterSegOn);
      });
    }

    _wireRailResize() {
      const rail = this.els.rightRail;
      const handle = document.createElement("div");
      handle.className = "mv-rail-resize";
      handle.tabIndex = 0;
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-label", "Resize Segmentations panel");
      handle.setAttribute("aria-orientation", "vertical");
      rail.prepend(handle);
      const setWidth = (width) => {
        const workspace = rail.parentElement.getBoundingClientRect();
        const maximum = window.matchMedia("(max-width: 768px)").matches
          ? Math.max(220, workspace.width - 12)
          : Math.max(220, workspace.width - this.els.leftRail.offsetWidth - 260);
        const value = Math.round(Math.max(220, Math.min(maximum, width)));
        rail.style.setProperty("--mv-panel-width", value + "px");
        handle.setAttribute("aria-valuemin", "220");
        handle.setAttribute("aria-valuemax", String(Math.round(maximum)));
        handle.setAttribute("aria-valuenow", String(value));
        window.dispatchEvent(new Event("resize"));
      };
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || this.state.rightCollapsed) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener("pointermove", (event) => {
        if (handle.hasPointerCapture(event.pointerId)) {
          setWidth(rail.getBoundingClientRect().right - event.clientX);
        }
      });
      handle.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        setWidth(rail.offsetWidth + (event.key === "ArrowLeft" ? 20 : -20));
      });
    }

    setTool(toolId) {
      this.state.activeTool = toolId;
      const isAnnot = ANNOTATION_TOOLS.some((t) => t.id === toolId);
      if (isAnnot) this.state.lastAnnotTool = toolId;
      document.querySelectorAll(".mv-tool-btn[data-tool]").forEach((b) => {
        b.classList.toggle("active", b.dataset.tool === toolId);
      });
      this.els.annotBtn.classList.toggle("active", isAnnot);
      this.els.annotBtn.innerHTML = toolId === "eraser" ? ICONS.eraser : ICONS.ruler;
      this.els.annotMenu.querySelectorAll(".mv-menu-item[data-annot]").forEach((m) => {
        m.classList.toggle("active", m.dataset.annot === toolId);
      });
      this.annotations.setTool(toolId);
      this.cfg.onToolChange(toolId);
    }

    setLayout(layoutId, isMaximize = false) {
      if (!isMaximize) {
        this.state.maximizedPane = null;
        this.state.prevLayout = layoutId;
      }
      this.state.layout = layoutId;
      this.els.stage.className = this.cfg.singleCanvasHost
        ? "mv-stage single-canvas-host"
        : "mv-stage layout-" + layoutId;
      this.els.layoutMenu.querySelectorAll(".mv-menu-item[data-layout]").forEach((m) => {
        m.classList.toggle("active", m.dataset.layout === layoutId);
      });
      this.cfg.onLayoutChange(layoutId);
      requestAnimationFrame(() => this.annotations.redrawAll());
    }

    toggleMaximize(paneLayoutId) {
      if (this.state.maximizedPane === paneLayoutId) {
        this.state.maximizedPane = null;
        this.setLayout(this.state.prevLayout || "multi_3d", false);
      } else {
        if (!this.state.maximizedPane) this.state.prevLayout = this.state.layout;
        this.state.maximizedPane = paneLayoutId;
        this.setLayout(paneLayoutId, true);
      }
    }

    resetView() {
      this.stopCine();
      if (this.state.layout !== "multi_3d") this.setLayout("multi_3d");
      this.state.maximizedPane = null;
      this.cfg.onReset();
      this.toast("View reset");
    }

    renderPatients(patients, activeId) {
      this.cfg.patients = patients;
      if (activeId) this.state.activePatientId = activeId;
      const current = patients.find((p) => p.id === this.state.activePatientId) || patients[0];
      if (current) {
        this.state.activePatientId = current.id;
        this.els.patientTitle.textContent = current.label || current.id;
        this.els.patientSub.textContent = current.sub || "";
      }

      const menu = this.els.patientMenu;
      menu.innerHTML = '<div class="mv-menu-section-label">Demo Patients</div>';
      patients.forEach((p) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mv-menu-item" + (p.id === this.state.activePatientId ? " active" : "");
        btn.innerHTML = '<span class="mv-menu-item-left"><span></span></span>';
        const label = btn.firstElementChild.firstElementChild;
        label.textContent = p.label || p.id;
        if (p.sub) {
          const sub = document.createElement("span");
          sub.className = "mv-menu-item-sub";
          sub.textContent = p.sub;
          label.appendChild(sub);
        }
        btn.addEventListener("click", () => {
          this.state.activePatientId = p.id;
          this.els.patientTitle.textContent = p.label || p.id;
          this.els.patientSub.textContent = p.sub || "";
          this._closeAllDropdowns();
          this.renderPatients(this.cfg.patients, p.id);
          this.cfg.onPatientChange(p.id, p);
        });
        menu.appendChild(btn);
      });

      if (this.cfg.supportsUpload) {
        const div = document.createElement("div");
        div.className = "mv-menu-divider";
        menu.appendChild(div);
        const up = document.createElement("button");
        up.type = "button";
        up.className = "mv-menu-item mv-upload-item";
        up.innerHTML = `<span class="mv-menu-item-left">${ICONS.upload}<span></span></span>`;
        up.firstElementChild.lastElementChild.textContent = this.cfg.uploadLabel;
        up.addEventListener("click", () => {
          this._closeAllDropdowns();
          this.cfg.onUploadRequest();
        });
        menu.appendChild(up);
      }
    }

    _renderAnnotMenu() {
      const m = this.els.annotMenu;
      m.innerHTML = '<div class="mv-menu-section-label">Measurements &amp; Annotations</div>';
      ANNOTATION_TOOLS.forEach((t) => {
        if (t.id === "eraser") {
          const d = document.createElement("div");
          d.className = "mv-menu-divider";
          m.appendChild(d);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mv-menu-item" + (t.danger ? " danger" : "");
        btn.dataset.annot = t.id;
        btn.innerHTML = `<span class="mv-menu-item-left">${t.id === "eraser" ? ICONS.eraser : ICONS.ruler}<span>${t.label}</span></span>`;
        btn.addEventListener("click", () => {
          this.setTool(t.id);
          this._closeAllDropdowns();
        });
        m.appendChild(btn);
      });
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "mv-menu-item danger";
      clearBtn.innerHTML = `<span class="mv-menu-item-left">${ICONS.trash}<span>Clear All Annotations</span></span>`;
      clearBtn.addEventListener("click", () => {
        this.annotations.clearAll();
        this._closeAllDropdowns();
        this.toast("Annotations cleared");
      });
      m.appendChild(clearBtn);
    }

    _renderWLMenu() {
      const m = this.els.wlMenu;
      const mod = String(this.cfg.modality || "MRI").toUpperCase();
      m.innerHTML = '<div class="mv-menu-section-label"></div>';
      m.firstElementChild.textContent = `${mod} Window / Level`;
      const filtered = WL_PRESETS.filter((p) => {
        if (p.modality === "MRI/CT") return true;
        return p.modality === mod;
      });
      filtered.forEach((p) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mv-menu-item";
        btn.innerHTML = `<span class="mv-menu-item-left"><span>${p.label}</span></span>`;
        btn.addEventListener("click", () => {
          this.cfg.onWLPreset(p);
          this._closeAllDropdowns();
          this.toast(`Preset: ${p.label}`);
        });
        m.appendChild(btn);
      });
    }

    _renderLayoutMenu() {
      const m = this.els.layoutMenu;
      m.innerHTML = '<div class="mv-menu-section-label">Viewport Layout</div>';
      LAYOUT_OPTIONS.forEach((l) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mv-menu-item" + (l.id === this.state.layout ? " active" : "");
        btn.dataset.layout = l.id;
        btn.innerHTML = `<span class="mv-menu-item-left"><span>${l.label}<span class="mv-menu-item-sub">${l.sub}</span></span></span>`;
        btn.addEventListener("click", () => {
          this.setLayout(l.id, false);
          this._closeAllDropdowns();
        });
        m.appendChild(btn);
      });
    }

    _renderResetMenu() {
      const m = this.els.resetMenu;
      const actions = [
        { id: "reset", label: "Reset View" },
        { id: "invert", label: "Invert Grayscale" },
        { id: "flipH", label: "Flip Horizontal" },
        { id: "flipV", label: "Flip Vertical" },
        { id: "rotate90", label: "Rotate 90° CW" },
        { id: "cine", label: "Cine Play / Pause" },
      ];
      m.innerHTML = '<div class="mv-menu-section-label">Display &amp; Cine</div>';
      const supported = this.cfg.transformActions
        ? actions.filter((action) => this.cfg.transformActions.includes(action.id))
        : actions;
      supported.forEach((a) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mv-menu-item";
        btn.textContent = a.label;
        btn.addEventListener("click", () => {
          this._closeAllDropdowns();
          if (a.id === "reset") {
            this.resetView();
          } else if (a.id === "cine") {
            this.toggleCine();
          } else {
            this.cfg.onTransform(a.id);
          }
        });
        m.appendChild(btn);
      });
    }

    toggleCine() {
      if (this.state.cinePlaying) {
        this.stopCine();
        this.toast("Cine paused");
      } else {
        this.state.cinePlaying = true;
        this.toast("Cine playing");
        this._cineTimer = setInterval(() => this.cfg.onTransform("cineStep"), 90);
      }
    }

    stopCine() {
      this.state.cinePlaying = false;
      if (this._cineTimer) {
        clearInterval(this._cineTimer);
        this._cineTimer = null;
      }
    }

    renderBaseMaps(maps) {
      const initial = !this._seriesInitialized;
      this._seriesInitialized = true;
      this.cfg.baseMaps = maps;
      const list = this.els.baseMapsList;
      list.innerHTML = "";
      this.thumbCanvases = new Map();
      maps.forEach((m) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "mv-map-card" + (m.id === this.state.activeBaseMap ? " active" : "");
        card.dataset.mapId = m.id;
        card.innerHTML = `
          <span class="mv-map-thumb"><canvas width="64" height="64"></canvas></span>
          <span class="mv-map-info">
            <span class="mv-map-name"></span>
          </span>
        `;
        card.querySelector(".mv-map-name").textContent = m.name;
        const thumb = card.querySelector("canvas");
        this.thumbCanvases.set(m.id, thumb);
        card.addEventListener("click", () => {
          this.state.activeBaseMap = m.id;
          list.querySelectorAll(".mv-map-card").forEach((c) => c.classList.toggle("active", c.dataset.mapId === m.id));
          this.cfg.onBaseMapChange(m.id, m);
        });
        list.appendChild(card);
      });
      if (initial && maps.length === 1) {
        this.state.leftCollapsed = true;
        this.els.leftRail.classList.add("collapsed");
        this.els.leftCollapse.innerHTML = ICONS.chevRight;
        this.els.leftCollapse.title = "Expand Series";
      }
    }

    renderSegmentations(segs) {
      this.cfg.segmentations = segs;
      const list = this.els.segList;
      list.innerHTML = "";
      this.segCards = new Map();

      segs.forEach((s) => {
        const st = this.segStates.get(s.id) || {
          enabled: Boolean(s.enabled),
          opacity: s.opacity !== undefined ? s.opacity : 0.4,
          selectedLabel: null,
          open: false,
        };
        this.segStates.set(s.id, st);

        const card = document.createElement("div");
        card.className =
          "mv-seg-card" +
          (st.enabled ? " active" : "") +
          (st.open ? " open" : "") +
          (s.disabled ? " disabled" : "");
        card.dataset.segId = s.id;

        card.innerHTML = `
          <div class="mv-seg-header">
            <button type="button" class="mv-seg-main" ${s.disabled ? "disabled" : ""}>
              <span class="mv-seg-icon">${s.icon || ICONS.layers}</span>
              <span class="mv-seg-titles">
                <span class="mv-seg-name"></span>
              </span>
            </button>
            <button type="button" class="mv-switch ${st.enabled ? "on" : ""}" role="switch" aria-checked="${st.enabled}" ${s.disabled ? "disabled" : ""}></button>
            <button type="button" class="mv-seg-expand-btn" aria-expanded="${st.open}">${ICONS.chevDown}</button>
          </div>
          <div class="mv-seg-drawer">
            <div>
              <div class="mv-field-row">
                <span>Opacity</span>
                <span class="mv-field-val" data-op-val>${Math.round(st.opacity * 100)}%</span>
              </div>
              <input type="range" class="mv-slider" min="0" max="1" step="0.05" value="${st.opacity}" data-op-slider />
            </div>
            <div data-custom-slot></div>
            <div data-labelmap-slot>
              <input type="search" class="mv-label-search" autocomplete="off" spellcheck="false" />
              <div class="mv-label-meta" data-label-count></div>
              <div class="mv-label-list ${s.singleColLabels ? "single-col" : ""}" data-label-list></div>
            </div>
          </div>
        `;

        const sw = card.querySelector(".mv-switch");
        const mainBtn = card.querySelector(".mv-seg-main");
        const expandBtn = card.querySelector(".mv-seg-expand-btn");
        const opSlider = card.querySelector("[data-op-slider]");
        const opVal = card.querySelector("[data-op-val]");
        const customSlot = card.querySelector("[data-custom-slot]");
        const searchInp = card.querySelector(".mv-label-search");
        const labelCount = card.querySelector("[data-label-count]");
        const labelList = card.querySelector("[data-label-list]");
        card.querySelector(".mv-seg-name").textContent = s.name;
        sw.title = `Toggle ${s.name}`;
        expandBtn.title = `${s.name} options`;
        searchInp.placeholder = `Search ${s.labelSearchPlaceholder || "labels"}…`;
        searchInp.setAttribute("aria-label", searchInp.placeholder);
        opSlider.setAttribute("aria-label", `${s.name} opacity`);

        const doToggle = () => {
          if (sw.disabled) return;
          st.enabled = !st.enabled;
          if (st.enabled && !this.state.masterSegOn) {
            this.state.masterSegOn = true;
            this.els.masterSeg.classList.add("on");
            this.els.masterSeg.setAttribute("aria-checked", "true");
          }
          sw.classList.toggle("on", st.enabled);
          sw.setAttribute("aria-checked", String(st.enabled));
          card.classList.toggle("active", st.enabled);
          this.cfg.onSegToggle(s.id, st.enabled, st);
        };

        sw.addEventListener("click", doToggle);
        mainBtn.addEventListener("click", doToggle);

        expandBtn.addEventListener("click", () => {
          st.open = !st.open;
          card.classList.toggle("open", st.open);
          expandBtn.setAttribute("aria-expanded", String(st.open));
        });

        opSlider.addEventListener("input", () => {
          st.opacity = parseFloat(opSlider.value);
          opVal.textContent = `${Math.round(st.opacity * 100)}%`;
          this.cfg.onSegOpacity(s.id, st.opacity, st);
        });

        if (typeof s.renderCustom === "function") {
          s.renderCustom(customSlot, st);
        }

        const renderLabels = () => {
          const labels = typeof s.getLabels === "function" ? s.getLabels() : s.labels || [];
          const q = searchInp.value.trim().toLowerCase();
          const filtered = q
            ? labels.filter((l) => (l.name + " " + (l.search || "")).toLowerCase().includes(q))
            : labels;
          labelCount.textContent = q
            ? `${filtered.length} matching`
            : `${labels.length} labels`;
          labelList.innerHTML = "";

          if (s.allowAllOption && !q) {
            const allBtn = document.createElement("button");
            allBtn.type = "button";
            allBtn.className = "mv-label-chip" + (st.selectedLabel == null ? " active" : "");
            allBtn.disabled = sw.disabled;
            allBtn.innerHTML = '<span class="mv-swatch" style="background:var(--mv-accent)"></span><span>All labels</span>';
            allBtn.addEventListener("click", () => {
              st.selectedLabel = null;
              renderLabels();
              this.cfg.onSegLabelSelect(s.id, null);
            });
            labelList.appendChild(allBtn);
          }

          filtered.forEach((lbl) => {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "mv-label-chip" + (String(st.selectedLabel) === String(lbl.id) ? " active" : "");
            chip.title = lbl.title || lbl.name;
            chip.disabled = sw.disabled;
            chip.innerHTML = '<span class="mv-swatch"></span><span></span>';
            chip.firstElementChild.style.backgroundColor = lbl.color || "#5ec2e6";
            chip.lastElementChild.textContent = lbl.name;
            chip.addEventListener("click", () => {
              st.selectedLabel = String(st.selectedLabel) === String(lbl.id) ? null : lbl.id;
              renderLabels();
              this.cfg.onSegLabelSelect(s.id, st.selectedLabel, lbl);
            });
            labelList.appendChild(chip);
          });
        };

        searchInp.addEventListener("input", renderLabels);
        renderLabels();
        list.appendChild(card);
        this.segCards.set(s.id, { card, sw, opSlider, opVal, renderLabels, customSlot });
      });

      // 3D Camera presets at bottom of right rail
      if (this.cfg.cameraPresets && this.cfg.cameraPresets.length) {
        const camBlock = document.createElement("div");
        camBlock.className = "mv-camera-block";
        camBlock.innerHTML = `<div class="mv-selected-seg-label">3D View Presets</div><div class="mv-camera-grid"></div>`;
        const grid = camBlock.querySelector(".mv-camera-grid");
        this.cfg.cameraPresets.forEach((p) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "mv-cam-btn";
          b.textContent = p.label;
          b.addEventListener("click", () => this.cfg.onCameraPreset(p.value, p));
          grid.appendChild(b);
        });
        list.appendChild(camBlock);
      }
    }

    syncSegState(segId, patch) {
      const st = this.segStates.get(segId);
      const ui = this.segCards.get(segId);
      if (!st || !ui) return;
      Object.assign(st, patch);
      ui.sw.classList.toggle("on", st.enabled);
      ui.sw.setAttribute("aria-checked", String(st.enabled));
      ui.card.classList.toggle("active", st.enabled);
      ui.opSlider.value = String(st.opacity);
      ui.opVal.textContent = `${Math.round(st.opacity * 100)}%`;
      if (patch.disabled !== undefined) {
        ui.card.classList.toggle("disabled", patch.disabled);
        ui.sw.disabled = patch.disabled;
        const m = ui.card.querySelector(".mv-seg-main");
        if (m) m.disabled = patch.disabled;
      }
      if (patch.refreshLabels || patch.disabled !== undefined) ui.renderLabels();
    }

    setSelectedSegment(info) {
      if (!info || !info.name) {
        this.els.selectedSegText.textContent = "Hover or target a segment";
        this.els.selectedSegText.removeAttribute("title");
        this.els.selectedSegDot.style.backgroundColor = "var(--mv-text-muted)";
      } else {
        this.els.selectedSegText.textContent = info.name;
        this.els.selectedSegText.title = info.name;
        this.els.selectedSegDot.style.backgroundColor = info.color || "var(--mv-accent)";
      }
    }

    setMetrics(statusText, columns) {
      if (statusText !== undefined && this.els.metricsStatus) {
        this.els.metricsStatus.textContent = statusText;
      }
      if (!columns) return;
      const fragment = document.createDocumentFragment();
      for (const col of columns) {
        const column = document.createElement("div");
        column.className = "mv-metric-col";
        const heading = document.createElement("h3");
        heading.className = "mv-metric-col-title";
        heading.textContent = col.title;
        column.appendChild(heading);
        for (const [key, value] of col.rows) {
          const row = document.createElement("div");
          row.className = "mv-metric-row";
          row.innerHTML = '<span class="mv-metric-k"></span><span class="mv-metric-v"></span>';
          row.firstElementChild.textContent = key;
          row.lastElementChild.textContent = value;
          row.lastElementChild.title = String(value);
          column.appendChild(row);
        }
        fragment.appendChild(column);
      }
      this.els.metricsGrid.replaceChildren(fragment);
    }

    setLoading(show, text = "Loading…", blocking = true) {
      this.els.loading.hidden = !show;
      this.els.loading.classList.toggle("non-blocking", !blocking);
      if (text) this.els.loadingText.textContent = text;
    }

    setMethodologyHTML(html) {
      this.els.methodologyView.innerHTML = html;
    }

    wireScrubber(scrubberEl, getRange, onChange) {
      let dragging = false;
      const updateFromEvent = (e) => {
        const r = scrubberEl.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientY - r.top - 8) / Math.max(1, r.height - 16)));
        const { min, max } = getRange();
        const val = Math.round(min + (1 - frac) * (max - min));
        onChange(val);
      };
      scrubberEl.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        dragging = true;
        scrubberEl.classList.add("dragging");
        scrubberEl.setPointerCapture(e.pointerId);
        updateFromEvent(e);
      });
      scrubberEl.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        updateFromEvent(e);
      });
      scrubberEl.addEventListener("pointerup", () => {
        dragging = false;
        scrubberEl.classList.remove("dragging");
      });
      scrubberEl.addEventListener("lostpointercapture", () => {
        dragging = false;
        scrubberEl.classList.remove("dragging");
      });
    }

    updateScrubberThumb(scrubberEl, value, min, max) {
      const thumb = scrubberEl.querySelector(".mv-scrubber-thumb");
      if (!thumb) return;
      const frac = max > min ? (value - min) / (max - min) : 0.5;
      const pct = 8 + (1 - frac) * 84;
      thumb.style.top = pct + "%";
    }

    wireTouchGestures(el, { onDoubleTap, onPinchZoom } = {}) {
      if (!el) return;
      const pts = new Map();
      let lastTapTime = 0, lastTapX = 0, lastTapY = 0;
      let prevDist = null, didPinch = false;
      let downX = 0, downY = 0, downMoved = false;

      el.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "touch") return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 1) {
          downX = e.clientX; downY = e.clientY; downMoved = false;
          didPinch = false; prevDist = null;
        } else if (pts.size === 2) {
          didPinch = true;
          lastTapTime = 0;
          const [a, b] = [...pts.values()];
          prevDist = Math.hypot(b.x - a.x, b.y - a.y);
        }
      }, true);

      el.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "touch" || !pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 1) {
          if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) downMoved = true;
        } else if (pts.size === 2 && typeof onPinchZoom === "function") {
          const [a, b] = [...pts.values()];
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          if (prevDist && prevDist > 10 && dist > 10) {
            const factor = dist / prevDist;
            if (Math.abs(factor - 1) > 0.004) {
              onPinchZoom(factor, (a.x + b.x) / 2, (a.y + b.y) / 2);
              prevDist = dist;
            }
          } else {
            prevDist = dist;
          }
        }
      }, true);

      const endPtr = (e) => {
        if (e.pointerType !== "touch" || !pts.has(e.pointerId)) return;
        pts.delete(e.pointerId);
        if (pts.size < 2) prevDist = null;
        if (e.type === "pointercancel") {
          downMoved = true;
          lastTapTime = 0;
          return;
        }
        if (pts.size === 0 && !didPinch && !downMoved && typeof onDoubleTap === "function") {
          const now = Date.now();
          if (now - lastTapTime < 340 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 32) {
            lastTapTime = 0;
            onDoubleTap(e);
          } else {
            lastTapTime = now;
            lastTapX = e.clientX;
            lastTapY = e.clientY;
          }
        }
      };
      el.addEventListener("pointerup", endPtr, true);
      el.addEventListener("pointercancel", endPtr, true);
    }

    toast(msg) {
      this.els.toast.textContent = msg;
      this.els.toast.classList.add("show");
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => this.els.toast.classList.remove("show"), 1800);
    }

    openTextModal(title, onSubmit) {
      const backdrop = document.createElement("div");
      backdrop.className = "mv-modal-backdrop";
      backdrop.innerHTML = `
        <div class="mv-modal" role="dialog" aria-modal="true" aria-labelledby="mv-modal-title">
          <h3 id="mv-modal-title"></h3>
          <input type="text" aria-label="Annotation text" placeholder="Enter annotation text…" />
          <div class="mv-modal-actions">
            <button type="button" class="mv-btn" data-cancel>Cancel</button>
            <button type="button" class="mv-btn primary" data-ok>Save</button>
          </div>
        </div>
      `;
      backdrop.querySelector("h3").textContent = title;
      document.body.appendChild(backdrop);
      const inp = backdrop.querySelector("input");
      inp.focus();
      const close = (val) => {
        backdrop.remove();
        if (val !== null) onSubmit(val);
      };
      backdrop.querySelector("[data-cancel]").onclick = () => close(null);
      backdrop.querySelector("[data-ok]").onclick = () => close(inp.value.trim() || "Finding");
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") close(inp.value.trim() || "Finding");
        if (e.key === "Escape") close(null);
      });
    }
  }

  global.MedView = {
    MedViewShell,
    AnnotationEngine,
    ICONS,
    ANNOTATION_TOOLS,
    LAYOUT_OPTIONS,
    WL_PRESETS,
  };
})(window);
