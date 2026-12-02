import { ArrowRight, Cloud, Code2, Cpu, Database, FlaskConical, LayoutDashboard, PlayCircle, Smartphone } from "lucide-react";
import Link from "next/link";
import { SimBadge } from "@/components/ui/badges";
import { ThemeToggle } from "@/components/theme-toggle";
import { config, isDiscomApp } from "@/lib/config";
import { DiscomApp } from "@/components/discom/discom-app";

const PARTS = [
  {
    Icon: Cpu,
    title: "ThandaPuck",
    text: "A Rs 650 device near any split AC. Reads the room, sends commands like a normal remote, and hears the family's own remote. The comfort rules run on the device, even without Wi-Fi.",
  },
  {
    Icon: Cloud,
    title: "ThandaGrid cloud",
    text: "Fleet scheduler that spreads the 11 PM return over 45 minutes, DISCOM help requests, and savings measured per home against its own baseline.",
  },
  {
    Icon: Smartphone,
    title: "Two apps",
    text: "A Family app in Hindi, Tamil and English with one big “I feel hot” button, and a DISCOM app with live feeder load and an “Ask for help” button.",
  },
];

const LINKS = [
  { href: "/home", Icon: Smartphone, title: "Family app", text: "What a family sees on their phone" },
  { href: "/discom", Icon: LayoutDashboard, title: "DISCOM dashboard", text: "Feeder load, ask for help, savings per home" },
  { href: "/device", Icon: Cpu, title: "Real device", text: "Live readings, history and event log" },
  { href: "/lab", Icon: FlaskConical, title: "Simulation lab", text: "Cities, AC sizes, habits, and model validation" },
  { href: "/about-data", Icon: Database, title: "About the data", text: "Every source marked real, sample or simulated" },
];

export default function Overview() {
  if (isDiscomApp) return <DiscomApp />;
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 pt-5">
        <span className="text-xs font-bold tracking-widest text-brand">CHALLENGE 02 · SMART BUILDINGS</span>
        <ThemeToggle />
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-5 pt-8 pb-16">
        <section className="flex flex-col gap-5">
          <h1 className="m-0 text-5xl font-extrabold tracking-tight text-brand md:text-7xl">ThandaGrid</h1>
          <p className="m-0 text-2xl font-semibold md:text-3xl">Cuts the evening AC peak without making the room hot.</p>
          <p className="m-0 max-w-2xl text-lg leading-relaxed text-ink-soft">
            India&apos;s power peak now comes around 8 PM, after solar drops, and air conditioners are 60 to 70 GW of it. Most ACs run at
            20 to 24 °C with the fan off. ThandaGrid runs the ACs people already own at 27 to 28 °C with the fan on, which feels
            just as good, and spreads homes out in time so the grid stays calm.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {["31.7% lower feeder peak", "30 to 33% less AC energy", "0 hours too hot"].map((s) => (
              <span key={s} className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-bold text-on-brand">
                {s}
              </span>
            ))}
            <SimBadge label="SIMULATED RESULTS" />
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/home" className="flex h-14 items-center gap-2 rounded-[18px] bg-brand px-6 text-base font-bold text-on-brand no-underline hover:bg-brand-hover">
              Open the Family app <ArrowRight size={20} aria-hidden />
            </Link>
            <Link href="/discom" className="flex h-14 items-center gap-2 rounded-[18px] border-2 border-line-strong px-6 text-base font-bold text-ink no-underline hover:bg-surface">
              DISCOM dashboard
            </Link>
          </div>
        </section>

        <section aria-labelledby="parts" className="flex flex-col gap-4">
          <h2 id="parts" className="m-0 text-sm font-bold tracking-widest text-ink-soft">THREE PARTS</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {PARTS.map(({ Icon, title, text }) => (
              <div key={title} className="flex flex-col gap-2 rounded-[24px] bg-surface p-5">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft">
                  <Icon size={22} className="text-brand" aria-hidden />
                </span>
                <h3 className="m-0 text-lg font-extrabold">{title}</h3>
                <p className="m-0 text-[0.9375rem] leading-relaxed text-ink-soft">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="explore" className="flex flex-col gap-4">
          <h2 id="explore" className="m-0 text-sm font-bold tracking-widest text-ink-soft">EXPLORE</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {LINKS.map(({ href, Icon, title, text }) => (
              <Link key={href} href={href} className="flex min-h-20 items-center gap-4 rounded-[22px] bg-surface px-5 py-4 text-ink no-underline transition-colors hover:bg-surface-2">
                <Icon size={24} className="shrink-0 text-brand" aria-hidden />
                <span className="flex flex-1 flex-col">
                  <span className="text-lg font-extrabold">{title}</span>
                  <span className="text-sm text-ink-soft">{text}</span>
                </span>
                <ArrowRight size={20} className="text-ink-soft" aria-hidden />
              </Link>
            ))}
            {config.demoVideo && (
              <a href={config.demoVideo} target="_blank" rel="noreferrer" className="flex min-h-20 items-center gap-4 rounded-[22px] bg-surface px-5 py-4 text-ink no-underline transition-colors hover:bg-surface-2">
                <PlayCircle size={24} className="shrink-0 text-brand" aria-hidden />
                <span className="flex flex-1 flex-col">
                  <span className="text-lg font-extrabold">Demo video</span>
                  <span className="text-sm text-ink-soft">The prototype working end to end</span>
                </span>
                <ArrowRight size={20} className="text-ink-soft" aria-hidden />
              </a>
            )}
            {config.repoUrl && (
              <a href={config.repoUrl} target="_blank" rel="noreferrer" className="flex min-h-20 items-center gap-4 rounded-[22px] bg-surface px-5 py-4 text-ink no-underline transition-colors hover:bg-surface-2">
                <Code2 size={24} className="shrink-0 text-brand" aria-hidden />
                <span className="flex flex-1 flex-col">
                  <span className="text-lg font-extrabold">Source code</span>
                  <span className="text-sm text-ink-soft">Web app, firmware, simulations, hardware</span>
                </span>
                <ArrowRight size={20} className="text-ink-soft" aria-hidden />
              </a>
            )}
          </div>
        </section>

        <footer className="flex flex-col gap-1 border-t border-line pt-6 text-sm text-ink-soft">
          <span>Yuva Yodha Energy Tech Hackathon 2026 by Schneider Electric · Challenge 02: Smart Buildings</span>
          <span>Team: Saianshi Mohapatra (team leader), Esha Agrawal, Raj Srivastava</span>
        </footer>
      </main>
    </div>
  );
}
