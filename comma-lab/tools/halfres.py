"""E04: fit a small classifier to restore labels from half-resolution samples.

Offline diagnostic only. The ZIP stores labels and learned parameters. It cannot
produce RGB or measure either network's official distortion. All testing is on
the same clip used to fit the model, as in per-clip compression.
"""
import argparse
import hashlib
import io
import json
import lzma
from pathlib import Path
import struct
import time
from zipfile import ZIP_STORED, ZipFile, ZipInfo

import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

CLASSES = 5
HEADER = struct.Struct("<4sHHHI")
FULL_SHAPE = (600, 384, 512)


def classifier():
    # A 3x3x3 neighborhood, one-hot labels, three unknown labels per 2x2 cell.
    return nn.Sequential(nn.Linear(27 * CLASSES, 24), nn.ReLU(),
                         nn.Linear(24, 24), nn.ReLU(), nn.Linear(24, 3 * CLASSES))


def pack_weights(model):
    blob = bytearray()
    for p in model.parameters():
        x = p.detach().cpu().numpy()
        if not np.isfinite(x).all():
            raise ValueError("nonfinite classifier parameters")
        scale = np.float32(max(np.max(np.abs(x)) / 127, 1e-9))
        blob += struct.pack("<f", scale)
        blob += np.rint(x / scale).clip(-127, 127).astype(np.int8).tobytes()
    return bytes(blob)


def unpack_weights(blob):
    net = classifier()
    pos = 0
    with torch.no_grad():
        for p in net.parameters():
            scale, = struct.unpack_from("<f", blob, pos)
            pos += 4
            q = np.frombuffer(blob, np.int8, p.numel(), offset=pos)
            p.copy_(torch.from_numpy(q.astype(np.float32) * scale).reshape_as(p))
            pos += p.numel()
    if pos != len(blob):
        raise ValueError("unexpected parameter length")
    return net.eval()


def pack(base, model):
    # XZ embeds its own headers and integrity check. No extra dictionary.
    coded = lzma.compress(base.tobytes(), preset=3)
    weights = pack_weights(model)
    header = HEADER.pack(b"E04a", *base.shape, len(coded))
    output = io.BytesIO()
    with ZipFile(output, "w", compression=ZIP_STORED) as f:
        f.writestr(ZipInfo("labels.bin"), header + coded + weights)
    archive = output.getvalue()
    params = sum(p.numel() for p in model.parameters())
    sizes = dict(base_xz=len(coded), int8_parameters=params,
                 fp32_scales=len(weights) - params, header=len(header),
                 zip_overhead=len(archive) - len(header) - len(coded) - len(weights))
    return archive, sizes


def unpack(archive):
    with ZipFile(io.BytesIO(archive)) as f:
        payload = f.read("labels.bin")
    magic, t, h, w, size = HEADER.unpack_from(payload)
    if magic != b"E04a":
        raise ValueError("unexpected label archive version")
    stop = HEADER.size + size
    base = np.frombuffer(lzma.decompress(payload[HEADER.size:stop]), np.uint8)
    return base.reshape(t, h, w).copy(), unpack_weights(payload[stop:])


def contexts(base, device):
    """Use only decoded labels to decide where the classifier runs."""
    x = torch.as_tensor(base, device=device).float()[None, None]
    # Repeat edge frames and spatial borders. Center label is the upper left
    # of the 2x2 output cell, at position 13 in a flattened neighborhood.
    padded = F.pad(x, (1, 1, 1, 1, 1, 1), mode="replicate")
    hi = F.max_pool3d(padded, 3, stride=1)
    lo = -F.max_pool3d(-padded, 3, stride=1)
    active = (hi != lo)[0, 0].nonzero()
    patches = padded[0, 0].byte().unfold(0, 3, 1).unfold(1, 3, 1).unfold(2, 3, 1)
    return patches, active


def features(patches, indices, basis):
    t, y, x = indices.unbind(1)
    return basis[patches[t, y, x].long()].flatten(1)


def fit(targets, base, steps, batch):
    device = targets.device
    net = classifier().to(device)
    patches, active = contexts(base, device)
    basis = torch.eye(CLASSES, device=device)
    if len(active) == 0 or steps == 0:
        return net.eval(), 0
    opt = torch.optim.Adam(net.parameters(), lr=0.006)
    for _ in range(steps):
        idx = active[torch.randint(len(active), (batch,), device=device)]
        t, y, x = idx.unbind(1)
        labels = targets[t, y, x, 1:].long().reshape(-1)
        logits = net(features(patches, idx, basis)).reshape(-1, CLASSES)
        loss = F.cross_entropy(logits, labels)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
    return net.eval(), steps


@torch.inference_mode()
def reconstruct(archive, device, chunk=32768):
    """Decode all four positions per cell from the serialized bytes alone."""
    base, net = unpack(archive)
    net = net.to(device)
    patches, active = contexts(base, device)
    basis = torch.eye(CLASSES, device=device)
    cells = torch.as_tensor(base, device=device)[..., None].expand(-1, -1, -1, 4).clone()
    for start in range(0, len(active), chunk):
        idx = active[start:start + chunk]
        logits = net(features(patches, idx, basis)).view(-1, 3, CLASSES)
        t, y, x = idx.unbind(1)
        cells[t, y, x, 1:] = logits.argmax(-1).byte()
    return cells, len(active)


def gate(mean_errors, archive_bytes):
    # A complete RGB submission would also require a renderer and pose data.
    # Passing this cheaper necessary check alone cannot certify G3.
    return {"errors_below_60": mean_errors < 60,
            "label_archive_at_most_75000": archive_bytes <= 75000,
            "g3": "fail" if mean_errors >= 60 or archive_bytes > 75000 else "unresolved"}


def probe(maps, device="cpu", steps=500, batch=4096, seed=1234):
    if (maps.ndim != 3 or not maps.size or maps.dtype != np.uint8 or
            maps.shape[1] % 2 or maps.shape[2] % 2 or maps.max() >= CLASSES):
        raise ValueError("expected nonempty uint8 [T, even H, even W], labels 0..4")
    if batch <= 0 or steps < 0:
        raise ValueError("batch must be positive and steps nonnegative")
    device = torch.device(device)
    torch.manual_seed(seed)
    if device.type == "cuda":
        torch.backends.cuda.matmul.allow_tf32 = False
        torch.backends.cudnn.allow_tf32 = False
    start = time.perf_counter()
    t, h, w = maps.shape
    base = np.ascontiguousarray(maps[:, ::2, ::2])
    targets = (torch.as_tensor(maps, device=device).reshape(t, h // 2, 2, w // 2, 2)
               .transpose(2, 3).reshape(t, h // 2, w // 2, 4))
    net, trained = fit(targets, base, steps, batch)
    archive, sizes = pack(base, net)
    decoded, active = reconstruct(archive, device)
    if not torch.equal(decoded[..., 0], targets[..., 0]):
        raise RuntimeError("stored base differs from original anchors")
    errors = (decoded != targets).sum((1, 2, 3)).cpu().numpy()
    nearest = (targets != targets[..., :1]).sum((1, 2, 3)).cpu().numpy()
    elapsed = time.perf_counter() - start
    result = {
        "id": "E04", "kind": "in-sample label reconstruction before refinement",
        "maps_shape": list(maps.shape), "base_shape": list(base.shape),
        "maps_sha256": hashlib.sha256(np.ascontiguousarray(maps)).hexdigest(),
        "base_raw_bytes": base.nbytes, "weights_bytes": sizes["int8_parameters"] + sizes["fp32_scales"],
        "archive_bytes": len(archive), "byte_breakdown": sizes,
        "archive_sha256": hashlib.sha256(archive).hexdigest(),
        "model": "135-24-24-15 ReLU, int8 weights and biases with one fp32 scale per tensor",
        "basis": "Fixed five-class one-hot identity, no learned codebook. Upper-left anchor per 2x2 cell.",
        "method": "XZ preset 3 base. Replicated 3x3x3 contexts. Copy constant patches. Classify other cells.",
        "device": str(device), "torch": str(torch.__version__), "seed": seed,
        "steps_requested": steps, "steps_trained": trained, "batch": batch,
        "active_cells": active, "probe_seconds": elapsed,
        "nearest_errors_per_frame": float(nearest.mean()),
        "errors_total": int(errors.sum()), "errors_per_frame": float(errors.mean()),
        "errors_by_frame": errors.tolist(), "label_error_rate": float(errors.sum() / maps.size),
        "score": None, "estimated_full_archive_bytes": None,
        "limitations": "No RGB, pose stream, sparse corrections or official evaluator. Byte failure applies to this encoding only.",
        **gate(float(errors.mean()), len(archive))
    }
    return result, archive


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--maps", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--artifact", type=Path, help="Optional measured label ZIP")
    parser.add_argument("--device", choices=("cuda", "cpu"), default="cpu")
    parser.add_argument("--steps", type=int, default=500)
    parser.add_argument("--batch", type=int, default=4096)
    parser.add_argument("--seed", type=int, default=1234)
    args = parser.parse_args()
    maps = np.load(args.maps, allow_pickle=False)
    if maps.shape != FULL_SHAPE:
        parser.error(f"expected maps {FULL_SHAPE}, got {maps.shape}")
    report, archive = probe(maps, args.device, args.steps, args.batch, args.seed)
    if args.artifact:
        args.artifact.parent.mkdir(parents=True, exist_ok=True)
        args.artifact.write_bytes(archive)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k != "errors_by_frame"}))


if __name__ == "__main__":
    main()

