"use client";

import { ChevronDown, CircleStop, KeyRound, LogIn, type LucideIcon, Megaphone, ShieldAlert, TriangleAlert, UserRoundCog, UserRoundPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { discomCall } from "@/lib/discom-client";
import { canManageTeam, type DiscomRole, type DiscomUser, ROLES, STAFF_ROLES } from "@/lib/discom-roles";
import { cn } from "@/lib/format";
import { Problem } from "./fields";
import { PersonSheet, type PersonTask } from "./person-sheet";

interface Staff extends DiscomUser {
  active: boolean;
}
interface Entry {
  id: number;
  ts: string;
  login: string;
  name: string;
  action: string;
  feeder: string | null;
  detail: string | null;
}

const IST = { timeZone: "Asia/Kolkata" } as const;
const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", ...IST });
const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", ...IST });
const feeder = (f: string | null) => (f ? `Feeder ${f.slice(1)}` : "a feeder");

function sentence(e: Entry): string {
  switch (e.action) {
    case "ask":
      return `asked ${feeder(e.feeder)} homes for help`;
    case "end":
      return `ended grid help on ${feeder(e.feeder)}`;
    case "not_delivered":
      return `sent a request for ${feeder(e.feeder)}, but it could not be delivered`;
    case "sign_in":
      return "signed in";
    case "sign_in_failed":
      return "tried to sign in, wrong user ID or password";
    case "password_changed":
      return "changed their password";
    case "staff_added":
      return `added ${e.detail}`;
    case "password_reset":
      return `gave a new password to ${e.detail}`;
    case "staff_on":
      return `switched on ${e.detail}`;
    case "staff_off":
      return `switched off ${e.detail}`;
    case "role_changed":
      return `changed the role of ${e.detail}`;
    default:
      return e.action;
  }
}

const ICONS: Record<string, LucideIcon> = {
  ask: Megaphone,
  end: CircleStop,
  not_delivered: TriangleAlert,
  sign_in: LogIn,
  sign_in_failed: ShieldAlert,
  password_changed: KeyRound,
  password_reset: KeyRound,
  staff_added: UserRoundPlus,
};
const FILTERS = [
  { id: "all", label: "All", has: () => true },
  { id: "requests", label: "Requests", has: (a: string) => ["ask", "end", "not_delivered"].includes(a) },
  { id: "sign-ins", label: "Sign-ins", has: (a: string) => a.startsWith("sign_in") },
  { id: "accounts", label: "Accounts", has: (a: string) => /^(staff|password|role)_/.test(a) },
] as const;
const FIRST = 12;

/** Entries of one India day under one heading, newest day first. */
function byDay(entries: Entry[]): [string, Entry[]][] {
  const today = date.format(new Date());
  const yesterday = date.format(new Date(Date.now() - 86_400_000));
  const days = new Map<string, Entry[]>();
  for (const e of entries) {
    const d = date.format(new Date(e.ts));
    const name = d === today ? "Today" : d === yesterday ? "Yesterday" : d;
    days.set(name, [...(days.get(name) ?? []), e]);
  }
  return [...days];
}

export function Team({ me }: { me: DiscomUser }) {
  const manage = canManageTeam(me.role);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [activity, setActivity] = useState<Entry[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState<PersonTask | null>(null);

  const load = useCallback(async () => {
    const r = await discomCall<{ staff: Staff[]; activity: Entry[] }>("staff");
    if (!r.ok) return setProblem("The list could not be loaded. Reload the page.");
    setStaff(r.data.staff);
    setActivity(r.data.activity);
  }, []);
  useEffect(() => void load(), [load]);

  /** Returns the new password when the server made one, and "" for any other change that worked. */
  const change = async (body: object): Promise<string | null> => {
    setBusy(true);
    setProblem(null);
    const r = await discomCall<{ password?: string }>("staff", body);
    setBusy(false);
    if (!r.ok) {
      void load();
      setProblem(r.error || "Could not reach the server. Nothing was changed.");
      return null;
    }
    void load();
    return r.data.password ?? "";
  };
  /** Moves the control at once; the list is read again from the server right after. */
  const edit = (s: Staff, patch: { role: DiscomRole } | { active: boolean }) => {
    setStaff((list) => list && list.map((x) => (x.id === s.id ? { ...x, ...patch } : x)));
    void change({ action: "role" in patch ? "role" : "active", id: s.id, ...patch });
  };
  const open = (t: PersonTask) => {
    setProblem(null);
    setTask(t);
  };

  return (
    <div className="grid gap-x-16 gap-y-14 xl:grid-cols-[minmax(0,1fr)_25rem]">
      <section aria-label="Staff accounts">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="m-0 text-ink-soft">
            {manage ? "Everyone signs in with their own account, so every request has a name on it." : "You can see the accounts. Only an admin can change them."}
          </p>
          {manage && (
            <button type="button" onClick={() => open({ kind: "add" })} className="btn btn-main">
              <UserRoundPlus size={18} aria-hidden />
              Add a person
            </button>
          )}
        </div>
        {problem && !task && (
          <div className="mb-5">
            <Problem>{problem}</Problem>
          </div>
        )}
        {!staff && !problem && <p className="m-0 text-ink-soft">Loading…</p>}
        {staff && (
          <div role="table" aria-label="Staff accounts">
            <div role="row" className={cn(row, "border-b border-line-strong pb-2 text-ink-soft max-md:hidden")}>
              <span role="columnheader">Name</span>
              <span role="columnheader">Role</span>
              <span role="columnheader">Can sign in</span>
              <span role="columnheader" className="sr-only">
                Password
              </span>
            </div>
            {staff.map((s) => (
              <Person
                key={s.id}
                s={s}
                me={s.id === me.id}
                manage={manage}
                busy={busy}
                onRole={(role) => edit(s, { role })}
                onActive={(active) => edit(s, { active })}
                onReset={() => open({ kind: "reset", id: s.id, name: s.name, login: s.login, role: s.role })}
              />
            ))}
          </div>
        )}
      </section>

      <Activity entries={activity} />
      <PersonSheet task={task} busy={busy} problem={problem} onSend={change} onClose={() => setTask(null)} />
    </div>
  );
}

const row = "grid grid-cols-2 items-center gap-x-5 gap-y-3 md:grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_9.5rem] md:px-3";

function Person({
  s,
  me,
  manage,
  busy,
  onRole,
  onActive,
  onReset,
}: {
  s: Staff;
  me: boolean;
  manage: boolean;
  busy: boolean;
  onRole: (r: DiscomRole) => void;
  onActive: (on: boolean) => void;
  onReset: () => void;
}) {
  const edit = manage && !me;
  return (
    <div role="row" className={cn(row, "border-b border-line py-4 transition-colors md:hover:bg-surface-2")}>
      <span role="cell" className="flex min-w-0 items-center gap-3.5 max-md:col-span-2">
        <span
          aria-hidden
          data-role={s.role}
          className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg font-semibold text-white transition-[background-color,opacity]", s.active ? "bg-[var(--pass)]" : "bg-[var(--switch-off)]")}
        >
          {[...s.name][0]?.toUpperCase()}
        </span>
        <span className="min-w-0 leading-snug">
          <span className={cn("block truncate text-lg font-semibold", !s.active && "text-ink-soft")}>
            {s.name}
            {me && <span className="font-normal text-ink-soft"> (you)</span>}
          </span>
          <span className="block truncate text-ink-soft">{s.login}</span>
        </span>
      </span>
      <span role="cell">
        {edit && s.role !== "master" ? (
          <span className="relative block w-full max-w-36">
            <select
              aria-label={`Role of ${s.name}`}
              value={s.role}
              disabled={busy}
              onChange={(e) => onRole(e.target.value as DiscomRole)}
              className="h-11 w-full cursor-pointer appearance-none rounded-md border border-line-strong bg-surface pr-9 pl-3 text-ink transition-colors hover:border-ink disabled:opacity-60"
            >
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r].label}
                </option>
              ))}
            </select>
            <ChevronDown size={17} aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2" />
          </span>
        ) : (
          ROLES[s.role].label
        )}
      </span>
      <span role="cell" className="flex items-center gap-3 max-md:justify-end">
        <span aria-hidden className="text-ink-soft md:hidden">
          Can sign in
        </span>
        {edit ? (
          <input type="checkbox" role="switch" aria-label={`${s.name} can sign in`} checked={s.active} onChange={(e) => !busy && onActive(e.target.checked)} className="switch" />
        ) : s.active ? (
          "Yes"
        ) : (
          "No"
        )}
      </span>
      <span role="cell" className={cn("max-md:col-span-2", !edit && "max-md:hidden")}>
        {edit && (
          <button type="button" disabled={busy} onClick={onReset} className="btn min-h-11 w-full px-3 disabled:opacity-60">
            New password
          </button>
        )}
      </span>
    </div>
  );
}

function Activity({ entries }: { entries: Entry[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [all, setAll] = useState(false);
  const has = FILTERS.find((f) => f.id === filter)!.has;
  const found = entries.filter((e) => has(e.action));
  return (
    <section aria-labelledby="activity-title">
      <h2 id="activity-title" className="m-0 text-2xl font-semibold">
        Activity
      </h2>
      <div role="group" aria-label="Show" className="mt-2 flex gap-5 border-b border-line">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setAll(false);
            }}
            className={cn("-mb-px min-h-11 border-b-2 transition-colors", filter === f.id ? "border-ink font-semibold" : "border-transparent text-ink-soft hover:border-line-strong hover:text-ink")}
          >
            {f.label}
          </button>
        ))}
      </div>
      {found.length === 0 && <p className="m-0 mt-4 text-ink-soft">Nothing yet.</p>}
      {byDay(all ? found : found.slice(0, FIRST)).map(([day, list]) => (
        <div key={day} className="mt-5">
          <h3 className="m-0 font-semibold">{day}</h3>
          <ul className="m-0 mt-1 list-none p-0">
            {list.map((e) => {
              const Icon = ICONS[e.action] ?? UserRoundCog;
              const alarm = e.action === "sign_in_failed" || e.action === "not_delivered";
              return (
                <li key={e.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-3 py-2 leading-snug">
                  <Icon size={18} aria-hidden className={cn("mt-0.5", alarm ? "text-warm" : "text-ink-soft")} />
                  <span className="break-words">
                    <b className="font-semibold">{e.name || e.login}</b> {sentence(e)}
                  </span>
                  <time dateTime={e.ts} className="text-ink-soft">
                    {clock.format(new Date(e.ts)).toUpperCase()}
                  </time>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {!all && found.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="btn mt-4 w-full">
          Show all {found.length}
        </button>
      )}
      <p className="m-0 mt-5 text-ink-soft">The last 100 entries, India time. Nobody can edit or delete them on this website.</p>
    </section>
  );
}
