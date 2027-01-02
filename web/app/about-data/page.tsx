import type { Metadata } from "next";
import { HomeField } from "@/components/site/home-field";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

export const metadata: Metadata = {
  title: "About the data",
  description: "Every data source in ThandaGrid, marked real, sample or simulated, and the model assumptions.",
};

type Kind = "real" | "sample" | "simulated";

const SOURCES: { name: string; kind: Kind; what: string; where: string }[] = [
  {
    name: "ThandaPuck (our working prototype)",
    kind: "real",
    what: "Room temperature and humidity from a real DHT11 sensor (accurate to about 2 °C, read in 0.1 °C steps), the AC setting and mode chosen by the firmware, events. Stored exactly as sent, never edited or smoothed. The readings are private: only the family of the puck sees them, and the judges for our own test puck. If the device is offline, the app says so; it never fills the gap.",
    where: "Family app, DISCOM dashboard (our prototype, after sign-in), Live (counts only)",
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
    name: "Open-Meteo weather archive",
    kind: "real",
    what: "Highest and lowest temperature in Delhi for each day of 25 to 31 May 2026 (weather model history, not one station's thermometer). Only the weather is real: the savings worked out from it by our room model are simulated.",
    where: "Family app, Savings, One week",
  },
  {
    name: "Room model (simulation/roomsim.py, ported to TypeScript)",
    kind: "simulated",
    what: "Two-node thermal model of a 12 × 12 ft bedroom with a 1.5 ton inverter split AC. Calibrated so the baseline uses about 1,000 kWh a season, the BEE label energy of a 3 star 1.5 ton inverter AC. The TypeScript port matches the Python to within 0.0001%.",
    where: "Savings in the Family app, Simulation lab, every simulated home",
  },
  {
    name: "The learning model (firmware/ThandaPuck/tg_brain.h)",
    kind: "simulated",
    what: "The puck's real code ran minute by minute for 60 days in simulated homes. Against a perfect puck that knows every family from the first day and keeps the same limits, it reached about 75% of the possible saving with normal families, 90% with relaxed ones and 60% with picky ones. The room was comfortable about 96% of the time, the same as with the family's own remote. What people set comes from surveys of Indian homes with an AC, and when they use it from measured homes in Hyderabad. How much extra warmth people accept is our own assumption, so we tested three kinds of families.",
    where: "Every result with ThandaGrid on this site",
  },
  {
    name: "Simulated feeders (simulation/feeder.py, ported)",
    kind: "simulated",
    what: "Feeder 1: 1,000 homes on a Delhi feeder, each with its own room size, usual temperature and switch-on time. With ThandaGrid each home gets one of the nights the learning model above chose for that temperature. The temperatures follow the AEEE survey below. Feeders 2 and 3: 640 and 320 homes built the same way with other random seeds. Seeded, so results repeat.",
    where: "DISCOM dashboard, Planning",
  },
  {
    name: "Power flow (simulation/power_flow.py)",
    kind: "simulated",
    what: "Feeder 1 on an 11 kV feeder with 4 × 400 kVA transformers, solved minute by minute: the worst transformer goes from 73% loaded to 69% with ThandaGrid and 63% if every home helps, and line losses fall by about 12% and 19%. This is our own solver. On our earlier homes it gave the same transformer loading as OpenDSS, and losses about 7% higher.",
    where: "Feeder loading, deck",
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
    what: "Measured in 15 homes in Visakhapatnam and Hyderabad: 44% less energy at 28 °C than at 24 °C, with the ceiling fan on. Comfort at 28 °C was predicted by India's comfort model for homes (IMAC-R), not asked from people. Compared against our model in the Lab, which gives 42 to 46%. ThandaGrid itself stops at 27 °C, unless the family already likes it warmer.",
    where: "Simulation lab validation",
  },
  {
    name: "Survey of 975 homes with an AC (AEEE, 2018)",
    kind: "sample",
    what: "The temperature Indian families set. 24 °C was the most common (20%), and 78% set 25 °C or lower. We read the shares from the chart in the report, so they are accurate to about 1 point.",
    where: "The 24 °C start, every simulated home",
  },
  {
    name: "ASHRAE Global Thermal Comfort Database II",
    kind: "sample",
    what: "7,598 comfort votes given in India in the hot season. At 24 °C, 69% wanted no change; at 28 °C, 44% did. We also trained a start temperature on these votes and tested it on 8 cities it had not seen: a plain 24 °C did slightly better, so the puck starts from what the family sets and learns from there.",
    where: "The 24 °C start",
  },
  {
    name: "Tariff, rewards and emission factors",
    kind: "sample",
    what: "Rs 8.4 per kWh (the middle of the home tariffs we looked at; Delhi is a little higher). Reward rate Rs 5 per kWh saved in the peak (placeholder; the DISCOM sets it). 0.71 kg CO2 per kWh (grid average, CEA CO2 Baseline Database, Central Electricity Authority) and 3.0 litres of power plant water per kWh (from the figures in our deck).",
    where: "Rupee savings, reward column, Summer Wrapped card",
  },
];

const ASSUMPTIONS: [string, string][] = [
  ["Usual family", "AC from 6 PM to 7 AM at one setting all night (the Lab lets you pick 18 to 26 °C). A family that sets 18 or 20 °C is taken to be comfortable at 24 °C."],
  ["With ThandaGrid", "What the puck's code sets once it knows the family, as the average of 20 simulated families with the same usual temperature. Never above 27 °C unless they like it warmer. A setting of 16 to 20 °C cools the room fast first."],
  ["Comfort", "In the Lab we count the hours when the room is more than 0.7 °C above the family's usual number (about 6.5 a night at 24 °C, the price of the saving) and more than 1.5 °C below it. Most families in the simulation are still comfortable in those hours."],
  ["Ceiling fan", "Not counted. The puck does not control the fan, and families use it as before."],
  ["The AC", "5.3 kW cooling at 35 °C outside, lowest stable output 30%, COP 3.6 at 35 °C outside and 27 °C inside, changing with temperature."],
  ["Feeder loading", "Feeder loading = (AC load + normal house load) / 0.95 power factor / transformer kVA. House load as in power_flow.py."],
  ["Feeder numbers", "Published feeder numbers (665 kW → 599 kW, 9.9% lower, and 514 kW, 22.6% lower, if every home helps) are the peak of the 9 minute average from 7 to 11 PM, from our Python simulation. The dashboard runs a TypeScript copy with its own random homes, so Feeder 1 there is within 2% of these."],
  ["A DISCOM request", "Homes that say yes go 3 °C above their own temperature, never above 27 °C, from 6:30 PM to midnight. Simulated on a hot May day in Delhi with every home saying yes, Feeder 1 is on average 45 kW lower from 6:30 to 7 PM, 65 kW lower from 7 to 11 PM and 70 kW lower from 11 PM to midnight than on the same evening without a request, with a catch-up of up to 33 kW after 12:45 AM. Real homes will not all say yes. Source: web/scripts/sim-report.ts."],
  ["People", "In the learning runs people press their remote when it gets too warm or too cold and they notice. The feeder runs then use the nights that came out. Saying no to a DISCOM request is not modelled."],
  ["How much a degree saves", "Our room model gives 11% less AC electricity over a hot night. With lab figures for Indian ACs, about 8% a degree for an inverter AC, a normal family saves about 8%. An old fixed speed AC saves only about 3%."],
  ["The shared model", "If the family agrees, a puck sends a short summary of what it learned to our cloud, which can give new homes a better start. It stays silent until 20 homes take part. Today one real puck is connected, so no result on this site uses it."],
  ["Pictures of the puck", "The room pictures and the new case are 3D, made from our own design files. Photos of the prototype we have working today are marked as photos."],
  ["Cost to make", "About Rs 650 for one puck when 10,000 are made. This is our own estimate."],
  ["AI text", "AI text (Saathi, feeder brief) is generated by Gemini only from the numbers we pass it; any other number is flagged on screen."],
];

const KINDS: { id: Kind; title: string; text: string }[] = [
  { id: "real", title: "Real", text: "Measured by our device, or live data from another service." },
  { id: "simulated", title: "Simulated", text: "Worked out by our models." },
  { id: "sample", title: "Published", text: "Typical or published values we use as inputs." },
];

export default function AboutDataPage() {
  return (
    <div className="min-h-dvh bg-canvas">
      <SiteHeader />
      <main>
        <section className="bg-dusk text-dusk-ink">
          <div className="wrap pt-10 pb-12 md:pt-14 md:pb-16">
            <h1 className="m-0 text-[2.6rem] leading-[1.02] font-semibold sm:text-5xl md:text-7xl"><span className="block">One real device.</span> <span className="block">1,960 simulated homes.</span></h1>
            <p className="mt-5 mb-12 max-w-2xl text-lg">
              Every number on this site is measured, published or simulated, and we mark which. The season results and the other
              cities are simulated too.
            </p>
            <HomeField />
          </div>
        </section>
        <div className="wrap">
        {KINDS.map((k) => (
          <section key={k.id} aria-labelledby={`kind-${k.id}`} className="mt-16 grid gap-x-12 gap-y-6 md:mt-24 lg:grid-cols-[17rem_1fr]">
            <div className="lg:sticky lg:top-24 lg:self-start">
              <h2 id={`kind-${k.id}`} className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">
                {k.title}
              </h2>
              <p className="m-0 mt-2 text-ink-soft">{k.text}</p>
            </div>
            <ul className={`m-0 list-none border-t-2 border-ink p-0 ${k.id === "simulated" ? "border-dashed" : ""}`}>
              {SOURCES.filter((s) => s.kind === k.id).map((s) => (
                <li key={s.name} id={s.name.startsWith("The learning model") ? "model" : undefined} className="scroll-mt-24 grid gap-x-10 gap-y-2 border-b border-line py-6 md:grid-cols-[15rem_minmax(0,1fr)]">
                  <h3 className="m-0 text-xl leading-snug font-semibold text-balance [overflow-wrap:anywhere]">{s.name}</h3>
                  <div>
                    <p className="m-0">{s.what}</p>
                    <p className="m-0 mt-1.5 text-ink-soft">Used in: {s.where}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section aria-labelledby="assume" className="mt-16 md:mt-24">
          <h2 id="assume" className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">
            What we assumed
          </h2>
          <p className="m-0 mt-2 text-lg text-ink-soft">For anyone who wants to check our work.</p>
          <dl className="m-0 mt-8 border-t-2 border-ink">
            {ASSUMPTIONS.map(([what, text]) => (
              <div key={what} className="grid gap-x-12 gap-y-1 border-b border-line py-5 lg:grid-cols-[17rem_1fr]">
                <dt className="text-xl leading-snug font-semibold">{what}</dt>
                <dd className="m-0 max-w-3xl">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
