"""
ThandaGrid room cooling simulation.

One typical Indian bedroom (12 ft x 12 ft, 10 ft high, middle floor flat, one outside brick wall
with a window). Simple 2 node thermal model: room air and room mass (walls, floor, furniture).
1.5 ton inverter split AC. Cooling season April to September, one typical day per month.

The AC is on from 6 PM to 7 AM. Two kinds of families are shown (firmware/ThandaPuck/tg_logic.h has the rules):
  "24"  sets 24 C, the most common setting in India, and leaves it there all night.
        ThandaGrid: what the puck learned for a family that sets 24 C (learned_nights.json, mean of 20 simulated homes).
  "18"  sets 18 C so the room cools fast, leaves it there all night, and is really comfortable at 24 C.
        ThandaGrid: 18 C until the room is at 24 C, then the same as above.
The ceiling fan is not counted: the family uses it as before, in both cases.

Two honest measures next to the energy, while the AC is on, against the temperature the family likes:
  warm hours  the room is more than 0.7 C warmer (the price of the saving, mostly 7 to 11 PM)
  cold hours  the room is more than 1.5 C colder (waking up cold)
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
TARIFF = 8.4                    # Rs per kWh, the middle of the home tariffs we looked at (own-savings in the app uses it too)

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

FAST_MAX = 20                   # a setting of 16 to 20 C in a warm room means "cool me fast"
START_SET = 24                  # and the family is taken to be comfortable at this until the puck learns more

NIGHTS = json.load(open("learned_nights.json"))    # what the puck sets once it knows the family, see make_nights.py

def own_temp(base_set):
    return START_SET if base_set <= FAST_MAX else base_set

def plan(h, own, night):
    """ThandaGrid's setting at hour h: their own temperature until 7 PM, then the night the puck learned."""
    t = h + 24 if h < 12 else h
    return night[sum(t >= at for at in (22, 23, 25, 26, 28))] if t >= 19 else own

def run_day(tmax, tmin, humid, mode, base_set, t_air0, t_mass0, night=None):
    to = outdoor(tmax, tmin)
    own = own_temp(base_set); fast = mode == "tg" and base_set <= FAST_MAX
    ta, tm = t_air0, t_mass0
    P = np.zeros(STEPS); TA = np.zeros(STEPS); warm = cold = 0
    latent = 260.0 if humid else 90.0        # moisture load the AC removes, W, not affected by setpoint
    cooling = False
    for k in range(STEPS):
        h = k / 60.0
        ac_on = h >= 18 or h < 7
        if k == 18 * 60: cooling = fast      # they switch it on
        if ta <= own + 0.3: cooling = False  # the room sensor says it is cool: back to their temperature
        g = solar_gain(h) + internal_gain(h, ac_on)
        q = 0.0
        if ac_on:
            sp = base_set if mode == "base" or cooling else plan(h, own, night)
            # inverter AC: cover the heat coming in, plus a push to reach the set temperature
            need = UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + 0.7 * g + 2500.0 * (ta - sp)
            q = float(np.clip(need, Q_MIN, Q_MAX * (1 - 0.01 * max(0, to[k] - 35)))) if ta > sp - 0.5 else 0.0
            P[k] = (q + (latent if q > 0 else 0)) / cop(to[k], ta)
            warm += ta > own + 0.7; cold += ta < own - 1.5
        dta = (UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + g * 0.7 - q) / C_AIR
        dtm = (UA_MASS_OUT * (to[k] - tm) + H_AIR_MASS * (ta - tm) + g * 0.3) / C_MASS
        ta += dta * DT; tm += dtm * DT
        TA[k] = ta
    return P, TA, warm / 60, cold / 60, ta, tm

def run_city(name, mode, base_set=24):
    """A season. ThandaGrid: the mean of the 20 learned homes with this family's temperature."""
    if mode == "base": return run_home(name, mode, base_set)
    all_ = [run_home(name, mode, base_set, n) for n in NIGHTS[str(own_temp(base_set))]]
    out = {k: float(np.mean([r[k] for r in all_])) for k in all_[0] if k != "days"}
    out["days"] = {m: tuple(np.mean([r["days"][m][i] for r in all_], 0).tolist() for i in (0, 1)) for m in range(6)}
    return out

def run_home(name, mode, base_set, night=None):
    c = CITIES[name]; kwh = warm_h = cold_h = 0.0; peak_kw = []; days_out = {}
    for m in range(6):
        ta, tm = 30.0, 31.0
        for d in range(3):           # settle the room for a few days
            if d: P0, TA0 = P, TA
            P, TA, warm, cold, ta, tm = run_day(c["max"][m], c["min"][m], c["humid"], mode, base_set, ta, tm, night)
        kwh += P.sum() / 60 / 1000 * DAYS[m]
        warm_h += warm * DAYS[m]; cold_h += cold * DAYS[m]
        peak_kw.append(P[19*60:23*60].mean() / 1000)
        days_out[m] = (np.r_[P0[1020:], P[:420]].tolist(), np.r_[TA0[1020:], TA[:420]].tolist())
    return dict(kwh=kwh, warm_hours=warm_h, cold_hours=cold_h,
                peak_kw_may=peak_kw[1], peak_kw_avg=float(np.mean(peak_kw)), days=days_out)

if __name__ == "__main__":
    out = {}
    for city in CITIES:
        out[city] = {}
        for fam in (24, 18):
            b, t = run_city(city, "base", fam), run_city(city, "tg", fam)
            out[city][str(fam)] = {"base": {k: v for k, v in b.items() if k != "days"}, "tg": {k: v for k, v in t.items() if k != "days"},
                                   "may_day": {"base": b["days"][1], "tg": t["days"][1]}}
            s = 100 * (1 - t["kwh"] / b["kwh"]); pk = 100 * (1 - t["peak_kw_may"] / b["peak_kw_may"]); n = sum(DAYS)
            print(f"{city:10s} sets {fam}: season kWh {b['kwh']:5.0f} -> {t['kwh']:5.0f} ({s:4.1f}% less, Rs {(b['kwh']-t['kwh'])*TARIFF:,.0f}) | "
                  f"May 7-11 PM kW {b['peak_kw_may']:.2f} -> {t['peak_kw_may']:.2f} ({pk:4.1f}% less) | per night warm h "
                  f"{b['warm_hours']/n:.1f} -> {t['warm_hours']/n:.1f}, cold h {b['cold_hours']/n:.1f} -> {t['cold_hours']/n:.1f}")
    json.dump(out, open("room_results.json", "w"))
