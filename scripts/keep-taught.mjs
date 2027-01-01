/**
 * Keeps the taught remote signals when a puck moves from the old layout (firmware up to 1.7.x) to the new one (1.8.0+),
 * where the file storage sits in another place. Wi-Fi, pairing and learning are not touched: they stay where they were.
 *
 *   1. before the upload:  node scripts/keep-taught.mjs read  COM3 <folder>
 *   2. upload 1.8.0 with the cable
 *   3. after the upload:   node scripts/keep-taught.mjs write COM3 <folder>
 *
 * "read" changes nothing on the puck. "write" puts the files back and reads them again to compare.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const OLD = { at: 0x310000, size: 0xe0000 };
const NEW = { at: 0x390000, size: 0x70000 };
const TOOLS = join(process.env.LOCALAPPDATA, "Arduino15/packages/esp32/tools");
const LFS = join(TOOLS, "mklittlefs/3.0.0-gnu12-dc7f933/mklittlefs.exe");
const ESP = join(TOOLS, "esptool_py/4.5.1/esptool.exe");

// this tool only knows paths with forward slashes
const lfs = (...args) => execFileSync(LFS, ["-b", "4096", "-p", "256", ...args.map((a) => a.replace(/\\/g, "/"))], { stdio: ["ignore", "pipe", "pipe"] }).toString();
// its output names the chip's address, so it is kept quiet; only a failure is told, without the address
const esp = (port, ...args) => {
  try {
    execFileSync(ESP, ["--chip", "esp32", "--port", port, "--baud", "460800", ...args], { stdio: "pipe" });
  } catch (e) {
    throw new Error(`esptool ${args[0]} did not work: ${String(e.stdout).replace(/([0-9a-f]{2}:){5}[0-9a-f]{2}/gi, "**").trim().split("\n").pop()}`);
  }
};
const files = (dir, under = "") =>
  readdirSync(join(dir, under)).sort().flatMap((f) => {
    const p = under ? `${under}/${f}` : f;
    return statSync(join(dir, p)).isDirectory() ? files(dir, p) : [[p, createHash("sha256").update(readFileSync(join(dir, p))).digest("hex")]];
  });
const same = (a, b) => JSON.stringify(files(a)) === JSON.stringify(files(b));

/** old image -> folder of files -> new image; the new image is opened again and compared before it is trusted */
export function repack(oldImage, dir) {
  const kept = join(dir, "files");
  if (existsSync(kept)) throw new Error(`${kept} is there already: use an empty folder`);
  mkdirSync(kept);
  lfs("-s", String(OLD.size), "-u", kept, oldImage);
  const image = join(dir, "new.bin");
  lfs("-c", kept, "-s", String(NEW.size), image);
  const check = mkdtempSync(join(dir, "check-"));
  lfs("-s", String(NEW.size), "-u", check, image);
  if (!same(kept, check)) throw new Error("the new image does not hold the same files");
  return files(kept).length;
}

const [what, port, dir] = process.argv.slice(2);
if (what === "read") {
  mkdirSync(dir, { recursive: true });
  const image = join(dir, "old.bin");
  esp(port, "read_flash", String(OLD.at), String(OLD.size), image);
  console.log(`${repack(image, dir)} taught files read and packed for the new layout`);
} else if (what === "write") {
  const image = join(dir, "new.bin");
  esp(port, "write_flash", "--flash_size", "keep", String(NEW.at), image);
  const back = join(dir, `back-${Date.now()}`);
  esp(port, "read_flash", String(NEW.at), String(NEW.size), `${back}.bin`);
  mkdirSync(back);
  lfs("-s", String(NEW.size), "-u", back, `${back}.bin`);
  if (!same(join(dir, "files"), back)) throw new Error("what came back is not the same: teach the remote again");
  console.log(`${files(back).length} taught files are back on the puck`);
} else if (what === "test") {
  console.log(`${repack(port, dir)} files moved and the same`); // test <old image> <folder>
} else {
  console.log("node scripts/keep-taught.mjs read|write <port> <folder>");
}
