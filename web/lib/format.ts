import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const inr = new Intl.NumberFormat("en-IN");
const inr1 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inr2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole number with Indian digit grouping (1,00,000). */
export const fmtInt = (n: number) => inr.format(Math.round(n));
export const fmt1 = (n: number) => inr1.format(n);
export const fmt2 = (n: number) => inr2.format(n);
export const fmtKw = (n: number) => `${fmtInt(n)} kW`;
export const fmtRs = (n: number) => `Rs ${fmtInt(n)}`;

/** Series index (0 = 5 PM, one per minute) to "8:30 PM". */
export function clockLabel(i: number): string {
  const mins = (17 * 60 + Math.round(i)) % 1440;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Short hour label for chart axes: "7 PM". */
export function hourLabel(i: number): string {
  const h = Math.floor(((17 * 60 + i) % 1440) / 60);
  return `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
}

const istClock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** Unix seconds as the time in India: "12:45 AM". */
export const istTime = (unix: number) => istClock.format(new Date(unix * 1000)).toUpperCase();
export const homesText = (n: number) => `${fmtInt(n)} ${n === 1 ? "home" : "homes"}`;
