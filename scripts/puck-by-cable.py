"""
The one upload by cable that moves a puck to firmware 1.8.0 and its new memory layout, without losing anything.

  python scripts/puck-by-cable.py <device id> <build folder> [--port COM3]     waits for BOOT, then does everything
  python scripts/puck-by-cable.py --signals <full copy.bin>                    puts only the taught signals of a copy on a puck
  python scripts/puck-by-cable.py --try <full copy.bin>                        only repacks a saved copy, no puck needed

In this order: a full copy of the puck (every piece compared), the taught remote signals moved to where the new layout
keeps them, the program written, and everything read back. If a step fails before the writing, the puck is as it was.
Wi-Fi, pairing and learning stay where they are. The copy holds the family's Wi-Fi password: it stays in the user's own
folder on this laptop and never goes into the project.

Needs: pip install esptool==4.8.1 littlefs-python
"""
import glob, hashlib, os, re, struct, sys, time

HERE = os.path.expanduser("~/.thandagrid/puck-copies").replace("\\", "/")
OLD, NEW = (0x310000, 0xE0000), (0x390000, 0x70000)
SLOT = 0x1C0000
md5 = lambda x: hashlib.md5(x).hexdigest()


def storage(image=None, size=0):
    from littlefs import LittleFS
    fs = LittleFS(block_size=4096, block_count=(len(image) if image else size) // 4096, read_size=128, prog_size=128,
                  cache_size=512, lookahead_size=128, mount=False)
    if image: fs.context.buffer = bytearray(image)
    else: fs.format()
    fs.mount()
    return fs


def files(fs):
    out = {}
    for root, _, names in fs.walk("/"):
        for n in names:
            with fs.open(root.rstrip("/") + "/" + n, "rb") as f: out[root.rstrip("/") + "/" + n] = f.read()
    return out


def layout(d):
    parts = {}
    for i in range(0x8000, 0x8C00, 32):
        e = d[i:i + 32]
        if e[:2] != b"\xaa\x50": break
        parts[e[12:28].strip(b"\0").decode()] = struct.unpack("<II", e[4:12])
    return parts


def moved(d):
    """the storage for the new layout, holding the same files; None when this puck has the new layout already"""
    at = layout(d).get("spiffs")
    if at == NEW: return None, 0
    if at != OLD: raise SystemExit(f"a layout I do not know: {layout(d)}. Nothing was written")
    image = d[OLD[0]:sum(OLD)]
    kept = {} if image.count(0xFF) == len(image) else files(storage(image))
    fs = storage(size=NEW[1])
    for name, x in kept.items():
        with fs.open(name, "wb") as f: f.write(x)
    fs.unmount()
    out = bytes(fs.context.buffer)
    if files(storage(out)) != kept or len(out) != NEW[1]: raise SystemExit("the moved signals are not the same. Nothing was written")
    return out, len(kept)


class Cable:
    def __init__(self, port):
        import serial
        self.s = serial.Serial(); s = self.s
        s.port, s.baudrate, s.timeout, s.dtr, s.rts = port, 115200, .3, False, False
        s.open(); s.set_buffer_size(rx_size=1 << 20)

    def lines(self, dtr, rts):
        self.s._dtr_state, self.s._rts_state = dtr, rts
        self.s._reconfigure_port()

    def start(self, minutes):
        import esptool
        s = self.s; end = time.time() + minutes * 60
        print("WAITING FOR BOOT", flush=True)
        while time.time() < end:
            self.lines(False, True); time.sleep(.15); s.reset_input_buffer()
            self.lines(True, False); time.sleep(.5)
            x = s.read(600); self.lines(False, False)
            if b"waiting for download" in x: break
            time.sleep(1)
        else: raise SystemExit("BOOT was not pressed. Nothing was written")
        print("BOOT OK", flush=True)
        e = esptool.ESP32ROM(s, 115200); e.connect("no_reset", attempts=7)
        self.esp = e.run_stub(); self.esp.change_baud(230400)

    def read(self, a, n, deep=0):
        """some USB chips hold back the end of a packet of certain lengths: such a piece is read in uneven parts"""
        for _ in range(1 if n > 0x1000 else 2 if n > 64 else 5):
            try:
                x = self.esp.read_flash(a, n)
                if md5(x) == self.esp.flash_md5sum(a, n): return x
            except Exception:
                time.sleep(.3); self.s.write(b"\xc0" + struct.pack("<I", n) + b"\xc0"); time.sleep(.5)
                self.esp.flush_input(); self.esp.sync(); self.esp.flush_input()
        if n <= 64 or deep > 14: raise SystemExit("the puck could not be copied. Nothing was written")
        h = n // 2 if n > 0x1000 else n * 5 // 32 * 4
        return self.read(a, h, deep + 1) + self.read(a + h, n - h, deep + 1)

    def write(self, pairs):
        import esptool
        args = [x for a, f in pairs for x in (hex(a), f)]
        # esptool compares every part with its own checksum and stops when one differs
        esptool.main(["--chip", "esp32", "--baud", "115200", "--no-stub", "--before", "no_reset", "--after", "no_reset",
                      "write_flash", "-z", "--flash_mode", "keep", "--flash_freq", "keep", "--flash_size", "keep"] + args, self.esp)

    def restart(self):
        self.lines(False, True); time.sleep(.3); self.lines(False, False); self.s.close()


def main():
    a = sys.argv[1:]
    if a and a[0] == "--try":
        _, n = moved(open(a[1], "rb").read()); print(n, "taught files moved and the same"); return
    port = a[a.index("--port") + 1] if "--port" in a else "COM3"
    if a and a[0] == "--signals":
        image, n = moved(open(a[1], "rb").read())
        c = Cable(port); c.start(30)
        if layout(b"\xff" * 0x8000 + c.read(0x8000, 0x1000)).get("spiffs") != NEW: raise SystemExit("this puck has the old layout. Nothing was written")
        store = a[1].replace(".bin", "-storage.bin"); open(store, "wb").write(image)
        c.write([(NEW[0], store)]); c.restart(); print(n, "taught files are on the puck, restarted", flush=True); return
    device, build = a[0], a[1].rstrip("/\\")
    f = lambda x: f"{build}/ThandaPuck.ino{x}"
    boot0 = glob.glob(os.environ["LOCALAPPDATA"].replace("\\", "/") + "/Arduino15/packages/esp32/hardware/esp32/2.0.17/tools/partitions/boot_app0.bin")[0]
    app = open(f(".bin"), "rb").read()
    ids = set(re.findall(rb"tgpuck-\d\d", app))
    if ids != {device.encode()} or len(app) > SLOT: raise SystemExit(f"this program is for {ids}, {len(app)} bytes")
    if layout(b"\xff" * 0x8000 + open(f(".partitions.bin"), "rb").read()).get("spiffs") != NEW: raise SystemExit("not the new layout")
    c = Cable(port); c.start(30)
    d = b"".join(c.read(x, 0x10000) for x in range(0, 0x400000, 0x10000))
    os.makedirs(HERE, exist_ok=True); copy = f"{HERE}/{device}-{time.strftime('%Y%m%d-%H%M%S')}.bin"
    open(copy, "wb").write(d); print("FULL COPY SAVED", flush=True)
    others = set(re.findall(rb"tgpuck-\d\d", d[0x10000:0x10000 + 0x300000])) - ids
    if others and "--other-id" not in a: raise SystemExit(f"this board was {others}. Nothing was written; add --other-id if that is right")
    image, n = moved(d); pairs = [(0x1000, f(".bootloader.bin")), (0x8000, f(".partitions.bin")), (0xE000, boot0), (0x10000, f(".bin"))]
    if image is not None:
        store = copy.replace(".bin", "-storage.bin"); open(store, "wb").write(image); pairs.append((NEW[0], store))
        print(n, "TAUGHT FILES MOVED", flush=True)
    c.write(pairs); c.restart(); print("DONE, puck restarted", flush=True)


if __name__ == "__main__": main()
