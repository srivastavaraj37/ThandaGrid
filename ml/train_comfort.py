"""Pre-trains the start of ThandaGrid's comfort model on real comfort votes from India.

Data: ASHRAE Global Thermal Comfort Database II, version 2.1 (Parkinson, Tartarini, Foldvary Licina, Cheung,
Zhang, de Dear, Li, Arens, Chun, Schiavon, Luo, Brager; Dryad, doi:10.6078/D1F671, CC BY 4.0). It is not kept in
this repository. Get db_measurements_v2.1.0.csv.gz and db_metadata.csv from
github.com/CenterForTheBuiltEnvironment/ashrae-db-II (folder v2.1.0), then:

    python ml/train_comfort.py <measurements.csv.gz> <metadata.csv>

What it learns: from the votes "I want it cooler / warmer / no change", the temperature at which as many people
want it cooler as want it warmer, and how humidity moves it. That is only the START of the puck's model:
every family's own choices then move it (firmware/ThandaPuck/tg_learn.h).

Result (27 Dec 2026): on cities it had not seen, the trained start did not do better than a plain 24 C, so the puck
starts at a plain 24 C. The same votes show why 27 and 28 C were wrong as a start for everyone. Writes
ml/comfort_model.json.
"""
import json, os, site, sys
sys.path.append(site.getusersitepackages())
import warnings; warnings.filterwarnings("ignore")
import numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression

HERE = os.path.dirname(os.path.abspath(__file__))
KIND = {"multifamily housing": "home"}

def load(meas, meta):
    m = pd.read_csv(meas, low_memory=False); t = pd.read_csv(meta)
    x = m.merge(t[t.country == "india"], on="building_id", suffixes=("", "_b"))
    all_n = len(x)
    x = x[x.ta.between(18, 36) & x.rh.between(5, 100) & x.thermal_preference.notna()]
    # the hot months only, and rooms where an AC is or can be used, plus all homes
    x = x[x.season.isin(["summer", "hot/wet"])]
    home = x.building_type == "multifamily housing"
    x = x[home | x.cooling_type.isin(["air conditioned", "mixed mode"])].copy()
    x["kind"] = np.where(home[x.index], "home", "workplace")
    # homes and workplaces count the same in total, although there are more workplace votes
    x["wt"] = x.groupby("kind").ta.transform(lambda s: len(x) / 2 / len(s))
    return x, all_n

F = lambda ta, rh: np.c_[(np.asarray(ta) - 25) / 3, (np.asarray(rh) - 60) / 20]

def fit(z):
    """start(rh) = a + b * (rh - 60) / 20, from the point where 'cooler' and 'warmer' votes balance"""
    f = F(z.ta, z.rh)
    c = LogisticRegression(C=100).fit(f, z.thermal_preference == "cooler", sample_weight=z.wt)
    w = LogisticRegression(C=100).fit(f, z.thermal_preference == "warmer", sample_weight=z.wt)
    d = c.coef_[0] - w.coef_[0]; k = c.intercept_[0] - w.intercept_[0]
    return 25 - 3 * k / d[0], -3 * d[1] / d[0]

def happy(z, target):
    """votes given within 0.75 C of a target temperature: share that wanted no change"""
    near = z[(z.ta - target).abs() <= 0.75]
    return len(near), (near.thermal_preference == "no change").mean(), (near.thermal_preference == "cooler").mean()

if __name__ == "__main__":
    x, all_n = load(sys.argv[1], sys.argv[2])
    a, b = fit(x)
    rng = np.random.default_rng(7); groups = [g for _, g in x.groupby("building_id")]
    boot = np.array([fit(pd.concat([groups[i] for i in rng.integers(0, len(groups), len(groups))])) for _ in range(200)])
    lo, hi = np.percentile(boot, [2.5, 97.5], axis=0)
    print(f"India: {all_n} records, {len(x)} used ({(x.kind=='home').sum()} from homes, {x.building_id.nunique()} buildings)")
    print(f"start at 60% humidity {a:.2f} C (95% {lo[0]:.2f} to {hi[0]:.2f}); per +20% humidity {b:+.2f} C ({lo[1]:+.2f} to {hi[1]:+.2f})")

    # unseen cities: train without the city, then ask how happy people there were near each start
    res = {k: [0, 0.0, 0.0] for k in ("model", "plain 24", "27", "28")}; cities = []
    for city, te in x.groupby("city"):
        if len(te) < 150: continue
        ca, cb = fit(x[x.city != city]); cities.append(city)
        for name, tgt in (("model", ca + cb * (te.rh - 60) / 20), ("plain 24", 24), ("27", 27), ("28", 28)):
            n, ok, cooler = happy(te, tgt)
            if n: res[name][0] += n; res[name][1] += n * ok; res[name][2] += n * cooler
    test = {k: dict(votes=int(v[0]), no_change=round(float(v[1] / v[0]), 3), cooler=round(float(v[2] / v[0]), 3)) for k, v in res.items()}
    print("tested on unseen cities:", ", ".join(cities)); [print("  %-9s" % k, v) for k, v in test.items()]
    curve = {t: dict(zip(("votes", "no_change", "cooler"), [round(float(v), 3) for v in happy(x, t)])) for t in range(21, 31)}
    [print("  %d C" % t, v) for t, v in curve.items()]
    json.dump(dict(data="ASHRAE Global Thermal Comfort Database II v2.1, doi:10.6078/D1F671, CC BY 4.0", india_records=all_n,
                   used=len(x), homes=int((x.kind == "home").sum()), buildings=int(x.building_id.nunique()), cities_tested=cities,
                   start60=round(a, 2), start60_ci=[round(lo[0], 2), round(hi[0], 2)], per20rh=round(b, 2),
                   per20rh_ci=[round(lo[1], 2), round(hi[1], 2)], unseen_cities=test, votes_near=curve), open(os.path.join(HERE, "comfort_model.json"), "w"), indent=1)
