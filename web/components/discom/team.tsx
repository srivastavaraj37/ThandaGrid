"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { discomCall } from "@/lib/discom-client";
import { canManageTeam, type DiscomRole, type DiscomUser, ROLES, STAFF_ROLES } from "@/lib/discom-roles";
import { cn } from "@/lib/format";
import { Field, Problem } from "./fields";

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

const select = "h-11 rounded-md border border-line-strong bg-surface px-2.5 text-ink hover:border-ink disabled:opacity-60";
const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const feeder = (f: string | null) => (f ? `Feeder ${f.slice(1)}` : "a feeder");

function sentence(e: Entry): string {
  switch (e.action) {
    case "ask":
      return `asked ${feeder(e.feeder)} homes for help`;
    case "end":
      return `ended grid help on ${feeder(e.feeder)}`;
    case "not_delivered":
      return `the request for ${feeder(e.feeder)} could not be delivered`;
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

export function Team({ me }: { me: DiscomUser }) {
  const manage = canManageTeam(me.role);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [activity, setActivity] = useState<Entry[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ login: string; password: string } | null>(null);

  const load = useCallback(async () => {
    const r = await discomCall<{ staff: Staff[]; activity: Entry[] }>("staff");
    if (!r.ok) return setProblem("The list could not be loaded. Reload the page.");
    setStaff(r.data.staff);
    setActivity(r.data.activity);
  }, []);
  useEffect(() => void load(), [load]);

  const change = async (body: object) => {
    setBusy(true);
    setProblem(null);
    const r = await discomCall<{ login?: string; password?: string }>("staff", body);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.error || "Could not reach the server. Nothing was changed.");
      return false;
    }
    if (r.data.password && r.data.login) setSecret({ login: r.data.login, password: r.data.password });
    void load();
    return true;
  };

  return (
    <div className="flex flex-col gap-14">
      <section aria-labelledby="staff-title" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="staff-title" className="m-0 text-2xl font-semibold">
            Staff
          </h2>
          {manage && !adding && (
            <button type="button" onClick={() => setAdding(true)} className="btn btn-main">
              Add a person
            </button>
          )}
        </div>
        {!manage && <p className="m-0 text-ink-soft">You can see the accounts. Only an admin can change them.</p>}
        {adding && <AddPerson busy={busy} onAdd={async (b) => (await change({ action: "add", ...b })) && setAdding(false)} onCancel={() => setAdding(false)} />}
        {problem && <Problem>{problem}</Problem>}
        {!staff && !problem && <p className="m-0 text-ink-soft">Loading…</p>}
        {staff && (
          <ul className="m-0 list-none border-t border-line p-0">
            {staff.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3.5">
                <span className={cn("min-w-0 flex-1 basis-56", !s.active && "text-ink-soft")}>
                  <span className="block truncate font-semibold">
                    {s.name}
                    {s.id === me.id && " (you)"}
                    {!s.active && ", switched off"}
                  </span>
                  <span className="block truncate text-ink-soft">{s.login}</span>
                </span>
                {manage && s.id !== me.id && s.role !== "master" ? (
                  <select
                    aria-label={`Role of ${s.name}`}
                    value={s.role}
                    disabled={busy}
                    onChange={(e) => void change({ action: "role", id: s.id, role: e.target.value })}
                    className={cn(select, "w-32")}
                  >
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLES[r].label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="w-32">{ROLES[s.role].label}</span>
                )}
                {manage && (
                  <span className="flex gap-2 md:w-[19.5rem]">
                    {s.id !== me.id && (
                      <>
                        <button type="button" disabled={busy} onClick={() => void change({ action: "reset", id: s.id })} className="btn disabled:opacity-60">
                          New password
                        </button>
                        <button type="button" disabled={busy} onClick={() => void change({ action: "active", id: s.id, active: !s.active })} className="btn disabled:opacity-60">
                          {s.active ? "Switch off" : "Switch on"}
                        </button>
                      </>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="activity-title" className="flex flex-col gap-4">
        <h2 id="activity-title" className="m-0 text-2xl font-semibold">
          Activity
        </h2>
        <p className="m-0 text-ink-soft">The last 100 entries, India time. Entries cannot be edited or deleted on this website.</p>
        <ul className="m-0 list-none border-t border-line p-0">
          {activity.map((e) => (
            <li key={e.id} className="grid gap-x-6 border-b border-line py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <time dateTime={e.ts} className="text-ink-soft">
                {when.format(new Date(e.ts))}
              </time>
              <span className="break-words">
                <b className="font-semibold">{e.name || e.login}</b> {sentence(e)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {secret && <ShowOnce {...secret} onClose={() => setSecret(null)} />}
    </div>
  );
}

function AddPerson({ busy, onAdd, onCancel }: { busy: boolean; onAdd: (b: { name: string; login: string; role: DiscomRole }) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [login, setLogin] = useState("");
  const [role, setRole] = useState<DiscomRole>("operator");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onAdd({ name, login, role });
      }}
      className="grid gap-5 rounded-lg bg-surface-2 p-5 md:grid-cols-2 md:p-6"
    >
      <Field label="Name" autoComplete="off" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      <Field label="User ID" autoComplete="off" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
      <fieldset className="m-0 border-0 p-0 md:col-span-2">
        <legend className="mb-1.5 p-0 font-semibold">What this person may do</legend>
        {STAFF_ROLES.map((r) => (
          <label key={r} className="flex min-h-10 cursor-pointer items-center gap-3">
            <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} className="h-5 w-5 accent-[var(--brand)]" />
            <span>
              <b className="font-semibold">{ROLES[r].label}.</b> {ROLES[r].about}.
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex gap-3 md:col-span-2">
        <button type="submit" disabled={busy} className="btn btn-main disabled:opacity-60">
          {busy ? "Adding…" : "Add"}
        </button>
        <button type="button" onClick={onCancel} className="btn">
          Cancel
        </button>
      </div>
    </form>
  );
}

function ShowOnce({ login, password, onClose }: { login: string; password: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="once-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg bg-surface p-6 text-ink backdrop:bg-[rgba(8,20,15,0.55)] md:p-8">
      <h2 id="once-title" className="m-0 text-2xl font-semibold">
        Give them this password
      </h2>
      <p className="m-0 mt-2 text-ink-soft">It is shown only now. Tell them in person or by phone.</p>
      <dl className="m-0 my-6 flex flex-col gap-3">
        <div>
          <dt className="text-ink-soft">User ID</dt>
          <dd className="m-0 text-lg font-semibold break-all">{login}</dd>
        </div>
        <div>
          <dt className="text-ink-soft">Password</dt>
          <dd className="m-0 text-lg font-semibold break-all select-all">{password}</dd>
        </div>
      </dl>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(password).then(
              () => setCopied(true),
              () => {},
            )
          }
          className="btn"
        >
          {copied ? "Copied" : "Copy password"}
        </button>
        <button type="button" onClick={() => ref.current?.close()} className="btn btn-main">
          Done
        </button>
      </div>
    </dialog>
  );
}
