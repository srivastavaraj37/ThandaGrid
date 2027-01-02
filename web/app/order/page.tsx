import { Check, Download } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { HelpBox } from "@/components/order/help-box";
import { OrderBar } from "@/components/order/order-bar";
import { OrderForm } from "@/components/order/order-form";
import { OrderHelp } from "@/components/order/order-help";
import { PuckGallery } from "@/components/order/puck-gallery";
import { PuckOpener } from "@/components/order/puck-opener";
import { Questions } from "@/components/order/questions";
import { Reviews, StarsLine } from "@/components/order/reviews";
import { SetupAndFit } from "@/components/order/setup-and-fit";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { APP_FILE, APP_NEEDS } from "@/lib/app-download";

export const metadata: Metadata = {
  title: "Order a ThandaPuck",
  description: "A ThandaPuck for the AC you already own, split or window, Rs 1,299. No payment now: we contact you to confirm the delivery.",
};

const h2 = "m-0 text-3xl leading-[1.08] font-semibold text-balance md:text-5xl";

export default function OrderPage() {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-canvas pb-[var(--order-bar,0rem)]">
      <SiteHeader />
      <main>
        <section className="wrap grid gap-8 pt-4 md:pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <PuckGallery />
          </div>
          <div id="order" className="flex scroll-mt-20 flex-col gap-6 lg:pt-2">
            <div>
              <h1 className="m-0 text-5xl leading-none font-semibold md:text-6xl">ThandaPuck</h1>
              <p className="m-0 mt-4 text-xl leading-snug text-pretty">
                Makes the AC you already own learn what your family likes, and use less power in the evening.
              </p>
              <StarsLine />
            </div>
            <p className="m-0">
              <b className="block text-3xl leading-tight font-semibold">Rs 1,299</b>
              <span className="text-ink-soft">For one ThandaPuck</span>
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {["Works with any split or window AC that has a remote", "No wiring and no new AC", "Free family app in Hindi, Tamil and English"].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <Check size={20} aria-hidden className="mt-0.5 shrink-0 text-brand" />
                  {t}
                </li>
              ))}
            </ul>
            <a href="#fit" className="link self-start">
              Will it work with my AC?
            </a>
            <OrderForm />
            <div className="flex items-center gap-3 border-t border-line pt-5 sm:gap-4">
              <Image src="/icons/logo.svg" alt="" width={48} height={48} unoptimized className="shrink-0 max-sm:w-11" />
              <div className="min-w-0 flex-1">
                <b className="block font-semibold">Free family app</b>
                <span className="block text-ink-soft">{APP_NEEDS}</span>
              </div>
              <a href={APP_FILE} download aria-label="Download the family app for Android" className="btn shrink-0">
                <Download size={18} strokeWidth={2.25} aria-hidden />
                Download
              </a>
            </div>
            <p className="m-0 border-t border-line pt-4 text-ink-soft">
              Today we have one working prototype. We take requests now and confirm each one personally.{" "}
              <a href="#track" className="link">
                Track your order
              </a>
            </p>
          </div>
        </section>

        <PuckOpener />

        <section aria-labelledby="why" className="rise-in wrap pt-20 md:pt-28">
          <h2 id="why" className={h2}>
            Cool, your way. A lighter bill.
          </h2>
          <div className="relative mt-8 overflow-hidden rounded-2xl md:mt-10">
            <Image
              src="/site/room-window.webp"
              alt="A ThandaPuck on a table in a bright living room with a window AC"
              width={2000}
              height={1250}
              unoptimized
              className="block aspect-[4/3] h-auto w-full object-cover object-[50%_82%] md:aspect-[2/1]"
            />
          </div>
          <p className="m-0 mt-5 max-w-3xl text-xl leading-snug">
            <b className="font-semibold">Talks to your AC like a remote.</b> Put it where it can see the AC. If the Wi-Fi goes, it keeps working on its own.
          </p>
          <div className="mt-10 grid gap-10 md:mt-12 md:grid-cols-3 md:gap-12">
            {[
              ["Learns what you like", "It starts from the number you set. Every change you make on the remote or in the app teaches it."],
              ["Saves without asking", "It goes a little warmer, one degree at a time, as long as your family is fine with it. Never above 27 °C, or 26 °C for a baby or an older person."],
              ["You stay in charge", "Your choice always wins. If the room is too warm for 10 minutes, it cools."],
            ].map(([t, d]) => (
              <div key={t} className="border-t-2 border-ink pt-4">
                <h3 className="m-0 text-xl font-semibold">{t}</h3>
                <p className="m-0 mt-1 text-ink-soft">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <SetupAndFit />

        <section aria-labelledby="saving" className="glow-band mt-20 text-white md:mt-28">
          <div className="wrap grid items-end gap-8 py-14 md:grid-cols-[auto_1fr] md:gap-20 md:py-20">
            <p className="m-0">
              <b className="block text-7xl leading-none font-semibold md:text-9xl">Rs 6,307</b>
            </p>
            <div className="max-w-lg">
              <h2 id="saving" className="m-0 text-2xl leading-tight font-semibold md:text-3xl">
                less for one AC in one Delhi summer
              </h2>
              <p className="m-0 mt-3 text-lg text-white/90">
                That is for a home that leaves the AC at 18 °C all night, when 24 °C would do. If you already set 24 °C, it is Rs 845 less.
              </p>
              <p className="m-0 mt-3 text-white/85">
                Simulated for a 1.5 ton inverter AC at Rs 8.4 a unit.{" "}
                <Link href="/lab" className="text-white underline underline-offset-4">
                  Try your own city
                </Link>
              </p>
            </div>
          </div>
        </section>

        <Reviews />
        <Questions />
        <OrderHelp />
      </main>
      <SiteFooter />
      <OrderBar />
      <HelpBox />
    </div>
  );
}
