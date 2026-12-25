"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { clockLabel, fmtInt } from "@/lib/format";

export function AskHelpSheet({
  open,
  feederName,
  homes,
  fromIdx,
  toIdx,
  liveDevice,
  sending,
  problem,
  onConfirm,
  onClose,
}: {
  open: boolean;
  feederName: string;
  homes: number;
  fromIdx: number;
  toIdx: number;
  /** the real ThandaPuck (and its family app) is on this feeder */
  liveDevice: boolean;
  sending: boolean;
  /** why the last try did not go out */
  problem: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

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
              Ask {feederName} homes for help?
            </h2>
            <p className="m-0 mt-1 text-ink-soft">
              {clockLabel(fromIdx)} to {clockLabel(toIdx)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-surface-2">
            <X size={22} aria-hidden />
          </button>
        </div>

        <ul className="m-0 flex list-disc flex-col gap-2 pl-5">
          <li>
            <b className="font-semibold">{fmtInt(homes)} homes</b> get the request, and any of them can say no.
          </li>
          <li>
            Homes hold <b className="font-semibold">28 °C from 6:30 PM to midnight</b>, then finish in turns over 45 minutes.
          </li>
          <li>The AC is never set warmer than 28 °C. Only the fan goes up. A home that gets too warm cools down straight away.</li>
        </ul>

        <p className={`m-0 rounded-md px-4 py-3 ${liveDevice ? "bg-brand-soft text-brand-ink" : "bg-surface-2"}`}>
          {liveDevice ? (
            <>
              <b className="font-semibold">This includes the real ThandaPuck.</b> Its family app gets the request and can accept or say no.
            </>
          ) : (
            <>
              <b className="font-semibold">Simulated homes only.</b> The real ThandaPuck is on Feeder 1, so no family app gets this request.
            </>
          )}
        </p>

        <p className="m-0 text-ink-soft">
          Expect a lower load before 7 PM and after 11 PM. From 7 to 11 PM homes are already at 28 °C, so the faster fan adds a little.
          You will see the simulated kW once the request is sent.
        </p>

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
