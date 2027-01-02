"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { cn } from "@/lib/format";

/** The price and the Order button stay in reach once the order part has scrolled away. */
export function OrderBar() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const order = document.getElementById("order");
    if (!order) return;
    const seen = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0));
    seen.observe(order);
    return () => seen.disconnect();
  }, []);
  // the Help button moves up while the bar is there
  useEffect(() => {
    document.documentElement.style.setProperty("--order-bar", show ? "4.5rem" : "0rem");
    return () => void document.documentElement.style.removeProperty("--order-bar");
  }, [show]);
  return (
    <div
      inert={!show}
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas transition-transform duration-300 ease-out motion-reduce:transition-none",
        !show && "translate-y-full",
      )}
    >
      <div className="wrap flex h-[4.5rem] items-center gap-4">
        <Image src="/site/v5-front.webp" alt="" width={48} height={48} unoptimized className="h-12 w-12 rounded-md object-cover" />
        <p className="m-0 min-w-0 flex-1 leading-tight">
          <b className="block text-lg font-semibold">ThandaPuck</b>
          <span className="text-ink-soft">Rs 1,299</span>
        </p>
        <a href="#order" className="btn btn-main btn-go min-h-12 px-6">
          Order
        </a>
      </div>
    </div>
  );
}
