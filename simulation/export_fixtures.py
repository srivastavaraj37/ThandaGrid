"""
Export Python results as test fixtures for the TypeScript port (web/lib/sim).
Run after roomsim.py and feeder.py:  python export_fixtures.py
"""
import json, os
import feeder as F   # importing draws the same random homes as feeder.py (seed 21)

OUT = os.path.join(os.path.dirname(__file__), "..", "web", "lib", "__fixtures__")
os.makedirs(OUT, exist_ok=True)

room = json.load(open("room_results.json"))
json.dump({c: {fam: {m: room[c][fam][m] for m in ("base", "tg")} for fam in room[c]} for c in room},
          open(os.path.join(OUT, "python_room.json"), "w"), indent=1)

res = json.load(open("feeder_results.json"))
r4 = lambda a: [round(float(x), 4) for x in a]
json.dump({
    "homes": {"scale": r4(F.scale), "baseSp": [int(x) for x in F.base_sp], "start": r4(F.start),
              "stop": r4(F.stop), "slot": r4(F.slot), "night": F.night.astype(int).tolist()},
    "published": {k: res[k] for k in ("base_peak", "tg_peak", "help_peak", "tg_cut", "help_cut", "rebound_nostagger", "rebound_stagger")},
    "base": r4(res["base"]), "tg": r4(res["tg"]), "tg_nostagger": r4(res["tg_nostagger"]), "help": r4(res["help"]),
}, open(os.path.join(OUT, "python_feeder.json"), "w"))
print("fixtures written to", os.path.abspath(OUT))
