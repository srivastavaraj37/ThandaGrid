"use client";

import { Check, Snowflake } from "lucide-react";
import { useState } from "react";
import { type Lang, LANGS, translate } from "@/lib/i18n";
import { cn } from "@/lib/format";

export function Welcome({ onDone }: { onDone: (l: Lang) => void }) {
  const [pick, setPick] = useState<Lang>("hi");
  return (
    <div className="relative flex min-h-full flex-col overflow-hidden bg-[#0e5e45] text-white">
      <div aria-hidden className="absolute -top-24 -right-32 h-[360px] w-[360px] rounded-full border-[56px] border-white/5" />
      <div aria-hidden className="absolute -top-2 -right-10 h-[200px] w-[200px] rounded-full border-[28px] border-[#8ed9b4]/15" />
      <div className="relative flex flex-col gap-5 px-7 pt-14 pb-8">
        <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-white">
          <Snowflake size={34} className="text-[#0e5e45]" aria-hidden />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="m-0 text-[2.5rem] leading-none font-extrabold tracking-tight">ThandaGrid</h1>
          <p className="m-0 text-xl font-medium text-[#cfebdd]">{translate(pick, "tagline")}</p>
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-3 rounded-t-[32px] bg-surface px-5 pt-7 pb-8 text-ink">
        <h2 className="mx-1 my-0 text-xl font-bold">{translate(pick, "chooseLang")}</h2>
        <div role="radiogroup" aria-label="Language" className="flex flex-col gap-3">
          {LANGS.map((l) => {
            const on = l.id === pick;
            return (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={on}
                lang={l.id}
                onClick={() => setPick(l.id)}
                className={cn(
                  "flex min-h-[76px] items-center justify-between rounded-[20px] border-2 px-5 text-left transition-colors",
                  on ? "border-brand bg-brand-soft" : "border-line hover:border-line-strong",
                )}
              >
                <span className="flex flex-col">
                  <span className="text-2xl font-bold">{l.native}</span>
                  <span className="text-sm text-ink-soft" lang="en">
                    {l.english}
                  </span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full",
                    on ? "bg-brand text-on-brand" : "border-2 border-line-strong",
                  )}
                >
                  {on && <Check size={16} strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onDone(pick)}
          className="mt-2 h-[60px] rounded-[20px] bg-brand text-[1.1875rem] font-bold text-on-brand hover:bg-brand-hover"
        >
          {translate(pick, "continue")}
        </button>
        <span className="text-center text-sm text-ink-soft">{translate(pick, "changeLater")}</span>
      </div>
    </div>
  );
}
