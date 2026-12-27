"""How fast should the puck learn a family? Tested on SIMULATED families; only their temperatures are real:
the settings 975 Indian AC homes told the AEEE survey (2018). Each family changes the AC when the room is 1 C or
more from what it wants, a little inconsistently, and wants up to 1 C warmer or cooler in humid air or at night.

    python ml/tune_learning.py        (writes ml/learning_test.json)
"""
import itertools, json, os
import numpy as np
C = np.arange(16, 31); P = np.array([1, 1, 6, 1, 7, 4, 16, 10, 20, 12, 10, 8, 2, 1, 1], float); P /= P.sum()
FAM, DAYS = 400, 21

def run(ridge, forget, start, learn=True, seed=3):
    r = np.random.default_rng(seed); err = np.zeros((DAYS, 3)); taps = np.zeros(DAYS); within = []
    for _ in range(FAM):
        wish = float(np.clip(r.choice(C, p=P), 18, 28)); hum, late = r.normal(-.3, .4), r.normal(.4, .6)
        A = np.zeros((4, 4)); b = np.zeros(4); w = np.zeros(4); n = 0; ok = None
        for d in range(DAYS):
            rh = float(np.clip(r.normal(60, 12), 30, 95))
            for k, (hour_ev, lt) in enumerate(((1, 0), (1, 0), (0, 1))):
                x = np.array([1, np.clip((wish - 25) / 3 * .5 + r.normal(0, .2), -2, 2), np.clip((rh - 60) / 20, -2, 2), hour_ev])
                want = wish + hum * x[2] + late * lt
                got = start + (np.rint(np.clip(w @ x, -6, 4)) if learn else 0)
                e = want - got; err[d, k] += abs(e)
                if abs(e) + r.normal(0, .3) >= 1:                       # they reach for the remote or the app
                    y = np.clip(np.rint(want + r.normal(0, .5)) - start, -6, 4); taps[d] += 1; n += 1
                    if learn:
                        A = A * forget + np.outer(x, x); b = b * forget + x * y; w = np.linalg.solve(A + np.diag(ridge), b)
                elif ok is None: ok = n
        within.append(ok if ok is not None else 99)
    return err.mean(1) / FAM, taps / FAM, np.array(within)

if __name__ == "__main__":
    best = min(((run([a, o, o, o], f, 24)[0][:7].mean() + run([a, o, o, o], f, 24)[0][7:].mean(), a, o, f)
                for a, o, f in itertools.product((.1, .15, .25, .5), (1., 2., 4.), (.93, .97))))
    print("best: overall %.2f, others %.0f, forget %.2f (score %.3f)" % (best[1], best[2], best[3], best[0]))
    out = {}
    for name, a in {"as before (0.25, 2, 0.93), start 24": ([.25, 2, 2, 2], .93, 24), "tuned, start 24": ([best[1]] + [best[2]] * 3, best[3], 24),
                    "tuned, start 27 (old plan)": ([best[1]] + [best[2]] * 3, best[3], 27), "fixed 24, no learning": ([1] * 4, .93, 24, False),
                    "fixed 27, no learning": ([1] * 4, .93, 27, False)}.items():
        e, t, n = run(*a, seed=11)
        out[name] = dict(off_day1=round(float(e[0]), 2), off_week3=round(float(e[14:].mean()), 2), changes_day1=round(float(t[0]), 2),
                         changes_per_day_week3=round(float(t[14:].mean()), 2), happy_after_choices=dict(median=float(np.median(n)), share_within_2=round(float((n <= 2).mean()), 2)))
        print(name, out[name])
    json.dump(dict(note="SIMULATED families; their temperatures follow the AEEE 2018 survey of 975 homes", families=FAM, ridge=[best[1], best[2]], forget=best[3], results=out),
              open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "learning_test.json"), "w"), indent=1)
