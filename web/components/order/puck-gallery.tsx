"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/format";

/** Studio pictures of our real prototype, made from our own photos: cut out, retouched (one missing screw filled in), on a studio background. */
const PICTURES = [
  { src: "/site/real-off.webp", alt: "Our real ThandaPuck switched off, with the blue sensor in the black base", label: "Sensor side" },
  { src: "/site/real-switch.webp", alt: "The side of our real ThandaPuck with the power socket and the on and off switch", label: "Switch side" },
  { src: "/site/real-sensor.webp", alt: "Our real ThandaPuck, switched on: a soft red light glows through the clear lid, and the blue sensor sits in the black base", label: "Switched on, sensor side" },
  { src: "/site/real-front.webp", alt: "The front of our real ThandaPuck: the arrow on the lid points at the AC", label: "Front, points at the AC" },
  { src: "/site/real-top.webp", alt: "Our real ThandaPuck from above: the infrared lights in the slot, and the arrow", label: "From above" },
];

export function PuckGallery() {
  const [at, setAt] = useState(0);
  return (
    <figure className="m-0 flex flex-col gap-3">
      <div className="relative aspect-[8/7] overflow-hidden rounded-lg bg-dusk">
        {PICTURES.map((p, i) => (
          <Image
            key={p.src}
            src={p.src}
            alt={i === at ? p.alt : ""}
            aria-hidden={i !== at}
            fill
            unoptimized
            priority={i === 0}
            loading={i === 0 ? undefined : "lazy"}
            className={cn("object-cover transition-opacity duration-500", i === at ? "opacity-100" : "opacity-0")}
          />
        ))}
      </div>
      <div role="group" aria-label="Pictures of the ThandaPuck" className="grid grid-cols-5 gap-2 sm:gap-3">
        {PICTURES.map((p, i) => (
          <button
            key={p.src}
            type="button"
            onClick={() => setAt(i)}
            aria-label={p.label}
            aria-pressed={i === at}
            className={cn("relative aspect-[8/7] overflow-hidden rounded-md outline-offset-2", i === at ? "outline-2 outline-ink" : "opacity-75 transition-opacity hover:opacity-100")}
          >
            <Image src={p.src} alt="" fill unoptimized className="object-cover" />
          </button>
        ))}
      </div>
      <figcaption className="text-ink-soft">Photos of our real working prototype, retouched and set on a studio background. The 3D pictures below show the case in white.</figcaption>
    </figure>
  );
}
