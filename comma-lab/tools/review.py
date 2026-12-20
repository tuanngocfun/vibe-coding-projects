"""Assemble a local control bundle and verify inflation with no source video or weights present."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import zipfile


def verify(repo, runs, dest):
    choices = [(json.loads((path / 'metrics.json').read_text()), path) for path in runs]
    m, winner = min(choices, key=lambda pair: pair[0]['score_from_printed'])
    if len({(c['device'], c['original_bytes'], c['pairs']) for c, _ in choices}) != 1:
        raise ValueError('Incompatible evaluations')
    profile = m['profile']
    if profile not in ('grid', 'grid28', 'grid30', 'gop16'):
        raise ValueError(profile)
    dest.mkdir(parents=True, exist_ok=False)
    rel = Path('submissions') / profile
    sub = winner / rel
    package = dest / 'control-review.zip'
    with zipfile.ZipFile(package, 'x', compression=zipfile.ZIP_DEFLATED) as z:
        z.write(repo / 'LICENSE', 'LICENSE')
        z.write(winner / 'metrics.json', 'metrics.json')
        z.writestr('REVIEW.md', f'''# Local HEVC control

This is the upstream baseline_fast decoder with experimental encoder settings.
It is a benchmark for review. An original entry still requires work by the entrant.
Use the original challenge checkout at 2c1e5b2cc22e94802a75e233250007b3477af8f3.
Extract this bundle outside that checkout. Copy only the {rel} directory
into a new checkout and run the following from its root with the data installed.

    bash evaluate.sh --submission-dir {rel} --device {m["device"]}

The scored payload is the inner archive.zip. The outer review ZIP includes code
and measurements. Keep it out of the challenge form.
''')
        report = (sub / 'report.txt').read_text()
        z.writestr('report-summary.txt', '=== Evaluation results' + report.split('=== Evaluation results', 1)[1])
        for path in ['archive.zip', '__init__.py', 'compress.sh', 'inflate.py', 'inflate.sh']:
            z.write(sub / path, str(rel / path))
    with tempfile.TemporaryDirectory(dir=dest) as temp:
        root = Path(temp)
        with zipfile.ZipFile(package) as z:
            z.extractall(root)
        for name in ['frame_utils.py', 'public_test_video_names.txt', 'submissions/__init__.py']:
            shutil.copyfile(repo / name, root / name)
        inner = root / rel / 'archive.zip'
        if hashlib.sha256(inner.read_bytes()).hexdigest() != m['archive_sha256']:
            raise ValueError('Payload digest mismatch')
        shutil.copyfile(inner, dest / 'archive.zip')
        (root / 'out').mkdir()
        with os.fdopen(os.memfd_create('rgb'), 'w+b') as tmp:
            raw = root / 'out/0.raw'
            raw.symlink_to(f'/proc/self/fd/{tmp.fileno()}')
            start = time.monotonic()
            subprocess.run(['unzip', '-q', str(inner), '-d', 'archive'], cwd=root, check=True)
            subprocess.run(['bash', str(rel / 'inflate.sh'), 'archive', 'out', 'public_test_video_names.txt'],
                           check=True, cwd=root, pass_fds=(tmp.fileno(),))
            elapsed = time.monotonic() - start
            with raw.open('rb') as f:
                digest = hashlib.file_digest(f, 'sha256').hexdigest()
            if digest != m['raw_sha256'] or raw.stat().st_size != 3662409600:
                raise ValueError('Decoded video differs from benchmark')
    verification = dict(profile=profile, archive_sha256=m['archive_sha256'], raw_sha256=digest,
                        unzip_inflate_seconds=elapsed, verified=True)
    (dest / 'replay.json').write_text(json.dumps(verification, indent=2) + '\n')
    print(verification)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repo', type=Path, required=True)
    p.add_argument('--dest', type=Path, required=True)
    p.add_argument('runs', type=Path, nargs='+')
    args = p.parse_args()
    verify(args.repo, args.runs, args.dest)
