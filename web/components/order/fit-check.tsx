"use client";

import { useState } from "react";
import { cn } from "@/lib/format";

const KINDS = ["Split AC", "Window AC", "Another kind"] as const;
type Kind = (typeof KINDS)[number];

function answer(kind: Kind, remote: boolean): { title: string; text: string } {
  if (!remote) return { title: "Not without a remote", text: "The puck learns from the AC’s own remote. If yours is lost, a replacement remote for your AC model can do the job." };
  if (kind === "Another kind") return { title: "Yes, if you point the remote at the AC", text: "The puck copies infrared signals, the kind most AC remotes send. Write your AC brand in the order, so we can check it before we confirm." };
  return { title: `Yes, it works with your ${kind === "Split AC" ? "split" : "window"} AC`, text: "At setup, the puck listens to your remote and learns its signals. Write your AC brand in the order, so we can check it before we confirm." };
}

/** Two questions, one clear answer: does the puck suit this AC? */
export function FitCheck() {
  const [kind, setKind] = useState<Kind | null>(null);
  const [remote, setRemote] = useState<boolean | null>(null);
  const result = kind && remote !== null ? answer(kind, remote) : null;
  return (
    <div className="flex flex-col gap-6">
      <Choice label="What kind of AC is it?" options={KINDS.map((k) => [k, k])} value={kind} onPick={setKind} />
      <Choice
        label="Do you have its remote?"
        options={[
          ["Yes", true],
          ["No", false],
        ]}
        value={remote}
        onPick={setRemote}
      />
      <div aria-live="polite" className="min-h-32 border-t-2 border-ink pt-4">
        {result ? (
          <>
            <h3 className="m-0 text-xl font-semibold">{result.title}</h3>
            <p className="m-0 mt-1 text-ink-soft">{result.text}</p>
          </>
        ) : (
          <p className="m-0 text-ink-soft">Choose above to see the answer.</p>
        )}
      </div>
    </div>
  );
}

function Choice<T extends string | boolean>({ label, options, value, onPick }: { label: string; options: [string, T][]; value: T | null; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label}>
      <p className="m-0 mb-3 text-lg font-semibold">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([name, v]) => (
          <button key={name} type="button" aria-pressed={value === v} onClick={() => onPick(v)} className={cn("btn min-h-12 px-5", value === v && "btn-main")}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
