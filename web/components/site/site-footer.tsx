import Link from "next/link";
import { config, isDiscomApp } from "@/lib/config";
import { PAGES } from "./pages";

export function SiteFooter() {
  if (isDiscomApp) return null;
  return (
    <footer className="mt-20 border-t border-line">
      <div className="wrap grid gap-8 py-10 md:grid-cols-[1fr_auto] md:gap-20">
        <div className="flex max-w-xl flex-col gap-2">
          <span className="text-lg font-semibold">ThandaGrid</span>
          <p className="m-0 text-ink-soft">
            Made by Saianshi Mohapatra (team leader), Esha Agrawal and Raj Srivastava for the Yuva Yodha Energy Tech Hackathon 2026
            by Schneider Electric, Challenge 02: Smart Buildings.
          </p>
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-10 p-0">
          {PAGES.map((p) => (
            <li key={p.href}>
              <Link href={p.href} className="flex min-h-9 items-center text-ink no-underline hover:underline">
                {p.label}
              </Link>
            </li>
          ))}
          {config.demoVideo && (
            <li>
              <a href={config.demoVideo} target="_blank" rel="noreferrer" className="flex min-h-9 items-center text-ink no-underline hover:underline">
                Demo video
              </a>
            </li>
          )}
          {config.repoUrl && (
            <li>
              <a href={config.repoUrl} target="_blank" rel="noreferrer" className="flex min-h-9 items-center text-ink no-underline hover:underline">
                Source code
              </a>
            </li>
          )}
        </ul>
      </div>
    </footer>
  );
}
