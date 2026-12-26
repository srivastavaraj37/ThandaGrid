import Image from "next/image";
import { type DiscomRole, ROLES } from "@/lib/discom-roles";
import { cn } from "@/lib/format";
import curve from "@/lib/site/evening-curve.json";

const kw = curve.without.kw;
const TOP = 1500; // the curve stays in the lower half of the card
const line = kw.map((v, i) => `${i ? "L" : "M"}${i} ${TOP - v}`).join("");

/** The pass of one staff account: who they are and what they may do. Turns a little towards the cursor. */
export function StaffPass({ name, login, role, className }: { name: string; login: string; role: DiscomRole; className?: string }) {
  return (
    <div className={cn("tilt w-full max-w-sm", className)}>
      <div data-role={role} className="pass lit tilt-inner relative flex aspect-[1.586] flex-col justify-between overflow-hidden rounded-2xl p-5 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.55)] sm:p-6">
        <svg aria-hidden viewBox={`0 0 ${kw.length - 1} ${TOP}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full [mask-image:linear-gradient(90deg,transparent_38%,#000_78%)]">
          <path d={`${line}L${kw.length - 1} ${TOP}L0 ${TOP}Z`} fill="#fff" fillOpacity={0.09} />
          <path d={line} fill="none" stroke="#fff" strokeOpacity={0.4} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="relative flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-semibold">
            <Image src="/icons/logo.svg" alt="" width={24} height={24} unoptimized />
            DISCOM staff
          </span>
          <span className="font-semibold">{ROLES[role].label}</span>
        </div>
        <div className="relative min-w-0">
          <p className={cn("m-0 truncate text-2xl leading-tight font-semibold sm:text-3xl", !name && "opacity-60")}>{name || "Name"}</p>
          <p className={cn("m-0 truncate text-lg", !login && "opacity-60")}>{login || "User ID"}</p>
        </div>
      </div>
    </div>
  );
}
