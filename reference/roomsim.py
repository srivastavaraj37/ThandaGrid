"""
ThandaGrid room cooling simulation.

One typical Indian bedroom (12 ft x 12 ft, 10 ft high, middle floor flat, one outside brick wall
with a window). Simple 2 node thermal model: room air and room mass (walls, floor, furniture).
1.5 ton inverter split AC. Cooling season April to September, one typical day per month.

Baseline family: AC on 6 PM to 7 AM at 22 C, no ceiling fan.
ThandaGrid family: same hours. Pre cool to 25 C from 5:30 PM, then 27 C with ceiling fan,
28 C during the evening peak (7 to 11 PM), fan on whenever AC is on.

Comfort check: room above 26 C without fan, or above 28 C with fan, while AC hours are on,
counts as uncomfortable (upper limit with fan taken from an Indian field study in Vizag and
Hyderabad that found 28 C plus fan comfortable under IMAC R).
"""
import numpy as np, json

DT = 60.0                       # seconds per step
STEPS = 1440
# ---- room ----
VOL = 3.66 * 3.66 * 3.05
C_AIR = VOL * 1200 + 120e3      # J/K, air plus furniture
C_MASS = 4.0e6                  # J/K, inner layer of walls, floor, ceiling
UA_AIR_OUT = 28.0               # W/K, window, door gaps and air leakage (Indian flats are leaky)
UA_MASS_OUT = 55.0              # W/K, two outside brick walls plus heat from hot neighbour rooms and slab
H_AIR_MASS = 180.0              # W/K, surfaces to room air
# ---- AC (1.5 ton inverter split) ----
Q_MAX = 5300.0                  # W cooling at 35 C outside
Q_MIN = 0.3 * Q_MAX             # inverter lowest stable output
COP_REF = 3.6                   # at 35 C outside, 27 C room
FAN_W = 60.0                    # ordinary ceiling fan at low speed
TARIFF = 7.0                    # Rs per kWh, typical slab for an AC home

# approximate monthly mean daily max and min (C) and humid flag, April to September
CITIES = {
    "Delhi":     {"max": [36, 40, 39, 35, 34, 34], "min": [21, 26, 28, 27, 27, 25], "humid": False},
    "Ahmedabad": {"max": [39, 41, 38, 33, 32, 34], "min": [23, 26, 27, 26, 25, 24], "humid": False},
    "Chennai":   {"max": [35, 37, 37, 35, 34, 34], "min": [26, 28, 28, 27, 26, 26], "humid": True},
    "Kolkata":   {"max": [35, 36, 34, 32, 32, 32], "min": [25, 27, 27, 26, 26, 26], "humid": True},
}
DAYS = [30, 31, 30, 31, 31, 30]

def outdoor(tmax, tmin):
    h = np.arange(STEPS) / 60.0
    # coolest near 5 AM, hottest near 3 PM
    shape = 0.5 - 0.5 * np.cos(2 * np.pi * (h - 5) / 20.0)
    shape = np.where((h >= 5) & (h <= 15), shape, 0.5 + 0.5 * np.cos(np.pi * ((h - 15) % 24) / 14.0))
    return tmin + (tmax - tmin) * shape

def solar_gain(h):
    # west window, sun on it in the afternoon
    h = np.asarray(h)
    return np.where((h >= 12) & (h <= 19), np.sin(np.pi * (h - 12) / 7.0), 0.0) * 450.0

def internal_gain(h, ac_on):
    people = np.where(ac_on, 150.0, 60.0)        # two people at night, fewer in the day
    devices = np.where((h >= 18) | (h < 0.5), 120.0, 60.0)
    return people + devices

def cop(t_out, t_room):
    return float(np.clip(COP_REF * (1 - 0.025 * (t_out - 35)) * (1 + 0.03 * (t_room - 27)), 1.8, 6.5))

def schedule(mode):
    """returns setpoint array (nan = AC off) and fan on array"""
    h = np.arange(STEPS) / 60.0
    on = (h >= 18) | (h < 7)
    sp = np.full(STEPS, np.nan)
    fan = np.zeros(STEPS, dtype=bool)
    if mode == "base":
        sp[on] = 22.0
    else:
        pre = (h >= 17.5) & (h < 18)
        sp[pre] = 25.0
        sp[on] = 27.0
        peak = (h >= 19) & (h < 23)
        sp[peak] = 28.0
        fan[on] = True
    return sp, fan

def run_day(tmax, tmin, humid, mode, t_air0, t_mass0, peak_offset=0.0):
    to = outdoor(tmax, tmin); h = np.arange(STEPS) / 60.0
    sp, fan = schedule(mode)
    if peak_offset:
        sp[(h >= 20) & (h < 22)] += peak_offset
    ta, tm = t_air0, t_mass0
    P = np.zeros(STEPS); TA = np.zeros(STEPS); unc = 0
    latent = 260.0 if humid else 90.0        # moisture load the AC removes, W, not affected by setpoint
    for k in range(STEPS):
        ac_on = not np.isnan(sp[k])
        g = solar_gain(h[k]) + internal_gain(h[k], ac_on)
        q = 0.0
        if ac_on:
            # inverter AC: cover the heat coming in, plus a push to reach the set temperature
            need = UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + 0.7 * g + 2500.0 * (ta - sp[k])
            q = float(np.clip(need, Q_MIN, Q_MAX * (1 - 0.01 * max(0, to[k] - 35)))) if ta > sp[k] - 0.5 else 0.0
            elec = (q + (latent if q > 0 else 0)) / cop(to[k], ta)
            P[k] = elec + (FAN_W if fan[k] else 0)
            limit = 28.0 if fan[k] else 26.0
            occupied = h[k] >= 18 or h[k] < 7          # family in the room
            if occupied and ta > limit + 0.2: unc += 1
        dta = (UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + g * 0.7 - q) / C_AIR
        dtm = (UA_MASS_OUT * (to[k] - tm) + H_AIR_MASS * (ta - tm) + g * 0.3) / C_MASS
        ta += dta * DT; tm += dtm * DT
        TA[k] = ta
    return P, TA, unc, ta, tm

def run_city(name, mode, peak_offset=0.0):
    c = CITIES[name]; kwh = 0.0; unc_h = 0.0; peak_kw = []; on_hours = 0
    days_out = {}
    for m in range(6):
        ta, tm = 30.0, 31.0
        for _ in range(3):           # settle the room for a few days
            P0, TA0 = (P, TA) if _ > 0 else (None, None)
            P, TA, unc, ta, tm = run_day(c["max"][m], c["min"][m], c["humid"], mode, ta, tm, peak_offset)
        kwh += P.sum() / 60 / 1000 * DAYS[m]
        unc_h += unc / 60 * DAYS[m]
        on_hours += 13 * DAYS[m]
        peak_kw.append(P[19*60:23*60].mean() / 1000)
        days_out[m] = (np.r_[P0[1020:], P[:420]].tolist(), np.r_[TA0[1020:], TA[:420]].tolist())
    return dict(kwh=kwh, unc_hours=unc_h, comfort_pct=100 * (1 - unc_h / on_hours),
                peak_kw_may=peak_kw[1], peak_kw_avg=float(np.mean(peak_kw)), days=days_out)

if __name__ == "__main__":
    out = {}
    for city in CITIES:
        b, t = run_city(city, "base"), run_city(city, "tg")
        out[city] = {"base": {k: v for k, v in b.items() if k != "days"}, "tg": {k: v for k, v in t.items() if k != "days"},
                     "may_day": {"base": b["days"][1], "tg": t["days"][1]}}
        s = 100 * (1 - t["kwh"] / b["kwh"]); pk = 100 * (1 - t["peak_kw_may"] / b["peak_kw_may"])
        print(f"{city:10s} season kWh {b['kwh']:6.0f} -> {t['kwh']:6.0f} ({s:4.1f}% less) | "
              f"May 7-11 PM kW {b['peak_kw_may']:.2f} -> {t['peak_kw_may']:.2f} ({pk:4.1f}% less) | "
              f"comfort {b['comfort_pct']:.1f}% -> {t['comfort_pct']:.1f}% | bill saved Rs {(b['kwh']-t['kwh'])*TARIFF:,.0f}")
    json.dump(out, open("/home/claude/tg/room_results.json", "w"))
