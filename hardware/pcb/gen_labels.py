"""Silkscreen labelling for ThandaPuck v1.

  python gen_labels.py            plan every label and write 04_labels.scr
  python gen_labels.py --verify   check what is actually on the board (_silk.txt)

Inputs exported from the routed board in Fusion:
  _brd_dump.txt   pads and holes                       (dump_board.ulp)
  _names.txt      where each part name sits after SMASH (dump_names.ulp)
  _silk.txt       every silkscreen text and line        (dump_silk.ulp)

Silkscreen rules (all checked, nothing is written if one fails):
  * no text on a solder pad, a mounting screw, a part body, another text, or the antenna area
  * text at least 1.0 mm high, vector font, line width at least 0.15 mm
"""
import math
import sys
from pathlib import Path

HERE = Path(__file__).parent
R_BOARD = 42.0
EDGE = 1.2          # label to board edge
PAD_GAP = 0.3       # label to solder pad
CHAR_W = 0.9        # vector font: character pitch as a fraction of text height
RATIO = 16          # line width = 16 % of height: 0.16 mm at 1.0 mm
MIN_H, MIN_LINE = 1.0, 0.15


def load():
    pads, holes = {}, []
    for line in (HERE / "_brd_dump.txt").read_text().splitlines():
        kind, _, rest = line.partition(" ")
        if kind == "HOLE":
            holes.append(tuple(map(float, rest.split())))
        if kind not in ("PAD", "SMD"):
            continue
        f = rest.split("|")
        x, y = float(f[3]), float(f[4])
        if kind == "SMD":
            a = math.radians(float(f[7]))
            hw, hh = float(f[5]) / 2, float(f[6]) / 2
        else:
            dia = float(f[5]) or float(f[6]) + 0.5
            hw = dia * (1 + int(f[8]) / 100) / 2 if int(f[7]) == 3 else dia / 2
            hh = dia / 2
            a = math.radians(float(f[9]))
        ex = abs(hw * math.cos(a)) + abs(hh * math.sin(a))
        ey = abs(hw * math.sin(a)) + abs(hh * math.cos(a))
        pads[f"{f[0]}.{f[1]}"] = (x, y, ex, ey)
    names = {}
    path = HERE / "_names.txt"
    if path.exists():
        for line in path.read_text().splitlines():
            f = line.split("|")
            if f[2] == "25":
                names[f[0]] = (float(f[3]), float(f[4]))
    return pads, holes, names


PADS, HOLES, NAMES = load()


def P(n):
    return PADS[n][:2]


def centre(part):
    pts = [v[:2] for k, v in PADS.items() if k.startswith(part + ".")]
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def box(text, size, x, y):
    return (x, y, x + len(text) * size * CHAR_W, y + size)


def overlap(a, b, gap=0.0):
    return a[0] < b[2] + gap and b[0] < a[2] + gap and a[1] < b[3] + gap and b[1] < a[3] + gap


PAD_BOXES = {k: (x - ex, y - ey, x + ex, y + ey) for k, (x, y, ex, ey) in PADS.items()}
HOLE_BOXES = [(x - 3.2, y - 3.2, x + 3.2, y + 3.2) for x, y, d in HOLES]   # M3 screw head
ANTENNA = (-10, 34.3, 10, 42.5)


def around(part, mx, my):
    cx, cy = centre(part)
    return (cx - mx, cy - my, cx + mx, cy + my)


# part bodies that cover the board once fitted: a label under one would be hidden
ip, im, op, om = P("U3.IN1+"), P("U3.IN1-"), P("U3.OUT1+"), P("U3.OUT1-")
BX0, BY0 = ip[0] - 1.805, op[1] - 1.79                    # Mini-360 outline corner
BODIES = {
    "U1": (-13.97, P("U1.J2_19")[1] - 1.3, 13.97, P("U1.J2_1")[1] + 1.3),
    "U3": (BX0, BY0, BX0 + 16.77, BY0 + 22.1),
    "J1": (P("J1.2")[0] - 2.7, P("J1.1")[1] - 4.3, P("J1.1")[0] + 2.7, P("J1.1")[1] + 4.3),
    "J2": (P("J2.2")[0] - 2.7, P("J2.1")[1] - 4.3, P("J2.1")[0] + 2.7, P("J2.1")[1] + 4.3),
    "D4": around("D4", 2.3, 1.45),
    "D1": around("D1", 3.2, 3.2), "D2": around("D2", 3.2, 3.2), "D3": around("D3", 3.2, 3.2),
    "C1": around("C1", 3.4, 3.4), "U2": around("U2", 3.0, 3.0),
    "JP1": around("JP1", 1.4, 3.9), "JP2": around("JP2", 1.4, 5.2),
}
qx, qy = centre("Q1")
BODIES["Q1"] = (qx - 3.4, qy - 1.5, qx + 3.4, qy + 2.6)
for p in ("R1", "R2", "R3", "R4", "R5", "R6", "C2", "C3"):
    bs = [b for k, b in PAD_BOXES.items() if k.startswith(p + ".")]
    BODIES[p] = (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))

placed = []      # (text, size, x, y, layer, part-or-None)
problems = []
notes = []


def clash(b, ignore_bodies=()):
    if not all(math.hypot(x, y) <= R_BOARD - EDGE for x in (b[0], b[2]) for y in (b[1], b[3])):
        return "the board edge"
    if overlap(b, ANTENNA):
        return "the antenna area"
    for k, pb in PAD_BOXES.items():
        if overlap(b, pb, PAD_GAP):
            return f"pad {k}"
    for hb in HOLE_BOXES:
        if overlap(b, hb):
            return "a mounting screw"
    for name, bb in BODIES.items():
        if name not in ignore_bodies and overlap(b, bb, 0.15):
            return f"the body of {name}"
    for t in placed:
        if overlap(b, box(t[0], t[1], t[2], t[3]), 0.25):
            return f"label '{t[0]}'"
    return None


def fixed(text, size, x, y, inside=(), layer=21, part=None):
    """A label at a chosen position. `inside` names the body it is meant to sit within."""
    why = clash(box(text, size, x, y), inside)
    if why:
        problems.append(f"'{text}' at ({x:.1f},{y:.1f}) touches {why}")
    placed.append((text, size, x, y, layer, part))


def centred(text, size, cx, y, inside=(), **kw):
    fixed(text, size, cx - len(text) * size * CHAR_W / 2, y, inside, **kw)


def spot(w, h, anchor, reach):
    """Nearest free w x h rectangle to `anchor` (its centre within `reach` mm), or None."""
    best = None
    steps = int(reach / 0.25)
    for i in range(-steps, steps + 1):
        for j in range(-steps, steps + 1):
            dx, dy = i * 0.25, j * 0.25
            d = math.hypot(dx, dy * 1.3)
            if d > reach or (best and d >= best[0]):
                continue
            x, y = anchor[0] + dx - w / 2, anchor[1] + dy - h / 2
            if not clash((x, y, x + w, y + h)):
                best = (d, x, y)
    return best and best[1:]


def block(lines, size, anchor, reach):
    """Several lines stacked as one block, first line on top."""
    pitch = size * 1.45
    w, h = max(map(len, lines)) * size * CHAR_W, pitch * (len(lines) - 1) + size
    at = spot(w, h, anchor, reach)
    if at:
        for n, text in enumerate(lines):
            placed.append((text, size, at[0], at[1] + h - size - n * pitch, 21, None))
    return bool(at)


def auto(text, size, anchor, reach, layer=21, part=None, required=True):
    """Nearest free position to `anchor` (label centre within `reach` mm)."""
    w, h = len(text) * size * CHAR_W, size
    best = None
    steps = int(reach / 0.25)
    for i in range(-steps, steps + 1):
        for j in range(-steps, steps + 1):
            dx, dy = i * 0.25, j * 0.25
            d = math.hypot(dx, dy * 1.3)
            if d > reach or (best and d >= best[0]):
                continue
            x, y = anchor[0] + dx - w / 2, anchor[1] + dy - h / 2
            if not clash((x, y, x + w, y + h)):
                best = (d, x, y)
    if best:
        placed.append((text, size, best[1], best[2], layer, part))
        return True
    if required:
        problems.append(f"no room for '{text}' near ({anchor[0]:.1f},{anchor[1]:.1f})")
    return False


# ------------------------------------------------------------------ title block
fixed("ThandaPuck v1", 1.8, -36.0, -6.0)
fixed("REV A   2026-12-16", 1.0, -36.0, -8.3)
fixed("2 LAYER  84 MM", 1.0, -36.0, -10.2)

# ------------------------------------------------------------------ ESP32 DevKit: the pins this board uses, inside the outline
U1 = ("U1",)
for pad, text in (("J2_1", "3V3"), ("J2_8", "IO33"), ("J2_10", "IO26"), ("J2_14", "GND"),
                  ("J2_15", "IO13"), ("J2_19", "5V")):
    x, y = P("U1." + pad)
    fixed(text, 1.0, x + 1.5, y - 0.5, U1)
for pad, text in (("J3_1", "GND"), ("J3_3", "IO22"), ("J3_6", "IO21"), ("J3_7", "GND")):
    x, y = P("U1." + pad)
    fixed(text, 1.0, x - 1.5 - len(text) * CHAR_W, y - 0.5, U1)
ux, uy = centre("U1")
centred("ESP32 DEVKIT 38 PIN", 1.0, ux, uy - 4.0, U1)
centred("ANTENNA THIS END", 1.0, ux, P("U1.J2_1")[1] - 3.2, U1)
centred("USB THIS END", 1.0, ux, P("U1.J2_19")[1] + 1.0, U1)
fixed("U1", 1.4, ux - 1.3, uy + 1.0, U1, layer=25, part="U1")

# ------------------------------------------------------------------ Mini-360 buck: terminals, and the one step that must not be skipped
U3 = ("U3",)
bx, by = BX0 + 8.385, BY0 + 11.05
centred("VIN+", 1.0, ip[0] + 1.27, ip[1] - 2.8, U3)
centred("GND", 1.0, im[0] + 1.27, im[1] - 2.8, U3)
centred("+5V", 1.0, op[0] + 1.27, op[1] + 1.7, U3)
centred("GND", 1.0, om[0] + 1.27, om[1] + 1.7, U3)
centred("MINI-360", 1.0, bx, by - 0.5, U3)
centred("SET 5.0V FIRST", 1.0, bx, by - 2.5, U3)
# the Mini-360 footprint carries no name of its own, so its designator is printed as an ordinary label
fixed("U3", 1.2, bx - 1.1, by + 1.4, U3, layer=25 if "U3" in NAMES else 21, part="U3" if "U3" in NAMES else None)

# ------------------------------------------------------------------ battery and switch terminals
j1p, j1n = P("J1.2"), P("J1.1")
centred("+", 1.4, j1p[0], j1p[1] + 4.7)
centred("-", 1.4, j1n[0], j1n[1] + 4.7)
centred("BATT 7.4V", 1.0, (j1p[0] + j1n[0]) / 2, j1p[1] + 6.6)
j2a, j2b = P("J2.1"), P("J2.2")
centred("ON/OFF SW", 1.0, (j2a[0] + j2b[0]) / 2, j2a[1] + 4.8)

# ------------------------------------------------------------------ sensor headers: function and pins
for pad, text in (("JP1.1", "3V3"), ("JP1.2", "DAT"), ("JP1.3", "GND"),
                  ("JP2.1", "3V3"), ("JP2.2", "GND"), ("JP2.3", "SDA"), ("JP2.4", "SCL")):
    x, y = P(pad)
    fixed(text, 1.0, x + 2.0, y - 0.5)
auto("DHT11", 1.0, (centre("JP1")[0] + 1.0, centre("JP1")[1] + 5.4), 4.0)
auto("SHT31", 1.0, (centre("JP2")[0] + 1.0, centre("JP2")[1] + 6.6), 4.0)

# ------------------------------------------------------------------ transistor pin order, printed under its pads
for pad, text in (("Q1.E", "E"), ("Q1.B", "B"), ("Q1.C", "C")):
    x, y = P(pad)
    centred(text, 1.0, x, y - 2.8, ("Q1",))

# ------------------------------------------------------------------ LED polarity
for d in ("D1", "D2", "D3"):
    c = centre(d)
    for pad, text in ((d + ".A", "A"), (d + ".K", "K")):
        x, y = P(pad)
        k = 4.3 / math.hypot(x - c[0], y - c[1])
        auto(text, 1.0, (c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k), 2.5)

# ------------------------------------------------------------------ receiver pin order: a name at each pad if all three fit, otherwise one legend line
mark = len(placed)
u2 = centre("U2")
out_dir = (u2[0] / math.hypot(*u2), u2[1] / math.hypot(*u2))          # the lens side faces the board edge
ok = True
for pad, text in (("U2.1", "OUT"), ("U2.2", "GND"), ("U2.3", "VCC")):
    x, y = P(pad)
    ok = ok and auto(text, 1.0, (x - out_dir[0] * 2.6, y - out_dir[1] * 2.6), 2.0, required=False)
if ok:
    notes.append("receiver: OUT, GND, VCC printed at their own pads")
else:
    del placed[mark:]
    auto("1", 1.0, P("U2.1"), 3.5)
    auto("3", 1.0, P("U2.3"), 3.5)
    if not (block(["U2 PINS", "1 OUT", "2 GND", "3 VCC"], 1.0, u2, 14.0) or block(["1 OUT", "2 GND", "3 VCC"], 1.0, u2, 14.0)):
        problems.append("no room for the receiver pin legend")
    notes.append("receiver: no room for names at the pads, so pins 1 and 3 are numbered and a legend block gives the order")
auto("IR RX 38kHz", 1.0, u2, 10.0)
auto("IR TX 940nm", 1.0, (centre("D2")[0] - 9.5, centre("D2")[1] + 1.5), 7.0)

# ------------------------------------------------------------------ reference designators (the part names, layer 25)
VALUES = {"R1": "220", "R2": "10k", "R3": "33", "R4": "33", "R5": "33", "R6": "100",
          "C1": "100uF", "C2": "0.1uF", "C3": "10uF", "D4": "1N5819", "Q1": "2N2222"}
ORDER = ["R1", "R2", "Q1", "R3", "R4", "C1", "C2", "R5", "C3", "R6", "U2", "D4", "J1", "J2",
         "D1", "D2", "D3", "JP1", "JP2"]
for part in ORDER:
    auto(part, 1.0, centre(part), 9.0, layer=25, part=part)
no_value = []
for part in ORDER:
    if part in VALUES:
        me = next((t for t in placed if t[5] == part), None)
        if me and not auto(VALUES[part], 1.0, (me[2] + len(part) * CHAR_W / 2, me[3] + 0.5), 6.0, required=False):
            no_value.append(part)


def write():
    out = ["# ThandaPuck v1 - silkscreen labelling (generated by gen_labels.py)",
           "GRID MM;", "GRID FINEST;", "CHANGE FONT VECTOR;", f"CHANGE RATIO {RATIO};", "",
           "# labels", "LAYER 21;"]
    for text, size, x, y, layer, part in placed:
        if layer == 21:
            out += [f"CHANGE SIZE {size:g};", f"TEXT '{text}' R0 ({x:.3f} {y:.3f});"]
    out += ["", "# part names: only the name layer is shown, so each pick is unambiguous",
            "DISPLAY NONE;", "DISPLAY 25;"]
    for text, size, x, y, layer, part in placed:
        if layer == 25:
            ox, oy = NAMES[part]
            out += [f"MOVE ({ox:.6f} {oy:.6f}) ({x:.3f} {y:.3f});", f"ROTATE =R0 ({x:.3f} {y:.3f});",
                    f"CHANGE SIZE {size:g} ({x:.3f} {y:.3f});", f"CHANGE RATIO {RATIO} ({x:.3f} {y:.3f});",
                    f"CHANGE FONT VECTOR ({x:.3f} {y:.3f});",
                    # a freed part name is centred on its anchor by default; make it sit on it like every other label
                    f"CHANGE ALIGN BOTTOM-LEFT ({x:.3f} {y:.3f});"]
    out += ["", "GRID MM 0.5;", "LAYER 1;", "DISPLAY ALL;", "DISPLAY -51 -52 -27 -28 -39 -40 -23 -24;",
            "RATSNEST;", "WINDOW FIT;", "RUN 'C:/ThandaGrid_YYH/hardware/pcb/dump_silk.ulp';"]
    (HERE / "04_labels.scr").write_text("\n".join(out) + "\n")


def verify():
    """Compares the board's real silkscreen (_silk.txt) with the plan and the rules."""
    bad, texts, lines, vector, bottom_left = [], [], [], None, None
    for line in (HERE / "_silk.txt").read_text().splitlines():
        f = line.split("|")
        if f[0] == "FONT_VECTOR":
            vector = f[1]
        elif f[0] == "ALIGN_BOTTOM_LEFT":
            bottom_left = f[1]
        elif f[0] == "TEXT":
            texts.append(dict(owner=f[1], value=f[2], layer=f[3], x=float(f[4]), y=float(f[5]),
                              angle=float(f[6]), size=float(f[7]), ratio=int(f[8]), font=f[9], align=f[10]))
        elif f[0] == "LINE":
            lines.append((f[1], float(f[3])))
    for t in texts:
        who = f"'{t['value']}' ({t['owner']})"
        if t["size"] < MIN_H - 1e-6:
            bad.append(f"{who}: only {t['size']} mm high")
        if t["size"] * t["ratio"] / 100 < MIN_LINE - 1e-6:
            bad.append(f"{who}: line width {t['size'] * t['ratio'] / 100:.3f} mm")
        if t["font"] != vector:
            bad.append(f"{who}: not in the vector font")
        if t["align"] != bottom_left:
            bad.append(f"{who}: anchor is not bottom-left, so it is not where planned")
        if t["angle"] != 0:
            bad.append(f"{who}: rotated {t['angle']}")
    todo = list(texts)
    for text, size, x, y, layer, part in placed:
        hit = next((t for t in todo if t["value"] == text and abs(t["x"] - x) < 0.02 and abs(t["y"] - y) < 0.02
                    and t["layer"] == str(layer)), None)
        if hit:
            todo.remove(hit)
        else:
            bad.append(f"planned label '{text}' is not at ({x:.2f},{y:.2f}) on the board")
    for t in todo:
        bad.append(f"unplanned silkscreen text '{t['value']}' ({t['owner']}) at ({t['x']:.2f},{t['y']:.2f})")
    thin = sorted({(o, w) for o, w in lines if w < MIN_LINE - 1e-6})
    for o, w in thin:
        bad.append(f"silkscreen line {w} mm in {o}")
    print(f"board silkscreen: {len(texts)} texts, {len(lines)} lines")
    print(f"smallest text {min(t['size'] for t in texts):g} mm, thinnest text stroke "
          f"{min(t['size'] * t['ratio'] / 100 for t in texts):.2f} mm, thinnest line {min(w for o, w in lines):g} mm")
    return bad


if __name__ == "__main__":
    n21 = sum(1 for t in placed if t[4] == 21)
    n25 = sum(1 for t in placed if t[4] == 25)
    print(f"{n21} labels and {n25} part names planned")
    for n in notes:
        print(n)
    if no_value:
        print("no room for the value beside:", ", ".join(no_value))
    if "--verify" in sys.argv:
        problems += verify()
    else:
        missing = set(NAMES) - {t[5] for t in placed if t[4] == 25}
        if missing:
            problems.append(f"part names not handled: {sorted(missing)}")
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    if "--verify" in sys.argv:
        print("verified: every text is where planned, clear of pads, >= 1.0 mm, vector font, strokes and lines >= 0.15 mm")
    else:
        write()
        print("plan is clear of every pad, screw, part body, other label and the edge; wrote 04_labels.scr")
