"""
OpenDSS check of the 1,000 home feeder.
AC load of every home comes from feeder.py (same physics). We add normal house load
(lights, TV, fridge) and solve a real 11 kV feeder with 4 distribution transformers
in OpenDSS for every minute from 5 PM to 7 AM.
"""
import numpy as np, json, opendssdirect as dss
import feeder as F

def per_home(mode, stagger=True):
    # same as F.run but keeps every home's power (W), 5 PM to 7 AM
    import roomsim as R
    N, to, h = F.N, F.to, F.h
    ta = np.full(N, 30.0); tm = np.full(N, 31.0); keep = []
    for day in range(3):
        P = np.zeros((R.STEPS, N), dtype=np.float32)
        for k in range(R.STEPS):
            hk = h[k]; on = (hk >= F.start) | (hk < F.stop)
            if mode == "base":
                sp = np.where(on, F.base_sp, np.nan); fan = np.zeros(N, bool)
            else:
                pre = (hk >= 17.5) & (hk < F.start) & (F.start - hk < 1.0); on2 = on | pre
                sp = np.where(on2, 27.0, np.nan); sp = np.where(pre, 25.0, sp)
                pe = 23.0 + (F.slot if stagger else 0.0)
                sp = np.where(on & (hk >= 19) & (hk < pe), 28.0, sp); fan = on; on = on2
            g = R.solar_gain(hk) + np.where(on, 150.0, 60.0) + (120.0 if (hk >= 18 or hk < 0.5) else 60.0)
            spn = np.nan_to_num(sp, nan=99)
            need = R.UA_AIR_OUT * F.scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + 0.7 * g + 2500.0 * (ta - spn)
            qmax = R.Q_MAX * (1 - 0.01 * max(0, to[k] - 35))
            q = np.where(on & (ta > spn - 0.5), np.clip(need, R.Q_MIN, qmax), 0.0)
            cop = np.clip(R.COP_REF * (1 - 0.025 * (to[k] - 35)) * (1 + 0.03 * (ta - 27)), 1.8, 6.5)
            P[k] = np.where(q > 0, (q + 90.0) / cop, 0.0) + np.where(fan, R.FAN_W, 0.0)
            dta = (R.UA_AIR_OUT * F.scale * (to[k] - ta) + R.H_AIR_MASS * (tm - ta) + g * 0.7 - q) / R.C_AIR
            dtm = (R.UA_MASS_OUT * F.scale * (to[k] - tm) + R.H_AIR_MASS * (ta - tm) + g * 0.3) / R.C_MASS
            ta = ta + dta * R.DT; tm = tm + dtm * R.DT
        keep.append(P)
    return np.r_[keep[1][1020:], keep[2][:420]]          # 840 x 1000, W

def house_load(n):
    # non AC load per home in kW, 5 PM to 7 AM (assumed typical urban flat)
    t = 17 + np.arange(n) / 60.0
    return 0.20 + 0.25 * np.exp(-((t - 21.0) / 1.8) ** 2) + 0.05 * (t < 18.5)

CIRCUIT = """
clear
new circuit.feeder basekv=11 pu=1.0 phases=3 bus1=src MVAsc3=200 MVAsc1=150
new linecode.dog nphases=3 r1=0.274 x1=0.35 r0=0.6 x0=1.2 units=km
new linecode.lv95 nphases=3 r1=0.32 x1=0.08 r0=1.0 x0=0.3 units=km
"""
def build():
    for line in CIRCUIT.strip().splitlines(): dss.Text.Command(line)
    prev = "src"
    for t in range(4):
        dss.Text.Command(f"new line.ht{t} bus1={prev} bus2=ht{t} linecode=dog length=0.75 units=km"); prev = f"ht{t}"
        dss.Text.Command(f"new transformer.dt{t} phases=3 windings=2 buses=[ht{t} lv{t}_0] conns=[delta wye] kvs=[11 0.433] kvas=[400 400] %r=0.7 xhl=4.5")
        for f in range(2):
            p = f"lv{t}_0"
            for s in range(5):
                b = f"lv{t}_{f}_{s}"
                dss.Text.Command(f"new line.l{t}_{f}_{s} bus1={p} bus2={b} linecode=lv95 length=0.08 units=km")
                dss.Text.Command(f"new load.d{t}_{f}_{s} bus1={b} phases=3 kv=0.433 kw=1 pf=0.95 model=1")
                p = b
    dss.Text.Command("set voltagebases=[11 0.433]"); dss.Text.Command("calcvoltagebases")

def solve(P):
    n = P.shape[0]; hl = house_load(n)
    groups = np.arange(1000).reshape(4, 2, 5, 25)
    load_kw = np.stack([[[P[:, groups[t, f, s]].sum(1) / 1000 + 25 * hl for s in range(5)] for f in range(2)] for t in range(4)])
    dt_pct = np.zeros((n, 4)); vmin = np.zeros(n); loss = np.zeros(n)
    for k in range(n):
        for t in range(4):
            for f in range(2):
                for s in range(5):
                    dss.Loads.Name(f"d{t}_{f}_{s}"); dss.Loads.kW(float(load_kw[t, f, s, k])); dss.Loads.kvar(float(load_kw[t, f, s, k] * 0.329))
        dss.Solution.Solve()
        for t in range(4):
            dss.Circuit.SetActiveElement(f"Transformer.dt{t}")
            pw = dss.CktElement.Powers(); kva = abs(complex(sum(pw[0:6:2]), sum(pw[1:6:2])))
            dt_pct[k, t] = kva / 400 * 100
        v = [x for x in dss.Circuit.AllBusMagPu() if x > 0.5]; vmin[k] = min(v)
        loss[k] = dss.Circuit.Losses()[0] / 1000
    return dt_pct, vmin, loss

if __name__ == "__main__":
    build()
    res = {}
    for name, (mode, st) in {"base": ("base", True), "tg": ("tg", True), "tg_nostagger": ("tg", False)}.items():
        P = per_home(mode, st); d, v, l = solve(P)
        res[name] = dict(dt_max=d.max(1).tolist(), vmin=v.tolist(), loss_kw=l.tolist(),
                         peak_dt=float(d.max()), worst_v=float(v.min()), loss_kwh=float(l.sum() / 60),
                         overload_min=int((d.max(1) > 100).sum()), low_v_min=int((v < 0.94).sum()))
        print(name, {k: (round(x, 3) if isinstance(x, float) else x) for k, x in res[name].items() if not isinstance(x, list)})
    json.dump(res, open("dss_results.json", "w"))
