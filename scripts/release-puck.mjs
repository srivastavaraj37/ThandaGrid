// Signs a compiled puck program and puts it up for one puck:
//   node scripts/release-puck.mjs <ThandaPuck.ino.bin> <version> <device id> ["what is new"] [--upload]
// Without --upload it only checks and signs. The private key stays in the user's own folder, outside this project; the file holds the
// puck's cloud login, so it goes to private storage only, never to GitHub. No key or login is ever printed.
import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2).filter((a) => a !== "--upload");
const upload = process.argv.includes("--upload");
const [file, v, device, note = ""] = args;
if (!file || !/^\d+\.\d+\.\d+$/.test(v ?? "") || !/^[A-Za-z0-9_-]{1,40}$/.test(device ?? "")) throw new Error("use: release-puck.mjs <file.bin> <version> <device id> [note] [--upload]");
const bin = readFileSync(file);
const SLOT = 0x1c0000; // partitions.csv
if (bin[0] !== 0xe9) throw new Error("this is not a program for the ESP32");
if (bin.length > SLOT) throw new Error(`too big: ${bin.length} bytes, room for ${SLOT}`);
for (const [what, text] of [["version", v], ["device id", device]]) if (!bin.includes(Buffer.from(text + "\0"))) throw new Error(`the program does not hold this ${what}`);

const sha = createHash("sha256").update(bin).digest("hex");
const key = readFileSync(join(homedir(), ".thandagrid", "puck-update.key.pem"));
const text = Buffer.from(`thandapuck|${device}|${v}|${bin.length}|${sha}`);
const sig = sign("sha256", text, key);
const header = readFileSync(new URL("../firmware/ThandaPuck/tg_update.h", import.meta.url), "utf8");
const pem = [...header.matchAll(/^\s*"(.*)\\n"/gm)].map((m) => m[1]).join("\n") + "\n";
if (!verify("sha256", text, createPublicKey(pem), sig)) throw new Error("the public key in tg_update.h does not belong to the private key");
const release = { device, v, size: bin.length, sha, sig: sig.toString("base64"), notes: note ? { en: note } : {} };
console.log(`signed: ${device} ${v}, ${bin.length} bytes, ${Math.round((100 * bin.length) / SLOT)}% of its place`);
if (upload) {
  process.loadEnvFile(new URL("../web/.env.local", import.meta.url));
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1`;
  const headers = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` };
  const put = async (path, body, type) => {
    const res = await fetch(`${base}/object/firmware/${path}`, { method: "POST", headers: { ...headers, "Content-Type": type, "x-upsert": "true" }, body });
    if (!res.ok) throw new Error(`storage answered ${res.status} for ${path}`);
  };
  // private: made once, refused when it exists already
  await fetch(`${base}/bucket`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ id: "firmware", name: "firmware", public: false }) });
  const info = await (await fetch(`${base}/bucket/firmware`, { headers })).json();
  if (info.public !== false) throw new Error("the storage for updates is not private: stopped");
  await put(`${device}-${v}.bin`, bin, "application/octet-stream");
  const old = await fetch(`${base}/object/firmware/latest.json`, { headers });
  const list = old.ok ? await old.json() : [];
  await put("latest.json", JSON.stringify([...list.filter((r) => r.device !== device), release]), "application/json"); // last: nothing is offered before the file is there
  console.log("offered to this puck now");
}
