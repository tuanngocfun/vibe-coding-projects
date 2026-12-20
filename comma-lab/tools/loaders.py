"""Quantify DALI and PyAV disagreement on targets from the same clip."""
import argparse
import json
from pathlib import Path

import numpy as np


def compare(a, b):
    meta = [json.loads((p / 'targets.json').read_text()) for p in [a,b]]
    for name in ['0.mkv', 'posenet.safetensors', 'segnet.safetensors']:
        if meta[0]['sha256'][name] != meta[1]['sha256'][name]:
            raise ValueError(f'Inputs differ for {name}')
    x, y = [np.load(p / 'maps.npy', allow_pickle=False) for p in [a,b]]
    pose_a, pose_b = [np.load(p / 'pose.npy', allow_pickle=False) for p in [a,b]]
    if x.shape != y.shape or pose_a.shape != pose_b.shape:
        raise ValueError('Incompatible shapes')
    n = int(np.count_nonzero(x != y))
    return dict(loaders=[m['loader'] for m in meta], different_labels=n, label_fraction=n/x.size,
                pose_mse=float(np.mean(np.square(pose_a.astype(float)-pose_b))))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('targets', type=Path, nargs=2)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    args.out.write_text(json.dumps(compare(*args.targets), indent=2, allow_nan=False) + '\n')
