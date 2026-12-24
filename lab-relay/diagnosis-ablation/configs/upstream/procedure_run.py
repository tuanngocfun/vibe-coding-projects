"""Offline inference with local BF16 checkpoints, no model downloads."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import time
from procedure import VERSION, requests

LIMITS = {"short":88, "long":160, "child":36}
BATCH = 12


def run(model):
    initial = {}
    batches = []
    for stage, limit in LIMITS.items():
        items = requests(stage,initial)
        for i in range(0,len(items),BATCH):
            block = items[i:i+BATCH]
            replies,seconds = model.generate([p for k,p in block],limit)
            records = []
            for (key,p), reply in zip(block,replies,strict=True):
                if stage != "child":
                    initial[key] = reply
                records.append(dict(key=key,digest=hashlib.sha256(p.encode()).hexdigest(),**reply))
            batches.append(dict(stage=stage,seconds=seconds,calls=records))
            print(stage,i+len(block),"/",len(items),seconds,flush=True)
    return batches


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a fresh ledger")
    from procedure_model import ProbeModel
    start = time.monotonic()
    model = ProbeModel(args.model)
    batches = run(model)
    doc = dict(version=VERSION, revision=args.model.name, model=model.info,
               batches=batches, seconds=time.monotonic()-start, peak_mib=model.peak_mib(),
               job=os.environ.get("SLURM_JOB_ID"))
    with args.out.open("x") as f:
        json.dump(doc,f,indent=1,allow_nan=False)
