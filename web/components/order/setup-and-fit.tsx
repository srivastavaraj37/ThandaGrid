import Image from "next/image";
import { FitCheck } from "./fit-check";

const h2 = "m-0 text-3xl leading-[1.08] font-semibold text-balance md:text-5xl";
const STEPS = [
  {
    title: "Place it",
    text: "Put the puck where it can see the AC, with the cable at the back.",
    src: "/site/place-bedside.webp",
    alt: "A ThandaPuck with a white top and black sides on a bedside table, beside a lit lamp and two books",
  },
  {
    title: "Connect it",
    text: "Open the family app and scan the code. It connects by Bluetooth, then you choose your 2.4 GHz Wi-Fi.",
    src: "/site/connect-phone.webp",
    alt: "A phone with the ThandaGrid family app beside a ThandaPuck",
  },
  {
    title: "Teach it your remote",
    text: "Point your remote at the puck and press the buttons the app asks for.",
    src: "/site/teach-remote.webp",
    alt: "An AC remote pointing at a ThandaPuck",
  },
];

/** Setup in three pictures, then the check for the buyer's own AC. */
export function SetupAndFit() {
  return (
    <>
      <section id="setup" className="rise-in wrap scroll-mt-16 pt-20 md:pt-28">
        <h2 className={h2}>Set it up in 3 steps</h2>
        <ol className="m-0 mt-8 grid list-none gap-x-6 gap-y-10 p-0 md:mt-10 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <div className="picture relative aspect-[5/4] overflow-hidden rounded-2xl">
                <Image src={s.src} alt={s.alt} fill unoptimized sizes="(min-width: 768px) 33vw, 100vw" className="object-cover" />
              </div>
              <h3 className="m-0 mt-5 text-2xl leading-tight font-semibold">
                <span className="mr-2.5 text-brand">{i + 1}</span>
                {s.title}
              </h3>
              <p className="m-0 mt-1 max-w-md text-ink-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="fit" className="rise-in wrap grid scroll-mt-16 gap-8 pt-20 md:grid-cols-2 md:gap-20 md:pt-28">
        <div>
          <h2 className={h2}>Will it work with my AC?</h2>
          <p className="m-0 mt-4 max-w-md text-lg">Split or window, if you point a remote at your AC, the puck can learn it.</p>
        </div>
        <FitCheck />
      </section>
    </>
  );
}
