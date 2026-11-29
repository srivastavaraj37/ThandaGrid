"use client";

import { Check, Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { SimBadge } from "@/components/ui/badges";
import { homeSavings } from "@/lib/family-model";
import { MONTH_NAMES } from "@/lib/i18n";
import { cn, fmtInt } from "@/lib/format";
import { useLang } from "@/lib/use-lang";

type Period = "today" | "month" | "season";

export function SavingsTab() {
  const { t, lang } = useLang();
  const s = useMemo(() => homeSavings(), []);
  const [period, setPeriod] = useState<Period>("season");
  const [shared, setShared] = useState(false);

  const view = {
    today: { label: t("savedToday"), rs: s.dayRs, kwh: s.dayKwhSaved },
    month: { label: t("savedMonth"), rs: s.monthRs, kwh: s.monthKwhSaved },
    season: { label: t("savedSeason"), rs: s.seasonRs, kwh: s.seasonKwhSaved },
  }[period];
  const kwhText = view.kwh < 10 ? view.kwh.toFixed(1) : fmtInt(view.kwh);

  const share = async () => {
    const text = t("shareText", { kwh: fmtInt(s.seasonKwhSaved) });
    try {
      if (navigator.share) await navigator.share({ title: "ThandaGrid", text });
      else {
        await navigator.clipboard.writeText(text);
        setShared(true);
      }
    } catch {}
  };

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <header className="flex flex-col gap-3.5 pt-6 pb-1">
        <h1 className="m-0 text-[1.875rem] font-extrabold tracking-tight">{t("savingsTitle")}</h1>
        <div role="tablist" aria-label={t("savingsTitle")} className="grid grid-cols-3 rounded-2xl bg-surface-2 p-1">
          {(["today", "month", "season"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={period === k}
              onClick={() => setPeriod(k)}
              className={cn(
                "h-11 rounded-xl text-base transition-colors",
                period === k ? "bg-surface font-bold text-ink shadow-sm" : "font-semibold text-ink-soft",
              )}
            >
              {t(k)}
            </button>
          ))}
        </div>
      </header>

      <section className="flex flex-col gap-3.5 rounded-[28px] bg-surface p-5">
        <div className="flex items-center justify-between">
          <span className="text-[0.9375rem] font-medium text-ink-soft">{view.label}</span>
          <SimBadge />
        </div>
        <span className="text-[3.25rem] leading-none font-black tracking-[-0.04em]" aria-live="polite">
          Rs {fmtInt(view.rs)}
        </span>
        <span className="text-base leading-relaxed">{t("savingsNote", { kwh: kwhText })}</span>
        {period !== "season" && !s.inSeason && (
          <span className="text-sm text-ink-soft">{t("typicalDay", { month: MONTH_NAMES[lang][s.monthIndex] })}</span>
        )}
        <figure className="m-0 flex flex-col gap-2.5">
          <figcaption className="text-sm font-bold">{t("energyChart")}</figcaption>
          <Bar label={t("oldHabit")} kwh={s.baseSeasonKwh} pct={100} className="bg-line-strong" />
          <Bar label={t("withTg")} kwh={s.tgSeasonKwh} pct={(s.tgSeasonKwh / s.baseSeasonKwh) * 100} className="bg-brand" strong />
        </figure>
      </section>

      <section aria-label={t("wrappedTag")} className="relative flex flex-col gap-3.5 overflow-hidden rounded-[28px] bg-hero px-5 py-5 text-white">
        <div aria-hidden className="absolute -top-16 -right-16 h-52 w-52 rounded-full bg-[#12a06b] opacity-35" />
        <div aria-hidden className="absolute top-[70px] right-8 h-24 w-24 rounded-full bg-[#f59e0b] opacity-25" />
        <div className="relative flex items-center justify-between">
          <span className="text-[0.8125rem] font-extrabold tracking-[0.12em] text-[#8ed9b4]">{t("wrappedTag")} 2026</span>
          <SimBadge className="border-white/50 bg-white/5 text-white" />
        </div>
        <p className="relative m-0 text-[1.625rem] leading-tight font-extrabold tracking-tight">{t("wrappedLine")}</p>
        <div className="relative grid grid-cols-3 gap-2">
          <Tile value={`${fmtInt(s.hotHours)} h`} label={t("tooHot")} />
          <Tile value={`${fmtInt(s.co2Kg)} kg`} label={t("co2")} />
          <Tile value={`${fmtInt(s.waterL)} L`} label={t("water")} />
        </div>
        <button
          type="button"
          onClick={share}
          className="relative flex h-[52px] items-center justify-center gap-2 rounded-2xl bg-white text-[1.0625rem] font-extrabold text-[#0a3d2e]"
        >
          {shared ? <Check size={20} aria-hidden /> : <Share2 size={20} aria-hidden />} {t("share")}
        </button>
      </section>
    </div>
  );
}

function Bar({ label, kwh, pct, className, strong }: { label: string; kwh: number; pct: number; className: string; strong?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm text-ink-soft">
        <span>{label}</span>
        <span className={cn("font-bold", strong ? "text-brand-ink" : "text-ink")}>{fmtInt(kwh)} kWh</span>
      </div>
      <div className="h-3.5 rounded-full bg-surface-2">
        <div className={cn("h-full rounded-full", className)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-white/10 px-2.5 py-3">
      <span className="text-[1.375rem] font-black">{value}</span>
      <span className="text-xs leading-snug text-[#cfebdd]">{label}</span>
    </div>
  );
}
