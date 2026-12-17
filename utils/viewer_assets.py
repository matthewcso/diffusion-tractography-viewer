"""Binary assets used by the online viewer and the standalone HTML build."""

from pathlib import Path
import gzip
import json
import struct

CASES = ("05", "02", "03", "06", "15")
OPTIONAL = ("labels", "dec", "dwi", "b0", "md", "fa", "ad", "rd")
MASKS = tuple(f"mask-{i:02d}" for i in range(1, 73))
ASSETS = (*OPTIONAL, *MASKS)
LAYERS = ("flair", "lines", *ASSETS)
PREVIEW_ASSET = "thumbnails"
PREVIEW_MAPS = ("flair", "dec", "dwi", "b0", "fa", "md", "ad", "rd")


def write_scan(folder, metadata, layers):
    """Write a core response with the byte count, JSON metadata, FLAIR and paths."""
    import numpy as np

    layers = layers.copy()
    packed = np.frombuffer(gzip.decompress(layers.pop("masks")), dtype="u1").reshape(
        -1, 9
    )
    for i, key in enumerate(MASKS):
        bits = packed[:, i // 8] & (128 >> (i % 8))
        layers[key] = gzip.compress(
            np.packbits(bits).tobytes(), compresslevel=4, mtime=0
        )
    assert set(layers) == set(LAYERS)
    folder.mkdir(parents=True, exist_ok=True)
    header = json.dumps(
        dict(metadata, version=1, sizes={k: len(layers[k]) for k in LAYERS}),
        separators=(",", ":"),
    ).encode("utf-8")
    core_size = 8 + len(header) + len(layers["flair"]) + len(layers["lines"])
    for layer in ASSETS:
        (folder / (layer + ".bin")).write_bytes(layers[layer])
    (folder / "core.bin").write_bytes(
        struct.pack("<II", core_size, len(header))
        + header
        + layers["flair"]
        + layers["lines"]
    )
    write_thumbnails(folder, metadata, layers)
    return core_size


def read_core(path):
    """Read core metadata and its two gzip payloads for validation."""
    data = Path(path).read_bytes()
    size, header_size = struct.unpack_from("<II", data)
    if len(data) != size:
        raise ValueError(f"Incorrect core length in {path}")
    start = 8 + header_size
    metadata = json.loads(data[8:start])
    split = start + metadata["sizes"]["flair"]
    assert len(data) - split == metadata["sizes"]["lines"]
    return metadata, {"flair": data[start:split], "lines": data[split:]}


def write_thumbnails(folder, metadata, layers):
    """Sample small axial thumbnails on the viewer grid from the packed image bytes."""
    import numpy as np
    from scipy.ndimage import map_coordinates

    axis = 191 - 3 * np.arange(64)
    x, y = np.meshgrid(axis, axis)
    z = np.full_like(x, 96)
    affine = np.asarray(metadata["transform"]).reshape(3, 4)
    display = np.stack([x, y, z, np.ones_like(z)]).reshape(4, -1)
    diffusion = (affine @ display).reshape(3, *x.shape)
    content = bytearray()

    for name in PREVIEW_MAPS:
        values = np.frombuffer(gzip.decompress(layers[name]), dtype="u1")
        if name == "flair":
            sample = values.reshape((192,) * 3)[x, y, z]
        elif name == "dec":
            rgb = values.reshape(160, 160, 96, 3)
            sample = np.stack(
                [
                    map_coordinates(rgb[..., channel], diffusion, order=1)
                    for channel in range(3)
                ],
                axis=-1,
            )
        else:
            sample = map_coordinates(values.reshape(160, 160, 96), diffusion, order=1)
        content.extend(sample.tobytes())

    (folder / f"{PREVIEW_ASSET}.bin").write_bytes(
        gzip.compress(content, compresslevel=4, mtime=0)
    )
