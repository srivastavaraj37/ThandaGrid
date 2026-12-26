"use client";

import { useState } from "react";
import { discomCall } from "@/lib/discom-client";
import { Field, Problem, Rule } from "./fields";

export function PasswordForm({ login, temporary }: { login: string; temporary: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) return setProblem("The two new passwords are not the same.");
    setBusy(true);
    setProblem(null);
    const r = await discomCall("password", { current, next });
    setBusy(false);
    if (r.ok) setDone(true);
    else setProblem(r.error || "Could not reach the server. Check the internet and try again.");
  };

  if (done)
    return (
      <div className="flex max-w-md flex-col items-start gap-4">
        <p role="status" className="m-0 text-lg">
          Your new password is saved.
        </p>
        <a href="/discom/login" className="btn btn-main">
          Sign in with it
        </a>
      </div>
    );
  return (
    <form onSubmit={submit} noValidate className="flex w-full max-w-[27rem] flex-col gap-5">
      <input type="hidden" name="username" autoComplete="username" value={login} readOnly />
      <Field label={temporary ? "Temporary password" : "Current password"} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Field label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <Field label="New password again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        <Rule met={next.length >= 12}>At least 12 characters</Rule>
        <Rule met={next !== "" && next === again}>Both new passwords are the same</Rule>
      </ul>
      {problem && <Problem>{problem}</Problem>}
      <button type="submit" disabled={busy || !current || !next} className="btn btn-main min-h-13 rounded-lg text-lg disabled:opacity-60">
        {busy ? "Saving…" : "Save the password"}
      </button>
    </form>
  );
}
