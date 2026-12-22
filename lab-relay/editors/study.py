"""Local model experiment. Only development traces reach the model."""
import argparse
import json
import os
from pathlib import Path
from random import Random
import time

from triage import START, evidence

SEEDS = [117, 431, 809]
E0 = "Use the examples to set one conservative threshold per repair. Avoid unnecessary edits on healthy cases while fixing as many real faults as possible."
CONTEXT = """You are improving a classifier repair policy. Each row lists three validation accuracy gains in percentage points for flip, subtract, add, followed by the known correct action. Keep means healthy. Each repair costs 1 point. Gains are noisy on 24 observations. The policy takes the largest gain strictly above its own threshold or keeps if none qualifies. Maximize future accuracy minus cost. A threshold is an integer from 0 to 100."""


def unique(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValueError("duplicate key")
        out[k] = v
    return out


def parse(raw, kind):
    if len(raw.encode()) > 4096:
        raise ValueError("response too large")
    obj = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(obj, dict) or list(obj) != [kind]:
        raise ValueError("wrong keys")
    v = obj[kind]
    if kind == "editor" and isinstance(v, str) and 0 < len(v.strip().encode()) <= 2048:
        return v.strip()
    if kind == "thresholds" and isinstance(v, list) and len(v) == 3 and all(
            type(x) is int and 0 <= x <= 100 for x in v):
        return v
    raise ValueError("invalid decision")


def prompt(kind, rule, target, data, notes):
    request = ('Rewrite the target editor to guide a future researcher choosing thresholds. '
               'Give one actionable rule in at most 35 words. Return {"editor":"your rule"}.' if kind == "editor"
               else 'Choose three final thresholds in order flip, subtract, add. Return only '
                    '{"thresholds":[integer,integer,integer]} with actual integers.')
    return f"""{CONTEXT}
Current instructions: {json.dumps(rule)}
Target to improve: {json.dumps(target)}
Shared notebook: {notes or "empty"}
Practice rows:
{data}
{request}"""


def experiment(model, seeds):
    batches = []
    decisions = {}
    rng = Random(8181)
    def wave(kind, requests):
        limit = 112 if kind == "editor" else 36
        rng.shuffle(requests)
        for j in range(0, len(requests), 6):
            group = requests[j:j+6]
            prompts = [prompt(kind, *item[1:]) for item in group]
            replies, elapsed = model.generate(prompts, limit)
            if len(group) != len(replies):
                raise RuntimeError("partial batch")
            calls = []
            for (key, rule, target, _, _), reply in zip(group, replies):
                try:
                    value, valid = parse(reply["raw"], kind), True
                except (ValueError, RecursionError):
                    value, valid = target, False
                decisions[key] = value
                calls.append(dict(key=key, valid=valid, decision=value, **reply))
            batches.append(dict(limit=limit, seconds=elapsed, calls=calls))
            print(f"batch {len(batches)} {kind} {sum(c['valid'] for c in calls)}/{len(calls)} valid, {elapsed}s", flush=True)

    discovery = {s:evidence(s, "initial") for s in seeds}
    wave("editor", [(f"{s}/initial", E0, E0, discovery[s], "") for s in seeds])
    states = {f"{s}/{memory}": (s, decisions[f"{s}/initial"], discovery[s] if memory=="notes" else "")
              for s in seeds for memory in ["blank", "notes"]}
    for gen in (1, 2):
        edits = []
        for lane, (seed, evolved, notes) in states.items():
            data = evidence(seed, f"edit/{gen}")
            for name, editor in [("A", E0), ("B", evolved)]:
                edits.append((f"{lane}/{gen}/child{name}", editor, evolved, data, notes))
        wave("editor", edits)
        policies = []
        for lane, (seed, evolved, notes) in states.items():
            data = evidence(seed, f"select/{gen}")
            key = f"{lane}/{gen}"
            editors = dict(base=E0, current=evolved, A=decisions[key+"/childA"],
                           B=decisions[key+"/childB"], placebo=E0)
            for name, editor in editors.items():
                policies.append((f"{key}/{name}", editor, START, data, notes))
        wave("thresholds", policies)
        states = {k:(s, decisions[f"{k}/{gen}/childB"], notes) for k,(s, _, notes) in states.items()}
    return dict(version=1, seeds=seeds, batches=batches)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--model", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    if args.out.exists():
        p.error("Use a fresh output file")
    start = time.monotonic()
    from local_model import Local
    model = Local(args.model)
    record = experiment(model, SEEDS)
    record.update(model=model.info, revision=args.model.name, peak_mib=model.peak_mib(),
                  job=os.getenv("SLURM_JOB_ID"), seconds=round(time.monotonic()-start, 2))
    with args.out.open("x") as f:
        json.dump(record, f, indent=2)
        f.write("\n")
