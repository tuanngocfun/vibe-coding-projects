"""Secondary analysis. Compare the chosen procedure to swapped choices refit locally."""
from statistics import mean

from procedure import SEEDS, WORLDS, ORDERS, decode


def compare(first, per):
    def name(s,w,r):
        recipe=decode(first[s,w,r,"procedure"]["raw"],"procedure")
        return recipe["space"]+"_"+recipe["objective"] if recipe else "starter"

    shifted = WORLDS[1:]
    rows = []
    for s in SEEDS:
        changes, moving, regret = [], [], []
        for w in shifted:
            for r in range(len(ORDERS)):
                chosen = name(s,w,r)
                score = per[s,w,r,chosen]["utility"]
                alternatives = [name(s,v,r) for v in shifted if v!=w]
                changes.append(score-mean(per[s,w,r,a]["utility"] for a in alternatives))
                moving.extend(a!=chosen for a in alternatives)
                regret.append(score-per[s,w,r,"independent_payoff"]["utility"])
        rows.append(dict(seed=s,choice_gain=mean(changes),different=mean(moving),vs_fixed=mean(regret)))
    return dict(by_seed=rows,**{k:mean(v[k] for v in rows) for k in ("choice_gain","different","vs_fixed")})
