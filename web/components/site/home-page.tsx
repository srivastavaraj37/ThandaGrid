import { Download } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { APP_FILE } from "@/lib/app-download";
import { AppStory } from "./app-story";
import { EveningChart } from "./evening-chart";
import { GetApp } from "./get-app";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** An evening in a home that likes 24 °C. */
const EVENING = [
  {
    time: "Any time",
    set: "24 °C",
    title: "Start where most homes are",
    text: "24 °C was the most common setting in a survey of 975 Indian homes with an AC. Every change you make teaches the puck what you like.",
  },
  {
    time: "7 to 11 PM",
    set: "26 °C",
    title: "A little warmer through the peak",
    text: "2 °C above your own temperature, never above 26 °C. After 11 PM homes come back in turns over 45 minutes, so they do not all start pulling power at once.",
  },
  { time: "2 to 7 AM", set: "25 °C", title: "No waking up cold", text: "1 °C warmer while you sleep. If that is too warm for you, one tap brings it back." },
];

/** One 1.5 ton AC in Delhi, April to September, from the simulation lab. */
const SUMMER = [
  { label: "18 °C all night", kwh: 1403 },
  { label: "24 °C all night", kwh: 753 },
  { label: "With ThandaGrid, for a family that likes 24 °C", kwh: 668 },
];

const REQUEST = [
  ["The DISCOM asks", "On a hard evening, staff send a help request to homes."],
  ["The family decides", "The request reaches the phone. Yes or no, it is their choice."],
  ["The AC eases off", "For homes that say yes, up to 3 °C warmer, and never above 27 °C unless the family already likes it warmer."],
  ["The result is checked", "The dashboard shows how many homes said yes. Checking the drop on the feeder meter is our next step."],
];
const WHY = [
  ["Starts from your family", "It learns the temperature you like. There is no single fixed setting for every home."],
  ["Decides inside the puck", "The comfort rules keep running without internet."],
  ["No new peak at 11 PM", "Homes come back at different minutes, not all together."],
  ["You can always say no", "From the app or your own remote, at any time."],
  ["For the AC you own", "Any split or window AC with an infrared remote. The app speaks English, Hindi and Tamil."],
];

/** What each level could share. Nothing here is connected today, and the page says so. */
const SCHNEIDER = [
  {
    level: "Home",
    product: "Wiser",
    does: "Smart home control, including an IR controller for ACs.",
    adds: "An evening comfort plan, and a way for the home to help the grid.",
  },
  {
    level: "Feeder",
    product: "PowerLogic meters",
    does: "Measure the real load on a feeder.",
    adds: "A lower evening peak that the meter can check, before and after.",
  },
  {
    level: "Power company",
    product: "EcoStruxure ADMS and DERMS",
    does: "Show which feeder is under strain.",
    adds: "Homes on that feeder that can be asked for help, and can say no.",
  },
];

const FACTS = [
  ["Any AC with a remote", "Split or window, you keep the one you own."],
  ["No wiring", "Put it where it can see the AC."],
  ["Works without internet", "The evening plan runs inside the puck."],
  ["Rs 1,299", "No payment when you order."],
];

const ROOMS = [
  {
    src: "/site/room-window.webp",
    alt: "A bright living room with a window AC above a green sofa, and a ThandaPuck on the table in front",
    title: "Window AC",
    text: "The puck sits anywhere it can see the AC.",
    at: "50% 60%",
  },
  {
    src: "/site/teach-remote.webp",
    alt: "An AC remote on a wooden table, pointing at a ThandaPuck",
    title: "It learns from your own remote",
    text: "Point it at the puck once, during setup.",
    at: "50% 50%",
  },
];

const h2Big = "m-0 text-4xl leading-[1.05] font-semibold text-balance md:text-6xl";
const h2 = "m-0 text-3xl leading-[1.08] font-semibold text-balance md:text-5xl";

export function HomePage() {
  return (
    <div className="min-h-dvh overflow-x-clip bg-canvas">
      <SiteHeader />
      <main>
        <section className="hero text-white">
          <div className="hero-picture">
            <Image
              src="/site/room-evening.webp"
              alt="A bedroom in the evening: a ThandaPuck on a wooden table, and behind it a bed, a lamp and a split AC set to 26 °C"
              fill
              priority
              unoptimized
              sizes="100vw"
              className="object-cover"
            />
          </div>
          <div className="wrap hero-text">
            <h1 className="m-0 text-[clamp(1.9rem,9.6vw,2.9rem)] leading-[1.04] font-semibold sm:text-6xl lg:text-7xl xl:text-[5.25rem]">
              <span className="block">Less evening load.</span> <span className="block">Cool, your way.</span>
            </h1>
            <p className="mt-5 mb-0 max-w-[30rem] text-lg leading-normal md:text-xl">
              ThandaGrid learns the temperature your family likes on the AC you already own. It runs a little warmer only in the hours
              when India’s grid is under the most strain.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/order" className="btn btn-go min-h-13 border-white bg-white px-6 text-lg text-[#2b1a12] hover:border-white">
                Order a ThandaPuck
              </Link>
              <Link
                href="/home"
                className="btn min-h-13 border-white/70 px-6 text-lg text-white hover:border-white hover:bg-white hover:text-[#2b1a12] max-sm:hidden max-sm:supports-[-webkit-touch-callout:none]:inline-flex"
              >
                Try the family app
              </Link>
              {/* a phone can install the app; a laptop and an iPhone try it in the browser */}
              <a href={APP_FILE} download className="btn min-h-13 border-white/70 px-6 text-lg text-white sm:hidden supports-[-webkit-touch-callout:none]:hidden">
                <Download size={18} strokeWidth={2.25} aria-hidden />
                Get the app
              </a>
            </div>
          </div>
        </section>

        <ul className="wrap my-0 grid list-none grid-cols-2 gap-x-8 gap-y-6 py-9 md:grid-cols-4 md:py-12">
          {FACTS.map(([k, v]) => (
            <li key={k}>
              <b className="block text-xl leading-tight font-semibold md:text-2xl">{k}</b>
              <span className="mt-1 block text-ink-soft">{v}</span>
            </li>
          ))}
        </ul>

        <section aria-labelledby="works-with" className="rise-in wrap pt-12 md:pt-20">
          <div className="grid items-end gap-5 md:grid-cols-2 md:gap-20">
            <h2 id="works-with" className={h2Big}>
              Split or window. Keep the AC you own.
            </h2>
            <p className="m-0 max-w-xl text-lg">
              The puck sends the same signals as your remote. If you point a remote at your AC, the puck can learn it.
            </p>
          </div>
          <div className="mt-10 grid gap-x-6 gap-y-10 md:mt-12 md:grid-cols-[7fr_5fr]">
            {ROOMS.map((r) => (
              <figure key={r.src} className="m-0">
                <div className="picture relative aspect-[4/3] overflow-hidden rounded-2xl md:aspect-auto md:h-[min(41vw,34rem)]">
                  <Image src={r.src} alt={r.alt} fill unoptimized sizes="(min-width: 768px) 58vw, 100vw" className="object-cover" style={{ objectPosition: r.at }} />
                </div>
                <figcaption className="mt-4">
                  <b className="block text-xl font-semibold">{r.title}</b>
                  <span className="text-ink-soft">{r.text}</span>
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="m-0 mt-6 text-sm text-ink-soft">The room and remote pictures on this page are 3D. A photo of the real puck is further down.</p>
        </section>

        <section aria-labelledby="peak" className="mt-20 bg-dusk text-dusk-ink md:mt-28">
          <div className="wrap relative z-10 pt-14 md:pt-20 lg:pointer-events-none lg:-mb-24">
            <h2 id="peak" className={`${h2Big} max-w-xl`}>
              A lower peak on the hottest evenings
            </h2>
            <p className="mt-4 mb-0 max-w-[27rem] text-lg">One hot evening, 1,000 simulated homes. Move over the chart, or touch it, to read any time.</p>
            <Link href="/discom" className="mt-2 flex min-h-11 w-fit items-center text-dusk-ink underline underline-offset-4 lg:pointer-events-auto">
              Open the DISCOM dashboard
            </Link>
          </div>
          <EveningChart />
        </section>
        <div className="wrap flex flex-wrap items-baseline justify-between gap-x-10 gap-y-1 py-5 text-ink-soft">
          <p className="m-0 max-w-4xl">
            Simulated: the AC load of 1,000 homes on one Delhi feeder on a hot May evening. The peak is 14.7% lower with ThandaGrid, and 22.5% lower if every home also says yes to a help request.
          </p>
          <Link href="/about-data" className="link">
            How we got these numbers
          </Link>
        </div>

        <section aria-labelledby="evening" className="rise-in wrap pt-20 md:pt-28">
          <h2 id="evening" className={h2}>
            What it does on a hot evening
          </h2>
          <ol className="m-0 mt-10 grid list-none gap-y-10 p-0 md:grid-cols-[3fr_5fr_3fr]">
            {EVENING.map((e, i) => (
              <li key={e.time} className="flex flex-col">
                <span className="mb-2 font-semibold">{e.time}</span>
                <span
                  className={
                    i === 1
                      ? "lit lift glow-block flex h-24 items-end px-4 pb-3 text-3xl font-semibold text-white md:h-32 md:text-4xl"
                      : "lit lift flex h-16 items-end self-stretch bg-brand-soft px-4 pb-3 text-2xl font-semibold text-brand-ink md:mt-auto md:h-20 md:text-3xl"
                  }
                >
                  {e.set}
                </span>
                <div className="pt-4 md:min-h-44 md:pr-8">
                  <h3 className="m-0 text-xl font-semibold">{e.title}</h3>
                  <p className="m-0 mt-1 max-w-md text-ink-soft">{e.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-10 grid gap-6 border-t border-line pt-6 md:mt-4 md:grid-cols-3 md:gap-12">
            <p className="m-0 max-w-lg">
              <b className="font-semibold">Set 16 °C to cool down fast?</b> The AC gets your 16 °C at once. When the room reaches the
              temperature you like, the puck holds it there.
            </p>
            <p className="m-0 max-w-lg">
              <b className="font-semibold">The family is in charge.</b> Choose any other temperature on the remote or in the app and the
              puck keeps it for 2 hours, and learns from it.
            </p>
            <p className="m-0 max-w-lg">
              <b className="font-semibold">Comfort comes first.</b> If the room stays too warm for 10 minutes, the puck cools it, even
              during the peak.
            </p>
          </div>
        </section>

        <section aria-labelledby="remotes" className="rise-in wrap pt-20 md:pt-28">
          <div className="grid items-end gap-5 md:grid-cols-2 md:gap-20">
            <h2 id="remotes" className={h2Big}>
              Let the remotes rest.
            </h2>
            <p className="m-0 max-w-xl text-lg">
              Set the temperature, ask Saathi to switch the AC off at seven, or do it while you are out. It is all on the phone you already carry.
            </p>
          </div>
          {/* a phone gets its own upright picture, not a cut of the wide one */}
          <picture className="picture mt-8 block overflow-hidden rounded-2xl md:mt-12">
            <source media="(max-width: 639px)" srcSet="/site/remotes-tall.webp" width={1080} height={1350} />
            <img
              src="/site/remotes.webp"
              alt="An open drawer crowded with AC remotes, and beside it a clear table with only a phone showing the family app and a ThandaPuck"
              width={1800}
              height={900}
              loading="lazy"
              className="block h-auto w-full"
            />
          </picture>
        </section>

        <AppStory />

        <GetApp />

        <section aria-labelledby="puck" className="rise-in wrap grid items-center gap-10 pt-20 md:grid-cols-[5fr_6fr] md:gap-20 md:pt-28">
          <figure className="m-0">
            <Image
              src="/site/real-puck.webp"
              alt="Our real ThandaPuck, switched on: a red light glows through the clear lid above a black base with a blue sensor"
              width={1600}
              height={1400}
              unoptimized
              className="block h-auto w-full rounded-2xl"
            />
            <figcaption className="mt-3 text-ink-soft">Our real prototype, switched on</figcaption>
          </figure>
          <div className="flex flex-col items-start gap-5">
            <h2 id="puck" className={h2}>
              One small puck for the AC you have
            </h2>
            <p className="m-0 max-w-xl text-lg">
              It talks to the AC the way a remote does, so there is nothing to rewire and no new AC to buy. The rules run inside the
              puck. If the Wi-Fi goes, it keeps working.
            </p>
            <dl className="m-0 w-full max-w-xl">
              {[
                ["Senses", "Room temperature and humidity"],
                ["Listens", "Hears your own remote, and respects it"],
                ["Cost to make", "About Rs 650 each when 10,000 are made"],
                ["Today", "One working prototype, in its own 3D-printed case"],
              ].map(([k, v]) => (
                <div key={k} className="lit -mx-3 grid gap-x-6 border-t border-line px-3 py-3 sm:grid-cols-[9rem_1fr]">
                  <dt className="font-semibold">{k}</dt>
                  <dd className="m-0 text-ink-soft">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="m-0 text-xl font-semibold">Want one in your home?</p>
            <div className="flex flex-wrap gap-3">
              <Link href="/order" className="btn btn-main btn-go">
                Order a ThandaPuck
              </Link>
              <Link href="/device" className="btn">
                See the prototype’s live readings
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="results" className="glow-band mt-20 text-white md:mt-28">
          <div className="wrap py-16 md:py-20">
            <h2 id="results" className={h2}>
              One summer, one AC in Delhi
            </h2>
            <div className="mt-8 grid items-end gap-x-20 gap-y-10 md:mt-10 md:grid-cols-[auto_minmax(0,1fr)]">
              <div className="flex flex-col gap-6">
                <p className="m-0">
                  <b className="block text-6xl leading-none font-semibold md:text-8xl">Rs 5,149</b>
                  <span className="mt-2 block text-lg">less, if you leave it at 18 °C today</span>
                </p>
                <p className="m-0">
                  <b className="block text-4xl leading-none font-semibold md:text-5xl">Rs 596</b>
                  <span className="mt-2 block text-lg">less, if you already set 24 °C</span>
                </p>
              </div>
              <dl className="m-0 flex flex-col gap-4">
                {SUMMER.map((s, i) => (
                  <div key={s.label}>
                    <dt className="text-lg">{s.label}</dt>
                    <dd className="m-0 mt-1 flex items-center gap-4">
                      <span className="flex-1">
                        <span aria-hidden className={`block h-9 rounded-sm ${i === 2 ? "bg-white" : "bg-[#f08a5d]"}`} style={{ width: `${(s.kwh / SUMMER[0].kwh) * 100}%` }} />
                      </span>
                      <b className="w-24 text-right text-xl font-semibold">{s.kwh} kWh</b>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="mt-8 mb-0 max-w-3xl text-lg text-pretty">
              Someone who sets 18 °C usually wants the room cool quickly, not 18 °C until morning. The price of the saving: for about 4
              hours a night, mostly in the evening peak, the room is a little warmer than the family likes best.
            </p>
            <p className="mt-3 mb-0 max-w-3xl text-white/85">
              These are simulated results for a 1.5 ton inverter AC, at Rs 7 a unit.{" "}
              <Link href="/lab" className="text-white underline underline-offset-4">
                Try your own city and AC size
              </Link>
            </p>
          </div>
        </section>

        <section aria-labelledby="why" className="rise-in wrap grid gap-12 pt-20 md:grid-cols-[6fr_5fr] md:gap-20 md:pt-28">
          <div>
            <h2 id="why" className={h2}>
              Why ThandaGrid
            </h2>
            <dl className="m-0 mt-8">
              {WHY.map(([k, v]) => (
                <div key={k} className="lit -mx-3 grid gap-x-8 border-t border-line px-3 py-4 sm:grid-cols-[13rem_1fr]">
                  <dt className="text-lg font-semibold">{k}</dt>
                  <dd className="m-0 text-ink-soft">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="self-end bg-brand-soft p-6 text-brand-ink md:p-8">
            <h3 className="m-0 text-xl font-semibold text-balance">Savings last only if people stay comfortable</h3>
            <p className="m-0 mt-3">
              In a trial with 930 homes in Delhi and Mumbai, appliances were switched off remotely for short events. Household demand fell
              8.5%.
            </p>
            <p className="m-0 mt-6">
              <b className="block text-4xl leading-none font-semibold md:text-5xl">73% to 45%</b>
              <span className="mt-2 block">
                That is how far the share of homes taking part fell during an event, because families overrode it. So we start with comfort.
              </span>
            </p>
            <p className="m-0 mt-6 text-sm">
              International Growth Centre policy brief, 2024,{" "}
              <a href="https://mx.ibtimes.com/india-virtual-power-plant-flock-energy-5343" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                as reported by IBTimes
              </a>
            </p>
          </div>
        </section>

        <section aria-labelledby="discom" className="rise-in wrap pt-20 md:pt-28">
          <div className="grid items-end gap-6 md:grid-cols-2 md:gap-20">
            <h2 id="discom" className={h2}>
              A DISCOM can see the peak coming, and ask for help
            </h2>
            <div className="flex flex-col items-start gap-4">
              <p className="m-0 text-lg">
                Plan the evening on simulated feeders, check tomorrow’s forecast, then ask real homes for help. Every family can say no.
              </p>
              <Link href="/discom" className="btn btn-main btn-go">
                Open the DISCOM dashboard
              </Link>
            </div>
          </div>
          <ol className="m-0 mt-10 grid list-none gap-8 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {REQUEST.map(([k, v], i) => (
              <li key={k} className="border-t-2 border-ink pt-4">
                <h3 className="m-0 text-xl font-semibold">
                  <span className="mr-2 text-brand">{i + 1}</span>
                  {k}
                </h3>
                <p className="m-0 mt-1 text-ink-soft">{v}</p>
              </li>
            ))}
          </ol>
          <Link href="/discom" className="lift-soft mt-10 block overflow-hidden rounded-2xl border border-line">
            <Image
              src="/site/dashboard.webp"
              alt="The Planning area of the DISCOM dashboard, with three simulated feeders and the evening load of Feeder 2"
              width={2560}
              height={1590}
              unoptimized
              className="block h-auto w-full dark:hidden"
            />
            <Image
              src="/site/dashboard-dark.webp"
              alt="The Planning area of the DISCOM dashboard, with three simulated feeders and the evening load of Feeder 2"
              width={2560}
              height={1590}
              unoptimized
              className="hidden h-auto w-full dark:block"
            />
          </Link>
        </section>

        <section aria-labelledby="schneider" className="rise-in wrap pt-20 md:pt-28">
          <div className="grid items-end gap-6 md:grid-cols-2 md:gap-20">
            <h2 id="schneider" className={h2}>
              How it can work with Schneider Electric
            </h2>
            <p className="m-0 text-lg">
              Designed to connect at three levels: the home, the feeder and the power company. This is our next step, not a working link yet.
            </p>
          </div>
          <ul className="m-0 mt-10 list-none p-0">
            {SCHNEIDER.map((x) => (
              <li key={x.level} className="lit -mx-4 grid gap-x-10 gap-y-4 border-t border-line px-4 py-6 md:grid-cols-[3fr_4fr_4fr]">
                <div>
                  <span className="text-ink-soft">{x.level}</span>
                  <h3 className="m-0 text-xl font-semibold text-balance">{x.product}</h3>
                </div>
                <p className="m-0">
                  <span className="block text-sm text-ink-soft">Schneider Electric</span>
                  {x.does}
                </p>
                <p className="m-0">
                  <span className="block text-sm text-ink-soft">ThandaGrid adds</span>
                  <b className="font-semibold">{x.adds}</b>
                </p>
              </li>
            ))}
          </ul>
          <p className="m-0 border-t border-line pt-4 text-sm text-ink-soft">Wiser, PowerLogic and EcoStruxure are Schneider Electric products.</p>
        </section>

        <section aria-labelledby="real" className="rise-in wrap pt-20 md:pt-28">
          <h2 id="real" className={h2}>
            What is real, and what is simulated
          </h2>
          <div className="mt-8 grid gap-x-16 md:grid-cols-2">
            <div className="lit -mx-4 border-t-2 border-ink px-4 py-4">
              <h3 className="m-0 text-xl font-semibold">Real</h3>
              <p className="m-0 mt-1 max-w-lg text-ink-soft">
                One ThandaPuck prototype, its sensor readings and its event log, the family app, and tomorrow’s weather forecast.
              </p>
            </div>
            <div className="lit -mx-4 mt-8 border-t-2 border-dashed border-ink px-4 py-4 md:mt-0">
              <h3 className="m-0 text-xl font-semibold">Simulated</h3>
              <p className="m-0 mt-1 max-w-lg text-ink-soft">
                The three feeders and their 1,960 homes, the bill savings and the season results. They are marked simulated wherever they
                appear.
              </p>
            </div>
          </div>
          <Link href="/about-data" className="link mt-6 inline-block">
            Every source and assumption
          </Link>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
