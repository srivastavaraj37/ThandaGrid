"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { apiUrl } from "@/lib/config";

/** One-click plain-English feeder summary from Gemini, generated only from the numbers passed in. */
export function BriefCard({ numbers }: { numbers: Record<string, string | number | boolean> }) {
  const [text, setText] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "off" | "error">("idle");
  const [shown, setShown] = useState(false);

  const run = async () => {
    setState("busy");
    try {
      const res = await fetch(apiUrl("/api/brief"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numbers }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.error === "not-configured") return setState("off");
      if (!res.ok || !data.text) return setState("error");
      setText(data.text);
      setUnverified(data.unverified ?? []);
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <section aria-labelledby="brief-title" className="mt-12 flex flex-col gap-3 border-t border-line pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brief-title" className="m-0 text-2xl font-semibold">
          A short written brief
        </h2>
        <button
          type="button"
          onClick={run}
          disabled={state === "busy"}
          className="btn disabled:opacity-60"
        >
          {state === "busy" ? "Writing…" : text ? "Write again" : "Write today's brief"}
        </button>
      </div>
      <p className="m-0 text-base text-ink-soft">
        Gemini writes it from the numbers on this page and nothing else. If it uses any other number, we flag it.
      </p>
      {state === "off" && <p className="m-0 rounded-md bg-surface-2 px-4 py-3 text-base text-ink-soft">The AI brief is not switched on in this build (no Gemini key on the server).</p>}
      {state === "error" && <p className="m-0 rounded-md bg-surface-2 px-4 py-3 text-base text-ink-soft">Could not write the brief just now. Please try again.</p>}
      {text && (
        <div className="flex flex-col gap-2">
          <p className="m-0 rounded-md bg-surface-2 px-4 py-3.5 text-base leading-relaxed whitespace-pre-line">{text}</p>
          {unverified.length > 0 && (
            <p className="m-0 flex items-start gap-1.5 text-base text-warm-ink">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
              Check before sharing: these numbers are not in the on-screen figures: {unverified.join(", ")}.
            </p>
          )}
        </div>
      )}
      <button type="button" onClick={() => setShown((s) => !s)} aria-expanded={shown} className="link min-h-11 self-start">
        {shown ? "Hide the numbers sent to the AI" : "Show the numbers sent to the AI"}
      </button>
      {shown && (
        <pre className="m-0 overflow-x-auto rounded-md bg-surface-2 p-3 text-base leading-relaxed">{JSON.stringify(numbers, null, 2)}</pre>
      )}
    </section>
  );
}
