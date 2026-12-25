import Image from "next/image";
import { cn } from "@/lib/format";

/** A hand holding a phone, with a light behind it. `children` is what the phone shows; `behind` sits behind the phone. */
export function HandPhone({ className, behind, children }: { className?: string; behind?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("absolute aspect-[1010/1220]", className)}>
      <div aria-hidden className="hand-glow" />
      {behind}
      <div className="hand-body pointer-events-none absolute inset-0">
        <div className="absolute top-[5%] left-[12.9%] h-[74.4%] w-[42.8%] pointer-events-auto overflow-hidden rounded-[8%/4%] bg-[#f4f0e2]">{children}</div>
        <Image src="/site/hand.webp" alt="" fill sizes="600px" unoptimized priority className="hand-photo" />
        <div aria-hidden className="hand-rim" />
      </div>
    </div>
  );
}
