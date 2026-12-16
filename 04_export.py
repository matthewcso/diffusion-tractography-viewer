"""Export TractSeg 2.10's pretrained 72-channel network for QNN."""

import hashlib, requests, torch, numpy as np
from pathlib import Path
from tractseg.models.unet_pytorch_deepsup import UNet_Pytorch_DeepSup

folder = Path("results/intermediate")
weights = folder / "tractseg.pt"
if not weights.exists():
    r = requests.get(
        "https://zenodo.org/records/3518348/files/best_weights_ep220.npz?download=1",
        timeout=180,
    )
    r.raise_for_status()
    weights.write_bytes(r.content)
assert (
    hashlib.file_digest(weights.open("rb"), "sha256").hexdigest()
    == "2723d8d358eade8a6f08abada6ca05895f36cf499db1937449f9eb7b8cfef8d9"
)
net = UNet_Pytorch_DeepSup(9, 72, 64, upsample="bilinear")
net.load_state_dict(
    torch.load(weights, map_location="cpu", weights_only=True)["unet"], strict=True
)
net.eval()
torch.set_num_threads(3)
p = (
    np.load(folder / "05/peaks.npy", mmap_mode="r")[8:152, 8:152, 48]
    .transpose(2, 0, 1)
    .copy()
)
x = torch.from_numpy(((p - p.mean()) / (p.std() + 1e-8))[None])
with torch.inference_mode():
    np.save(folder / "testinput.npy", x.numpy())
    np.save(folder / "reference.npy", net(x).sigmoid().numpy())
    torch.onnx.export(
        net,
        x,
        str(folder / "tractseg.onnx"),
        input_names=["peaks"],
        output_names=["logits"],
        opset_version=17,
        dynamo=False,
    )
print("Exported", flush=True)
