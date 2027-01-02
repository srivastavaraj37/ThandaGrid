"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/format";

/** The new case in 3D, from our own design files, and one photo of the prototype that works today. */
const PICTURES = [
  { src: "/site/v5-front.webp", alt: "The new ThandaPuck from the front: a flat white top with the glowing logo, and black ribbed sides with openings for the infrared lights", label: "Front" },
  { src: "/site/v5-low.webp", alt: "The front of the new ThandaPuck at eye level: three openings for the infrared lights", label: "Front, at eye level" },
  { src: "/site/v5-side.webp", alt: "The side of the new ThandaPuck, with the openings in front of the sensor", label: "Sensor side" },
  { src: "/site/v5-back.webp", alt: "The back of the new ThandaPuck with a white USB-C cable", label: "Back, with the cable" },
  { src: "/site/v5-top.webp", alt: "The new ThandaPuck from above: a round white top with the logo in the middle", label: "From above" },
  { src: "/site/real-puck.webp", alt: "A photo of our working ThandaPuck in its first case: a clear lid with a red light, and a black base with a blue sensor", label: "Photo of the prototype working today" },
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
      <div role="group" aria-label="Pictures of the ThandaPuck" className="grid grid-cols-6 gap-2 sm:gap-3">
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
      <figcaption className="text-ink-soft">{at === PICTURES.length - 1 ? "A photo of the prototype we have working today, in its first case." : "Our new case, in 3D. The last picture is a photo of the prototype we have working today."}</figcaption>
    </figure>
  );
}
