// The boss model on SIMULATED homes: node ml/boss.mjs votes.txt boss.txt [homes]   (votes from firmware/test_homes.cpp, VOTES=votes.txt)
import { readFileSync, writeFileSync } from "node:fs";
import { sharedStart } from "../web/lib/shared-model.ts";
const [, , from, to, n] = process.argv;
const homes = readFileSync(from, "utf8").trim().split("\n").map((l) => l.split(" ").map(Number)).map(([usual, nights, ...v]) => ({ usual, nights, v }));
const s = sharedStart(homes.slice(0, n ? Number(n) : homes.length));
console.log(s ? `${s.homes} homes, gain ${s.gain}: ${s.w.join(" ")}` : "nothing to say yet");
if (s) writeFileSync(to, `${s.homes} ${s.w.join(" ")}\n`);
