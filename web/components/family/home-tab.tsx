"use client";

import { Droplet, Fan, Snowflake, Thermometer, WifiOff, Zap } from "lucide-react";
import { LiveBadge, OfflineBadge } from "@/components/ui/badges";
import type { Telemetry } from "@/lib/contract";
import { homeMinute, isComfortable, MODE_COLORS, peakEndMinute, tonightPlan } from "@/lib/family-model";
import { type StringKey, timeOfMinute } from "@/lib/i18n";
import { cn } from "@/lib/format";
import { useLang } from "@/lib/use-lang";
import { TempDial } from "./temp-dial";

export interface HomeTabProps {
  telemetry: Telemetry | null;
  online: boolean;
  configured: boolean;
  lastSeenMs: number | null;
  now: number;
  helpActive: boolean;
  helpAnswered: boolean | null;
  helpUntil: string;
  onOpenHelp: () => void;
  onFeelHot: () => void;
  feelHotBusy: boolean;
}

export function HomeTab(p: HomeTabProps) {
  const { t, lang } = useLang();
  const tel = p.online ? p.telemetry : null;
  const minute = homeMinute(tel, p.now);
  const hour = Math.floor(minute / 60);
  const greet = hour < 12 ? t("greetMorning") : hour < 17 ? t("greetAfternoon") : t("greetEvening");
  const fanName = (f: number) => (f >= 2 ? t("fanMed") : f === 1 ? t("fanLow") : t("fanOff"));
  const lastSeen = p.lastSeenMs ? new Date(p.lastSeenMs) : null;
  const lastSeenText = lastSeen
    ? lastSeen.toLocaleString(lang === "en" ? "en-IN" : `${lang}-IN`, { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })
    : null;

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <header className="flex items-center justify-between pt-5 pb-1">
        <div className="flex flex-col">
          <span className="text-[0.9375rem] font-medium text-ink-soft">{greet}</span>
          <h1 className="m-0 text-[1.375rem] font-bold tracking-tight">{t("room")}</h1>
        </div>
        {tel?.demo && typeof tel.minute === "number" && (
          <span className="rounded-full bg-amber/15 px-3 py-1.5 text-[0.8125rem] font-bold text-amber-ink">
            {t("demoTime", { time: timeOfMinute(tel.minute, lang) })}
          </span>
        )}
      </header>

      {p.helpActive && p.helpAnswered === null && (
        <button
          type="button"
          onClick={p.onOpenHelp}
          className="flex items-center gap-3 rounded-[20px] border border-warm/40 bg-warm-soft px-4 py-3 text-left"
        >
          <Zap size={22} className="shrink-0 text-warm" aria-hidden />
          <span className="flex flex-1 flex-col">
            <span className="text-base font-bold text-warm-ink">{t("helpBanner")}</span>
            <span className="text-sm text-warm-ink/80">{t("helpView")}</span>
          </span>
        </button>
      )}
      {p.helpActive && p.helpAnswered !== null && (
        <div className="rounded-[20px] bg-surface px-4 py-3 text-[0.9375rem] text-ink-soft" role="status">
          {p.helpAnswered ? t("helpAccepted", { time: p.helpUntil }) : t("helpDeclined")}
        </div>
      )}

      <section className="flex flex-col items-center rounded-[28px] bg-surface px-5 pt-4 pb-5 shadow-[0_1px_2px_rgba(15,26,22,0.04),0_8px_24px_rgba(15,26,22,0.06)]">
        <div className="flex w-full items-center justify-between">
          {tel ? <LiveBadge /> : <OfflineBadge />}
          {tel && (
            <span className="text-[0.8125rem] text-ink-soft">
              {t("updatedAt", { time: timeOfMinute(homeMinute(tel, (tel.ts > 1e12 ? tel.ts : tel.ts * 1000) || p.now), lang) })}
            </span>
          )}
        </div>

        {tel ? (
          <>
            <TempDial
              roomC={tel.roomC}
              label={t("roomNow")}
              sub={
                <>
                  <Droplet size={16} className="text-[#2f6f9f] dark:text-cool" aria-hidden />
                  {t("humidity", { v: Math.round(tel.roomRH) })}
                </>
              }
            />
            <div className="flex w-full flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full px-3 py-1.5 text-[0.8125rem] font-bold tracking-wide", MODE_COLORS[tel.mode])}>
                  {t(`mode_${tel.mode}` as StringKey)}
                </span>
                {tel.acOn && (
                  <span className={cn("text-[0.9375rem] font-semibold", isComfortable(tel) ? "text-brand-ink" : "text-warm-ink")}>
                    {isComfortable(tel) ? t("comfortable") : t("warm")}
                  </span>
                )}
              </div>
              <p className="m-0 text-lg leading-relaxed">
                {t(`explain_${tel.mode}` as StringKey, { set: tel.setC, until: timeOfMinute(peakEndMinute(tel.slot), lang) })}
              </p>
              {tel.acOn && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-2.5 rounded-2xl bg-surface-2 px-3.5 py-2.5">
                    <Snowflake size={22} className="shrink-0 text-brand" aria-hidden />
                    <div className="flex flex-col">
                      <span className="text-[0.8125rem] text-ink-soft">{t("acSetTo")}</span>
                      <span className="text-lg font-bold">{tel.setC} °C</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 rounded-2xl bg-surface-2 px-3.5 py-2.5">
                    <Fan size={22} className={cn("shrink-0 text-brand", tel.fan > 0 && "motion-safe:animate-spin [animation-duration:3s]")} aria-hidden />
                    <div className="flex flex-col">
                      <span className="text-[0.8125rem] text-ink-soft">{t("fan")}</span>
                      <span className="text-lg font-bold">{fanName(tel.fan)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex w-full flex-col items-center gap-3 py-8 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-2">
              <WifiOff size={30} className="text-ink-soft" aria-hidden />
            </span>
            <h2 className="m-0 text-xl font-bold">{t("offlineTitle")}</h2>
            <p className="m-0 text-base text-ink-soft">
              {!p.configured ? t("notConfigured") : lastSeenText ? t("offlineLastSeen", { time: lastSeenText }) : t("offlineNever")}
            </p>
            <p className="m-0 text-sm text-ink-soft">{t("offlinePlan")}</p>
          </div>
        )}
      </section>

      <Timeline slot={p.telemetry?.slot} minute={minute} />

      <button
        type="button"
        onClick={p.onFeelHot}
        disabled={p.feelHotBusy}
        className="flex min-h-[68px] items-center justify-center gap-3 rounded-[22px] bg-[#c2410c] px-4 text-white shadow-[0_6px_18px_rgba(194,65,12,0.32)] transition-transform active:scale-[0.98] disabled:opacity-60"
      >
        <Thermometer size={26} aria-hidden />
        <span className="flex flex-col items-start text-left">
          <span className="text-[1.3125rem] font-extrabold tracking-tight">{t("feelHot")}</span>
          <span className="text-[0.8125rem] opacity-95">{t("feelHotSub")}</span>
        </span>
      </button>
    </div>
  );
}

function Timeline({ slot, minute }: { slot: number | undefined; minute: number }) {
  const { t, lang } = useLang();
  const plan = tonightPlan(slot);
  const span = plan.end - plan.start;
  const m = minute < 4 * 60 ? minute + 1440 : minute; // just after midnight still counts as tonight
  const nowPct = m >= plan.start && m <= plan.end ? ((m - plan.start) / span) * 100 : null;
  const colors = { pre: "bg-cool", peak: "bg-brand", normal: "bg-[#a9c9ba] dark:bg-[#4e6b5f]" };
  const names = { pre: t("segPre"), peak: t("segPeak"), normal: t("segNormal") };
  return (
    <section aria-label={t("tonight")} className="flex flex-col gap-2.5 rounded-3xl bg-surface px-4 py-3.5">
      <div className="flex items-baseline justify-between">
        <span className="text-base font-bold">{t("tonight")}</span>
        <span className="text-[0.8125rem] text-ink-soft">{t("tonightRange")}</span>
      </div>
      <div className="relative">
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {plan.segments.map((s) => (
            <div key={s.key} className={colors[s.key]} style={{ flex: Math.max(0, s.to - s.from) }} />
          ))}
        </div>
        {nowPct !== null && (
          <div
            aria-hidden
            className="absolute -top-1 h-5 w-[3px] rounded bg-ink shadow-[0_0_0_2px_var(--surface)]"
            style={{ left: `calc(${nowPct}% - 1.5px)` }}
          />
        )}
      </div>
      <ol className="m-0 flex list-none justify-between gap-2 p-0 text-[0.8125rem] text-ink-soft">
        {plan.segments.map((s) => (
          <li key={s.key} className="flex flex-col">
            <span>
              <b className="text-ink">{names[s.key]}</b> {s.setC}°{s.key !== "pre" ? ` ${t("plusFan")}` : ""}
            </span>
            <span>{timeOfMinute(s.from, lang)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
