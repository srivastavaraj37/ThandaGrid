"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { requestWindow } from "@/lib/dr-request";
import { homesText, istTime as at } from "@/lib/format";

/** The question before a real request goes out: how many homes, until when, and what the AC will do. */
export function AskHelpSheet({
  feederName,
  homes,
  sending,
  problem,
  onConfirm,
  onClose,
}: {
  /** null while closed */
  feederName: string | null;
  homes: number;
  sending: boolean;
  /** why the last try did not go out */
  problem: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(0);
  const open = feederName !== null;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setNow(Math.floor(Date.now() / 1000));
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  const { end, hold } = requestWindow(now);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="ask-help-title"
      className="m-0 mt-auto w-full max-w-none rounded-t-xl bg-surface p-0 text-ink backdrop:bg-[rgba(8,20,15,0.55)] md:m-auto md:max-w-xl md:rounded-lg"
    >
      <div className="flex flex-col gap-5 px-5 pt-5 pb-7 md:p-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="ask-help-title" className="m-0 text-2xl leading-tight font-semibold">
              Ask {feederName} for help?
            </h2>
            <p className="m-0 mt-1 text-ink-soft">Now until {at(end)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-surface-2">
            <X size={22} aria-hidden />
          </button>
        </div>

        <ul className="m-0 flex list-disc flex-col gap-2 pl-5">
          <li>
            <b className="font-semibold">{homesText(homes)}</b> will get this on the family app. The family can say no.
          </li>
          {hold ? (
            <>
              <li>
                An AC that is on goes{" "}
                <b className="font-semibold">
                  up to 3 °C above the family’s own temperature from {hold.from <= now ? "now" : at(hold.from)} to {hold.midnight ? "midnight" : at(hold.to)}
                </b>
                {hold.midnight ? ", then homes finish in turns over 45 minutes." : "."}
              </li>
              <li>It is never set above 27 °C for this. A room that gets too warm is cooled again.</li>
            </>
          ) : (
            <li>
              Homes help from 6:30 PM to midnight. This request ends before that, so <b className="font-semibold">no AC will change</b>. The family
              still sees it and can answer.
            </li>
          )}
        </ul>

        {problem && (
          <p role="alert" className="m-0 rounded-md bg-warm-soft px-4 py-3 text-warm-ink">
            {problem}
          </p>
        )}
        <div className="mt-1 grid grid-cols-2 gap-3">
          <button type="button" onClick={onClose} className="btn">
            Cancel
          </button>
          <button type="button" onClick={onConfirm} disabled={sending} className="btn border-warm disabled:opacity-60 bg-warm text-white hover:border-warm hover:brightness-90 dark:text-[#2a1205]">
            {sending ? "Sending…" : "Send request"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
