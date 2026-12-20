"""A single public-clip control. Use only with a trusted challenge checkout and local archives."""
import argparse
import collections
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import time
import zipfile


def variant(text, profile):
    if profile == 'gop16':
        replaces = [('-g 1 -bf 0', '-g 16 -bf 0'),
                    ('keyint=1:min-keyint=1:', 'keyint=16:min-keyint=16:')]
    elif profile in ('grid', 'grid28', 'grid30'):
        crf = 26 if profile == 'grid' else int(profile[-2:])
        replaces = [('trunc(iw*0.45/2)*2:trunc(ih*0.45/2)*2', '512:384'),
                    ('ultrafast -crf 30', f'slow -crf {crf}'),
                    ('-g 1 -bf 0', '-g 120 -bf 3'),
                    ('keyint=1:min-keyint=1:', 'keyint=120:min-keyint=120:pools=4:')]
    else:
        raise ValueError(profile)
    for src, dst in replaces:
        if text.count(src) != 1:
            raise ValueError(f'Upstream command changed at {src}')
        text = text.replace(src, dst)
    return text


def validate(archive):
    with zipfile.ZipFile(archive) as z:
        item, = z.infolist()
        if item.filename != '0.mkv' or item.file_size > 40_000_000 or (item.external_attr >> 28) not in (0, 8):
            raise ValueError('Unexpected replay archive')


def run(args):
    repo = args.repo.resolve()
    root = args.out.resolve()
    if (repo / 'public_test_video_names.txt').read_text().splitlines() != ['0.mkv']:
        raise ValueError('Only the single-clip public challenge is supported')
    root.mkdir(parents=True, exist_ok=False)
    for name in ['videos', 'models']:
        (root / name).symlink_to(repo / name, target_is_directory=True)
    for name in ['evaluate.sh', 'evaluate.py', 'frame_utils.py', 'modules.py', 'public_test_video_names.txt']:
        shutil.copy2(repo / name, root / name)
    rel = Path('submissions') / args.profile
    sub = root / rel
    sub.mkdir(parents=True)
    (sub.parent / '__init__.py').touch()
    source = repo / 'submissions/baseline_fast'
    for name in ['inflate.py', 'inflate.sh', '__init__.py']:
        shutil.copy2(source / name, sub / name)
    script = variant((source / 'compress.sh').read_text(), args.profile)
    (sub / 'compress.sh').write_text(script)
    archive = sub / 'archive.zip'
    if args.replay:
        shutil.copyfile(args.replay, archive)
        encode_s = None
    else:
        start = time.monotonic()
        subprocess.run(['bash', str(rel / 'compress.sh')], cwd=root, check=True)
        encode_s = time.monotonic() - start
    validate(archive)
    (sub / 'inflated').mkdir()
    raw = sub / 'inflated/0.raw'
    with os.fdopen(os.memfd_create('rgb'), 'w+b') as tmp:
        raw.symlink_to(f'/proc/self/fd/{tmp.fileno()}')
        try:
            start = time.monotonic()
            subprocess.run(['bash', 'evaluate.sh', '--submission-dir', str(rel), '--device', args.device],
                           cwd=root, check=True, pass_fds=(tmp.fileno(),))
            evaluate_s = time.monotonic() - start
            raw_bytes = raw.stat().st_size
            if raw_bytes != 1200 * 1164 * 874 * 3:
                raise ValueError(raw_bytes)
            with raw.open('rb') as f:
                raw_hash = hashlib.file_digest(f, 'sha256').hexdigest()
        finally:
            raw.unlink(missing_ok=True)
    frames = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                       '-show_entries', 'frame=pict_type:stream=width,height', '-of', 'json',
                       str(sub / 'archive/0.mkv')]))
    counts = collections.Counter(f['pict_type'] for f in frames['frames'])
    report = (sub / 'report.txt').read_text()
    if sum(counts.values()) != 1200 or 'over 600 samples' not in report:
        raise ValueError('Incomplete clip')
    pose, seg = map(float, re.findall(r'Distortion: ([0-9.]+)', report))
    size = archive.stat().st_size
    original = (root / 'videos/0.mkv').stat().st_size
    summary = dict(profile=args.profile, device=args.device, pairs=600, frame_types=counts,
                   resolution=frames['streams'][0], encode_seconds=encode_s,
                   evaluate_seconds=evaluate_s, raw_bytes=raw_bytes, raw_sha256=raw_hash,
                   archive_bytes=size, original_bytes=original, archive_sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
                   pose=pose, seg=seg, score_from_printed=100*seg + math.sqrt(10*pose) + 25*size/original)
    (root / 'metrics.json').write_text(json.dumps(summary, indent=2) + '\n')
    print(summary)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--profile', choices=['gop16', 'grid', 'grid28', 'grid30'], required=True)
    parser.add_argument('--replay', type=Path, help='Existing trusted archive for the selected profile')
    parser.add_argument('--device', choices=['cpu', 'cuda'], default='cuda')
    run(parser.parse_args())

