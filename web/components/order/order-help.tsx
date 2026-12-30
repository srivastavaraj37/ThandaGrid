"use client";

import { ContactLinks } from "./contact-links";
import { HELP_EVENT } from "./help-box";
import { TrackOrder } from "./track-order";

const h2 = "m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]";

/** Track an order, and reach the team. */
export function OrderHelp() {
  return (
    <section className="wrap grid gap-16 pt-20 md:grid-cols-2 md:gap-20 md:pt-28">
      <div id="track" className="scroll-mt-24">
        <h2 className={h2}>Track your order</h2>
        <p className="m-0 mt-3 mb-6 max-w-md text-ink-soft">Your order number is on the page you saw after ordering.</p>
        <div className="max-w-md">
          <TrackOrder group="track" listen />
        </div>
      </div>
      <div id="contact" className="scroll-mt-24">
        <h2 className={h2}>Contact us</h2>
        <p className="m-0 mt-3 mb-4 max-w-md text-ink-soft">A question before you order, or something not right? You reach the people who made it.</p>
        <ContactLinks />
        <button type="button" onClick={() => window.dispatchEvent(new Event(HELP_EVENT))} className="btn mt-4">
          Ask or report a problem
        </button>
      </div>
    </section>
  );
}
