"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isDiscomApp } from "@/lib/config";
import { focusOf, setShortcutsOn, SHORTCUTS_OPEN, shortcutKey, shortcutsOn } from "@/lib/shortcuts";
import { toggleTheme } from "@/components/theme-toggle";

const GO: Record<string, { href: string; label: string }> = {
  h: { href: "/", label: "Front page" },
  f: { href: "/home", label: "Family app" },
  d: { href: "/discom", label: "DISCOM dashboard" },
  l: { href: "/device", label: "Live device" },
  s: { href: "/lab", label: "Simulation lab" },
  o: { href: "/about-data", label: "Our data" },
};
const DISCOM = [
  { keys: ["Space"], label: "Planning: play or pause the evening" },
  { keys: ["←", "→"], label: "Planning: move the time by 10 minutes" },
  { keys: ["1", "2", "3"], label: "Planning: choose a feeder" },
  { keys: ["A"], label: "Live: open Ask for help. Nothing is sent until you confirm" },
];
const NEXT_KEY_MS = 1500;

/** Shortcuts that work on every page, and the list of all of them (press ?). */
export function Shortcuts() {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [on, setOn] = useState(true);

  useEffect(() => {
    if (isDiscomApp) return;
    let goUntil = 0;
    const show = () => {
      setOn(shortcutsOn());
      if (!document.querySelector("dialog[open]")) ref.current?.showModal();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutsOn() || e.repeat) return;
      const key = shortcutKey(e, focusOf(e.target));
      if (key === "?" && ref.current?.open) return ref.current.close();
      if (!key || key === "Shift" || document.querySelector("dialog[open]")) return;
      const going = Date.now() < goUntil;
      goUntil = 0;
      const page = going && Object.hasOwn(GO, key) ? GO[key] : undefined;
      if (page) router.push(page.href);
      else if (key === "g") goUntil = Date.now() + NEXT_KEY_MS;
      else if (key === "?") show();
      else if (key === "t") toggleTheme();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(SHORTCUTS_OPEN, show);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(SHORTCUTS_OPEN, show);
    };
  }, [router]);

  if (isDiscomApp) return null;
  return (
    <dialog
      ref={ref}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="shortcuts-title"
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-lg bg-surface p-0 text-ink backdrop:bg-[rgba(8,20,15,0.55)]"
    >
      <div className="p-6 md:p-8">
        <div className="flex items-center justify-between">
          <h2 id="shortcuts-title" className="m-0 text-2xl font-semibold">
            Keyboard shortcuts
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-2">
            <X size={22} aria-hidden />
          </button>
        </div>
        <div className="mt-4 grid gap-x-12 gap-y-6 md:grid-cols-2">
          <Group title="Go to" rows={Object.entries(GO).map(([k, p]) => ({ keys: ["G", k.toUpperCase()], label: p.label }))} />
          <div className="flex flex-col gap-6">
            <Group title="On the DISCOM dashboard" rows={DISCOM} />
            <Group
              title="Everywhere"
              rows={[
                { keys: ["T"], label: "Light or dark" },
                { keys: ["?"], label: "Show this list" },
              ]}
            />
          </div>
        </div>
        <label className="mt-6 flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-5">
          Use keyboard shortcuts on this website
          <input
            type="checkbox"
            role="switch"
            checked={on}
            onChange={(e) => {
              setOn(e.target.checked);
              setShortcutsOn(e.target.checked);
            }}
            className="switch"
          />
        </label>
      </div>
    </dialog>
  );
}

function Group({ title, rows }: { title: string; rows: { keys: string[]; label: string }[] }) {
  return (
    <section>
      <h3 className="m-0 mb-2 text-base font-semibold text-ink-soft">{title}</h3>
      <dl className="m-0 flex flex-col gap-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-4">
            <dt className="leading-7">{r.label}</dt>
            <dd className="m-0 flex shrink-0 gap-1">
              {r.keys.map((k) => (
                <kbd key={k} className="flex h-7 min-w-7 items-center justify-center rounded border border-line-strong bg-surface-2 px-1.5 font-[inherit] text-sm font-semibold">
                  {k}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
