"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

/** The family app is built from ThandaGrid_main/mobile and served at /family. */
const APP_URL = "/family/";

/**
 * On a phone the family app opens full screen. On a laptop it is shown inside a phone frame, at phone size,
 * exactly as a family sees it.
 */
export function FamilyFrame() {
  const [wide, setWide] = useState<boolean | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    if (!mq.matches) {
      window.location.replace(APP_URL);
      return;
    }
    setWide(true);
    const onChange = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (!wide) return <div className="min-h-dvh bg-[#f4f0e2]" aria-hidden />;

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#dceaf4,#f4f0e2_70%)] py-8">
      <Link
        href="/"
        aria-label="Back to the ThandaGrid overview"
        className="absolute top-5 left-5 flex h-11 w-11 items-center justify-center rounded-full bg-white/70 text-[#1f3547] hover:bg-white"
      >
        <ArrowLeft size={22} aria-hidden />
      </Link>
      <div className="h-[844px] max-h-[calc(100dvh-4rem)] w-[390px] overflow-hidden rounded-[48px] border-[10px] border-[#1f3547] bg-[#f4f0e2] shadow-[0_30px_80px_rgba(31,53,71,0.35)]">
        <iframe
          src={APP_URL}
          title="ThandaGrid family app"
          className="h-full w-full border-0"
          allow="microphone; camera; clipboard-write"
        />
      </div>
    </div>
  );
}
