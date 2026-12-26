import Image from "next/image";
import Link from "next/link";
import { AppStory } from "./app-story";
import { EveningChart } from "./evening-chart";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

const EVENING = [
  { time: "5:30 PM", set: "25 °C", title: "Cool the room early", text: "The puck cools the room before the rush, while the grid still has room to spare." },
  {
    time: "7 to 11 PM",
    set: "28 °C + fan",
    title: "Hold it through the peak",
    text: "Moving air makes a warmer room feel cooler. In a study of 15 Indian homes, ACs used 44% less energy at 28 °C than at 24 °C, inside India's comfort range for homes.",
  },
  { time: "From 11 PM", set: "27 °C", title: "Come back in turns", text: "Homes return over 45 minutes, so they do not all start pulling power at 11." },
];

/** One 1.5 ton AC in Delhi, April to September, from the simulation lab. */
const SUMMER = [
  { label: "22 °C, fan off", kwh: 940 },
  { label: "With ThandaGrid", kwh: 658 },
];

const h2 = "m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]";

export function HomePage() {
  return (
    <div className="min-h-dvh overflow-x-clip bg-canvas">
      <SiteHeader />
      <main>
        <section className="bg-dusk text-dusk-ink">
          <div className="wrap relative z-10 pt-7 pb-5 md:pt-16 md:pb-8 lg:pointer-events-none lg:-mb-20 lg:pb-0">
            <h1 className="m-0 text-[2.6rem] leading-[1.02] font-semibold sm:text-6xl lg:text-7xl">
              <span className="block">Less evening load.</span> <span className="block">Same cool room.</span>
            </h1>
            <p className="mt-4 mb-0 max-w-[33rem] md:mt-5 text-lg leading-normal md:text-xl lg:max-w-[27rem] xl:max-w-[33rem]">
              ThandaGrid runs the AC you already own a little warmer, with the fan on, during the hours when India’s grid is under
              the most strain.
            </p>
            <div className="mt-5 flex flex-wrap gap-3 md:mt-7 lg:pointer-events-auto lg:w-fit">
              <Link href="/home" className="btn btn-go border-dusk-ink bg-dusk-ink text-dusk">
                <span className="max-sm:hidden">Try the family app</span>
                <span className="sm:hidden">Family app</span>
              </Link>
              <Link href="/discom" className="btn border-dusk-ink text-dusk-ink hover:bg-dusk-ink hover:text-dusk">
                <span className="max-sm:hidden">Open the DISCOM dashboard</span>
                <span className="sm:hidden">DISCOM view</span>
              </Link>
            </div>
          </div>
          <EveningChart />
        </section>
        <div className="wrap flex flex-wrap items-baseline justify-between gap-x-10 gap-y-1 py-5 text-ink-soft">
          <p className="m-0 max-w-4xl">
            Simulated: the AC load of 1,000 homes on one Delhi feeder on a hot May evening. The peak is 31.7% lower with ThandaGrid.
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
          <div className="mt-10 grid gap-6 border-t border-line pt-6 md:mt-4 md:grid-cols-2 md:gap-12">
            <p className="m-0 max-w-lg">
              <b className="font-semibold">The family is in charge.</b> Change the temperature on the remote or in the app and the
              puck leaves it alone for 2 hours.
            </p>
            <p className="m-0 max-w-lg">
              <b className="font-semibold">Comfort comes first.</b> If the room stays at 28.5 °C for 10 minutes, the puck sets the AC to
              26 °C, even during the peak.
            </p>
          </div>
        </section>

        <AppStory />

        <section aria-labelledby="puck" className="rise-in wrap grid items-center gap-10 pt-20 md:grid-cols-[5fr_6fr] md:gap-20 md:pt-28">
          <div className="tilt puck-light">
          <Image
            src="/site/puck-exploded.webp"
            alt="Drawing of the ThandaPuck opened up: round cover, green circuit board and wall plate"
            width={780}
            height={1338}
            unoptimized
            className="tilt-inner mx-auto h-auto w-[min(22rem,75%)]"
          />
          </div>
          <div className="flex flex-col items-start gap-5">
            <h2 id="puck" className={h2}>
              One small puck for the split AC you have
            </h2>
            <p className="m-0 max-w-xl text-lg">
              It talks to the AC the way a remote does, so there is nothing to rewire and no new AC to buy. The rules run inside the
              puck. If the Wi-Fi goes, it keeps working.
            </p>
            <dl className="m-0 w-full max-w-xl">
              {[
                ["Senses", "Room temperature and humidity"],
                ["Listens", "Hears your own remote, and respects it"],
                ["Expected cost", "About Rs 650 each when 10,000 are made"],
                ["Today", "A working breadboard prototype. The case and board shown here are designed, not yet made."],
              ].map(([k, v]) => (
                <div key={k} className="lit -mx-3 grid gap-x-6 border-t border-line px-3 py-3 sm:grid-cols-[9rem_1fr]">
                  <dt className="font-semibold">{k}</dt>
                  <dd className="m-0 text-ink-soft">{v}</dd>
                </div>
              ))}
            </dl>
            <Link href="/device" className="btn btn-go">
              See the prototype’s live readings
            </Link>
          </div>
        </section>

        <section aria-labelledby="results" className="glow-band mt-20 text-white md:mt-28">
          <div className="wrap py-16 md:py-20">
            <h2 id="results" className={h2}>
              One summer, one home in Delhi
            </h2>
            <div className="mt-8 grid items-end gap-x-20 gap-y-10 md:mt-10 md:grid-cols-[auto_minmax(0,1fr)]">
              <p className="m-0">
                <b className="block text-6xl leading-none font-semibold md:text-8xl">Rs 1,977</b>
                <span className="mt-2 block text-lg">less on the electricity bill, at Rs 7 a unit</span>
              </p>
              <dl className="m-0 flex flex-col gap-4">
                {SUMMER.map((s, i) => (
                  <div key={s.label}>
                    <dt className="text-lg">{s.label}</dt>
                    <dd className="m-0 mt-1 flex items-center gap-4">
                      <span className="flex-1">
                        <span aria-hidden className={`block h-9 rounded-sm ${i ? "bg-white" : "bg-[#f08a5d]"}`} style={{ width: `${(s.kwh / SUMMER[0].kwh) * 100}%` }} />
                      </span>
                      <b className="w-24 text-right text-xl font-semibold">{s.kwh} kWh</b>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="mt-8 mb-0 max-w-3xl text-lg text-pretty">
              That is 30% less AC electricity, and the room was never above the comfort limit while the family was in it.
            </p>
            <p className="mt-3 mb-0 max-w-3xl text-white/85">
              These are simulated results for a 1.5 ton inverter AC, compared with 22 °C and the fan off.{" "}
              <Link href="/lab" className="text-white underline underline-offset-4">
                Try your own city and AC size
              </Link>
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
          <Link href="/discom" className="lift-soft mt-10 block overflow-hidden rounded-lg border border-line">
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
