"""Score controlled Qwen3-14B diagnosis ablation ledgers (never touches test rows).

Reconstructs every prompt & SHA256 digest, verifies token bounds and exact key coverage,
computes co-primary outcomes (balanced accuracy & stable specificity), secondary metrics,
forced-prefix logprob analyses, discordant flip vs min_healthy diagnostics, canonical and
displayed-rotation scripted references, and 5 paired seed-bootstrap contrasts (5,000 draws).
"""
import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from random import Random
from statistics import mean

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ablation import (  # noqa: E402
    ARMS,
    CALIBRATION_SEEDS,
    LIMITS,
    OPTIONS,
    ORDERS,
    PRIMARY_SEEDS,
    TAU,
    VERSION,
    WORLDS,
    balanced,
    calibrate_tau,
    canonical,
    corr_rule,
    decode,
    keys,
    min_healthy_worlds,
    prompt,
    selector_answer_canonical,
    selector_answer_rotated,
)

SHIFTED = WORLDS[1:]
DRAWS = 5000


def load(path):
    doc = json.loads(Path(path).read_text())
    if doc["version"] != VERSION:
        raise ValueError(f"wrong protocol: {doc['version']} != {VERSION}")
    calls = {}
    for b in doc["batches"]:
        for c in b["calls"]:
            k = tuple(c["key"])
            if k in calls:
                raise ValueError(f"duplicate key {k}")
            if hashlib.sha256(prompt(k).encode()).hexdigest() != c["prompt_sha"]:
                raise ValueError(f"prompt mismatch {k}")
            if not 0 < c["output_tokens"] <= LIMITS[k[3]] or c["input_tokens"] + LIMITS[k[3]] > 2048:
                raise ValueError(f"token accounting error {k}")
            lp = c.get("logprobs")
            if not isinstance(lp, dict) or not all(o in lp for o in (*OPTIONS, "mass")):
                raise ValueError(f"missing or incomplete logprobs {k}")
            calls[k] = c
    if set(calls) != set(keys()):
        raise ValueError("ledger does not cover the planned keys exactly")
    return doc, calls


def boot(per_seed, draws=DRAWS, tag="boot"):
    seeds = sorted(per_seed)
    rng = Random(tag)
    vals = sorted(mean(per_seed[rng.choice(seeds)] for _ in seeds) for _ in range(draws))
    return [round(vals[int(0.025 * draws)], 4), round(vals[int(0.975 * draws) - 1], 4)]


def per_seed_balanced(pred, seeds):
    return {s: balanced([(w, pred.get((s, w, r))) for w in WORLDS for r in range(3)]) for s in seeds}


def per_seed_stable(pred, seeds):
    return {s: mean(pred.get((s, "stable", r)) == "stable" for r in range(3)) for s in seeds}


def per_seed_rate(pred, seeds, predicate):
    return {
        s: mean(predicate(pred.get((s, w, r)), s, w, r) for w in WORLDS for r in range(3))
        for s in seeds
    }


def logprob_predictions(calls, arm, seeds):
    raw, rot_avg, debiased = {}, {}, {}
    letter_mean = {o: mean(calls[k]["logprobs"][o] for k in keys(seeds, (arm,))) for o in OPTIONS}
    for s in seeds:
        for w in WORLDS:
            total = defaultdict(float)
            for r in range(3):
                lp = calls[(s, w, r, arm)]["logprobs"]
                raw[(s, w, r)] = canonical(max(OPTIONS, key=lp.get), r)
                debiased[(s, w, r)] = canonical(max(OPTIONS, key=lambda o: lp[o] - letter_mean[o]), r)
                for o in OPTIONS:
                    total[canonical(o, r)] += lp[o]
            best = max(total, key=total.get)
            for r in range(3):
                rot_avg[(s, w, r)] = best
    return dict(forced_choice=raw, rotation_summed=rot_avg, letter_debiased_in_sample=debiased)


def score_arm(calls, arm, seeds):
    pred, letters, by_world = {}, Counter(), defaultdict(Counter)
    canon_counts, canon_by_world = Counter(), defaultdict(Counter)
    for (s, w, r, a), c in calls.items():
        if a != arm or s not in seeds:
            continue
        ans = decode(c["raw"], arm)
        letters[str(ans)] += 1
        by_world[w][str(ans)] += 1
        cp = canonical(ans, r)
        pred[(s, w, r)] = cp
        canon_counts[str(cp)] += 1
        canon_by_world[w][str(cp)] += 1

    ps_bal = per_seed_balanced(pred, seeds)
    ps_sta = per_seed_stable(pred, seeds)
    ps_none = per_seed_rate(pred, seeds, lambda p, s, w, r: p == "stable")
    ps_flip = per_seed_rate(pred, seeds, lambda p, s, w, r: p == "flip")
    ps_min_h = per_seed_rate(
        pred, seeds, lambda p, s, w, r: p is not None and p in min_healthy_worlds(s, w, r)
    )
    ps_min_h_unique = per_seed_rate(
        pred,
        seeds,
        lambda p, s, w, r: (mw := min_healthy_worlds(s, w, r)) and len(mw) == 1 and p in mw,
    )
    groups = [(s, w) for s in seeds for w in WORLDS]
    lp = logprob_predictions(calls, arm, seeds)
    lp_scores = {}
    for name, p in lp.items():
        vb = per_seed_balanced(p, seeds)
        vs = per_seed_stable(p, seeds)
        lp_scores[name] = dict(
            balanced_accuracy=mean(vb.values()),
            balanced_ci=boot(vb, tag=f"{arm}:{name}:bal"),
            stable_specificity=mean(vs.values()),
            stable_ci=boot(vs, tag=f"{arm}:{name}:sta"),
        )

    return dict(
        valid=mean(pred[(s, w, r)] is not None for s, w in groups for r in range(3)),
        shifted_accuracy=mean(pred[(s, w, r)] == w for s in seeds for w in SHIFTED for r in range(3)),
        stable_specificity=mean(ps_sta.values()),
        stable_ci=boot(ps_sta, tag=f"{arm}:sta"),
        balanced_accuracy=mean(ps_bal.values()),
        balanced_ci=boot(ps_bal, tag=f"{arm}:bal"),
        rotation_agreement=mean(
            len({pred[(s, w, r)] for r in range(3)}) == 1 and pred[(s, w, 0)] is not None
            for s, w in groups
        ),
        none_rate=mean(ps_none.values()),
        none_ci=boot(ps_none, tag=f"{arm}:none"),
        flip_rate=mean(ps_flip.values()),
        flip_ci=boot(ps_flip, tag=f"{arm}:flip"),
        min_healthy_rate=mean(ps_min_h.values()),
        min_healthy_ci=boot(ps_min_h, tag=f"{arm}:minh"),
        min_healthy_unique_rate=mean(ps_min_h_unique.values()),
        letters=dict(letters),
        letters_by_world={w: dict(v) for w, v in by_world.items()},
        canonical_counts=dict(canon_counts),
        canonical_by_world={w: dict(v) for w, v in canon_by_world.items()},
        at_limit=sum(
            c["output_tokens"] == LIMITS[arm]
            for k, c in calls.items()
            if k[3] == arm and k[0] in seeds
        ),
        logprob=lp_scores,
        option_mass=mean(calls[k]["logprobs"]["mass"] for k in keys(seeds, (arm,))),
        per_seed=dict(
            balanced=ps_bal,
            stable=ps_sta,
            none=ps_none,
            flip=ps_flip,
            min_healthy=ps_min_h,
        ),
    )


def discordant_analysis(calls, seeds):
    """Compare flip vs min_healthy selections on presentations where flip is NOT a minimum healthy_mean."""
    strict_non_flip = []
    tied_with_flip = []
    unique_flip = []
    for s in seeds:
        for w in WORLDS:
            for r in range(3):
                mw = min_healthy_worlds(s, w, r)
                if "flip" not in mw:
                    strict_non_flip.append((s, w, r, sorted(mw)))
                elif len(mw) > 1:
                    tied_with_flip.append((s, w, r, sorted(mw)))
                else:
                    unique_flip.append((s, w, r, sorted(mw)))

    by_arm = {}
    for arm in ARMS:
        counts = Counter()
        by_world = defaultdict(Counter)
        for s, w, r, mw in strict_non_flip:
            ans = canonical(decode(calls[(s, w, r, arm)]["raw"], arm), r)
            if ans is None:
                bucket = "invalid"
            elif ans == "stable":
                bucket = "stable"
            elif ans == "flip":
                bucket = "flip"
            elif ans in mw:
                bucket = "min_healthy"
            else:
                bucket = "other_shifted"
            counts[bucket] += 1
            by_world[w][bucket] += 1
        by_arm[arm] = dict(counts=dict(counts), by_world={w: dict(v) for w, v in by_world.items()})

    return dict(
        n_total=len(seeds) * len(WORLDS) * 3,
        n_unique_flip_min=len(unique_flip),
        n_tied_with_flip_min=len(tied_with_flip),
        n_strict_non_flip_min=len(strict_non_flip),
        strict_non_flip_cases=[[s, w, r, mw] for s, w, r, mw in strict_non_flip],
        by_arm_on_strict_non_flip=by_arm,
    )


def references(seeds):
    cal_tau, cal_score = calibrate_tau()
    sel_canon = {(s, w, r): selector_answer_canonical(s, w) for s in seeds for w in WORLDS for r in range(3)}
    sel_rot = {(s, w, r): selector_answer_rotated(s, w, r) for s in seeds for w in WORLDS for r in range(3)}
    corr_canon = {(s, w, r): corr_rule(s, w, TAU, rotation=0) for s in seeds for w in WORLDS for r in range(3)}
    corr_rot = {(s, w, r): corr_rule(s, w, TAU, rotation=r) for s in seeds for w in WORLDS for r in range(3)}

    def summarize(p, tag):
        ps_b = per_seed_balanced(p, seeds)
        ps_s = per_seed_stable(p, seeds)
        return dict(
            balanced_accuracy=mean(ps_b.values()),
            balanced_ci=boot(ps_b, tag=tag + ":bal"),
            shifted_accuracy=mean(p[(s, w, r)] == w for s in seeds for w in SHIFTED for r in range(3)),
            stable_specificity=mean(ps_s.values()),
            stable_ci=boot(ps_s, tag=tag + ":sta"),
            correct_total=sum(p[(s, w, r)] == w for s in seeds for w in WORLDS for r in range(3)),
            n=len(seeds) * len(WORLDS) * 3,
            per_seed_balanced=ps_b,
            per_seed_stable=ps_s,
        )

    sel_diffs = [
        dict(seed=s, world=w, rotation=r, canonical=sel_canon[(s, w, r)], rotated=sel_rot[(s, w, r)])
        for s in seeds
        for w in WORLDS
        for r in range(3)
        if sel_canon[(s, w, r)] != sel_rot[(s, w, r)]
    ]
    corr_diffs = [
        dict(seed=s, world=w, rotation=r, canonical=corr_canon[(s, w, r)], rotated=corr_rot[(s, w, r)])
        for s in seeds
        for w in WORLDS
        for r in range(3)
        if corr_canon[(s, w, r)] != corr_rot[(s, w, r)]
    ]

    non_flip = [
        [s, w, r, sorted(min_healthy_worlds(s, w, r))]
        for s in seeds
        for w in WORLDS
        for r in range(3)
        if "flip" not in min_healthy_worlds(s, w, r)
    ]

    return dict(
        selector_canonical=summarize(sel_canon, "selector_canonical"),
        selector_rotated=summarize(sel_rot, "selector_rotated"),
        selector_rotation_disagreements=dict(count=len(sel_diffs), items=sel_diffs),
        correlation_rule_canonical=dict(
            summarize(corr_canon, "corr_canon"),
            tau=TAU,
            calibration_seeds=list(CALIBRATION_SEEDS),
            calibration_check_tau=cal_tau,
            calibration_check_balanced=cal_score,
        ),
        correlation_rule_rotated=dict(summarize(corr_rot, "corr_rot"), tau=TAU),
        correlation_rotation_disagreements=dict(count=len(corr_diffs), items=corr_diffs),
        healthy_mean_geometry=dict(
            n_total=len(seeds) * len(WORLDS) * 3,
            n_flip_in_min=sum(
                "flip" in min_healthy_worlds(s, w, r) for s in seeds for w in WORLDS for r in range(3)
            ),
            n_strict_non_flip_min=len(non_flip),
            n_ties_for_min=sum(
                len(min_healthy_worlds(s, w, r)) > 1 for s in seeds for w in WORLDS for r in range(3)
            ),
            non_flip_seeds_world_pairs=sorted({(s, w) for s, w, r, _ in non_flip}),
        ),
        chance_any_constant=0.25,
    )


def paired(a, b, tag):
    d = {s: a[s] - b[s] for s in sorted(a)}
    return dict(
        mean=round(mean(d.values()), 4),
        ci=boot(d, tag=tag),
        wins=sum(v > 0 for v in d.values()),
        losses=sum(v < 0 for v in d.values()),
        ties=sum(v == 0 for v in d.values()),
    )


def compute_contrasts(arms):
    def p(arm, metric):
        return arms[arm]["per_seed"][metric]

    out = dict(
        order_raw=dict(
            balanced=paired(p("raw_none_last", "balanced"), p("raw_none_first", "balanced"), "order_raw:bal"),
            stable=paired(p("raw_none_last", "stable"), p("raw_none_first", "stable"), "order_raw:sta"),
            none_rate=paired(p("raw_none_last", "none"), p("raw_none_first", "none"), "order_raw:none"),
        ),
        order_sum=dict(
            balanced=paired(p("sum_orig_none_last", "balanced"), p("sum_orig_none_first", "balanced"), "order_sum:bal"),
            stable=paired(p("sum_orig_none_last", "stable"), p("sum_orig_none_first", "stable"), "order_sum:sta"),
            none_rate=paired(p("sum_orig_none_last", "none"), p("sum_orig_none_first", "none"), "order_sum:none"),
        ),
        sign_flip=dict(
            balanced=paired(p("sum_flipped_sign", "balanced"), p("sum_orig_none_last", "balanced"), "sign_flip:bal"),
            stable=paired(p("sum_flipped_sign", "stable"), p("sum_orig_none_last", "stable"), "sign_flip:sta"),
            flip_rate=paired(p("sum_flipped_sign", "flip"), p("sum_orig_none_last", "flip"), "sign_flip:flip"),
            min_healthy_rate=paired(p("sum_flipped_sign", "min_healthy"), p("sum_orig_none_last", "min_healthy"), "sign_flip:minh"),
        ),
        corr_only=dict(
            balanced=paired(p("sum_corr_only", "balanced"), p("sum_orig_none_last", "balanced"), "corr_only:bal"),
            stable=paired(p("sum_corr_only", "stable"), p("sum_orig_none_last", "stable"), "corr_only:sta"),
        ),
        assisted=dict(
            balanced=paired(p("sum_corr_assisted", "balanced"), p("sum_corr_only", "balanced"), "assisted:bal"),
            stable=paired(p("sum_corr_assisted", "stable"), p("sum_corr_only", "stable"), "assisted:sta"),
        ),
    )

    def excludes_zero(ci):
        return ci[0] > 0 or ci[1] < 0

    def order_triggered(c):
        return any(abs(c[m]["mean"]) >= 0.10 and excludes_zero(c[m]["ci"]) for m in ("none_rate", "balanced", "stable"))

    out["criteria"] = dict(
        order_raw_material=order_triggered(out["order_raw"]),
        order_sum_material=order_triggered(out["order_sum"]),
        sign_flip_pass=(
            out["sign_flip"]["balanced"]["mean"] >= 0.10
            and out["sign_flip"]["balanced"]["ci"][0] > 0
            and out["sign_flip"]["stable"]["mean"] >= 0.10
            and out["sign_flip"]["stable"]["ci"][0] > 0
        ),
        corr_only_pass=(
            out["corr_only"]["balanced"]["mean"] >= 0.10
            and out["corr_only"]["balanced"]["ci"][0] > 0
            and out["corr_only"]["stable"]["mean"] >= 0.10
            and out["corr_only"]["stable"]["ci"][0] > 0
        ),
        assisted_pass=(
            out["assisted"]["balanced"]["mean"] >= 0.15
            and out["assisted"]["balanced"]["ci"][0] > 0
            and out["assisted"]["stable"]["mean"] >= 0.20
            and out["assisted"]["stable"]["ci"][0] > 0
            and arms["sum_corr_assisted"]["balanced_accuracy"] >= 0.75
            and arms["sum_corr_assisted"]["stable_specificity"] >= 0.75
        ),
    )
    return out


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("out", type=Path)
    cli.add_argument("--ledger", action="append", default=[], help="name=path")
    args = cli.parse_args()
    report = dict(
        version=VERSION,
        primary_seeds=list(PRIMARY_SEEDS),
        bootstrap_draws=DRAWS,
        references=references(PRIMARY_SEEDS),
        models={},
    )
    for item in args.ledger:
        name, path = item.split("=", 1)
        doc, calls = load(path)
        arms = {a: score_arm(calls, a, PRIMARY_SEEDS) for a in ARMS}
        report["models"][name] = dict(
            model=doc["model"],
            job=doc["job"],
            seconds=doc["seconds"],
            peak_mib=doc["peak_mib"],
            restored_batches=doc["restored_batches"],
            arms=arms,
            contrasts=compute_contrasts(arms),
            discordant_flip_vs_min_healthy=discordant_analysis(calls, PRIMARY_SEEDS),
        )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x") as f:
        json.dump(report, f, indent=2, allow_nan=False)

    refs = report["references"]
    print("references:")
    for k in ("selector_canonical", "selector_rotated", "correlation_rule_canonical", "correlation_rule_rotated"):
        v = refs[k]
        print(
            f'  {k:28s} bal={v["balanced_accuracy"]:.4f} {v["balanced_ci"]} '
            f'sta={v["stable_specificity"]:.4f} shf={v["shifted_accuracy"]:.4f} '
            f'({v["correct_total"]}/{v["n"]})'
        )
    print(f'  selector_rot_disagree={refs["selector_rotation_disagreements"]["count"]}')
    print(f'  corr_rot_disagree={refs["correlation_rotation_disagreements"]["count"]}')
    print(f'  healthy_mean_geometry={refs["healthy_mean_geometry"]}')
    for name, m in report["models"].items():
        print(f"== {name} (job={m['job']}, s={m['seconds']}, peak_mib={m['peak_mib']}) ==")
        for a, v in m["arms"].items():
            print(
                f'  {a:20s} valid={v["valid"]:.3f} bal={v["balanced_accuracy"]:.4f} {v["balanced_ci"]} '
                f'sta={v["stable_specificity"]:.4f} {v["stable_ci"]} shf={v["shifted_accuracy"]:.4f} '
                f'agree={v["rotation_agreement"]:.3f} none={v["none_rate"]:.3f} '
                f'flip={v["flip_rate"]:.3f} minh={v["min_healthy_rate"]:.3f} lim={v["at_limit"]}'
            )
            print(
                "     lp:",
                {k: (round(x["balanced_accuracy"], 4), round(x["stable_specificity"], 4)) for k, x in v["logprob"].items()},
                "mass:", round(v["option_mass"], 4),
            )
        print("  contrasts:", json.dumps(m["contrasts"], indent=2))
        print("  discordant:", json.dumps(m["discordant_flip_vs_min_healthy"]["by_arm_on_strict_non_flip"], indent=2))


if __name__ == "__main__":
    main()
