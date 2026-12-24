"""GPU runner for the controlled Qwen3-14B diagnosis ablation.

Offline, BF16, thinking disabled (ProbeModel), greedy (do_sample=False),
batch size 12, max_new_tokens=16 for all 7 arms, append-only JSONL checkpoint.
"""
import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path
from random import Random

import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "upstream"))
from ablation import ARMS, LIMITS, OPTIONS, VERSION, keys, prompt, system  # noqa: E402

BATCH = 12


def chat(model, arm, p):
    return model.tokenizer.apply_chat_template(
        [{"role": "system", "content": system(arm)}, {"role": "user", "content": p}],
        tokenize=False,
        add_generation_prompt=True,
    )


@torch.inference_mode()
def generate(model, texts, limit):
    tok = model.tokenizer
    inputs = tok(texts, padding=True, add_special_tokens=False, return_tensors="pt").to("cuda")
    width = inputs.input_ids.shape[1]
    if width + limit > 2048:
        raise ValueError(f"input width {width} + limit {limit} exceeds 2048 token budget")
    out = model.model.generate(
        **inputs,
        max_new_tokens=limit,
        do_sample=False,
        pad_token_id=tok.pad_token_id,
        use_cache=True,
    )
    eos = tok.eos_token_id
    replies = []
    for row, mask in zip(out[:, width:].cpu().tolist(), inputs.attention_mask.cpu().tolist()):
        tokens = row[: row.index(eos) + 1] if eos in row else row
        replies.append(
            dict(
                raw=tok.decode(tokens, skip_special_tokens=True),
                input_tokens=sum(mask),
                output_tokens=len(tokens),
            )
        )
    return replies


@torch.inference_mode()
def option_logprobs(model, texts, option_ids):
    """Next-token log-probabilities of A, B, C, none after the forced prefix {\"channel\":\"."""
    tok = model.tokenizer
    inputs = tok(
        [t + '{"channel":"' for t in texts],
        padding=True,
        add_special_tokens=False,
        return_tensors="pt",
    ).to("cuda")
    logits = model.model(**inputs, logits_to_keep=1).logits[:, -1].float()
    lp = torch.log_softmax(logits, -1)
    sel = lp[:, option_ids]
    return [
        dict(
            zip(OPTIONS, map(lambda x: round(x, 5), row)),
            mass=round(float(torch.exp(r).sum()), 5),
        )
        for row, r in zip(sel.cpu().tolist(), sel)
    ]


def option_token_ids(tok):
    ids = []
    pre = tok('{"channel":"', add_special_tokens=False).input_ids
    for o in OPTIONS:
        full = tok('{"channel":"' + o, add_special_tokens=False).input_ids
        if full[: len(pre)] != pre or len(full) != len(pre) + 1:
            raise ValueError(f"option {o} is not a single continuation token: pre={pre} full={full}")
        ids.append(full[-1])
    return ids


def plan():
    items = keys()
    Random(VERSION).shuffle(items)
    blocks = []
    for arm in ARMS:  # same-arm batches keep lengths homogeneous
        part = [k for k in items if k[3] == arm]
        blocks += [part[i : i + BATCH] for i in range(0, len(part), BATCH)]
    return blocks


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("model", type=Path)
    cli.add_argument("checkpoint", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    if args.out.exists():
        cli.error("choose a fresh ledger")
    args.checkpoint.parent.mkdir(parents=True, exist_ok=True)
    args.out.parent.mkdir(parents=True, exist_ok=True)

    start = time.monotonic()
    from procedure_model import ProbeModel

    model = ProbeModel(args.model)
    option_ids = option_token_ids(model.tokenizer)
    done = (
        [json.loads(x) for x in args.checkpoint.read_text().splitlines() if x.strip()]
        if args.checkpoint.exists()
        else []
    )
    batches = []
    for i, block in enumerate(plan()):
        arm = block[0][3]
        texts = [chat(model, arm, prompt(k)) for k in block]
        digest = hashlib.sha256(json.dumps([texts, LIMITS[arm]]).encode()).hexdigest()
        if i < len(done):
            if done[i]["digest"] != digest:
                raise ValueError(f"checkpoint prompt mismatch at batch {i}")
            batches.append(done[i])
            continue
        t0 = time.monotonic()
        replies = generate(model, texts, LIMITS[arm])
        probs = option_logprobs(model, texts, option_ids)
        record = dict(
            digest=digest,
            arm=arm,
            seconds=round(time.monotonic() - t0, 3),
            calls=[
                dict(
                    key=k,
                    prompt_sha=hashlib.sha256(prompt(k).encode()).hexdigest(),
                    logprobs=lp,
                    **r,
                )
                for k, r, lp in zip(block, replies, probs, strict=True)
            ],
        )
        with args.checkpoint.open("a") as f:
            f.write(json.dumps(record) + "\n")
            f.flush()
            os.fsync(f.fileno())
        batches.append(record)
        print(arm, i + 1, record["seconds"], flush=True)

    doc = dict(
        version=VERSION,
        model=model.info,
        revision=args.model.name,
        option_ids=option_ids,
        batches=batches,
        seconds=round(time.monotonic() - start, 1),
        peak_mib=model.peak_mib(),
        job=os.environ.get("SLURM_JOB_ID"),
        restored_batches=len(done),
    )
    with args.out.open("x") as f:
        json.dump(doc, f, indent=1, allow_nan=False)


if __name__ == "__main__":
    main()
