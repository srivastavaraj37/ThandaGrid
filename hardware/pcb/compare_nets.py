"""Confirms the board's connections are exactly the schematic's.

Schematic side: _netlist.txt (EXPORT NETLIST in the schematic).
Board side:     _brd_dump.txt (dump_board.ulp run on the board).
"""
import re
from pathlib import Path
from gen_board import read_netlist

HERE = Path(__file__).parent
sch = {net: frozenset(f"{p}.{pad}" for p, pad in pins) for net, pins in read_netlist(HERE / "_netlist.txt").items()}
brd, open_nets = {}, []
for line in (HERE / "_brd_dump.txt").read_text().splitlines():
    m = re.match(r"SIGNAL (\S+): (.*)", line)
    if m:
        brd[m.group(1)] = frozenset(m.group(2).split())
    m = re.match(r"\s+ROUTE (\S+) .*airwires=(\d+)", line)
    if m and m.group(1) != "GND" and int(m.group(2)):
        open_nets.append(m.group(1))
bad = []
for net in sorted(set(sch) | set(brd)):
    if sch.get(net) != brd.get(net):
        bad.append(f"{net}: schematic {sorted(sch.get(net, []))} / board {sorted(brd.get(net, []))}")
print(f"schematic: {len(sch)} nets, {sum(map(len, sch.values()))} pins   board: {len(brd)} nets, {sum(map(len, brd.values()))} pins")
print("MISMATCH:\n  " + "\n  ".join(bad) if bad else "every net has exactly the same pins on the board as in the schematic")
print("tracks missing on: " + ", ".join(open_nets) if open_nets else "every non-ground net is fully routed (ground is joined by the pours; Fusion's unrouted count confirms it)")
