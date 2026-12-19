"""E06 diagnostic. Use original odd RGB as an oracle, never emit a decoder or a payload."""
import argparse
import json
import math
from pathlib import Path
import sys


def budget(mse, proposed, original, reference, removed=None):
    """Conditional change at fixed SegNet, using a full-clip byte count."""
    if not all(math.isfinite(x) and x >= 0 for x in (mse, proposed, reference, removed or 0)) or original <= 0:
        raise ValueError("invalid distortion or byte count")
    cost = 25 / original
    pose = math.sqrt(10 * mse)
    delta = pose - math.sqrt(10 * reference) + proposed * cost
    return dict(pose_mse=mse, pose_term=pose, proposed_bytes=proposed,
                additive_delta=delta, replacement_delta=None if removed is None else delta - removed * cost,
                min_removed_bytes_to_improve=max(0, math.floor(delta / cost) + 1))


def probe_batch(pairs, previous, error):
    """Choose even frames from adjacent odds. The first pair falls back to its own odd."""
    import torch
    odd = pairs[:, 1]
    prior = torch.cat([odd[:1] if previous is None else previous, odd[:-1]])
    a, b = prior.to(torch.int16), odd.to(torch.int16)

    def blend(q):
        return (((7 - q) * a + (7 + q) * b + 7) // 14).to(torch.uint8)

    best = blend(0)
    losses = dict(midpoint=error(best), copy_odd=error(odd), prior_odd=error(prior))
    loss = losses["midpoint"]
    for img, key in ((odd, "copy_odd"), (prior, "prior_odd")):
        best = torch.where((losses[key] < loss)[:, None, None, None], img, best)
        loss = torch.minimum(loss, losses[key])

    # Six fixed spatial masks. One signed nibble per tile, no extra mode flag.
    # Greedy search over five values, including the three uniform initializations.
    _, h, w, _ = odd.shape
    for row in range(2):
        for col in range(3):
            tile = (slice(None), slice(row*h//2, (row+1)*h//2), slice(col*w//3, (col+1)*w//3))
            for q in (-7, -3, 0, 3, 7):
                trial = best.clone()
                trial[tile] = blend(q)[tile]
                new = error(trial)
                best = torch.where((new < loss)[:, None, None, None], trial, best)
                loss = torch.minimum(new, loss)
    losses["six_tile_fit"] = error(best)
    return losses, odd[-1:].clone()


def run(args):
    import torch
    from safetensors.torch import load_file
    sys.path.insert(0, str(args.repo.resolve()))
    from frame_utils import AVVideoDataset, DaliVideoDataset, camera_size, seq_len
    from modules import PoseNet, posenet_sd_path

    device = torch.device("cuda:0" if args.device == "cuda" else "cpu")
    torch.manual_seed(1234)
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    model = PoseNet()
    model.load_state_dict(load_file(str(posenet_sd_path)))
    model.eval().requires_grad_(False).to(device)
    loader = DaliVideoDataset if args.loader == "dali" else AVVideoDataset
    videos = args.repo / "videos"
    files = (args.repo / "public_test_video_names.txt").read_text().splitlines()
    if files != ["0.mkv"] or seq_len != 2:
        raise ValueError("expected the single 600-pair challenge clip")
    ds = loader(files, videos, batch_size=args.batch_size, seed=1234,
                device=device if args.loader == "dali" else torch.device("cpu"))
    ds.prepare_data()

    def predict(data):
        return model(model.preprocess_input(data.permute(0, 1, 4, 2, 3).float()))

    seen, previous, errors = 0, None, {}
    with torch.inference_mode():
        for _, _, batch in ds:
            pairs = batch[:args.pairs-seen].to(device)
            if pairs.shape[1:] != (2, *camera_size[::-1], 3) or pairs.dtype != torch.uint8:
                raise ValueError("expected full resolution RGB uint8 pairs")
            target = predict(pairs)

            def error(even):
                result = predict(torch.stack([even, pairs[:, 1]], dim=1))
                return model.compute_distortion(target, result)

            losses, previous = probe_batch(pairs, previous, error)
            for key, loss in losses.items():
                errors.setdefault(key, []).extend(loss.tolist())
            seen += len(pairs)
            if seen == args.pairs:
                break
    if seen != args.pairs:
        raise ValueError(f"decoded {seen} of {args.pairs} requested pairs")
    original = sum(p.stat().st_size for p in videos.rglob("*") if p.is_file())
    metrics = {k: budget(math.fsum(v) / seen, 600 * 3 if k == "six_tile_fit" else 0,
                         original, args.reference_mse, args.carrier_bytes) for k, v in errors.items()}
    return dict(id="E06", device=str(device), loader=loader.__name__, torch_version=torch.__version__,
                tf32=False, pairs=seen, sampling="first consecutive pairs", batch_size=args.batch_size,
                original_bytes=original, reference_mse=args.reference_mse, carrier_bytes=args.carrier_bytes,
                scope="Oracle odd frames. Pose-only deltas assume fixed SegNet and full-clip extrapolation. "
                      "Six tiles cost 6 x 4 bits per pair before framing. No archive or G4 verification.",
                results=metrics, per_pair_mse=errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    parser.add_argument("--loader", choices=["av", "dali"], default="av")
    parser.add_argument("--pairs", type=int, default=32)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--reference-mse", type=float, default=7e-8, help="PR 160 rounded report by default")
    parser.add_argument("--carrier-bytes", type=int, help="Full-clip removable bytes in the reference archive")
    args = parser.parse_args()
    if not 1 <= args.pairs <= 600 or args.batch_size < 1:
        parser.error("use 1..600 pairs and a positive batch size")
    if args.loader == "dali" and args.device != "cuda":
        parser.error("DALI requires CUDA")
    report = run(args)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report["results"], indent=2))
