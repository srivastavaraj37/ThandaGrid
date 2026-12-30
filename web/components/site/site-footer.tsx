import Link from "next/link";
import { APP_FILE } from "@/lib/app-download";
import { config, isDiscomApp } from "@/lib/config";
import { PAGES } from "./pages";

export function SiteFooter() {
  if (isDiscomApp) return null;
  return (
    <footer className="mt-20 bg-[#0b3b2c] text-white md:mt-28 dark:border-t dark:border-line dark:bg-[#0a1410]">
      <div className="wrap grid gap-8 py-12 md:grid-cols-[1fr_auto] md:gap-20">
        <div className="flex max-w-xl flex-col gap-2">
          <span className="text-3xl font-semibold">ThandaGrid</span>
          <p className="m-0 text-white/85">
            Made by Saianshi Mohapatra (team leader), Esha Agrawal and Raj Srivastava for the Yuva Yodha Energy Tech Hackathon 2026
            by Schneider Electric, Challenge 02: Smart Buildings.
          </p>
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-10 p-0">
          {PAGES.map((p) => (
            <li key={p.href}>
              <Link href={p.href} className="flex min-h-9 items-center text-white no-underline hover:underline">
                {p.label}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/order" className="flex min-h-9 items-center text-white no-underline hover:underline">
              Order a ThandaPuck
            </Link>
          </li>
          <li>
            <Link href="/order#track" className="flex min-h-9 items-center text-white no-underline hover:underline">
              Track your order
            </Link>
          </li>
          <li>
            <Link href="/order#contact" className="flex min-h-9 items-center text-white no-underline hover:underline">
              Contact us
            </Link>
          </li>
          <li>
            <a href={APP_FILE} download className="flex min-h-9 items-center text-white no-underline hover:underline">
              Download the Android app
            </a>
          </li>
          {config.demoVideo && (
            <li>
              <a href={config.demoVideo} target="_blank" rel="noreferrer" className="flex min-h-9 items-center text-white no-underline hover:underline">
                Demo video
              </a>
            </li>
          )}
          {config.repoUrl && (
            <li>
              <a href={config.repoUrl} target="_blank" rel="noreferrer" className="flex min-h-9 items-center text-white no-underline hover:underline">
                Source code
              </a>
            </li>
          )}
        </ul>
      </div>
    </footer>
  );
}
