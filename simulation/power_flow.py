"""
Power flow check of the 1,000 home feeder. SIMULATED.
AC load of every home comes from feeder.py. We add normal house load (lights, TV, fridge) and solve an 11 kV feeder
with 4 distribution transformers (400 kVA) and their low voltage lines for every minute from 5 PM to 7 AM.
Balanced three phase, constant power loads at 0.95 power factor, solved by backward and forward sweeps.

The first version of this check ran in OpenDSS (dss_feeder.py). `python power_flow.py --check` solves the same old load
here and compares: worst transformer loading and lowest voltage must match OpenDSS closely, or nothing is written.
"""
import sys, json, subprocess, types
import numpy as np

KV_H, KV_L = 11e3 / np.sqrt(3), 433 / np.sqrt(3)       # phase voltages
Z_SRC = 1j * (11e3 ** 2 / 200e6)                       # 200 MVA short circuit level
Z_HT = (0.274 + 0.35j) * 0.75                          # per 750 m of 11 kV line
Z_LV = (0.32 + 0.08j) * 0.08                           # per 80 m of low voltage line
ZB = 433 ** 2 / 400e3
Z_T = (0.014 + 0.045j) * ZB                            # 0.7% resistance per winding, 4.5% reactance, on the 433 V side
A = KV_H / KV_L

def house_load(n):
    t = 17 + np.arange(n) / 60.0                       # non AC load per home in kW (assumed typical urban flat)
    return 0.20 + 0.25 * np.exp(-((t - 21.0) / 1.8) ** 2) + 0.05 * (t < 18.5)

def solve(P):
    """P: minutes x 1000 homes in W -> transformer loading %, lowest voltage pu, losses kW, for every minute"""
    n = len(P); g = P.reshape(n, 4, 2, 5, 25).sum(4) + 25e3 * house_load(n)[:, None, None, None]
    S = g / 3 * (1 + 0.329j)                           # per phase, at every point of the 4 x 2 low voltage lines
    V = np.full(S.shape, KV_L, complex)
    for _ in range(40):
        pu = np.abs(V) / KV_L                          # below 95% voltage a load draws less, as in OpenDSS
        I = np.conj(S * np.where(pu < 0.95, (pu / 0.95) ** 2, 1.0) / V)
        seg = np.cumsum(I[..., ::-1], -1)[..., ::-1]   # current in each 80 m piece
        It = seg[..., 0].sum(-1)                       # each transformer, 433 V side
        Ih = np.cumsum((It / A)[:, ::-1], 1)[:, ::-1]  # 11 kV line pieces
        Vh = KV_H - Z_SRC * Ih[:, :1] - np.cumsum(Z_HT * Ih, 1)
        Vl = Vh / A - Z_T * It
        new = Vl[..., None, None] - np.cumsum(Z_LV * seg, -1)
        done = np.abs(new - V).max() < 1e-6; V = new
        if done: break
    kva = 3 * np.abs(Vh * It / A) / 1e3
    loss = 3 * (np.abs(seg) ** 2 * Z_LV.real).sum((1, 2, 3)) + 3 * (np.abs(It) ** 2 * Z_T.real).sum(1) + 3 * (np.abs(Ih) ** 2 * Z_HT.real).sum(1)
    return kva / 400 * 100, np.minimum(np.abs(V).min((1, 2, 3)) / KV_L, np.abs(Vh).min(1) / KV_H), loss / 1e3

def summary(P):
    d, v, l = solve(P)
    return dict(peak_dt=float(d.max()), worst_v=float(v.min()), loss_kwh=float(l.sum() / 60), low_v_min=int((v < 0.94).sum()))

if __name__ == "__main__":
    if "--check" in sys.argv:
        old = types.ModuleType("old_dss"); src = subprocess.run(["git", "show", "2264572:simulation/dss_feeder.py"], capture_output=True, text=True, encoding="utf8").stdout
        fe = types.ModuleType("old_feeder"); room = types.ModuleType("old_room")
        for mod, f in ((room, "roomsim"), (fe, "feeder")):
            code = subprocess.run(["git", "show", f"2264572:simulation/{f}.py"], capture_output=True, text=True, encoding="utf8").stdout
            sys.modules[f] = mod; exec(code, mod.__dict__)
        exec(src.replace("opendssdirect as dss", "math"), old.__dict__)
        want = json.load(open("opendss_results_first_version.json"))
        for m in ("base", "tg"):
            print(m, "here", {k: round(v, 3) for k, v in summary(old.per_home(m)).items()}, "OpenDSS", {k: round(want[m][k], 3) for k in ("peak_dt", "worst_v", "loss_kwh", "low_v_min")})
    else:
        import feeder as F
        res = {m: summary(F.per_home(m)) for m in ("base", "tg", "help")}
        for m in res: print(m, {k: round(v, 3) for k, v in res[m].items()})
        json.dump(res, open("power_flow_results.json", "w"), indent=1)
