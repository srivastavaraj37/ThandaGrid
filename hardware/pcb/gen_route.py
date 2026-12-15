"""Generates 03_route.scr (tracks, ground pours, silkscreen) for ThandaPuck v1 and
checks the routes before anything is sent to Fusion.

Pad positions come from _brd_dump.txt (exported from the placed board by
dump_board.ulp), so every track starts and ends exactly on a pad centre.

Rules enforced here:
  * power and LED current tracks >= 0.8 mm, signals >= 0.3 mm
  * every bend is 45 degrees or less (no right-angle corners)
  * >= 0.25 mm between a track and any other net's pad, track or hole
  * no vias: only two links use the bottom layer, both between through-hole pads
"""
import math
from pathlib import Path

HERE = Path(__file__).parent
R_BOARD = 42.0
TOP, BOT = 1, 304  # in this Fusion version the bottom copper layer is number 304, not 16
MIN_CLEAR = 0.25
EDGE_CLEAR = 1.0


def load_pads():
    pads = {}
    for line in (HERE / "_brd_dump.txt").read_text().splitlines():
        kind, _, rest = line.partition(" ")
        if kind not in ("PAD", "SMD"):
            continue
        f = rest.split("|")
        x, y = float(f[3]), float(f[4])
        if kind == "SMD":
            hw, hh, ang, tht = float(f[5]) / 2, float(f[6]) / 2, float(f[7]), False
            rnd = False
        else:
            dia = float(f[5]) or float(f[6]) + 0.5
            shape, elong, ang, tht = int(f[7]), int(f[8]), float(f[9]), True
            hw, hh = (dia * (1 + elong / 100) / 2, dia / 2) if shape == 3 else (dia / 2, dia / 2)
            rnd = shape not in (0, 3)
        a = math.radians(ang)
        pts = []
        if rnd:
            pts = [(x + hw * math.cos(t / 24 * math.pi), y + hw * math.sin(t / 24 * math.pi)) for t in range(48)]
        else:
            n = 10
            for i in range(n + 1):
                t = -1 + 2 * i / n
                for lx, ly in ((t * hw, -hh), (t * hw, hh), (-hw, t * hh), (hw, t * hh)):
                    pts.append((x + lx * math.cos(a) - ly * math.sin(a), y + lx * math.sin(a) + ly * math.cos(a)))
        pads[f"{f[0]}.{f[1]}"] = {"net": f[2], "xy": (x, y), "pts": pts, "tht": tht}
    return pads


PADS = load_pads()
HOLES = [(29, 23.5), (-29, 23.5), (29, -23.5), (-29, -23.5)]
ROUTES = []  # (net, layer, width, [points])


def P(name):
    return PADS[name]["xy"]


def route(net, layer, width, *pts):
    """pts are (x, y) tuples or pad names."""
    ROUTES.append((net, layer, width, [P(p) if isinstance(p, str) else p for p in pts]))


def diag_then(p, q, first="diag"):
    """Corner point so that p->corner->q is one 45-degree diagonal and one straight run."""
    (x1, y1), (x2, y2) = p, q
    dx, dy = x2 - x1, y2 - y1
    d = min(abs(dx), abs(dy))
    sx, sy = math.copysign(1, dx), math.copysign(1, dy)
    if first == "diag":
        return (x1 + sx * d, y1 + sy * d)
    return (x2 - sx * d, y2 - sy * d)


# ---------------------------------------------------------------- power: 7.4 V in
route("VBAT", TOP, 1.0, "J1.2", "J2.1")
route("VSW", TOP, 1.0, "J2.2", "D4.A")                 # switch -> diode anode, straight down
dk, in2 = P("D4.C"), P("U3.IN2+")
ytr = in2[1] + 2.08                                    # runs between the diode body and the buck input pads
route("VIN", TOP, 1.0, "D4.C", (dk[0] - (dk[1] - ytr), ytr), (in2[0] + 2.08, ytr), "U3.IN2+")
route("VIN", TOP, 1.0, "U3.IN1+", "U3.IN2+")

# ---------------------------------------------------------------- +5V rail (1.0 mm)
o1 = P("U3.OUT1+")
route("+5V", TOP, 1.0, "U3.OUT2+", "U3.OUT1+")
t_r = (o1[0] - (o1[1] + 19.5), -19.5)            # where the buck feed meets the rail
route("+5V", TOP, 1.0, "U3.OUT1+", t_r, (-9.7, -19.5))
esp5 = P("U1.J2_19")
route("+5V", TOP, 1.0, "U1.J2_19", (esp5[0], -16.5), (-9.7, -19.5))   # ESP32 5V pin
r32 = P("R3.2")
route("+5V", TOP, 0.8, (-9.7, -19.5), (r32[0] + 3.5, -19.5), "R3.2")
r42 = P("R4.2")
route("+5V", TOP, 0.8, (r42[0] + 3.0, -19.5), (r42[0], -22.5), "R4.2")
c11 = P("C1.1")
route("+5V", TOP, 1.0, (c11[0] + 3.0, -19.5), (c11[0], -22.5), "C1.1")
c21 = P("C2.1")
route("+5V", TOP, 0.8, "C2.1", (c21[0], t_r[1] - (t_r[0] - c21[0])), t_r)
r52 = P("R5.2")
route("+5V", TOP, 0.8, "R5.2", (r52[0], o1[1] - (o1[0] - r52[0])))

# ---------------------------------------------------------------- LED anodes (0.8 mm)
a, b = P("R3.1"), P("D1.A")
route("LED1_A", TOP, 0.8, "R3.1", diag_then(a, b, "straight"), "D1.A")
a, b = P("R4.1"), P("D2.A")
route("LED2_A", TOP, 0.8, "R4.1", diag_then(a, b, "straight"), "D2.A")
a, b = P("R5.1"), P("D3.A")
route("LED3_A", TOP, 0.8, "R5.1", diag_then(a, b, "diag"), "D3.A")

# ---------------------------------------------------------------- LED cathodes to Q1 (0.8 mm)
qc, d2k, d1k, d3k = P("Q1.C"), P("D2.K"), P("D1.K"), P("D3.K")
route("LED_K", TOP, 0.8, "Q1.C", diag_then(qc, d2k, "straight"), "D2.K")
ybus = -35.2
route("LED_K", TOP, 0.8, "D1.K", (d1k[0] + (d1k[1] - ybus), ybus), (qc[0] - 1.54, ybus), (qc[0], ybus + 1.54))
# the only LED link on the bottom layer: through-hole pad to through-hole pad, no via
route("LED_K", BOT, 0.8, "D3.K", (d3k[0] - (d3k[1] - ybus), ybus), (d2k[0] + (ybus - d2k[1]), ybus), "D2.K")

# ---------------------------------------------------------------- transistor base
route("Q1_B", TOP, 0.3, "R1.2", "R2.2")
a, b = P("R2.2"), P("Q1.B")
route("Q1_B", TOP, 0.3, "R2.2", diag_then(a, b, "diag"), "Q1.B")

# ---------------------------------------------------------------- GPIO26 -> R1 (passes under R3, between its pads)
io26, r11 = P("U1.J2_10"), P("R1.1")
xr = (P("R3.1")[0] + P("R3.2")[0]) / 2
route("IR_DRV", TOP, 0.3, "U1.J2_10", (xr, io26[1] - (io26[0] - xr)), (xr, -24.2), (xr + 1.2, -25.4),
      (r11[0] - 1.6, -25.4), (r11[0] - 0.6, r11[1]), "R1.1")

# ---------------------------------------------------------------- DHT11 data, GPIO33
a, b = P("U1.J2_8"), P("JP1.2")
route("DHT_DATA", TOP, 0.3, "U1.J2_8", diag_then(a, b, "diag"), "JP1.2")

# ---------------------------------------------------------------- IR receiver output -> GPIO13 (bottom layer, pad to pad)
rx, io13 = P("U2.1"), P("U1.J2_15")
xv = -15.5
route("IR_RX", BOT, 0.3, "U2.1", (xv, rx[1] - (xv - rx[0])), (xv, io13[1] + (io13[0] - xv)), "U1.J2_15")

# ---------------------------------------------------------------- +3V3
p33, r61, jp11 = P("U1.J2_1"), P("R6.1"), P("JP1.1")
x33 = -15.9
route("+3V3", TOP, 0.4, "U1.J2_1", (x33, p33[1] - (p33[0] - x33)), (x33, r61[1] + (x33 - r61[0])), "R6.1")
route("+3V3", TOP, 0.4, "R6.1", (r61[0], 20.0), (r61[0] - (20.0 - jp11[1]), jp11[1]), "JP1.1")
# to the SHT31 header: under the DevKit, out between pins 1 and 2 of the right row, round the header
j1, j2 = P("U1.J3_1"), P("U1.J3_2")
ygap = (j1[1] + j2[1]) / 2
jp21 = P("JP2.1")
xo = 24.5
route("+3V3", TOP, 0.3, "U1.J2_1", (p33[0] + (p33[1] - ygap), ygap), (xo - 3.0, ygap), (xo, ygap - 3.0),
      (xo, jp21[1] + (xo - 22.3)), (22.3, jp21[1]), "JP2.1")

# ---------------------------------------------------------------- I2C to the SHT31 header (side by side)
a, b = P("U1.J3_6"), P("JP2.3")
route("SDA", TOP, 0.3, "U1.J3_6", diag_then(a, b, "diag"), "JP2.3")
a, b = P("U1.J3_3"), P("JP2.4")
c = diag_then((b[0] - 2.5, a[1]), (b[0] - 2.5 + abs(b[1] - a[1]), b[1]), "diag")
route("SCL", TOP, 0.3, "U1.J3_3", (b[0] - 3.1, a[1]), (b[0] - 3.1 + abs(b[1] - a[1]), b[1]), "JP2.4")

# ---------------------------------------------------------------- receiver supply filter
r62, c31, u23 = P("R6.2"), P("C3.1"), P("U2.3")
route("RX_VCC", TOP, 0.4, "R6.2", diag_then(r62, c31, "straight"), "C3.1")
route("RX_VCC", TOP, 0.4, "C3.1", diag_then(c31, u23, "straight"), "U2.3")

# ---------------------------------------------------------------- ground links for the SMD ground pads
a, b = P("C3.2"), P("U2.2")
route("GND", TOP, 0.5, "C3.2", diag_then(a, b, "straight"), "U2.2")
a, b = P("R2.1"), P("Q1.E")
route("GND", TOP, 0.5, "R2.1", diag_then(a, b, "straight"), "Q1.E")
a, b = P("C2.2"), P("C1.2")
route("GND", TOP, 0.5, "C2.2", diag_then(a, b, "diag"), "C1.2")

# ---------------------------------------------------------------- silkscreen
SILK = [  # (text, size, x, y)
    ("ThandaPuck v1", 1.8, -36.0, -8.0),
    ("3V3", 1.0, -32.6, 12.0), ("DAT", 1.0, -32.6, 9.5), ("GND", 1.0, -32.6, 6.9),
    ("SCL", 1.0, 22.9, 27.8), ("SDA", 1.0, 22.9, 25.3), ("GND", 1.0, 22.9, 22.7), ("3V3", 1.0, 22.9, 20.2),
    ("K", 1.0, -3.6, -37.6), ("A", 1.0, 2.9, -37.6),
    ("A", 1.0, -25.6, -29.9), ("K", 1.0, -20.4, -30.6),
    ("A", 1.0, 24.9, -29.9), ("K", 1.0, 19.3, -30.6),
    ("+7.4V", 1.0, 26.7, 16.8), ("GND", 1.0, 32.5, 16.8),
    ("5V OUT", 1.0, 17.3, -12.6), ("IR RX", 1.0, -28.4, 31.0),
]


SILK = []  # all silkscreen text is now made by gen_labels.py


def seg_points(p, q, step=0.1):
    n = max(1, int(math.dist(p, q) / step))
    return [(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n + 1)]


def check():
    problems = []
    samples = []  # (net, layer, half width, points)
    for net, layer, width, pts in ROUTES:
        for a, b, c in zip(pts, pts[1:], pts[2:]):
            v1 = (b[0] - a[0], b[1] - a[1])
            v2 = (c[0] - b[0], c[1] - b[1])
            turn = abs(math.degrees(math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1])))
            if turn > 46:
                problems.append(f"{net}: {turn:.0f} degree bend at ({b[0]:.2f},{b[1]:.2f})")
        sp = [s for a, b in zip(pts, pts[1:]) for s in seg_points(a, b)]
        samples.append((net, layer, width / 2, sp))
        edge = R_BOARD - max(math.hypot(*s) for s in sp) - width / 2
        if edge < EDGE_CLEAR:
            problems.append(f"{net}: only {edge:.2f} mm from the board edge")
        if width < (0.8 if net in ("+5V", "VIN", "VSW", "VBAT", "LED_K", "LED1_A", "LED2_A", "LED3_A") else 0.3):
            problems.append(f"{net}: width {width} is below the rule")
        if net != "GND" and any(-10 - width / 2 < s[0] < 10 + width / 2 and s[1] > 34.3 - width / 2 for s in sp):
            problems.append(f"{net}: enters the antenna keep-out")
    worst = (9, "")
    for net, layer, hw, sp in samples:
        for name, pad in PADS.items():
            if pad["net"] == net or (layer == BOT and not pad["tht"]):
                continue
            g = min(math.dist(s, q) for s in sp for q in pad["pts"]) - hw
            if g < worst[0]:
                worst = (g, f"{net} track to pad {name}")
            if g < MIN_CLEAR:
                problems.append(f"{net}: {g:.2f} mm from pad {name} ({pad['net'] or 'unused'})")
        for h in HOLES:
            g = min(math.dist(s, h) for s in sp) - hw - 1.6
            if g < 0.5:
                problems.append(f"{net}: {g:.2f} mm from mounting hole {h}")
    for i, (n1, l1, h1, s1) in enumerate(samples):
        for n2, l2, h2, s2 in samples[i + 1:]:
            if n1 == n2 or l1 != l2:
                continue
            g = min(math.dist(a, b) for a in s1[::2] for b in s2[::2]) - h1 - h2
            if g < worst[0]:
                worst = (g, f"{n1} track to {n2} track")
            if g < MIN_CLEAR:
                problems.append(f"{n1} and {n2} tracks are {g:.2f} mm apart")
    return problems, worst


def write_script():
    out = ["# ThandaPuck v1 - routing, ground pours and silkscreen (generated by gen_route.py)",
           "GRID MM;", "GRID FINEST;", "SET WIRE_BEND 2;", "CHANGE DRILL 0.4;", ""]
    for net, layer, width, pts in ROUTES:
        out.append(f"LAYER {layer};")
        out.append(f"WIRE '{net}' {width:g} " + " ".join(f"({x:.6f} {y:.6f})" for x, y in pts) + ";")
    r = R_BOARD - 0.5
    out += ["", "# ground pour on both layers", "CHANGE ISOLATE 0.3;", "CHANGE THERMALS ON;", "CHANGE ORPHANS OFF;"]
    for layer in (TOP, BOT):
        out += [f"LAYER {layer};", f"POLYGON 'GND' 0.25 ({r:g} 0) +180 ({-r:g} 0) +180 ({r:g} 0);"]
    out += ["", "# silkscreen", "LAYER 21;", "CHANGE FONT VECTOR;", "CHANGE RATIO 12;"]
    for text, size, x, y in SILK:
        out += [f"CHANGE SIZE {size:g};", f"TEXT '{text}' R0 ({x:g} {y:g});"]
    out += ["", "GRID MM 0.5;", "LAYER 1;", "RATSNEST;", "WINDOW FIT;",
            "RUN 'C:/ThandaGrid_YYH/hardware/pcb/dump_board.ulp';"]
    (HERE / "03_route.scr").write_text("\n".join(out) + "\n")


if __name__ == "__main__":
    problems, worst = check()
    top = sum(math.dist(a, b) for n, l, w, p in ROUTES if l == TOP for a, b in zip(p, p[1:]))
    bot = sum(math.dist(a, b) for n, l, w, p in ROUTES if l == BOT for a, b in zip(p, p[1:]))
    print(f"{len(ROUTES)} tracks, top {top:.0f} mm, bottom {bot:.0f} mm, 0 vias")
    print(f"smallest clearance: {worst[0]:.2f} mm ({worst[1]})")
    if problems:
        print("PROBLEMS:")
        for p in sorted(set(problems)):
            print("  " + p)
    else:
        write_script()
        print("all checks passed, wrote 03_route.scr")
