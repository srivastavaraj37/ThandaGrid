"use client";

import { Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Problem } from "@/components/discom/fields";
import { cn } from "@/lib/format";
import { mobile } from "@/lib/order";
import { orderCode, STEP_KEYS, STEPS, type Tracked } from "@/lib/order-status";
import { Text } from "./text-field";

/** After an order is placed, its number and mobile number are put into the tracking form. */
export const TRACK_EVENT = "tg-track";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/** Order number and mobile number in, the steps of the order out. Used on the page and inside the help box. */
export function TrackOrder({ group, listen }: { group: string; listen?: boolean }) {
  const [number, setNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [problems, setProblems] = useState<{ number?: string; phone?: string }>({});
  const [order, setOrder] = useState<Tracked | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const look = async (n: string, p: string) => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/api/order/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number: n, phone: p }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) setOrder((await res.json()).order);
      else
        setFailed(
          res.status === 404
            ? "We found no order with this number and this mobile number. Check both."
            : res.status === 429
              ? "Too many tries. Wait a few minutes, then try again."
              : "The order cannot be loaded right now. Try again in a minute.",
        );
    } catch {
      setFailed("The order cannot be loaded right now. Try again in a minute.");
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!listen) return;
    const fill = (e: Event) => {
      const d = (e as CustomEvent<{ number: string; phone: string }>).detail;
      setNumber(d.number);
      setPhone(d.phone);
      setProblems({});
      look(d.number, d.phone);
    };
    window.addEventListener(TRACK_EVENT, fill);
    return () => window.removeEventListener(TRACK_EVENT, fill);
  }, [listen]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = {
      number: orderCode(number) ? undefined : "It looks like TG-0A1B2C.",
      phone: mobile(phone) ? undefined : "Enter the 10 digit mobile number of the order.",
    };
    setProblems(found);
    const first = found.number ? "number" : found.phone ? "phone" : null;
    if (first) return form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    look(number, phone);
  };

  if (order) return <Steps order={order} onBack={() => setOrder(null)} />;
  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Track your order" className="flex flex-col gap-4">
      <Text
        group={group}
        label="Order number"
        name="number"
        placeholder="TG-0A1B2C"
        autoComplete="off"
        maxLength={12}
        value={number}
        onValue={(v) => {
          setNumber(v);
          setProblems((p) => ({ ...p, number: undefined }));
        }}
        problem={problems.number}
      />
      <Text
        group={group}
        label="Mobile number of the order"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        maxLength={18}
        value={phone}
        onValue={(v) => {
          setPhone(v);
          setProblems((p) => ({ ...p, phone: undefined }));
        }}
        problem={problems.phone}
      />
      {failed && <Problem>{failed}</Problem>}
      <button type="submit" disabled={busy} className="btn btn-main self-start disabled:opacity-60">
        {busy ? "Looking…" : "Track my order"}
      </button>
    </form>
  );
}

function Steps({ order, onBack }: { order: Tracked; onBack: () => void }) {
  const cancelled = order.status === "cancelled";
  const at = cancelled ? -1 : STEP_KEYS.indexOf(order.status as (typeof STEP_KEYS)[number]);
  return (
    <div role="status">
      <p className="m-0">
        <b className="text-xl font-semibold">{order.number}</b>{" "}
        <span className="text-ink-soft">
          · {order.pucks} {order.pucks === 1 ? "ThandaPuck" : "ThandaPucks"}
        </span>
      </p>
      {cancelled ? (
        <p className="m-0 mt-4 flex items-start gap-3">
          <X size={22} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            <b className="block font-semibold">Cancelled</b>
            <span className="text-ink-soft">{order.times.cancelled && when(order.times.cancelled)}</span>
          </span>
        </p>
      ) : (
        <ol className="m-0 mt-5 list-none p-0">
          {STEP_KEYS.map((k, i) => {
            const done = i <= at;
            const time = order.times[k];
            return (
              <li key={k} aria-current={i === at ? "step" : undefined} className="relative flex gap-4 pb-5 last:pb-0">
                {i < STEP_KEYS.length - 1 && <span aria-hidden className={cn("absolute top-7 bottom-0 left-[0.8125rem] w-0.5", i < at ? "bg-[var(--switch-on)]" : "bg-line")} />}
                <span aria-hidden className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2", done ? "border-[var(--switch-on)] bg-[var(--switch-on)] text-white" : "border-line-strong")}>
                  {done && <Check size={16} strokeWidth={3} />}
                </span>
                <span className="leading-snug">
                  <b className={cn("block", done ? "font-semibold" : "font-normal text-ink-soft")}>{STEPS[k].label}</b>
                  {i === at && <span className="block text-ink-soft">{STEPS[k].about}</span>}
                  {done && time && <span className="block text-ink-soft">{when(time)}</span>}
                  <span className="sr-only">{done ? "(done)" : "(not yet)"}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" onClick={onBack} className="btn mt-6">
        Track another order
      </button>
    </div>
  );
}
