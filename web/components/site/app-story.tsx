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
  { at: "5:30 PM", title: "The room cools early", text: "The AC goes to 25 °C before the rush, and the app tells you why." },
  { at: "7 to 11 PM", title: "The grid is busy", text: "The AC holds 28 °C with the fan on. If the DISCOM asks for help, you say yes or no." },
  { at: "End of summer", title: "See what you saved", text: "Rs 1,977 for one home in Delhi. This is a simulated result, and the app says so." },
] as const;

/** Where each message card sits, the step that lights it, its side of the phone, and how far it follows the cursor. */
const CARDS = [
  { step: 0, place: "right-[89%] top-[9%]", side: -1, depth: 9 },
  { step: 0, place: "left-[61.5%] top-0", side: 1, depth: 14 },
  { step: 1, place: "left-[66%] top-[28%]", side: 1, depth: 9 },
  { step: 2, place: "right-[96%] top-[49%]", side: -1, depth: 14 },
  { step: 2, place: "left-[76%] top-[46%]", side: 1, depth: 11 },
  { step: 1, place: "right-[89%] top-[29%]", side: -1, depth: 12 },
] as const;

const HEADER = 64;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** A hand holds the family app. Scrolling moves the evening on: the screen, the messages and the light change. */
export function AppStory() {
  const box = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [lang, setLang] = useState<Lang>("english");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const root = document.documentElement;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = !still && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const goal = { rise: 1, x: 0, y: 0 };
    const now = { rise: still ? 1 : 0, x: 0, y: 0 };
    let frame = 0;

    // Moves the hand and cards a little closer to where they should be on every frame, so nothing jumps.
    const draw = () => {
      frame = 0;
      let moving = false;
      for (const k of ["rise", "x", "y"] as const) {
        const d = goal[k] - now[k];
        now[k] = Math.abs(d) < 0.002 ? goal[k] : now[k] + d * (k === "rise" ? 0.16 : 0.08);
        if (now[k] !== goal[k]) moving = true;
        el.style.setProperty(`--${k}`, now[k].toFixed(3));
      }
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
      el.style.setProperty("--fill", clamp(p - i).toFixed(3));
      if (!still) goal.rise = clamp(1 - (b.top - HEADER) / (window.innerHeight * 0.8));
      // at night the top menu goes dark too
      root.toggleAttribute("data-night", i === 1 && b.top <= HEADER && b.bottom > HEADER);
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
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - HEADER + (way * (i + 0.5)) / STEPS.length, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section ref={box} aria-labelledby="family" className="relative mt-20 h-[245vh] md:mt-28 [@media(max-height:560px)]:h-auto">
      <div data-step={step} className="story sticky top-16 h-[calc(100svh-4rem)] min-h-[34rem] overflow-hidden [@media(max-height:560px)]:static [@media(max-height:560px)]:h-[44rem]">
        <div className="wrap grid h-full grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,23rem)_1fr] lg:grid-rows-1 lg:gap-6">
          <div className="z-10 flex flex-col items-start gap-4 pt-6 lg:justify-center lg:gap-6 lg:py-6">
            <h2 id="family" className="m-0 text-3xl leading-tight font-semibold md:text-4xl lg:text-[2.75rem]">
              An app the whole family can use
            </h2>

            <ol className="m-0 flex w-full list-none gap-5 p-0 lg:flex-col lg:gap-0">
              {STEPS.map((s, i) => (
                <li key={s.at}>
                  <span aria-hidden className="story-line hidden lg:block" data-at={i === step ? "now" : i < step ? "past" : "next"} />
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
                      {s.at}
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
              {STEPS.map((_, s) => (
                <Image
                  key={s}
                  src={`/site/app-${s}-${lang}.webp`}
                  alt={s === step ? `The family app in ${lang} with a demo puck: ${STEPS[s].title.toLowerCase()}` : ""}
                  aria-hidden={s !== step}
                  fill
                  sizes="320px"
                  unoptimized
                  className={cn("story-screen object-cover", s === step ? "opacity-100" : "opacity-0")}
                  style={{ transform: s === step ? "none" : `translateY(${s > step ? 5 : -5}%)` }}
                />
              ))}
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
