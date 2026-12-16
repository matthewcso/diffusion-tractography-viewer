"""Fail closed if TractSeg cannot run with the Qualcomm HTP backend."""

import sys, json, time
from pathlib import Path
import onnxruntime as ort, numpy as np
from scipy.ndimage import zoom
from scipy.special import expit

base = Path("results/intermediate")
dll = Path(ort.__file__).parent / "capi" / "QnnHtp.dll"
opt = ort.SessionOptions()
opt.add_session_config_entry("session.disable_cpu_ep_fallback", "1")
opt.enable_profiling = True
opt.profile_file_prefix = str(base / "qnn")
opt.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
sess = ort.InferenceSession(
    str(base / "tractseg.onnx"),
    sess_options=opt,
    providers=[
        (
            "QNNExecutionProvider",
            {
                "backend_path": str(dll),
                "htp_performance_mode": "high_performance",
                "enable_htp_fp16_precision": "1",
            },
        )
    ],
)
assert "QNNExecutionProvider" in sess.get_providers()


def predict(x):
    return expit(
        sess.run(None, {"peaks": np.ascontiguousarray(x, dtype=np.float32)})[0]
    )


x = np.load(base / "testinput.npy")
ref = np.load(base / "reference.npy")
pred = predict(x)
err = np.abs(pred - ref)
print(
    sess.get_providers(),
    float(err.mean()),
    np.max(err),
    np.sum(pred > 0.5),
    np.sum(ref > 0.5),
    flush=True,
)
assert np.isfinite(pred).all() and err.mean() < 0.005 and (pred > 0.5).sum() > 500


def segment(case):
    out = base / case
    data = np.load(out / "peaks.npy", mmap_mode="r")
    pts = np.argwhere((data[..., 0] != 0) | (data[..., 1] != 0))
    lo = pts.min(0)
    hi = pts.max(0) + 1
    size = int(max(hi - lo))
    pad = (size - (hi - lo)) // 2
    vox = tuple(slice(a, b) for a, b in zip(lo, hi))
    sq = tuple(slice(a, a + b) for a, b in zip(pad, hi - lo))
    padded = np.zeros((size, size, size, 9), "f4")
    padded[sq] = data[vox]
    grid = zoom(padded, (144 / size,) * 3 + (1,), order=0)
    # Accumulate predictions in fixed point, then average probabilities before thresholding.
    accum = np.zeros((144, 144, 144, 72), "u2")
    t = time.time()
    for i in range(3):
        src = np.moveaxis(grid, i, 0)
        dest = np.moveaxis(accum, i, 0)
        for j, sl in enumerate(src):
            if not sl.any():
                continue
            vv = sl.transpose(2, 0, 1)[None]
            vv = (vv - vv.mean()) / (vv.std() + 1e-8)
            pr = predict(vv)[0].transpose(1, 2, 0)
            if not np.isfinite(pr).all():
                raise ValueError("nonfinite probabilities")
            dest[j] += np.rint(pr * 20000).astype("u2")
        print(case, "axis", i, round(time.time() - t, 2), flush=True)
    idx = np.rint(np.linspace(0, 143, size)).astype(int)
    idx = [idx[s] for s in sq]
    res = accum[np.ix_(*idx)]
    masks = np.zeros(data.shape[:3] + (9,), dtype="u1")
    masks[vox] = np.packbits(res > 30000, axis=-1)
    counts = (res > 30000).sum((0, 1, 2))
    print(case, "bundle sizes", counts, flush=True)
    assert (counts > 50).sum() > 30
    np.save(out / "bundles.npy", masks)
    np.save(out / "bundle_counts.npy", counts)


cases = sys.argv[1:] or ["05", "02", "03", "06", "15"]
for case in cases:
    segment(case)
events = json.load(open(sess.end_profiling()))
providers = {e["args"]["provider"] for e in events if "provider" in e.get("args", {})}
print("Executed providers", providers)
assert providers == {"QNNExecutionProvider"}
(base / "evidence.json").write_text(
    json.dumps(
        dict(
            cases=cases,
            backend="QnnHtp.dll",
            providers=sorted(providers),
            mean_error=float(err.mean()),
            max_error=float(err.max()),
            calls=sum("provider" in ev.get("args", {}) for ev in events),
        ),
        indent=2,
    )
)
