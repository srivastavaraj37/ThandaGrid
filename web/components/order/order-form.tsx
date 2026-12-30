"use client";

import { Check, Download, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Problem } from "@/components/discom/fields";
import { APP_FILE } from "@/lib/app-download";
import { newId } from "@/lib/new-id";
import { checkOrder, LIMITS, MAX_PUCKS, type Order, type OrderProblems } from "@/lib/order";
import { Text } from "./text-field";
import { TRACK_EVENT } from "./track-order";

const EMPTY: Order = { name: "", phone: "", address: "", city: "", pin: "", ac: "", pucks: 1 };
const NOT_SAVED = "Your order was not saved. Wait a minute, then try again. Your details are still here.";
type TextKey = Exclude<keyof Order, "pucks">;
const step = "flex h-11 w-11 items-center justify-center rounded-md transition-colors hover:bg-surface-2 disabled:opacity-35 disabled:hover:bg-transparent";

export function OrderForm() {
  const [order, setOrder] = useState(EMPTY);
  const [problems, setProblems] = useState<OrderProblems>({});
  const [number, setNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const id = useRef("");
  const form = useRef<HTMLFormElement>(null);

  // The Order button in the top menu leads to #order and opens the address part.
  useEffect(() => {
    if (location.hash === "#order") setOpen(true);
    const click = (e: MouseEvent) => (e.target as Element).closest?.('a[href="#order"]') && setOpen(true);
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);

  const set = (key: TextKey) => (value: string) => {
    setOrder((o) => ({ ...o, [key]: value }));
    setProblems((p) => ({ ...p, [key]: undefined }));
  };
  const field = (key: TextKey) => ({ name: key, value: order[key], onValue: set(key), problem: problems[key] });
  const count = (by: number) => setOrder((o) => ({ ...o, pucks: Math.min(MAX_PUCKS, Math.max(1, o.pucks + by)) }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!open) return setOpen(true);
    const found = checkOrder(order);
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) return form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    // the same id on a second try, so a lost answer never makes two orders
    id.current ||= newId();
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/api/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...order, id: id.current }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) setNumber((await res.json()).number);
      else setFailed(res.status === 429 ? "Too many orders at the moment. Wait a few minutes, then try again." : NOT_SAVED);
    } catch {
      setFailed(NOT_SAVED);
    }
    setBusy(false);
  };
  const again = () => {
    id.current = "";
    setOrder(EMPTY);
    setNumber(null);
    setOpen(false);
  };

  if (number) return <Received order={order} number={number} onAgain={again} />;
  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Order a ThandaPuck" className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4 border-y border-line py-4">
        <span id="pucks-label" className="leading-snug">
          <b className="block font-semibold">ThandaPucks</b>
          <span className="text-ink-soft">One for each AC</span>
        </span>
        <div role="group" aria-labelledby="pucks-label" className="flex items-center rounded-lg border border-line-strong">
          <button type="button" onClick={() => count(-1)} disabled={order.pucks === 1} aria-label="One less" className={step}>
            <Minus size={18} aria-hidden />
          </button>
          <output aria-live="polite" className="w-9 text-center text-xl font-semibold tabular-nums">
            {order.pucks}
          </output>
          <button type="button" onClick={() => count(1)} disabled={order.pucks === MAX_PUCKS} aria-label="One more" className={step}>
            <Plus size={18} aria-hidden />
          </button>
        </div>
      </div>
      {open && (
        <div className="order-open flex flex-col gap-5">
          <h2 className="m-0 text-2xl leading-tight font-semibold">Where should it go?</h2>
          <Text label="Name" autoFocus autoComplete="name" maxLength={LIMITS.name} {...field("name")} />
          <Text label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" maxLength={LIMITS.phone} {...field("phone")} />
          <Text label="House, street and area" long autoComplete="street-address" maxLength={LIMITS.address} {...field("address")} />
          <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
            <Text label="City or town" autoComplete="address-level2" maxLength={LIMITS.city} {...field("city")} />
            <Text label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={LIMITS.pin} {...field("pin")} />
          </div>
          <Text label="AC brand and size (optional)" placeholder="For example, LG 1.5 ton" autoComplete="off" maxLength={LIMITS.ac} {...field("ac")} />
        </div>
      )}
      <div>
        {failed && (
          <div className="mb-4">
            <Problem>{failed}</Problem>
          </div>
        )}
        <button type="submit" disabled={busy} className="btn btn-main btn-go min-h-14 w-full text-lg disabled:opacity-60">
          {busy ? "Placing your order…" : open ? "Place order request" : "Order a ThandaPuck"}
        </button>
        <p className="m-0 mt-3 text-ink-soft">
          {open ? "We use your details only to confirm and deliver this order." : "No payment now. We contact you to confirm the delivery."}
        </p>
      </div>
    </form>
  );
}

function Received({ order, number, onAgain }: { order: Order; number: string; onAgain: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
    title.current?.scrollIntoView({ block: "center" });
  }, []);
  const rows = [
    ["Order number", number],
    ["ThandaPucks", String(order.pucks)],
    ["Name", order.name],
    ["Mobile number", order.phone],
    ["Address", `${order.address}, ${order.city}, ${order.pin}`],
    ...(order.ac.trim() ? [["AC", order.ac]] : []),
  ];
  return (
    <section aria-labelledby="received-title" className="flex flex-col gap-5">
      <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--switch-on)] text-white">
        <Check size={30} strokeWidth={2.5} />
      </span>
      <div>
        <h2 id="received-title" ref={title} tabIndex={-1} className="m-0 text-2xl leading-tight font-semibold outline-none! sm:text-3xl">
          We have your order request
        </h2>
        <p className="m-0 mt-2 text-ink-soft">Keep the order number. We will contact you on your mobile number to confirm the delivery date.</p>
      </div>
      <dl className="m-0">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-x-6 border-t border-line py-3 sm:grid-cols-[9rem_1fr]">
            <dt className="font-semibold">{k}</dt>
            <dd className="m-0 break-words text-ink-soft">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-3">
        <a href="#track" onClick={() => window.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail: { number, phone: order.phone } }))} className="btn btn-main">
          Track this order
        </a>
        <a href={APP_FILE} download className="btn">
          <Download size={18} strokeWidth={2.25} aria-hidden />
          Get the app for Android
        </a>
        <button type="button" onClick={onAgain} className="btn">
          Place another order
        </button>
      </div>
    </section>
  );
}
