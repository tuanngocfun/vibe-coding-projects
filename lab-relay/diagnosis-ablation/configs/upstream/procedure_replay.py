"""Replay each prompt and score procedures without sending test data to a model."""
import argparse
from collections import Counter
import csv
from functools import lru_cache
import hashlib
import json
from pathlib import Path
from statistics import mean

from procedure import (FREE, LOSSES, ORDERS, SEEDS, SPACES, VERSION, WORLDS,
                       canonical, decode, fit, requests, sample)
from procedure_run import BATCH, LIMITS
from triage import START, evaluate


def replay(doc):
    if doc["version"] != VERSION:
        raise ValueError("wrong protocol")
    first, child, costs = {}, {}, {}
    batches = iter(doc["batches"])
    for stage,limit in LIMITS.items():
        items = requests(stage,first)
        for start in range(0,len(items),BATCH):
            b = next(batches,None)
            if b is None or b["stage"] != stage:
                raise ValueError("missing or misplaced batch")
            for (key,prompt),c in zip(items[start:start+BATCH],b["calls"],strict=True):
                if tuple(c["key"])!=key or hashlib.sha256(prompt.encode()).hexdigest()!=c["digest"]:
                    raise ValueError("key or prompt mismatch")
                if not 0<c["output_tokens"]<=limit or c["input_tokens"]+limit>2048:
                    raise ValueError("token accounting")
                target = child if stage=="child" else first
                target[key] = c
                arm = key[-1]
                kind = "thresholds" if stage=="child" else "editor" if arm in FREE else arm
                cost = costs.setdefault(arm,Counter())
                cost.update(calls=1,input_tokens=c["input_tokens"],output_tokens=c["output_tokens"])
                cost["at_limit"] += c["output_tokens"]==limit
                parsed = decode(c["raw"],kind)
                if parsed is None:
                    cost["invalid_"+kind]+=1
                if kind=="editor" and parsed:
                    cost["over_words"]+=len(parsed.split())>(96 if arm=="relaxed" else 32)
                    cost["has_digit"]+=any(ch.isdigit() for ch in parsed)
    if next(batches,None) is not None or len(first)!=288 or len(child)!=192:
        raise ValueError("unexpected ledger size")
    return first,child,costs


@lru_cache(None)
def controls(s,w):
    fitted = {f"{space}_{obj}":fit(sample(s,w,"fit"),space,obj)
              for space in SPACES for obj in LOSSES}
    return dict(starter=START,blind=[22]*3,frozen=fit(sample(s,"stable","before"),"disable","labels"),**fitted)


@lru_cache(None)
def metrics(s,w,p):
    return evaluate(sample(s,w,"test"),p)


def summary(doc=None):
    arms = list(controls(SEEDS[0],WORLDS[0]))
    result = dict(seeds=SEEDS)
    chosen,diagnosis,procedures = {},{},Counter()
    if doc is not None:
        first,child,costs = replay(doc)
        arms += [*FREE,"procedure"]
        result.update(costs=costs,model=doc["model"],revision=doc["revision"],job=doc["job"],
                      peak_mib=doc["peak_mib"],seconds=doc["seconds"])
    rows = []
    for s in SEEDS:
        for w in WORLDS:
            for rot,order in enumerate(ORDERS):
                key = (s,w,rot)
                policies = controls(s,w).copy()
                if doc is not None:
                    diag = decode(first[key+("diagnosis",)]["raw"],"diagnosis")
                    diagnosis[key] = (None if diag is None else "stable" if diag=="none"
                                      else WORLDS[order["ABC".index(diag)]+1])
                    recipe = decode(first[key+("procedure",)]["raw"],"procedure")
                    name = recipe["space"]+"_"+recipe["objective"] if recipe else "starter"
                    procedures[name]+=1
                    policies["procedure"] = policies[name]
                    for arm in FREE:
                        p = decode(child[key+(arm,)]["raw"],"thresholds")
                        policies[arm] = canonical(p,order) if p else START
                for arm,p in policies.items():
                    chosen[key+(arm,)]=tuple(p)
    per = {}
    for (s,w,rot,arm),p in chosen.items():
        m = metrics(s,w,p)
        vals = dict(m)
        if w!="stable":
            others = [metrics(s,w,chosen[s,v,rot,arm])["utility"] for v in WORLDS[1:] if v!=w]
            vals["matching"] = m["utility"]-mean(others)
        per[s,w,rot,arm] = vals
        rows.append(dict(seed=s,world=w,rotation=rot,arm=arm,policy=list(p),
                         diagnosis=diagnosis.get((s,w,rot)) if arm=="procedure" else "",**vals))
    def aggregate(seeds,worlds,arm):
        group = [per[s,w,r,arm] for s in seeds for w in worlds for r in range(3)]
        return {k:mean(v[k] for v in group) for k in group[0]}
    for label,worlds in [("shifted",WORLDS[1:])]+[(w,[w]) for w in WORLDS]:
        result[label] = {a:aggregate(SEEDS,worlds,a) for a in arms}
    paired = {s:{a:aggregate([s],WORLDS[1:],a) for a in arms} for s in SEEDS}
    result["per_seed"] = paired
    gates = dict(selector_beats_blind=sum(v["disable_labels"]["utility"]>v["blind"]["utility"]
                                         for v in paired.values()),
                 selector_specializes=sum(v["disable_labels"]["matching"]>0 for v in paired.values()))
    result["controls_pass"] = min(gates.values())>=3
    result["checks"] = gates
    if doc is not None:
        keys = list(diagnosis)
        groups = [(s,w) for s in SEEDS for w in WORLDS]
        result["diagnosis"] = {w:mean(diagnosis[k]==k[1] for k in keys if k[1]==w) for w in WORLDS}
        result["diagnosis"]["shifted"] = mean(result["diagnosis"][w] for w in WORLDS[1:])
        result["diagnosis"]["consistent"] = mean(
            len({diagnosis[s,w,r] for r in range(3)})==1 and diagnosis[s,w,0] is not None for s,w in groups)
        result["policy_consistency"] = {a:mean(len({chosen[s,w,r,a] for r in range(3)})==1
                                               for s,w in groups) for a in [*FREE,"procedure"]}
        from procedure_choice import compare
        result["choice"] = compare(first,per)
        result["recipes"] = procedures
        result["anchors"] = dict(
            mean_cutoff_change=mean(mean(chosen[k+("anchor22",)])-mean(chosen[k+("anchor8",)]) for k in keys),
            changed=sum(chosen[k+("anchor22",)]!=chosen[k+("anchor8",)] for k in keys),
            **{l:result[l]["anchor22"]["utility"]-result[l]["anchor8"]["utility"] for l in ("shifted","stable")})
        gates.update(diagnosis=result["diagnosis"]["shifted"]>1/3,
                     specificity=result["diagnosis"]["stable"]>=.5,
                     matching=result["shifted"]["short"]["matching"]>0,
                     utility=result["shifted"]["short"]["utility"]>result["shifted"]["blind"]["utility"],
                     stable=result["stable"]["short"]["utility"]>=result["stable"]["starter"]["utility"]-1)
        result["advance"] = result["controls_pass"] and all(gates.values())
    return result,rows


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("out",type=Path)
    cli.add_argument("--ledger",type=Path)
    args=cli.parse_args()
    report,rows = summary(json.loads(args.ledger.read_text()) if args.ledger else None)
    with args.out.with_suffix(".json").open("x") as f:
        json.dump(report,f,indent=2,allow_nan=False)
    with args.out.with_suffix(".csv").open("x",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=[*rows[0],"matching"])
        writer.writeheader()
        writer.writerows(rows)
    print(report["checks"])
    for arm, m in report["shifted"].items():
        print(arm,*(round(x,3) for x in (m["utility"],report["stable"][arm]["utility"],m["matching"])))
