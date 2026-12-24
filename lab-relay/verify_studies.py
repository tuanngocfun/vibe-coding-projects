"""Check the published development tables directly from saved records, using only Python."""
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
A = ROOT / 'diagnosis-ablation'
V = ROOT / 'v5-design'


def require(ok, label):
    if not ok:
        raise ValueError(label)


def check_manifest(base, name):
    for line in (base / name).read_text().splitlines():
        digest, path = line.split(maxsplit=1)
        require(hashlib.sha256((base / path).read_bytes()).hexdigest() == digest, path)


def close(x, y, label):
    require(math.isclose(x, y, abs_tol=0.0001), f'{label}: {x} != {y}')


def diagnosis():
    check_manifest(A, 'configs/source.sha256')
    check_manifest(A, 'results.sha256')
    check_manifest(A / 'configs/upstream', '../upstream.sha256')
    raw = json.loads((A / 'results/14b-4132.json').read_text())
    scores = json.loads((A / 'results/scores-ablation.json').read_text())
    model = scores['models']['14b']
    require(raw['job'] == model['job'] and len(raw['batches']) == 112, 'diagnosis job')
    worlds = ['stable', 'flip', 'subtract', 'add']
    expected = {(s,w,r) for s in range(88001,88017) for w in worlds for r in range(3)}
    arms = defaultdict(dict)
    for b in raw['batches']:
        require(len(b['calls']) == 12, 'incomplete batch')
        for c in b['calls']:
            s, w, r, arm = c['key']
            key = (s,w,r)
            require(arm == b['arm'] and key not in arms[arm], 'unexpected or duplicate key')
            reply = json.loads(c['raw'])
            require(set(reply) == {'channel'}, 'unexpected diagnosis schema')
            letter = reply['channel']
            require(letter in ('A','B','C','none'), 'unexpected channel')
            arms[arm][key] = 'stable' if letter == 'none' else worlds[1+('ABC'.index(letter)+r)%3]
    require(set(arms) == set(model['arms']) and len(arms) == 7, 'missing arm')
    for arm, answers in sorted(arms.items()):
        require(set(answers) == expected, arm)
        hit = Counter(w for (s,w,r),answer in answers.items() if answer == w)
        correct = sum(hit.values())
        saved = model['arms'][arm]
        close(correct / 192, saved['balanced_accuracy'], arm)
        close(hit['stable'] / 48, saved['stable_specificity'], arm)
        close((correct-hit['stable']) / 144, saved['shifted_accuracy'], arm)
        print(f'{arm:22} {correct}/192 correct, {hit["stable"]}/48 stable')
    for name in ('raw_none', 'sum_orig_none'):
        changes = sum(arms[name+'_first'][k] != arms[name+'_last'][k] for k in expected)
        print(f'{name} order changed {changes}/192 decisions')


def design():
    check_manifest(V, 'checksums.sha256')
    check_manifest(V / 'configs', 'upstream.sha256')
    d = json.loads((V / 'results/v5-headroom.json').read_text())
    rows = d['records']
    expected = {(s,f) for s in range(89001,89025) for f in d['families']}
    require({(r['seed'],r['family']) for r in rows} == expected and len(rows)==len(expected)==144,
            'v5 record coverage')
    drifts = d['drift_families']
    require(set(drifts) == {'intermittent_optimism', 'unit_scale_shift',
                            'channel_permutation', 'high_cost_sparse_fault'}, 'drift families')
    require(set(d['families']) == set(drifts) | {'stable', 'return'}, 'clean families')
    for ref, series in [('v4_independent_payoff','paired_diag_minus_best_v4'),
                        ('random_local_search_guarded','paired_diag_minus_rls_guarded')]:
        delta = {}
        for family in drifts:
            delta[family] = mean(r['metrics']['diagnostic_informed_fitter']['utility'] -
                                 r['metrics'][ref]['utility'] for r in rows if r['family']==family)
            close(delta[family], d[series][family]['mean'], family)
        grand = mean(delta.values())
        close(grand, d[series]['drift_mean_4fam']['mean'], ref)
        print(f'Permutation share vs {ref}: {delta["channel_permutation"]/sum(delta.values()):.2%}')
        rest = mean(v for k,v in delta.items() if k!='channel_permutation')
        print(f'vs {ref}: {grand:+.3f}, excluding permutation {rest:+.3f}')
    higher = sum(r['metrics']['diagnostic_informed_fitter']['utility'] >
                 r['metrics']['privileged_family_ceiling']['utility']
                 for r in rows if r['family'] in drifts)
    print(f'Fitter beat privileged reference in {higher}/96 drift cells')


if __name__ == '__main__':
    diagnosis()
    design()
