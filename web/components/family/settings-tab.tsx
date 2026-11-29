"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LiveBadge, SimBadge } from "@/components/ui/badges";
import { config } from "@/lib/config";
import type { Telemetry } from "@/lib/contract";
import { LANGS } from "@/lib/i18n";
import { cn } from "@/lib/format";
import { useLang } from "@/lib/use-lang";

export type TextSize = "normal" | "large" | "larger";
export const TEXT_SCALE: Record<TextSize, string> = { normal: "100%", large: "112.5%", larger: "125%" };

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid rounded-2xl bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn("min-h-12 rounded-xl px-1 text-base", value === o.id ? "bg-surface font-bold shadow-sm" : "font-semibold text-ink-soft")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsTab({
  textSize,
  onTextSize,
  telemetry,
  online,
}: {
  textSize: TextSize;
  onTextSize: (s: TextSize) => void;
  telemetry: Telemetry | null;
  online: boolean;
}) {
  const { t, lang, setLang } = useLang();
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const setTheme = (d: boolean) => {
    setDark(d);
    document.documentElement.classList.toggle("dark", d);
    try {
      localStorage.setItem("tg-theme", d ? "dark" : "light");
    } catch {}
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-6">
      <h1 className="m-0 pt-6 text-[1.875rem] font-extrabold tracking-tight">{t("settingsTitle")}</h1>

      <section className="flex flex-col gap-2.5 rounded-3xl bg-surface p-4">
        <h2 className="m-0 text-base font-bold">{t("language")}</h2>
        <Segmented value={lang} label={t("language")} onChange={setLang} options={LANGS.map((l) => ({ id: l.id, label: l.native }))} />
        <h2 className="m-0 mt-2 text-base font-bold">{t("textSize")}</h2>
        <Segmented
          value={textSize}
          label={t("textSize")}
          onChange={onTextSize}
          options={[
            { id: "normal", label: t("sizeNormal") },
            { id: "large", label: t("sizeLarge") },
            { id: "larger", label: t("sizeLarger") },
          ]}
        />
        <h2 className="m-0 mt-2 text-base font-bold">{t("theme")}</h2>
        <Segmented
          value={dark ? "dark" : "light"}
          label={t("theme")}
          onChange={(v) => setTheme(v === "dark")}
          options={[
            { id: "light", label: t("light") },
            { id: "dark", label: t("dark") },
          ]}
        />
      </section>

      <section className="flex flex-col gap-1 rounded-3xl bg-surface p-4">
        <h2 className="m-0 mb-2 text-base font-bold">{t("device")}</h2>
        <Row label="ID" value={config.deviceId} />
        <Row label={t("status")} value={online ? t("online") : t("offline")} />
        <Row label={t("firmware")} value={telemetry?.fw ?? "–"} />
        <Row label={t("sensor")} value={telemetry?.sensor ?? "–"} />
        <Link href="/device" className="mt-2 flex min-h-12 items-center justify-between rounded-2xl bg-surface-2 px-4 font-semibold text-ink no-underline">
          {t("deviceDetails")} <ChevronRight size={20} aria-hidden />
        </Link>
      </section>

      <section className="flex flex-col gap-3 rounded-3xl bg-surface p-4">
        <h2 className="m-0 text-base font-bold">{t("dataTitle")}</h2>
        <p className="m-0 flex flex-col items-start gap-1.5 text-[0.9375rem] leading-relaxed">
          <LiveBadge /> {t("dataLive")}
        </p>
        <p className="m-0 flex flex-col items-start gap-1.5 text-[0.9375rem] leading-relaxed">
          <SimBadge /> {t("dataSim")}
        </p>
        <Link href="/about-data" className="flex min-h-12 items-center justify-between rounded-2xl bg-surface-2 px-4 font-semibold text-ink no-underline">
          {t("aboutData")} <ChevronRight size={20} aria-hidden />
        </Link>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between border-b border-line last:border-0">
      <span className="text-[0.9375rem] text-ink-soft">{label}</span>
      <span className="text-[0.9375rem] font-semibold">{value}</span>
    </div>
  );
}
