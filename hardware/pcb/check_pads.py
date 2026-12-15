"""Checks soldering clearances on the placed board using the pad data Fusion exported
(_brd_dump.txt, written by dump_board.ulp).

Reports the copper-to-copper gap between pads of different parts, the gap from each
pad to the M3 screw heads, and the gap to the board edge.
"""
import math
from pathlib import Path

HERE = Path(__file__).parent
R_BOARD = 42.0
SCREW_HEAD_R = 3.0      # M3 pan head is about 5.5 to 6 mm across
WARN_GAP = 1.5          # comfortable hand-soldering gap between different parts


def outline(kind, f):
    """Returns a dense list of points around the pad's copper outline."""
    if kind == "SMD":
        x, y, dx, dy, ang = float(f[3]), float(f[4]), float(f[5]), float(f[6]), float(f[7])
        hw, hh = dx / 2, dy / 2
    else:
        x, y, dia = float(f[3]), float(f[4]), float(f[5])
        shape, elong, ang = int(f[7]), int(f[8]), float(f[9])
        if dia == 0:  # automatic diameter: drill plus the default 0.25 mm ring each side
            dia = float(f[6]) + 0.5
        if shape == 3:  # long pad
            hw, hh = dia * (1 + elong / 100) / 2, dia / 2
        elif shape == 0:  # square
            hw = hh = dia / 2
        else:  # round or octagon
            return [(x + dia / 2 * math.cos(t / 36 * math.pi), y + dia / 2 * math.sin(t / 36 * math.pi))
                    for t in range(72)]
    a = math.radians(ang)
    pts = []
    n = 12
    for i in range(n + 1):
        t = -1 + 2 * i / n
        for lx, ly in ((t * hw, -hh), (t * hw, hh), (-hw, t * hh), (hw, t * hh)):
            pts.append((x + lx * math.cos(a) - ly * math.sin(a), y + lx * math.sin(a) + ly * math.cos(a)))
    return pts


def main():
    pads, holes = [], []
    for line in (HERE / "_brd_dump.txt").read_text().splitlines():
        kind, _, rest = line.partition(" ")
        if kind in ("PAD", "SMD"):
            f = rest.split("|")
            pads.append({"part": f[0], "pad": f[1], "net": f[2], "pts": outline(kind, f)})
        elif kind == "HOLE":
            x, y, d = map(float, rest.split())
            holes.append((x, y))

    gaps = []
    for i, a in enumerate(pads):
        for b in pads[i + 1:]:
            if a["part"] == b["part"]:
                continue
            g = min(math.dist(p, q) for p in a["pts"] for q in b["pts"])
            gaps.append((g, a, b))
    gaps.sort(key=lambda t: t[0])
    print(f"{len(pads)} pads, {len(holes)} holes")
    print(f"\nSmallest gaps between pads of different parts (warn below {WARN_GAP} mm):")
    for g, a, b in gaps[:12]:
        flag = "  <-- tight" if g < WARN_GAP else ""
        print(f"  {g:5.2f} mm  {a['part']}.{a['pad']} ({a['net']})  -  {b['part']}.{b['pad']} ({b['net']}){flag}")

    print("\nSmallest gaps from a pad to an M3 screw head:")
    hg = sorted(((min(math.dist(p, h) for p in a["pts"]) - SCREW_HEAD_R, a, h) for a in pads for h in holes), key=lambda t: t[0])
    for g, a, h in hg[:4]:
        print(f"  {g:5.2f} mm  {a['part']}.{a['pad']}  -  hole at {h}")

    print("\nSmallest gaps from a pad to the board edge:")
    eg = sorted(((R_BOARD - max(math.hypot(*p) for p in a["pts"]), a) for a in pads), key=lambda t: t[0])
    for g, a in eg[:5]:
        print(f"  {g:5.2f} mm  {a['part']}.{a['pad']}")


if __name__ == "__main__":
    main()
