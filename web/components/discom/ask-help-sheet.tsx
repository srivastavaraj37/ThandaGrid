"use client";

import { Fan, ShieldCheck, Thermometer, Users, X, Zap } from "lucide-react";
import { useEffect, useRef } from "react";
import { FAN_MED_W } from "@/lib/sim/feeder";
import { FAN_W } from "@/lib/sim/room";
import { clockLabel, fmtInt } from "@/lib/format";

export function AskHelpSheet({
  open,
  feederName,
  homes,
  fromIdx,
  toIdx,
  onConfirm,
  onClose,
}: {
  open: boolean;
  feederName: string;
  homes: number;
  fromIdx: number;
  toIdx: number;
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

  const extraKw = (homes * (FAN_MED_W - FAN_W)) / 1000;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="ask-help-title"
      className="m-0 mt-auto w-full max-w-none rounded-t-[32px] bg-surface p-0 text-ink backdrop:bg-[rgba(8,20,15,0.55)] md:m-auto md:max-w-lg md:rounded-[28px]"
    >
      <div className="flex flex-col gap-4 px-5 pt-3 pb-7 md:p-7">
        <div aria-hidden className="mx-auto h-1.5 w-11 rounded-full bg-line-strong md:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-warm-soft">
              <Zap size={26} className="text-warm" aria-hidden />
            </span>
            <div className="flex flex-col">
              <span className="text-xs font-bold tracking-wider text-warm-ink">GRID HELP REQUEST</span>
              <span className="text-sm text-ink-soft">
                {clockLabel(fromIdx)} to {clockLabel(toIdx)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-2"
          >
            <X size={22} aria-hidden />
          </button>
        </div>

        <h2 id="ask-help-title" className="m-0 text-[24px] leading-tight font-extrabold tracking-tight">
          Ask {feederName} homes for help?
        </h2>

        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-[20px] border border-line p-0">
          <li className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Users size={20} className="shrink-0 text-ink-soft" aria-hidden />
            <span className="text-[15px]">
              <b>{fmtInt(homes)} homes</b> get a notification and can say no
            </span>
          </li>
          <li className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Fan size={20} className="shrink-0 text-ink-soft" aria-hidden />
            <span className="text-[15px]">
              Fans go from <b>low to medium</b>
            </span>
          </li>
          <li className="flex items-center gap-3 px-4 py-3">
            <Thermometer size={20} className="shrink-0 text-ink-soft" aria-hidden />
            <span className="text-[15px]">
              AC stays at <b>28 °C</b>, never set warmer
            </span>
          </li>
        </ul>

        <div className="flex flex-col gap-1 rounded-2xl bg-surface-2 px-4 py-3">
          <span className="text-sm font-bold">Effect on feeder load (simulated)</span>
          <span className="text-sm leading-relaxed text-ink-soft">
            Fans add about <b className="text-ink">+{fmtInt(extraKw)} kW</b>. The AC load does not drop further: the extra
            fan speed keeps rooms at 28 °C comfortable on a hot evening, so families keep the peak setting.
          </span>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl bg-brand-soft px-4 py-3 text-brand-ink">
          <ShieldCheck size={20} className="mt-0.5 shrink-0" aria-hidden />
          <span className="text-sm leading-relaxed">Comfort always wins. Any home that gets too warm cools down straight away.</span>
        </div>

        <div className="mt-1 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-14 rounded-[18px] border-2 border-line-strong text-[17px] font-bold hover:bg-surface-2"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-14 rounded-[18px] bg-warm text-[17px] font-bold text-white hover:opacity-90 dark:text-[#2a1205]"
          >
            Send request
          </button>
        </div>
      </div>
    </dialog>
  );
}
