// Staff accounts and the activity log. Admins manage; the master account can only read.
import { canManageTeam, canSeeTeam, type DiscomRole, STAFF_ROLES } from "@/lib/discom-roles";
import { addStaff, findStaff, gate, listLog, listStaff, log, loginTaken, reply, updateStaff } from "@/lib/server/discom";
import { isLogin, temporaryPassword } from "@/lib/server/discom-password";
import { rateLimited, readJson } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isStaffRole = (r: unknown): r is DiscomRole => (STAFF_ROLES as readonly unknown[]).includes(r);
const unavailable = () => reply({ error: "The server could not be reached. Try again." }, 503);

export async function GET(req: Request) {
  const user = await gate(req, canSeeTeam);
  if (user instanceof Response) return user;
  try {
    const [staff, activity] = await Promise.all([listStaff(), listLog()]);
    return reply({ staff, activity });
  } catch {
    return unavailable();
  }
}

export async function POST(req: Request) {
  if (rateLimited(req, "discom-staff", 20, 60_000)) return reply({ error: "Too many changes. Wait a minute." }, 429);
  const admin = await gate(req, canManageTeam);
  if (admin instanceof Response) return admin;
  const b = ((await readJson(req).catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (b.action === "add") {
      const login = typeof b.login === "string" ? b.login.trim().toLowerCase() : "";
      const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
      if (!name) return reply({ error: "Enter a name." }, 400);
      if (!isLogin(login)) return reply({ error: "User ID: 3 to 60 letters, numbers, dots or dashes. An email address works too." }, 400);
      if (!isStaffRole(b.role)) return reply({ error: "Choose what this person may do." }, 400);
      if (await loginTaken(login)) return reply({ error: "This user ID is already used." }, 409);
      const password = temporaryPassword();
      await addStaff({ login, name, role: b.role, password });
      await log(admin, "staff_added", { detail: `${name} (${login}), ${b.role}` });
      return reply({ ok: true, login, password });
    }

    const who = typeof b.id === "string" && /^[0-9a-f-]{36}$/.test(b.id) ? await findStaff(b.id) : null;
    if (!who) return reply({ error: "This account no longer exists." }, 404);
    // an admin cannot shut themselves out, so there is always at least one
    if (who.id === admin.id) return reply({ error: "You cannot change your own account here." }, 400);
    const label = `${who.name} (${who.login})`;

    if (b.action === "reset") {
      const password = temporaryPassword();
      // the shared master account cannot change its password, so it keeps this one
      await updateStaff(who.id, { password, mustChange: who.role !== "master" });
      await log(admin, "password_reset", { detail: label });
      return reply({ ok: true, login: who.login, password });
    }
    if (b.action === "active" && typeof b.active === "boolean") {
      await updateStaff(who.id, { active: b.active });
      await log(admin, b.active ? "staff_on" : "staff_off", { detail: label });
      return reply({ ok: true });
    }
    if (b.action === "role" && isStaffRole(b.role) && who.role !== "master") {
      await updateStaff(who.id, { role: b.role });
      await log(admin, "role_changed", { detail: `${label}, ${b.role}` });
      return reply({ ok: true });
    }
    return reply({ error: "Not a valid change." }, 400);
  } catch {
    return unavailable();
  }
}
