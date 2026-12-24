import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/format";

export const metadata: Metadata = {
  title: "About the data",
  description: "Every data source in ThandaGrid, marked real, sample or simulated, and the model assumptions.",
};

type Kind = "real" | "sample" | "simulated";

const SOURCES: { name: string; kind: Kind; what: string; where: string }[] = [
  {
    name: "ThandaPuck (our breadboard device)",
    kind: "real",
    what: "Room temperature and humidity from a real DHT11 sensor (1 °C steps), the AC setting and mode chosen by the firmware, events. Stored exactly as sent, never edited or smoothed. If the device is offline, the app says so; it never fills the gap.",
    where: "Family app, Device page, Feeder 1 row on the DISCOM dashboard",
  },
  {
    name: "Family app Demo puck",
    kind: "simulated",
    what: "When no ThandaPuck is connected, the family app runs a demo puck: the real comfort rules (the same code as the firmware) against a simulated room. Home shows a Demo puck label and note; Savings are model estimates marked Simulated.",
    where: "Family app (/home)",
  },
  {
    name: "Open-Meteo weather forecast",
    kind: "real",
    what: "Tomorrow's forecast maximum and minimum temperature for Delhi (free API, model output from national weather services). Real third-party forecast data, not a measurement.",
    where: "DISCOM peak forecast",
  },
  {
    name: "Room model (simulation/roomsim.py, ported to TypeScript)",
    kind: "simulated",
    what: "Two-node thermal model of a 12 × 12 ft bedroom with a 1.5 ton inverter split AC. Calibrated so the baseline uses about 1,000 kWh a season, the BEE label energy of a 3 star 1.5 ton inverter AC. The TypeScript port matches the Python to within 0.0001%.",
    where: "Savings in the Family app, Simulation lab, every simulated home",
  },
  {
    name: "Simulated feeders (simulation/feeder.py, ported)",
    kind: "simulated",
    what: "Feeder 1: 1,000 homes on a Delhi feeder, each with its own room size, preferred setting (18 to 24 °C) and switch-on time. Feeders 2 and 3: 640 and 320 homes built the same way with other random seeds. Seeded, so results repeat.",
    where: "DISCOM dashboard",
  },
  {
    name: "OpenDSS power flow (simulation/dss_feeder.py)",
    kind: "simulated",
    what: "Feeder 1 solved on an 11 kV feeder with 4 × 400 kVA transformers, minute by minute: worst transformer loading 77% → 67%, line losses about 30% lower with ThandaGrid.",
    where: "Feeder 1 loading definition, deck",
  },
  {
    name: "City climate (monthly mean max and min, April to September)",
    kind: "sample",
    what: "Approximate monthly normals for Delhi, Ahmedabad, Chennai and Kolkata, entered by hand from IMD climate normals. One typical day per month, not real weather for a given year.",
    where: "Room model, feeders",
  },
  {
    name: "Field study (Gokarakonda et al., Energies 2023)",
    kind: "sample",
    what: "Published result: 28 °C with a ceiling fan felt as comfortable as 24 °C and used about 44% less power in Indian homes. Used as the comfort basis and compared against our model in the Lab (our model gives less: 23 to 26%).",
    where: "Comfort rules, Simulation lab validation",
  },
  {
    name: "Tariff, rewards and emission factors",
    kind: "sample",
    what: "Rs 7 per kWh (typical slab for an AC home). Reward rate Rs 5 per kWh saved in the peak (placeholder; the DISCOM sets it). 0.71 kg CO2 per kWh (grid average, CEA CO2 Baseline Database, Central Electricity Authority) and 3.0 litres of power plant water per kWh (from the figures in our deck).",
    where: "Rupee savings, reward column, Summer Wrapped card",
  },
];

const ASSUMPTIONS = [
  "Baseline family: AC from 6 PM to 7 AM at 22 °C with the fan off (Lab lets you pick 18 to 24 °C).",
  "ThandaGrid: pre-cool 25 °C from 5:30 PM, 27 °C with the fan, 28 °C from 7 to 11 PM, return spread over 45 minutes.",
  "Comfort limit: room above 28 °C with a fan (26 °C without) while the family is in the room counts as too warm.",
  "Ceiling fan: 60 W at low speed, 75 W at medium (medium is our assumption, used by the comfort guard and during a DISCOM request).",
  "AC: 5.3 kW cooling at 35 °C outside, lowest stable output 30%, COP 3.6 at 35 °C outside and 27 °C inside, changing with temperature.",
  "Feeder loading = (AC load + normal house load) / 0.95 power factor / transformer kVA. House load from dss_feeder.py.",
  "Published feeder numbers (746 kW → 509 kW, 31.7%) are the peak of the 9 minute average from 7 to 11 PM, as in our analysis scripts.",
  "A DISCOM event holds 28 °C from 6:30 PM to midnight (each home ends within its 45 min slot) and only turns the ceiling fan up, from low to medium; the AC stays at 28 °C. Simulated on a hot May day in Delhi, Feeder 1: about 16 kW lower at 6:30 to 7 PM and 15 to 19 kW lower from 11 PM to 1 AM; about 16 kW higher from 7 to 11 PM, where the AC setting is already 28 °C and the faster fans draw a little more. The saving comes from holding 28 °C longer; the fan keeps the warmer room comfortable. Minute by minute there is a short bump of up to 40 kW around 7 PM and a small catch-up of up to 13 kW after 12:45 AM. Energy from 6:30 PM to midnight is about the same. Comfort hours unchanged. Source: web/scripts/sim-event-alt.ts.",
  "Simulated homes do not model people pressing their remote or declining a DISCOM request.",
  "AI text (Saathi, feeder brief) is generated by Gemini only from the numbers we pass it; any other number is flagged on screen.",
];

const KIND_STYLE: Record<Kind, string> = {
  real: "bg-brand-soft text-brand-ink",
  sample: "bg-amber/15 text-amber-ink",
  simulated: "border border-dashed border-sim-line bg-sim-soft text-sim",
};

export default function AboutDataPage() {
  return (
    <div className="min-h-dvh bg-canvas pb-12">
      <header className="sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <Link href="/" aria-label="Back to overview" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface">
              <ArrowLeft size={22} aria-hidden />
            </Link>
            <div className="flex flex-col">
              <span className="text-xs font-bold tracking-widest text-brand">THANDAGRID</span>
              <h1 className="m-0 text-xl font-extrabold tracking-tight">About the data</h1>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 pt-5">
        <p className="m-0 max-w-3xl text-lg leading-relaxed">
          ThandaGrid has <b>one real device</b>. Everything else, the 1,960 homes on three feeders, the season results and the other
          cities, is <b>simulation</b>, and the app marks it that way everywhere.
        </p>
        <div className="flex flex-wrap gap-2 text-sm">
          {(["real", "sample", "simulated"] as Kind[]).map((k) => (
            <span key={k} className={cn("rounded-lg px-2.5 py-1 font-bold tracking-wide uppercase", KIND_STYLE[k])}>
              {k}
            </span>
          ))}
          <span className="self-center text-ink-soft">real = measured or live third-party data · sample = published or typical values · simulated = model output</span>
        </div>

        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {SOURCES.map((s) => (
            <li key={s.name} className="flex flex-col gap-2 rounded-[22px] bg-surface p-4 md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-base font-extrabold">{s.name}</h2>
                <span className={cn("rounded-lg px-2.5 py-1 text-xs font-bold tracking-wide uppercase", KIND_STYLE[s.kind])}>{s.kind}</span>
              </div>
              <p className="m-0 text-[0.9375rem] leading-relaxed">{s.what}</p>
              <p className="m-0 text-sm text-ink-soft">Used in: {s.where}</p>
            </li>
          ))}
        </ul>

        <section className="flex flex-col gap-3 rounded-[22px] bg-surface p-4 md:p-5">
          <h2 className="m-0 text-lg font-extrabold">Model assumptions</h2>
          <ul className="m-0 flex flex-col gap-2 pl-5 text-[0.9375rem] leading-relaxed">
            {ASSUMPTIONS.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
