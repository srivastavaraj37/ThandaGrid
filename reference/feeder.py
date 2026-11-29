"""
1000 AC homes on one city feeder, Delhi, a hot May evening.
Every home is different: room size and heat gain, the temperature the family likes,
when they switch the AC on. Same physics as roomsim.py, run for all homes together.

Baseline: each family uses its own setting (18 to 24 C, no fan).
ThandaGrid: 27 C plus fan, 28 C in the 7 to 11 PM peak, pre cool from 5:30 PM.
At 11 PM homes go back from 28 C to 27 C. Without care they all do it in the same minute
and the feeder sees a rebound. ThandaGrid spreads this over 45 minutes.
"""
import numpy as np, json
import roomsim as R

rng = np.random.default_rng(21)
N = 1000
c = R.CITIES["Delhi"]; m = 1
to = R.outdoor(c["max"][m], c["min"][m]); h = np.arange(R.STEPS) / 60.0
scale = rng.uniform(0.75, 1.35, N)                     # room heat gain spread
base_sp = rng.choice([18, 20, 22, 22, 23, 24, 24], N)    # what families actually set
start = rng.uniform(18.0, 22.0, N)                       # AC switch on time
stop = rng.uniform(5.5, 7.5, N)                          # morning switch off
slot = rng.uniform(0, 45, N) / 60.0                      # spread for the 11 PM step

def run(mode, stagger=True):
    ta = np.full(N, 30.0); tm = np.full(N, 31.0)
    keep = []
    for day in range(3):
        P = np.zeros((R.STEPS, N))
        for k in range(R.STEPS):
            hk = h[k]
            on = (hk >= start) | (hk < stop)
            if mode == "base":
                sp = np.where(on, base_sp, np.nan); fan = np.zeros(N, bool)
            else:
                pre = (hk >= 17.5) & (hk < start) & (start - hk < 1.0)
                on2 = on | pre
                sp = np.where(on2, 27.0, np.nan)
                sp = np.where(pre, 25.0, sp)
                peak_end = 23.0 + (slot if stagger else 0.0)
                in_peak = (hk >= 19) & (hk < peak_end)
                sp = np.where(on & in_peak, 28.0, sp)
                fan = on; on = on2
            g = R.solar_gain(hk) + np.where(on, 150.0, 60.0) + (120.0 if (hk >= 18 or hk < 0.5) else 60.0)
            spn = np.nan_to_num(sp, nan=99)
            need = R.UA_AIR_OUT * scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + 0.7 * g + 2500.0 * (ta - spn)
            qmax = R.Q_MAX * (1 - 0.01 * max(0, to[k] - 35))
            q = np.where(on & (ta > np.nan_to_num(sp, nan=99) - 0.5), np.clip(need, R.Q_MIN, qmax), 0.0)
            cop = np.clip(R.COP_REF * (1 - 0.025 * (to[k] - 35)) * (1 + 0.03 * (ta - 27)), 1.8, 6.5)
            P[k] = np.where(q > 0, (q + 90.0) / cop, 0.0) + np.where(fan, R.FAN_W, 0.0)
            dta = (R.UA_AIR_OUT * scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + g * 0.7 - q) / R.C_AIR
            dtm = (R.UA_MASS_OUT * scale * (to[k] - tm) + R.H_AIR_MASS * (ta - tm) + g * 0.3) / R.C_MASS
            ta = ta + dta * R.DT; tm = tm + dtm * R.DT
        keep.append(P.sum(1) / 1000.0)
    return np.r_[keep[1][1020:], keep[2][:420]]   # feeder load in kW, 5 PM to 7 AM

if __name__ == "__main__":
    b = run("base"); t = run("tg"); t_no = run("tg", stagger=False)
    pk = lambda a: a[120:360].max()   # 7 to 11 PM
    res = dict(base=b.tolist(), tg=t.tolist(), tg_nostagger=t_no.tolist(),
               base_peak=float(pk(b)), tg_peak=float(pk(t)), base_max=float(b.max()), tg_max=float(t.max()),
               rebound_nostagger=float(t_no[360:420].max()), rebound_stagger=float(t[360:420].max()))
    print({k: round(v, 3) for k, v in res.items() if not isinstance(v, list)})
    json.dump(res, open("/home/claude/tg/feeder_results.json", "w"))
