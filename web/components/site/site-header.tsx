"use client";

import { ArrowLeft, Download, Info, Keyboard, Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_FILE } from "@/lib/app-download";
import { isDiscomApp } from "@/lib/config";
import { SHORTCUTS_OPEN } from "@/lib/shortcuts";
import { cn } from "@/lib/format";
import { PAGES } from "./pages";

/** The same top menu on every page; `account` is the signed-in DISCOM user's menu. The DISCOM phone app gets a small bar with a back arrow instead. */
export function SiteHeader({ className, account }: { className?: string; account?: React.ReactNode }) {
  const path = (usePathname() || "/").replace(/(.)\/$/, "$1");
  const [open, setOpen] = useState(false);
  // families can sign in on the family app's page; the session is the app's own (family-app/src/services/phoneAuth.ts)
  const [home, setHome] = useState<"Sign in" | "My home" | null>(null);
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_FAMILY_LOGIN) return;
    const look = () => setHome(localStorage.getItem("tg.web.session") ? "My home" : "Sign in");
    look();
    window.addEventListener("storage", look);
    window.addEventListener("tg-app", look);
    return () => {
      window.removeEventListener("storage", look);
      window.removeEventListener("tg-app", look);
    };
  }, []);
  const on = (href: string) => path === href || (href === "/discom" && path.startsWith("/discom/"));
  const inner = path !== "/" && path !== "/discom";

  return (
    <header className={cn("site-header sticky top-0 z-30 border-b border-line bg-canvas", className)}>
      <div className="wrap flex h-16 items-center gap-2 lg:gap-8">
        {isDiscomApp && inner && (
          <Link href="/" aria-label="Back to the dashboard" className="-ml-3 flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-2">
            <ArrowLeft size={22} aria-hidden />
          </Link>
        )}
        <Link href="/" className="flex min-h-11 items-center gap-2.5 text-ink no-underline">
          <Image src="/icons/logo.svg" alt="" width={30} height={30} unoptimized priority />
          <span className="text-xl font-semibold max-[359px]:text-base">{isDiscomApp ? "ThandaGrid for DISCOMs" : "ThandaGrid"}</span>
        </Link>

        {!isDiscomApp && (
          <nav aria-label="Main" className="hidden h-full gap-5 whitespace-nowrap lg:flex xl:gap-7">
            {PAGES.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                aria-current={on(p.href) ? "page" : undefined}
                className={cn(
                  "flex h-full items-center border-b-2 border-transparent pt-0.5 text-ink no-underline hover:border-line-strong",
                  on(p.href) && "border-brand font-semibold hover:border-brand",
                )}
              >
                {p.label}
              </Link>
            ))}
          </nav>
        )}

        <div className="ml-auto flex items-center">
          {isDiscomApp && !inner && (
            <Link href="/about-data" aria-label="About ThandaGrid and its data" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-2">
              <Info size={20} aria-hidden />
            </Link>
          )}
          {!isDiscomApp && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(SHORTCUTS_OPEN))}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden h-11 w-11 items-center justify-center rounded-md text-ink transition-colors hover:bg-surface-2 xl:flex"
            >
              <Keyboard size={20} aria-hidden />
            </button>
          )}
          <ThemeToggle />
          {!isDiscomApp && !account && (
            <a href={APP_FILE} download className="ml-1 flex min-h-11 items-center rounded-md px-3 whitespace-nowrap text-ink no-underline hover:bg-surface-2 max-xl:hidden">
              Get the app
            </a>
          )}
          {!isDiscomApp && !account && home && path !== "/home" && (
            <Link href="/home" className="xl:ml-0 ml-1 flex min-h-11 items-center rounded-md px-3 font-semibold whitespace-nowrap text-ink no-underline hover:bg-surface-2 max-sm:hidden">
              {home}
            </Link>
          )}
          {!isDiscomApp && !account && (
            <Link href={path === "/order" ? "#order" : "/order"} className="btn btn-main max-sm:px-3.5 sm:ml-2 max-lg:mr-1">
              Order
            </Link>
          )}
          {account}
          {!isDiscomApp && (
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label="Menu"
              className="-mr-2 flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 font-semibold hover:bg-surface-2 lg:hidden"
            >
              {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
              <span className="max-sm:hidden">Menu</span>
            </button>
          )}
        </div>
      </div>

      {open && (
        <nav id="site-menu" aria-label="Main" className="wrap absolute inset-x-0 top-full border-y border-line bg-canvas pb-3 shadow-lg lg:hidden">
          {PAGES.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              onClick={() => setOpen(false)}
              aria-current={on(p.href) ? "page" : undefined}
              className={cn("flex min-h-13 items-center border-b border-line text-lg text-ink no-underline", on(p.href) && "font-semibold text-brand-ink")}
            >
              {p.label}
            </Link>
          ))}
          {!account && home && path !== "/home" && (
            <Link href="/home" onClick={() => setOpen(false)} className="flex min-h-13 items-center border-b border-line text-lg font-semibold text-ink no-underline sm:hidden">
              {home}
            </Link>
          )}
          <a href={APP_FILE} download onClick={() => setOpen(false)} className="flex min-h-13 items-center gap-2.5 text-lg text-ink no-underline">
            <Download size={20} aria-hidden />
            Get the Android app
          </a>
        </nav>
      )}
    </header>
  );
}
