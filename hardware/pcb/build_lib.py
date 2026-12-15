"""Builds lib/ThandaPuck.lbr: the footprints this board uses, copied from the
installed libraries and corrected for manufacture.

Corrections applied to every footprint:
  * silkscreen lines thinner than 0.15 mm are widened to 0.15 mm
  * name/value texts: vector font, at least 1.0 mm high, 16 % line ratio (0.16 mm)
ESP32 DevKit footprint only:
  * header holes 0.9 mm -> 1.0 mm, pad diameter 1.6 mm (0.3 mm ring)
"""
import glob
import os
import re
from pathlib import Path

HERE = Path(__file__).parent
CACHE = os.path.expandvars(r"%LOCALAPPDATA%\Autodesk\Autodesk Fusion 360\Electron\DD62B65NLTNGSV7D\lbr")
MIN_LINE = 0.15
SOURCES = {  # library file name -> footprints taken from it
    "rcl.lbr": ["R1206", "C1206"],
    "adafruit.lbr": ["TO92-EBC-OVAL", "DO41-10"],
    "SparkFun-LED.lbr": ["LED_5MM"],
    "SparkFun-Sensors.lbr": ["TSOP382"],
    "SparkFun-Capacitors.lbr": ["CPOL-RADIAL-2.5MM-6.5MM"],
    "pinhead.lbr": ["1X03", "1X04"],
    "Connector.lbr": ["TERMBLK_508-2N"],
    str(HERE / "lib" / "ESP32-DEVKITC-32E.lbr"): ["MODULE_ESP32-DEVKITC-32E"],
    str(HERE / "lib" / "mini_360_buck.lbr"): ["MINI_360_BUCK"],
}


def find(name):
    if os.path.isabs(name):
        return name
    hits = [p for p in glob.glob(CACHE + r"\**\*.lbr", recursive=True) if os.path.basename(p) == name]
    assert hits, f"library {name} not found"
    return hits[0]


def attr(tag, key, default=None):
    m = re.search(r'\b%s="([^"]*)"' % key, tag)
    return m.group(1) if m else default


def set_attr(tag, key, value):
    if re.search(r'\b%s="' % key, tag):
        return re.sub(r'\b%s="[^"]*"' % key, f'{key}="{value}"', tag)
    return re.sub(r'(/?>)$', f' {key}="{value}"\\1', tag, count=1)


def fix_package(xml, name, log):
    def line(m):
        tag = m.group(0)
        if attr(tag, "layer") == "21" and float(attr(tag, "width", "0")) < MIN_LINE:
            log.append(f"{name}: silkscreen line {attr(tag, 'width')} -> {MIN_LINE}")
            tag = set_attr(tag, "width", MIN_LINE)
        return tag

    def text(m):
        tag = m.group(1)
        if attr(tag, "layer") in ("21", "25", "27"):
            if float(attr(tag, "size")) < 1.0:
                tag = set_attr(tag, "size", "1")
            tag = set_attr(set_attr(tag, "ratio", "16"), "font", "vector")
            tag = re.sub(r'\s+(align|rot)="[^"]*"', "", tag)
        return tag + m.group(2)

    xml = re.sub(r"<(?:wire|circle)\b[^>]*>", line, xml)
    xml = re.sub(r"(<text\b[^>]*>)([^<]*</text>)", text, xml)
    xml = re.sub(r'(<package name="[^"]*")[^>]*>', r"\1>", xml, count=1)   # drop library-server ids
    if name == "MODULE_ESP32-DEVKITC-32E":
        n = len(re.findall(r'<pad [^>]*drill="0\.9"', xml))
        xml = re.sub(r'(<pad [^>]*?)drill="0\.9"', r'\1drill="1.0" diameter="1.6"', xml)
        log.append(f"{name}: {n} header holes 0.9 -> 1.0 mm, pad diameter 1.6 mm")
    return xml


def main():
    log, packages = [], []
    for lib, names in SOURCES.items():
        text = open(find(lib), encoding="utf-8", errors="replace").read()
        for name in names:
            m = re.search(r'<package name="%s".*?</package>' % re.escape(name), text, re.S)
            assert m, f"{name} not in {lib}"
            packages.append(fix_package(m.group(0), name, log))
    base = open(HERE / "lib" / "ESP32-DEVKITC-32E.lbr", encoding="utf-8", errors="replace").read()
    head = base[:base.index("<library")]
    out = (head + "<library>\n<description>ThandaPuck v1 footprints, corrected for manufacture (build_lib.py)</description>\n"
           "<packages>\n" + "\n".join(packages) + "\n</packages>\n<symbols>\n</symbols>\n<devicesets>\n</devicesets>\n"
           "</library>\n</drawing>\n</eagle>\n")
    (HERE / "lib" / "ThandaPuck.lbr").write_text(out, encoding="utf-8")
    seen = set()
    for l in log:
        if l not in seen:
            seen.add(l)
            print(l + (f"  (x{log.count(l)})" if log.count(l) > 1 else ""))
    print(f"wrote lib/ThandaPuck.lbr with {len(packages)} footprints")


if __name__ == "__main__":
    main()
