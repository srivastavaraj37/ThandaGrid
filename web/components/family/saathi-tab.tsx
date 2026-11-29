"use client";

import { AlertTriangle, MessageCircle, Mic, Send, ShieldCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiUrl } from "@/lib/config";
import { cn } from "@/lib/format";
import { useLang } from "@/lib/use-lang";

interface Msg {
  role: "user" | "saathi";
  text: string;
  unverified?: boolean;
  error?: boolean;
}

// Minimal typing for the Web Speech API (not in TypeScript's DOM lib everywhere)
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: { 0: { 0: { transcript: string } } } }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

export function SaathiTab({ facts }: { facts: string }) {
  const { t, lang, speechLang } = useLang();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [off, setOff] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    setCanSpeak(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [msgs, busy]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    try {
      const res = await fetch(apiUrl("/api/saathi"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, lang, facts }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.error === "not-configured") {
        setOff(true);
        setMsgs((m) => [...m, { role: "saathi", text: t("saathiOff"), error: true }]);
      } else if (!res.ok || !data.answer) {
        setMsgs((m) => [...m, { role: "saathi", text: t("saathiError"), error: true }]);
      } else {
        setMsgs((m) => [...m, { role: "saathi", text: data.answer, unverified: (data.unverified?.length ?? 0) > 0 }]);
      }
    } catch {
      setMsgs((m) => [...m, { role: "saathi", text: t("saathiError"), error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const listen = () => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = speechLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => void ask(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const speak = (text: string) => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = speechLang;
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  };

  const suggestions = [t("saathiQ1"), t("saathiQ2"), t("saathiQ3")];

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex items-center gap-3 px-4 pt-5 pb-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand">
          <MessageCircle size={26} className="text-on-brand" aria-hidden />
        </span>
        <div className="flex flex-col">
          <h1 className="m-0 text-2xl font-extrabold tracking-tight">{t("navSaathi")}</h1>
          <span className="text-sm text-ink-soft">{t("saathiSub")}</span>
        </div>
      </header>
      <div className="mx-4 flex items-center gap-2 rounded-[14px] bg-brand-soft px-3 py-2.5 text-brand-ink">
        <ShieldCheck size={18} className="shrink-0" aria-hidden />
        <span className="text-sm leading-snug">{t("saathiGrounded")}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3.5 px-4 pt-4 pb-3" aria-live="polite">
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="max-w-[80%] self-end rounded-[22px] rounded-br-md bg-brand px-4 py-3 text-lg leading-snug text-on-brand">
              {m.text}
            </div>
          ) : (
            <div key={i} className="flex max-w-[90%] flex-col gap-2 self-start">
              <div className={cn("rounded-[22px] rounded-bl-md bg-surface px-4 py-3.5 text-lg leading-relaxed shadow-sm", m.error && "text-ink-soft")}>
                {m.text}
              </div>
              {m.unverified && (
                <span className="flex items-start gap-1.5 text-[0.8125rem] text-warm-ink">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {t("saathiUnverified")}
                </span>
              )}
              {!m.error && (
                <button
                  type="button"
                  onClick={() => speak(m.text)}
                  className="flex min-h-11 items-center gap-1.5 self-start rounded-full bg-brand-soft px-3.5 text-sm font-semibold text-brand-ink"
                >
                  <Volume2 size={16} aria-hidden /> {t("saathiListen")}
                </button>
              )}
            </div>
          ),
        )}
        {busy && <div className="self-start rounded-[22px] bg-surface px-4 py-3 text-base text-ink-soft">{t("saathiThinking")}</div>}
        <div ref={endRef} />

        {msgs.length === 0 && !off && (
          <div className="mt-auto flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-soft">{t("saathiTry")}</span>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void ask(s)}
                  className="min-h-11 rounded-full border border-line bg-surface px-4 text-base font-semibold hover:border-line-strong"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="sticky bottom-0 flex items-center gap-2.5 border-t border-line bg-surface px-4 pt-3 pb-4"
      >
        <label className="flex flex-1">
          <span className="sr-only">{t("saathiPlaceholder")}</span>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={listening ? t("saathiListening") : t("saathiPlaceholder")}
            maxLength={300}
            className="h-14 w-full min-w-0 rounded-full border border-line-strong bg-surface-2 px-5 text-[1.0625rem] text-ink outline-none focus:border-brand"
          />
        </label>
        {input.trim() ? (
          <button type="submit" aria-label={t("saathiSend")} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand">
            <Send size={24} aria-hidden />
          </button>
        ) : (
          canSpeak && (
            <button
              type="button"
              onClick={listen}
              aria-label={t("saathiSpeak")}
              aria-pressed={listening}
              className={cn(
                "flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand shadow-[0_0_0_6px_color-mix(in_srgb,var(--brand)_15%,transparent)]",
                listening && "motion-safe:animate-pulse bg-warm text-white",
              )}
            >
              <Mic size={28} aria-hidden />
            </button>
          )
        )}
      </form>
    </div>
  );
}
