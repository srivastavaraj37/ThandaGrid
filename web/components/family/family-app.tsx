"use client";

import { Home, IndianRupee, MessageCircle, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppRuntime } from "@/components/app-runtime";
import { LiveBadge, SimBadge } from "@/components/ui/badges";
import { config } from "@/lib/config";
import { homeMinute, homeSavings, istMinuteNow, peakEndMinute } from "@/lib/family-model";
import { timeOfMinute } from "@/lib/i18n";
import { cn, fmtInt } from "@/lib/format";
import { fetchLatestTelemetry } from "@/lib/supabase";
import { drActive, useDevice } from "@/lib/use-device";
import { LangProvider, useLang } from "@/lib/use-lang";
import { HelpSheet } from "./help-sheet";
import { HomeTab } from "./home-tab";
import { SaathiTab } from "./saathi-tab";
import { SavingsTab } from "./savings-tab";
import { SettingsTab, TEXT_SCALE, type TextSize } from "./settings-tab";
import { Welcome } from "./welcome";

type Tab = "home" | "savings" | "saathi" | "settings";

export function FamilyApp() {
  return (
    <LangProvider>
      <AppRuntime role="family" />
      <div className="min-h-dvh bg-canvas lg:flex lg:items-center lg:justify-center lg:gap-16 lg:bg-[radial-gradient(circle_at_30%_20%,var(--brand-soft),transparent_60%)] lg:py-10">
        <aside className="hidden max-w-sm flex-col gap-4 lg:flex">
          <span className="text-xs font-bold tracking-widest text-brand">THANDAGRID · FAMILY APP</span>
          <h1 className="m-0 text-4xl font-extrabold tracking-tight">Exactly what a family sees on their phone.</h1>
          <p className="m-0 text-lg leading-relaxed text-ink-soft">
            One big reading, one plain sentence, one big button. Hindi, Tamil and English, voice questions, and large text for
            older users.
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[0.9375rem]">
            <li className="flex items-center gap-2"><LiveBadge /> room readings from the real puck</li>
            <li className="flex items-center gap-2"><SimBadge /> savings from the room model</li>
          </ul>
          <div className="flex gap-3 pt-2">
            <Link href="/discom" className="font-semibold text-brand">DISCOM dashboard</Link>
            <Link href="/device" className="font-semibold text-brand">Device page</Link>
            <Link href="/" className="font-semibold text-brand">Overview</Link>
          </div>
        </aside>
        <div className="relative mx-auto min-h-dvh w-full max-w-[480px] bg-canvas lg:mx-0 lg:h-[844px] lg:min-h-0 lg:w-[390px] lg:overflow-hidden lg:rounded-[48px] lg:border-[10px] lg:border-[#0f1a16] lg:shadow-[0_30px_80px_rgba(15,26,22,0.35)]">
          <Phone />
        </div>
      </div>
    </LangProvider>
  );
}

function Phone() {
  const { t, lang, chosen, setLang } = useLang();
  const dev = useDevice();
  const [tab, setTab] = useState<Tab>("home");
  const [textSize, setTextSize] = useState<TextSize>("normal");
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpReplies, setHelpReplies] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastSeenDb, setLastSeenDb] = useState<number | null>(null);

  // text size: scales every rem on the page while the family app is open
  useEffect(() => {
    try {
      const s = localStorage.getItem("tg-text") as TextSize | null;
      if (s && s in TEXT_SCALE) setTextSize(s);
      const r = JSON.parse(localStorage.getItem("tg-help") || "{}");
      setHelpReplies(r);
    } catch {}
    if (new URLSearchParams(window.location.search).get("help") === "1") setHelpOpen(true);
  }, []);
  useEffect(() => {
    document.documentElement.style.fontSize = TEXT_SCALE[textSize];
    try {
      localStorage.setItem("tg-text", textSize);
    } catch {}
    return () => {
      document.documentElement.style.fontSize = "";
    };
  }, [textSize]);
  useEffect(() => {
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [lang]);

  // last time the real device was seen, from history, for the offline message
  useEffect(() => {
    fetchLatestTelemetry(config.deviceId)
      .then((r) => r && setLastSeenDb(new Date(r.ts).getTime()))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  const helpKey = dev.dr ? String(dev.dr.start) : "";
  const helpActive = drActive(dev.dr, dev.now);
  const helpAnswered = helpKey in helpReplies ? helpReplies[helpKey] : null;
  const helpUntil = dev.dr ? timeOfMinute(istMinuteNow(dev.dr.end * 1000), lang) : "";

  const answerHelp = async (accept: boolean) => {
    setHelpOpen(false);
    const next = { ...helpReplies, [helpKey]: accept };
    setHelpReplies(next);
    try {
      localStorage.setItem("tg-help", JSON.stringify(next));
    } catch {}
    await dev.sendCommand({ type: "EVENT_REPLY", accept });
  };

  const feelHot = async () => {
    setBusy(true);
    const ok = await dev.sendCommand({ type: "FEEL_HOT" }).catch(() => false);
    setBusy(false);
    setToast(ok ? t("feelHotSent") : t("feelHotFail"));
  };

  // facts for Saathi: only this home's state (live where marked) and simulated savings (marked)
  const facts = useMemo(() => {
    const s = homeSavings();
    const tel = dev.online ? dev.telemetry : null;
    const lines = [
      `Time now: ${timeOfMinute(homeMinute(tel, dev.now), "en")}${tel?.demo ? " (device demo clock)" : ""}`,
    ];
    if (tel) {
      lines.push(
        `LIVE room temperature: ${tel.roomC} °C (sensor ${tel.sensor}${tel.sensor === "DHT11" ? ", whole degrees only" : ""})`,
        `LIVE room humidity: ${Math.round(tel.roomRH)}%`,
        `LIVE AC: ${tel.acOn ? `on, set to ${tel.setC} °C` : "off"}; fan: ${["off", "low", "medium"][tel.fan] ?? tel.fan}; mode: ${tel.mode}`,
        `This home leaves the peak setting at ${timeOfMinute(peakEndMinute(tel.slot), "en")}`,
      );
    } else {
      lines.push("The device is offline right now, so there is no live room reading. Do not guess one.");
    }
    lines.push(
      `DISCOM help request now: ${helpActive ? `yes, until ${helpUntil}; family answer: ${helpAnswered === null ? "not answered" : helpAnswered ? "accepted" : "declined"}` : "no"}`,
      `SIMULATED savings this season: about ${fmtInt(s.seasonKwhSaved)} kWh, about Rs ${fmtInt(s.seasonRs)}`,
      `SIMULATED savings this month: about ${fmtInt(s.monthKwhSaved)} kWh, about Rs ${fmtInt(s.monthRs)}${s.inSeason ? "" : " (typical May, it is outside the April to September season)"}`,
      `SIMULATED savings today: about ${s.dayKwhSaved.toFixed(1)} kWh, about Rs ${fmtInt(s.dayRs)}`,
      `Old habit used for comparison: 22 °C with the fan off`,
    );
    return lines.join("\n");
  }, [dev.online, dev.telemetry, dev.now, helpActive, helpUntil, helpAnswered]);

  const onTab = useCallback((x: Tab) => {
    setTab(x);
    document.getElementById("phone-scroll")?.scrollTo({ top: 0 });
  }, []);

  if (!chosen) return <Welcome onDone={setLang} />;

  const tabs: { id: Tab; label: string; Icon: typeof Home }[] = [
    { id: "home", label: t("navHome"), Icon: Home },
    { id: "savings", label: t("navSavings"), Icon: IndianRupee },
    { id: "saathi", label: t("navSaathi"), Icon: MessageCircle },
    { id: "settings", label: t("navSettings"), Icon: SlidersHorizontal },
  ];

  return (
    <div className="flex h-dvh flex-col lg:h-full">
      <main id="phone-scroll" className="flex-1 overflow-y-auto">
        {tab === "home" && (
          <HomeTab
            telemetry={dev.telemetry}
            online={dev.online}
            configured={dev.configured}
            lastSeenMs={dev.receivedAt ?? lastSeenDb}
            now={dev.now}
            helpActive={helpActive}
            helpAnswered={helpAnswered}
            helpUntil={helpUntil}
            onOpenHelp={() => setHelpOpen(true)}
            onFeelHot={feelHot}
            feelHotBusy={busy}
          />
        )}
        {tab === "savings" && <SavingsTab />}
        {tab === "saathi" && <SaathiTab facts={facts} />}
        {tab === "settings" && <SettingsTab textSize={textSize} onTextSize={setTextSize} telemetry={dev.telemetry} online={dev.online} />}
      </main>

      {toast && (
        <div role="status" className="absolute inset-x-4 bottom-28 z-10 rounded-2xl bg-ink px-4 py-3 text-[0.9375rem] text-canvas shadow-lg">
          {toast}
        </div>
      )}

      <nav aria-label="Main" className="grid grid-cols-4 border-t border-line bg-surface px-2 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {tabs.map(({ id, label, Icon }) => {
          const on = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTab(id)}
              aria-current={on ? "page" : undefined}
              className={cn("flex min-h-14 flex-col items-center gap-1 py-1 text-[0.8125rem]", on ? "font-bold text-brand" : "font-semibold text-ink-soft")}
            >
              <span className={cn("flex rounded-2xl px-[18px] py-1 transition-colors", on && "bg-brand-soft")}>
                <Icon size={24} strokeWidth={on ? 2.3 : 2} aria-hidden />
              </span>
              {label}
            </button>
          );
        })}
      </nav>

      <HelpSheet open={helpOpen && helpActive} untilLabel={helpUntil} onAnswer={answerHelp} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
