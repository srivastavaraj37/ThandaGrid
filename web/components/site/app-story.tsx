"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/format";
import { HandPhone } from "./hand-phone";
import messages from "@/lib/site/app-messages.json";

const LANGS = [
  { id: "english", label: "English" },
  { id: "hindi", label: "हिन्दी" },
  { id: "tamil", label: "தமிழ்" },
] as const;
type Lang = (typeof LANGS)[number]["id"];

const STEPS = [
  { at: "6 PM", title: "Cool it fast, then hold it", text: "You set 16 °C in a hot room. The AC cools fast, then the puck holds the 24 °C you like, so you never wake up cold." },
  { at: "7 PM", title: "The grid asks for help", text: "On a hard evening the DISCOM can ask for help. The family always says yes or no." },
  { at: "9 PM", title: "Ask Saathi why", text: "Ask in Hindi, Tamil or English. Saathi answers from the room’s own readings." },
  { at: "End of summer", title: "See what you saved", text: "Rs 596 for a Delhi home that used to stay at 24 °C all night. This is a simulated result, and the app says so." },
] as const;

/** Where each message card sits, the step that lights it, its side of the phone, and how far it follows the cursor. */
const CARDS = [
  { step: 0, place: "right-[89%] top-[2%]", side: -1, depth: 9 },
  { step: 0, place: "left-[61.5%] top-0", side: 1, depth: 14 },
  { step: 1, place: "right-[91%] top-[23%]", side: -1, depth: 12 },
  { step: 1, place: "left-[64%] top-[17%]", side: 1, depth: 9 },
  { step: 2, place: "right-[95%] top-[49%]", side: -1, depth: 14 },
  { step: 2, place: "left-[72%] top-[32%]", side: 1, depth: 11 },
  { step: 3, place: "right-[92%] top-[64%]", side: -1, depth: 10 },
  { step: 3, place: "left-[76%] top-[47%]", side: 1, depth: 13 },
] as const;

/** What the phone shows at each step: real captures of the family app with the demo puck. Parts of them move with the scroll. */
function PhoneScreen({ step, lang }: { step: number; lang: Lang }) {
  const shot = (name: string, className?: string, alt = "") => (
    <Image key={name + lang} src={`/site/app-${name}-${lang}.webp`} alt={alt} fill sizes="320px" unoptimized loading="eager" className={cn("object-cover", className)} />
  );
  const parts = [
    <>
      {shot("cool-0", undefined, "Family app: cooling fast after the family set 16 °C")}
      {shot("cool-1", "story-cool", "Family app: the room is cool, the AC holds 24 °C")}
      <span aria-hidden className="story-mark" style={lang === "tamil" ? { translate: "0 -24%" } : undefined} />
    </>,
    <>
      {shot("grid-0", undefined, "Family app at the evening peak: AC at 26 °C")}
      <span aria-hidden className="story-dim" />
      <Image key={`ask-${lang}`} src={`/site/app-grid-ask-${lang}.webp`} alt="A grid help request with two answers: Help, or Not tonight" width={546} height={{ english: 459, hindi: 426, tamil: 526 }[lang]} unoptimized loading="eager" className="story-ask" />
    </>,
    <>
      {shot("saathi-0")}
      {shot("saathi-1", "story-question")}
      {shot("saathi-2", "story-answer", "Saathi explains what happens tonight")}
    </>,
    <>
      {shot("saved-0")}
      {shot("saved-1", "story-graph", "Savings: Rs 596 in a summer, marked simulated, with a graph by month")}
    </>,
  ];
  return parts.map((part, i) => (
    <div key={i} aria-hidden={i !== step} className="story-screen" data-at={i === step ? "now" : i < step ? "past" : "next"}>
      {part}
    </div>
  ));
}

const HEADER = 64;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** A hand holds the family app. Scrolling moves the evening on: a new screen opens in the phone, and the page takes its colours. */
export function AppStory() {
  const box = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [lang, setLang] = useState<Lang>("english");
  const [near, setNear] = useState(false); // the screens load only when the section is close

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const root = document.documentElement;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = !still && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const goal = { rise: 1, x: 0, y: 0, way: 0 };
    const now = { rise: still ? 1 : 0, x: 0, y: 0, way: 0 };
    let frame = 0;

    // Moves the hand and cards a little closer to where they should be on every frame, so nothing jumps.
    const draw = () => {
      frame = 0;
      let moving = false;
      for (const k of ["rise", "x", "y", "way"] as const) {
        const d = goal[k] - now[k];
        now[k] = Math.abs(d) < 0.002 ? goal[k] : now[k] + d * (k === "rise" || k === "way" ? 0.16 : 0.08);
        if (now[k] !== goal[k]) moving = true;
        el.style.setProperty(`--${k}`, now[k].toFixed(3));
      }
      // how far each step has come, 0 to 1: the request, the answer and the graph follow these
      STEPS.forEach((_, i) => el.style.setProperty(`--s${i}`, clamp(now.way - i).toFixed(3)));
      if (moving) frame = requestAnimationFrame(draw);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const read = () => {
      const b = el.getBoundingClientRect();
      const way = b.height - window.innerHeight + HEADER;
      const p = clamp(way > 0 ? (HEADER - b.top) / way : 0) * STEPS.length;
      const i = Math.min(STEPS.length - 1, Math.floor(p));
      setStep(i);
      goal.way = p;
      if (still) now.way = p;
      if (b.top < window.innerHeight * 2) setNear(true);
      if (!still) goal.rise = clamp(1 - (b.top - HEADER) / (window.innerHeight * 0.8));
      // at night the top menu goes dark too
      if ((i === 1 || i === 2) && b.top <= HEADER && b.bottom > HEADER) root.setAttribute("data-night", String(i));
      else root.removeAttribute("data-night");
      wake();
    };
    const move = (e: PointerEvent) => {
      goal.x = (e.clientX / window.innerWidth) * 2 - 1;
      goal.y = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    };
    const leave = () => {
      goal.x = goal.y = 0;
      wake();
    };

    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    if (mouse) {
      el.addEventListener("pointermove", move, { passive: true });
      el.addEventListener("pointerleave", leave);
    }
    return () => {
      cancelAnimationFrame(frame);
      root.removeAttribute("data-night");
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  const goTo = (i: number) => {
    const el = box.current;
    if (!el) return;
    const way = el.offsetHeight - window.innerHeight + HEADER;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - HEADER + (way * (i + 0.85)) / STEPS.length, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section ref={box} aria-labelledby="family" className="relative mt-20 h-[420vh] md:mt-28 [@media(max-height:560px)]:h-auto">
      <div data-step={step} className="story sticky top-16 h-[calc(100svh-4rem)] min-h-[34rem] overflow-hidden [@media(max-height:560px)]:static [@media(max-height:560px)]:h-[44rem]">
        <div className="wrap grid h-full grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,23rem)_1fr] lg:grid-rows-1 lg:gap-6">
          <div className="z-10 flex flex-col items-start gap-4 pt-6 lg:justify-center lg:gap-6 lg:py-6">
            <h2 id="family" className="m-0 text-3xl leading-tight font-semibold md:text-4xl lg:text-[2.75rem]">
              An app the whole family can use
            </h2>

            <ol className="m-0 flex w-full list-none gap-5 p-0 lg:flex-col lg:gap-0">
              {STEPS.map((s, i) => (
                <li key={s.at}>
                  <span aria-hidden className="story-line hidden lg:block" data-at={i === step ? "now" : i < step ? "past" : "next"} style={{ "--fill": `var(--s${i})` } as React.CSSProperties} />
                  <button
                    type="button"
                    onClick={() => goTo(i)}
                    aria-current={i === step ? "step" : undefined}
                    className={cn(
                      "min-h-11 border-b-2 py-1 text-left whitespace-nowrap transition-opacity duration-300 lg:w-full lg:border-0 lg:py-3",
                      i === step ? "border-current" : "border-transparent opacity-65 hover:opacity-100",
                    )}
                  >
                    <span className="block font-semibold lg:text-lg">
                      <span className={s.at.startsWith("End") ? "hidden lg:inline" : undefined}>{s.at}</span>
                      {s.at.startsWith("End") ? <span className="lg:hidden">Savings</span> : null}
                      <span className="hidden font-normal lg:inline">, {s.title.charAt(0).toLowerCase() + s.title.slice(1)}</span>
                    </span>
                  </button>
                  <div className={cn("hidden transition-[grid-template-rows] duration-500 lg:grid", i === step ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                    <p className={cn("m-0 overflow-hidden transition-opacity duration-500", i === step ? "opacity-100" : "opacity-0")}>
                      <span className="block pb-4">{s.text}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="m-0 min-h-[4.5rem] lg:hidden" aria-live="off">
              {STEPS[step].text}
            </p>

            <Link href="/home" className="story-btn btn btn-go hidden border-0 lg:inline-flex">
              Try the family app
            </Link>
          </div>

          <div className="relative min-h-0">
            <HandPhone
              className="story-rise bottom-0 left-1/2 h-[88%] max-h-[46rem] -translate-x-[34%] lg:h-[96%]"
              behind={
                <ul aria-label="Messages from the app" className="m-0 hidden list-none p-0 xl:block">
                  {CARDS.map((c, i) => {
                    const on = c.step === step;
                    const m = messages[lang][i];
                    return (
                      <li
                        key={i}
                        aria-hidden={!on}
                        className={cn("story-float absolute w-60", c.place)}
                        style={{ "--depth": `${c.depth}px`, "--side": c.side } as React.CSSProperties}
                      >
                        <div data-on={on} className="story-card lit rounded-lg p-3.5 leading-snug" style={{ transitionDelay: on ? `${120 + (i % 2) * 90}ms` : "0ms" }}>
                          <b className="block font-semibold">{m.at}</b>
                          <span className={cn("block", lang === "tamil" ? "text-[0.9rem]" : "text-base")}>{m.text}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              }
            >
              {near ? <PhoneScreen step={step} lang={lang} /> : null}
            </HandPhone>

            <div role="group" aria-label="Language of the app" className="story-langs absolute top-0 -left-3 z-10 flex lg:top-auto lg:bottom-6">
              {LANGS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={lang === l.id}
                  onClick={() => setLang(l.id)}
                  className={cn("min-h-11 px-3", lang === l.id ? "font-semibold underline decoration-2 underline-offset-8" : "opacity-75 hover:opacity-100")}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
