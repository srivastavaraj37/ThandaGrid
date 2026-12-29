"use client";

import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FamilyAccount, FamilyPhone } from "@/components/family-account";
import { HandPhone } from "@/components/site/hand-phone";
import { SiteHeader } from "@/components/site/site-header";
import { APP_FILE, APP_NEEDS } from "@/lib/app-download";

/** The family app is built from family-app and served at /family. */
const APP_URL = "/family/";
const APP_WIDTH = 390;
const NOTCH = 34;

/** The app in the hand behaves like a phone: it scrolls without a scroll bar, and the website's shortcuts still work after a click in it. */
function onAppLoad(e: React.SyntheticEvent<HTMLIFrameElement>) {
  const app = e.currentTarget.contentWindow;
  if (!app) return;
  const style = app.document.createElement("style");
  style.textContent = "*{scrollbar-width:none}";
  app.document.head.append(style);
  app.addEventListener("keydown", (k) => {
    const at = k.target as Element | null;
    if (k.defaultPrevented || k.repeat || k.key.length !== 1 || k.key === " " || at?.closest?.("input,textarea,select,[contenteditable]")) return;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k.key, ctrlKey: k.ctrlKey, metaKey: k.metaKey, altKey: k.altKey, cancelable: true }));
  });
}

/**
 * On a phone the family app fills the page under the website's own bar. On a tablet or laptop the real app runs inside the
 * phone in the hand, at phone size, exactly as a family sees it.
 */
export function FamilyFrame() {
  const [wide, setWide] = useState<boolean | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    setWide(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (wide === null) return <div className="min-h-dvh bg-[#f4f0e2]" aria-hidden />;
  if (!wide)
    return (
      <div className="flex h-dvh flex-col bg-canvas">
        <SiteHeader />
        <FamilyPhone>
          <iframe id="family-app" src={APP_URL} onLoad={onAppLoad} title="ThandaGrid family app" allow="microphone; camera; clipboard-write" className="h-full w-full border-0" />
        </FamilyPhone>
      </div>
    );

  return (
    <div className="flex h-dvh min-h-[40rem] flex-col bg-canvas">
      <SiteHeader />
      <main data-step={0} className="story relative min-h-0 flex-1 overflow-hidden">
        <div className="wrap grid h-full grid-rows-[auto_1fr] items-center gap-6 pt-8 md:grid-cols-[minmax(0,19rem)_1fr] md:grid-rows-1 md:pt-0 lg:grid-cols-[minmax(0,23rem)_1fr]">
          <div className="z-10 flex max-w-xl flex-col items-start gap-3 lg:gap-4">
            <FamilyAccount>
              <h1 className="m-0 text-3xl leading-tight font-semibold md:text-4xl lg:text-5xl">The family app</h1>
              <p className="m-0 lg:text-lg">Tap and scroll as you would on a phone. Choose the demo puck to look around without a device.</p>
              <p className="m-0 opacity-80">With the demo puck the room is simulated, and the app says so.</p>
            </FamilyAccount>
            <div className="mt-2 flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-current/15 pt-5">
              <a href={APP_FILE} download className="btn border-current bg-transparent text-inherit">
                <Download size={18} strokeWidth={2.25} aria-hidden />
                Download for Android
              </a>
              <span className="text-sm opacity-80">{APP_NEEDS}</span>
            </div>
          </div>
          <div className="relative h-full min-h-0 w-full">
            <HandPhone className="top-[3%] left-1/2 h-[112%] -translate-x-[36%] max-lg:top-auto max-lg:-bottom-6 max-lg:h-[min(112%,84vw)]">
              <LiveApp />
            </HandPhone>
          </div>
        </div>
      </main>
    </div>
  );
}

/** The app itself, scaled to the phone's screen. The strip beside the notch takes the colour of the app's own page. */
function LiveApp() {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ scale: 0, height: 0 });
  const [strip, setStrip] = useState("#f4f0e2");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const scale = el.offsetWidth / APP_WIDTH;
      setSize({ scale, height: el.offsetHeight / scale - NOTCH });
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    const colour = setInterval(() => {
      const doc = frame.current?.contentDocument;
      let at: Element | null | undefined = doc?.elementFromPoint(3, 3);
      while (at) {
        const bg = getComputedStyle(at).backgroundColor;
        if (bg.startsWith("rgb(")) return setStrip(bg);
        at = at.parentElement;
      }
    }, 600);
    return () => {
      seen.disconnect();
      clearInterval(colour);
    };
  }, []);

  return (
    <div ref={box} className="absolute inset-0 transition-colors duration-500" style={{ background: strip }}>
      {size.scale > 0 && (
        <iframe
          ref={frame}
          id="family-app"
          src={APP_URL}
          onLoad={onAppLoad}
          title="ThandaGrid family app"
          allow="microphone; camera; clipboard-write"
          className="absolute left-0 origin-top-left border-0"
          style={{ top: NOTCH * size.scale, width: APP_WIDTH, height: size.height, transform: `scale(${size.scale})` }}
        />
      )}
    </div>
  );
}
