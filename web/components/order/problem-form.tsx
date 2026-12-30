"use client";

import { useRef, useState } from "react";
import { Problem } from "@/components/discom/fields";
import { newId } from "@/lib/new-id";
import { checkTrouble, type Trouble, TROUBLE_LIMITS, type TroubleProblems } from "@/lib/problem";
import { Text } from "./text-field";

const NOT_SENT = "Your message was not sent. Wait a minute, then try again. Your words are still here.";

export function ProblemForm({ group }: { group: string }) {
  const [t, setT] = useState<Trouble>({ phone: "", order: "", text: "" });
  const [problems, setProblems] = useState<TroubleProblems>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [number, setNumber] = useState<string | null>(null);
  const id = useRef("");
  const form = useRef<HTMLFormElement>(null);
  const field = (key: keyof Trouble) => ({
    group,
    name: key,
    value: t[key],
    maxLength: TROUBLE_LIMITS[key],
    problem: problems[key],
    onValue: (v: string) => {
      setT((o) => ({ ...o, [key]: v }));
      setProblems((p) => ({ ...p, [key]: undefined }));
    },
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = checkTrouble(t);
    setProblems(found);
    const first = (["text", "phone", "order"] as const).find((k) => found[k]);
    if (first) return form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    id.current ||= newId();
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/api/order/problem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...t, id: id.current }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) setNumber((await res.json()).number);
      else setFailed(res.status === 429 ? "Too many messages at the moment. Wait a few minutes, then try again." : NOT_SENT);
    } catch {
      setFailed(NOT_SENT);
    }
    setBusy(false);
  };

  if (number)
    return (
      <div role="status">
        <p className="m-0 text-xl font-semibold">The team has your message</p>
        <p className="m-0 mt-1 text-ink-soft">
          Your number is <b className="text-ink">{number}</b>. We contact you on {t.phone}.
        </p>
      </div>
    );
  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Tell us about a problem" className="flex flex-col gap-4">
      <Text label="What went wrong?" long {...field("text")} />
      <Text label="Your mobile number" type="tel" inputMode="tel" autoComplete="tel" {...field("phone")} />
      <Text label="Order number (optional)" placeholder="TG-0A1B2C" autoComplete="off" {...field("order")} />
      {failed && <Problem>{failed}</Problem>}
      <button type="submit" disabled={busy} className="btn btn-main self-start disabled:opacity-60">
        {busy ? "Sending…" : "Send to the team"}
      </button>
    </form>
  );
}
