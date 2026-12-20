"""Check saved measurements without loading a network or decoding video."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import zipfile


def check(ok, description):
    if not ok:
        raise ValueError(description)


def audit(results, payload=None):
    def load(name):
        return json.loads((results / (name + '.json')).read_text())

    scores = {}
    for name in ('gop16', 'grid', 'grid28', 'grid30'):
        r = load(name)
        check(r['pairs'] == 600 and sum(r['frame_types'].values()) == 1200, name)
        check(r['profile'] == name and r['device'] == 'cuda', name)
        check(r['original_bytes'] == 37545489 and r['raw_bytes'] == 3662409600, name)
        score = 100*r['seg'] + math.sqrt(10*r['pose']) + 25*r['archive_bytes']/r['original_bytes']
        check(abs(score-r['score_from_printed']) < 1e-10, name)
        scores[name] = score
    winner = min(scores, key=scores.get)
    replay = load('replay')
    check(replay['verified'] and replay['profile'] == winner, 'selection')
    for key in ['raw_sha256', 'archive_sha256']:
        check(replay[key] == load(winner)[key], key)
    if payload:
        check(hashlib.sha256(payload.read_bytes()).hexdigest() == replay['archive_sha256'], 'payload')
        with zipfile.ZipFile(payload) as z:
            check(z.namelist() == ['0.mkv'] and z.testzip() is None, 'zip')
    h, parity, edits, render = map(load, ['E04', 'E07', 'edits', 'render'])
    check(h['archive_sha256'] == parity['archive_sha256'], 'half-resolution archive')
    check(h['maps_sha256'] == edits['maps_sha256'] == render['maps_sha256'] == parity['target_sha256'], 'maps')
    check(parity['cpu']['labels_sha256'] == parity['cuda']['labels_sha256'], 'parity')
    check(sum(h['errors_by_frame']) == parity['cpu']['vs_target']['mismatched_pixels'], 'errors')
    check(edits['xz_before_bytes'] == render['xz_bytes_before'], 'XZ baseline')
    check(render['selected_errors_per_map'] <= render['before_errors_per_map'], 'renderer')
    print(json.dumps(dict(scores=scores, winner=winner, payload_checked=bool(payload)), indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--results', type=Path, default=Path(__file__).resolve().parents[1] / 'results')
    parser.add_argument('--payload', type=Path)
    args = parser.parse_args()
    audit(args.results, args.payload)
