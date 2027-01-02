"""
1000 AC homes on one city feeder, Delhi, a hot May evening. SIMULATED.
Every home is different: room size and heat gain, the temperature the family likes,
when they switch the AC on. Same physics as roomsim.py, run for all homes together.

Baseline: each family at its own setting all night. The settings follow a survey of 975 Indian AC homes
(AEEE 2018: 24 C is the most common, 78% set 25 C or lower).
ThandaGrid (mode "tg"): the settings the puck's own code chose after 60 days with a family that likes that temperature
  (learned_nights.json, see make_nights.py). Never above 27 C unless the family already likes it warmer.
  Grid help (mode "help", every family says yes): also 3 C above their own, never above 27 C, 6:30 PM to midnight.
Ceiling fans are not counted: the family uses them as before, in both cases.
Every change of setting is spread over 45 minutes, so homes do not all move in the same minute.
"""
import numpy as np, json
import roomsim as R

rng = np.random.default_rng(21)
N = 1000
c = R.CITIES["Delhi"]; m = 1
to = R.outdoor(c["max"][m], c["min"][m]); h = np.arange(R.STEPS) / 60.0
# share of homes (%) at each setting, 16 to 30 C, read from the chart in the AEEE survey
SURVEY = dict(zip(range(16, 31), [1, 1, 6, 1, 7, 4, 16, 10, 20, 12, 10, 8, 2, 1, 1]))
scale = rng.uniform(0.75, 1.35, N)                       # room heat gain spread
base_sp = rng.choice(list(SURVEY), N, p=np.array(list(SURVEY.values())) / 100.0)   # what families set
start = rng.uniform(18.0, 22.0, N)                       # AC switch on time
stop = rng.uniform(5.5, 7.5, N)                          # morning switch off
slot = rng.uniform(0, 45, N) / 60.0                      # spread for the step back at the end

_nights = json.load(open("learned_nights.json"))
_pick = np.random.default_rng(5).integers(20, size=N)    # its own generator: the homes above stay the same
night = np.array([_nights[str(c)][i] for c, i in zip(base_sp, _pick)], float)
PARTS = [19, 22, 23, 25, 26, 28]                         # hours after midnight of the first day

def raised(own, up, most):
    return np.where(own >= most, own, np.minimum(own + up, most))

def setting(mode, hk, stagger=True):
    """Every home's set temperature at hour hk, while its AC is on."""
    if mode == "base": return base_sp.astype(float)
    own = base_sp.astype(float)
    end = slot if stagger else 0.0
    te = hk + 24 if hk < 12 else hk
    sp = own
    for j, at in enumerate(PARTS): sp = np.where(te >= at + end, night[:, j], sp)
    if mode == "help": sp = np.where((te >= 18.5) & (te < 24 + end), np.maximum(sp, raised(own, 3, 27)), sp)
    return sp

def per_home(mode, stagger=True):
    """AC power of every home (W), 5 PM to 7 AM, third day of the same weather."""
    ta = np.full(N, 30.0); tm = np.full(N, 31.0)
    keep = []
    for day in range(3):
        P = np.zeros((R.STEPS, N))
        for k in range(R.STEPS):
            hk = h[k]
            on = (hk >= start) | (hk < stop)
            spn = np.where(on, setting(mode, hk, stagger), 99.0)
            g = R.solar_gain(hk) + np.where(on, 150.0, 60.0) + (120.0 if (hk >= 18 or hk < 0.5) else 60.0)
            need = R.UA_AIR_OUT * scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + 0.7 * g + 2500.0 * (ta - spn)
            qmax = R.Q_MAX * (1 - 0.01 * max(0, to[k] - 35))
            q = np.where(on & (ta > spn - 0.5), np.clip(need, R.Q_MIN, qmax), 0.0)
            cop = np.clip(R.COP_REF * (1 - 0.025 * (to[k] - 35)) * (1 + 0.03 * (ta - 27)), 1.8, 6.5)
            P[k] = np.where(q > 0, (q + 90.0) / cop, 0.0)
            dta = (R.UA_AIR_OUT * scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + g * 0.7 - q) / R.C_AIR
            dtm = (R.UA_MASS_OUT * scale * (to[k] - tm) + R.H_AIR_MASS * (ta - tm) + g * 0.3) / R.C_MASS
            ta = ta + dta * R.DT; tm = tm + dtm * R.DT
        keep.append(P)
    return np.r_[keep[1][1020:], keep[2][:420]]

def run(mode, stagger=True):
    return per_home(mode, stagger).sum(1) / 1000.0    # feeder load in kW

def roll(x, w=9):
    x = np.asarray(x); return np.convolve(np.pad(x, w // 2, mode="edge"), np.ones(w) / w, mode="valid")[:len(x)]

if __name__ == "__main__":
    S = {"base": run("base"), "tg": run("tg"), "tg_nostagger": run("tg", stagger=False), "help": run("help")}
    pk = lambda a: float(roll(a)[120:360].max())      # 7 to 11 PM, highest 9 minute mean
    kwh = lambda a: float(a.sum() / 60)
    b = pk(S["base"])
    res = {k: v.tolist() for k, v in S.items()}
    res.update(base_peak=b, tg_peak=pk(S["tg"]), help_peak=pk(S["help"]),
               tg_cut=100 * (1 - pk(S["tg"]) / b), help_cut=100 * (1 - pk(S["help"]) / b),
               base_kwh=kwh(S["base"]), tg_kwh=kwh(S["tg"]), help_kwh=kwh(S["help"]), tg_kwh_cut=100 * (1 - kwh(S["tg"]) / kwh(S["base"])),
               rebound_nostagger=float(roll(S["tg_nostagger"])[360:420].max()), rebound_stagger=float(roll(S["tg"])[360:420].max()),
               mean_setting=float(base_sp.mean()))
    print({k: round(v, 2) for k, v in res.items() if not isinstance(v, list)})
    json.dump(res, open("feeder_results.json", "w"))
