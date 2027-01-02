"""
Writes learned_nights.json: what the puck sets through the night once it knows a family. SIMULATED.

The puck's real code (firmware/ThandaPuck/tg_logic.h, tg_learn.h, tg_brain.h) ran for 60 days in simulated homes, and then for
one ordinary hot night (ml/final_check/homes.cpp, the file EVE names). Each line there is one home: the temperature the family sets,
then the puck's setting from 7, 10 and 11 PM and from 1, 2 and 4 AM. How much extra warmth a family accepts is our assumption
("middle" people). For every usual temperature we keep 20 homes, evenly picked from the ones that save least to the ones that save most.
"""
import json
import numpy as np

rows = np.array([list(map(int, l.split())) for l in open("../ml/final_check/z_middle.txt")])
out = {}
for own in range(16, 31):
    pool = sorted(rows[rows[:, 0] == own][:, 1:].tolist(), key=lambda r: (sum(r), r))
    out[own] = [pool[int((i + 0.5) * len(pool) / 20)] for i in range(20)]
text = "{\n" + ",\n".join(f' "{k}": {json.dumps(v, separators=(",", ":"))}' for k, v in out.items()) + "\n}\n"
for path in ("learned_nights.json", "../web/lib/sim/nights.json", "../family-app/src/lib/sim/nights.json"):
    open(path, "w", newline="\n").write(text)
for own, v in out.items():
    print(own, np.mean(v, 0).round(2), "all homes", rows[rows[:, 0] == own][:, 1:].mean(0).round(2))
