"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/format";

/** Pictures of the ThandaPuck. To use a new photo, save it under the same name in public/site. */
const PICTURES = [
  { src: "/site/puck-room.webp", alt: "The ThandaPuck on a wooden shelf in evening light: a low round white device with a dark band", label: "On a shelf" },
  { src: "/site/puck-sensor.webp", alt: "The side of the ThandaPuck with the blue sensor window", label: "Sensor side" },
  { src: "/site/puck-switch.webp", alt: "The side of the ThandaPuck with the on and off switch and the power socket", label: "Switch side" },
  { src: "/site/puck-sensor-close.webp", alt: "The sensor window up close, below the dark band", label: "Sensor up close" },
  { src: "/site/puck-switch-close.webp", alt: "The switch and the power socket up close", label: "Switch up close" },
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
      <figcaption className="text-ink-soft">3D pictures of our case design. Today’s working prototype is on a breadboard.</figcaption>
    </figure>
  );
}
