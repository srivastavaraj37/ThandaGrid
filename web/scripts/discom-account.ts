// Creates a DISCOM admin or the shared master account, or gives one a new password. Run it in your own terminal:
//   npm run discom:account
// It asks for the password without showing it, and stores only its hash.
import { existsSync, readFileSync } from "node:fs";
import { hashPassword, isLogin, passwordProblem } from "../lib/server/discom-password";

const env: Record<string, string> = {};
if (existsSync(".env.local"))
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const stop = (why: string): never => {
  console.log(`\n${why}\n`);
  process.exit(1);
};

function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  const { stdin } = process;
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((done) => {
    let text = "";
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\u0003") stop("Stopped. Nothing was changed.");
        if (c === "\r" || c === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          return done(hidden ? text : text.trim());
        }
        if (c === "\u007f" || c === "\b") {
          if (text) process.stdout.write("\b \b");
          text = text.slice(0, -1);
        } else if (c >= " ") {
          text += c;
          process.stdout.write(hidden ? "*" : c);
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function db(path: string, method = "GET", body?: object) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json", Prefer: "return=representation" },
    body: body && JSON.stringify(body),
  }).catch(() => stop("Could not reach Supabase. Check the internet."));
  if (res.status === 404) stop("The DISCOM tables do not exist yet. Run web/supabase/discom.sql in the Supabase SQL editor first.");
  if (!res.ok) stop(`Supabase refused (${res.status}). Nothing was changed.`);
  return (await res.json()) as { id: string; name: string; role: string }[];
}

async function main() {
  if (!url || !key) stop("web/.env.local has no Supabase address or service key.");
  if (!process.stdin.isTTY) stop("Run this in your own terminal window: npm run discom:account");
  await db("discom_users?select=id&limit=1"); // says so at once when the tables are missing

  console.log("\nDISCOM account\n  1  Admin   manages staff and can ask homes for help\n  2  Master  sees everything and can ask homes for help, for reviewers\n");
  const pick = await ask("1 or 2: ");
  const role = pick === "1" ? "admin" : pick === "2" ? "master" : stop("Type 1 or 2.");
  const login = (await ask("User ID: ")).toLowerCase();
  if (!isLogin(login)) stop("User ID: 3 to 60 letters, numbers, dots or dashes.");
  const old = (await db(`discom_users?select=id,name,role&login=eq.${encodeURIComponent(login)}`))[0];
  if (old && old.role !== role) stop(`"${login}" is already used by another kind of account (${old.role}).`);
  if (old) console.log(`This account exists (${old.name}). You are giving it a new password.`);
  const name = old ? old.name : await ask("Name shown on the dashboard: ");
  if (!name) stop("Enter a name.");
  const password = await ask("Password (at least 12 characters): ", true);
  const problem = passwordProblem(password, login);
  if (problem) stop(problem);
  if ((await ask("Password again: ", true)) !== password) stop("The two passwords are not the same. Nothing was changed.");

  const pass_hash = await hashPassword(password);
  if (old) {
    await db(`discom_users?id=eq.${old.id}`, "PATCH", { pass_hash, must_change: false, active: true });
    await db(`discom_sessions?user_id=eq.${old.id}`, "DELETE");
  } else await db("discom_users", "POST", { login, name: name.slice(0, 60), role, pass_hash });
  await db("discom_log", "POST", { login: "setup", name: "Setup", action: old ? "password_reset" : "staff_added", detail: `${name} (${login})${old ? "" : `, ${role}`}` });
  console.log("\nSaved. Sign in at /discom/login.\n");
}
void main();
