"""Extract the public scorer's input-dependent targets for offline experiments."""
import argparse
import hashlib
import importlib.metadata as md
import json
from pathlib import Path
import sys
import time

import numpy as np
import torch


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


@torch.inference_mode()
def extract(repo, out, loader):
    sys.path.insert(0, str(repo.resolve()))
    from frame_utils import DaliVideoDataset, AVVideoDataset
    from modules import DistortionNet, posenet_sd_path, segnet_sd_path
    start = time.monotonic()
    device = torch.device('cpu' if loader == 'cpu' else 'cuda:0')
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.manual_seed(1234)
    names = (repo/'public_test_video_names.txt').read_text().splitlines()
    if names != ['0.mkv']:
        raise ValueError('Expected the public 0.mkv clip only')
    cls = DaliVideoDataset if loader == 'dali' else AVVideoDataset
    dataset = cls(names, data_dir=repo/'videos', batch_size=16, num_threads=2,
                  device=device if loader == 'dali' else torch.device('cpu'),
                  seed=1234, prefetch_queue_depth=4)
    dataset.prepare_data()
    net = DistortionNet().eval().to(device)
    net.load_state_dicts(posenet_sd_path, segnet_sd_path, device)
    labels, poses = [], []
    for _, idx, rgb in torch.utils.data.DataLoader(dataset, batch_size=None, num_workers=0):
        if tuple(rgb.shape[1:]) != (2, 874, 1164, 3) or rgb.dtype != torch.uint8:
            raise ValueError('Unexpected input format')
        pose, seg = net(rgb.to(device))
        if not torch.isfinite(seg).all():
            raise ValueError('Nonfinite segmentation logits')
        labels.append(seg.argmax(1).byte().cpu().numpy())
        poses.append(pose['pose'][..., :6].cpu().numpy())
        if idx % 5 == 0:
            print('Batch', idx, flush=True)
    maps, vectors = np.concatenate(labels), np.concatenate(poses)
    if maps.shape != (600,384,512) or maps.max()>4 or vectors.shape != (600,6) or not np.isfinite(vectors).all():
        raise ValueError((maps.shape, vectors.shape))
    out.mkdir(parents=True, exist_ok=True)
    paths = [out/'maps.npy',out/'pose.npy']
    for path, array in zip(paths, (maps, vectors)):
        with path.open('xb') as stream:
            np.save(stream, array, allow_pickle=False)
    info = dict(loader=loader, device=torch.cuda.get_device_name(0) if device.type=='cuda' else 'CPU',
                torch=torch.__version__, cuda=torch.version.cuda, tf32=False,
                versions={k:md.version(k) for k in ['av','torchvision','timm','segmentation-models-pytorch','numpy']+
                          (['nvidia-dali-cuda120'] if loader=='dali' else [])},
                elapsed_s=time.monotonic()-start, maps=list(maps.shape), pose=list(vectors.shape),
                class_counts=np.bincount(maps.ravel(),minlength=5).tolist(),
                sha256={p.name:sha(p) for p in [repo/'videos'/names[0],posenet_sd_path,segnet_sd_path,*paths]})
    (out/'targets.json').write_text(json.dumps(info, indent=2)+'\n')
    print(json.dumps(info))


if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repo',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--loader',choices=['dali','av-cuda','cpu'],default='dali')
    a=p.parse_args()
    extract(a.repo,a.out,a.loader)
