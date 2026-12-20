"""E03/E10 in-sample renderer diagnostics. No codec, pose stream or challenge score."""
import argparse
import copy
import hashlib
import json
import lzma
from pathlib import Path
import sys
import time

import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

if __package__:
    from .edits import edit_frame
else:
    from edits import edit_frame


def loss(logits, truth, kind):
    if kind == 'ce':
        return F.cross_entropy(logits, truth)
    target = logits.gather(1, truth[:, None]).squeeze(1)
    first, second = logits.topk(2, dim=1).values.unbind(1)
    rival = torch.where(first == target, second, first)
    return (1 + rival - target).clamp(0, 6).mean()


def render(model, maps):
    x = F.one_hot(maps.long(), 5).permute(0, 3, 1, 2).float()
    rgb = 255 * model(x).sigmoid()
    raw = F.interpolate(rgb, (874, 1164), mode='bilinear', align_corners=False)
    # Straight-through round in training. Values agree with uint8 in the forward pass.
    return raw + (raw.round() - raw).detach()


def measure(args):
    sys.path.insert(0, str(args.repo.resolve()))
    from modules import SegNet, segnet_sd_path
    from safetensors.torch import load_file
    start = time.monotonic()
    torch.manual_seed(1234)
    torch.backends.cuda.matmul.allow_tf32 = torch.backends.cudnn.allow_tf32 = False
    net = SegNet()
    net.load_state_dict(load_file(segnet_sd_path))
    net = net.eval().cuda().requires_grad_(False)
    y = np.load(args.maps, allow_pickle=False)
    if y.shape != (600, 384, 512) or y.dtype != np.uint8 or y.max() >= 5:
        raise ValueError('Expected public five-class maps')
    edited = np.stack([edit_frame(y, i)[0] for i in range(len(y))])
    truth = torch.from_numpy(y).cuda()
    base = nn.Sequential(nn.Conv2d(5, 16, 3, padding=1), nn.SiLU(),
                         nn.Conv2d(16, 16, 3, padding=1), nn.SiLU(), nn.Conv2d(16, 3, 1)).cuda()

    def logits(model, x):
        image = render(model, x)
        return net(net.preprocess_input(image[:, None]))

    def fit(model, inputs, indices, kind, lr):
        opt = torch.optim.Adam(model.parameters(), lr=lr)
        for ids in indices:
            opt.zero_grad(set_to_none=True)
            value = loss(logits(model, inputs[ids]), truth[ids].long(), kind)
            if not torch.isfinite(value):
                raise ValueError('Nonfinite loss')
            value.backward()
            opt.step()

    @torch.inference_mode()
    def errors(model, inputs):
        out = []
        for idx in range(0, len(y), 8):
            sl = slice(idx, idx + 8)
            pred = logits(model, inputs[sl]).argmax(1)
            out.append((pred != truth[sl]).sum((1, 2)))
        return torch.cat(out).cpu().numpy()

    schedule = torch.randint(0, len(y), (args.steps + args.tune, 4), device='cuda')
    fit(base, truth, schedule[:args.steps], 'ce', 0.005)
    before = errors(base, truth)
    after = errors(base, torch.from_numpy(edited).cuda())
    # Accept whole edited maps only when their individual error count does not increase.
    keep = (after <= before) & np.any(edited != y, axis=(1, 2))
    selected = y.copy()
    selected[keep] = edited[keep]
    frozen = torch.from_numpy(selected).cuda()
    accepted = errors(base, frozen)
    if not np.array_equal(accepted, np.where(keep, after, before)):
        raise ValueError('Batched results changed with selection')
    size = lambda array: len(lzma.compress(array.tobytes(), preset=3))
    original, chosen = size(y), size(selected)
    result = dict(
        device=torch.cuda.get_device_name(), tf32=False, seed=1234, maps=600,
        params_bytes_fp32=sum(p.numel()*p.element_size() for p in base.parameters()),
        train_steps=args.steps, fine_tune_steps=args.tune, train_batch=4,
        maps_sha256=hashlib.sha256(y).hexdigest(), frozen_sha256=hashlib.sha256(selected).hexdigest(),
        before_errors_per_map=float(before.mean()), all_edits_errors_per_map=float(after.mean()),
        selected_maps=int(keep.sum()), selected_edits=int(np.count_nonzero(y != selected)),
        selected_errors_per_map=float(accepted.mean()), xz_bytes_before=original, xz_bytes_after=chosen,
        xz_saved=original-chosen, score=None,
        scope='In-sample frozen SegNet on synthetic odd RGB. Whole-map XZ proxy. No PoseNet, entropy coder or archive.')
    for kind in ['ce', 'margin']:
        model = copy.deepcopy(base)
        fit(model, frozen, schedule[args.steps:], kind, 0.001)
        result[kind + '_errors_per_map'] = float(errors(model, frozen).mean())
    ce = result['ce_errors_per_map']
    result['reduction_vs_ce'] = 1 - result['margin_errors_per_map']/ce if ce else None
    result['seconds'] = time.monotonic() - start
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + '\n')
    print(result)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for key in ['maps', 'repo', 'out']:
        p.add_argument('--' + key, type=Path, required=True)
    p.add_argument('--steps', type=int, default=400)
    p.add_argument('--tune', type=int, default=150)
    measure(p.parse_args())

