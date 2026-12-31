"use client";

import { MessageCircle, SendHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/format";
import { ContactLinks } from "./contact-links";
import { ProblemForm } from "./problem-form";
import { TrackOrder } from "./track-order";

type Form = "none" | "track" | "problem" | "contact";
type Line = { from: "you" | "saathi"; text: string; form?: Form };
export const HELP_EVENT = "tg-help";

const HELLO: Line = { from: "saathi", text: "Hello, I am Saathi. Ask me about the ThandaPuck or your order, in any language." };
// the two most important ones open their form at once, without waiting for an answer
const QUICK: { ask: string; now?: Line }[] = [
  { ask: "What does it do?" },
  { ask: "Will it work with my AC?" },
  { ask: "Where is my order?", now: { from: "saathi", text: "Type the order number and the mobile number of the order.", form: "track" } },
  { ask: "I have a problem", now: { from: "saathi", text: "I am sorry about that. Tell us what happened, and it goes to the team right away.", form: "problem" } },
];

export function HelpBox() {
  const [open, setOpen] = useState(false);
  const [talk, setTalk] = useState<Line[]>([HELLO]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(HELP_EVENT, show);
    return () => window.removeEventListener(HELP_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    // on a phone the keyboard would cover the questions
    if (matchMedia("(pointer: fine)").matches) input.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  useEffect(() => {
    const box = end.current;
    if (talk.length > 1) box?.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [talk, busy]);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };

  const ask = async (question: string, now?: Line) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Line[] = [...talk, { from: "you", text: q }];
    setText("");
    if (now) return setTalk([...next, now]);
    setTalk(next);
    setBusy(true);
    let line: Line;
    try {
      const res = await fetch("/api/order/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ talk: next.slice(-8).map(({ from, text }) => ({ from, text })) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const d = await res.json();
        line = { from: "saathi", text: d.answer, form: d.form };
      } else line = { from: "saathi", text: res.status === 429 ? "That was a lot of questions. Please wait a few minutes." : "I cannot answer right now. You can write to the team here.", form: res.status === 429 ? "none" : "problem" };
    } catch {
      line = { from: "saathi", text: "I cannot answer right now. Check your internet, then ask again." };
    }
    setTalk((t) => [...t, line]);
    setBusy(false);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Help: ask Saathi"
        className={cn("btn btn-main fixed right-3 bottom-[calc(var(--order-bar,0rem)+1rem)] z-40 min-h-12 rounded-full px-4 shadow-lg transition-[bottom] duration-300 md:bottom-[calc(var(--order-bar,0rem)+1.5rem)]", open && "invisible")}
      >
        <MessageCircle size={20} aria-hidden />
        Help
      </button>
      {open && (
        <section
          role="dialog"
          aria-label="Help from Saathi"
          className="order-open fixed inset-x-0 bottom-0 z-50 flex h-[min(38rem,88dvh)] flex-col overflow-hidden rounded-t-xl border border-line-strong bg-surface shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[min(38rem,calc(100dvh-7rem))] sm:w-[25rem] sm:rounded-xl"
        >
          <header className="flex items-center gap-3 border-b border-line py-2.5 pr-2 pl-5">
            <span className="min-w-0 flex-1 leading-snug">
              <b className="block text-lg font-semibold">Saathi</b>
              <span className="block text-ink-soft">AI assistant for your order</span>
            </span>
            <button type="button" onClick={close} aria-label="Close the help" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-2">
              <X size={22} aria-hidden />
            </button>
          </header>
          <div ref={end} aria-live="polite" className="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-4">
            {talk.map((l, i) => (
              <div key={i} className={cn("flex flex-col gap-3", l.from === "you" ? "items-end" : "items-stretch")}>
                <p className={cn("m-0 max-w-[88%] rounded-xl px-4 py-2.5 break-words", l.from === "you" ? "bg-brand text-on-brand" : "self-start bg-surface-2")}>{l.text}</p>
                {l.form && l.form !== "none" && (
                  <div className="rounded-xl border border-line p-4">
                    {l.form === "track" && <TrackOrder group={`help-track-${i}`} />}
                    {l.form === "problem" && <ProblemForm group={`help-problem-${i}`} />}
                    {l.form === "contact" && <Person group={`help-contact-${i}`} />}
                  </div>
                )}
              </div>
            ))}
            {talk.length === 1 && (
              <div className="flex flex-wrap gap-2">
                {QUICK.map((q) => (
                  <button key={q.ask} type="button" onClick={() => ask(q.ask, q.now)} className="btn rounded-full bg-surface font-normal">
                    {q.ask}
                  </button>
                ))}
              </div>
            )}
            {busy && <p className="m-0 self-start rounded-xl bg-surface-2 px-4 py-2.5 text-ink-soft">Saathi is writing…</p>}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
            className="flex gap-2 border-t border-line p-3"
          >
            <input
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={300}
              aria-label="Your question"
              placeholder="Ask a question"
              autoComplete="off"
              enterKeyHint="send"
              className="h-12 min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-4 text-lg text-ink placeholder:text-ink-soft"
            />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="btn btn-main h-12 w-12 px-0 disabled:opacity-40">
              <SendHorizontal size={20} aria-hidden />
            </button>
          </form>
        </section>
      )}
    </>
  );
}

/** Somebody wants the team: phone and email first, then a message. */
function Person({ group }: { group: string }) {
  return (
    <div className="flex flex-col gap-4">
      <ContactLinks />
      <ProblemForm group={group} />
    </div>
  );
}
