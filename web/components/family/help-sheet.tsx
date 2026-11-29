"use client";

import { ArrowRight, ShieldCheck, Zap } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLang } from "@/lib/use-lang";

/** DISCOM help request, as a bottom sheet. "Not today" is exactly as big as "Yes". */
export function HelpSheet({
  open,
  untilLabel,
  onAnswer,
  onClose,
}: {
  open: boolean;
  untilLabel: string;
  onAnswer: (accept: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useLang();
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
      aria-labelledby="help-title"
      className="m-0 mt-auto w-full max-w-none rounded-t-[32px] bg-surface p-0 text-ink backdrop:bg-[rgba(8,20,15,0.55)] lg:mx-auto lg:max-w-[390px]"
    >
      <div className="flex flex-col gap-4 px-5 pt-3 pb-7">
        <div aria-hidden className="mx-auto h-1.5 w-11 rounded-full bg-line-strong" />
        <div className="flex items-center gap-3">
          <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl bg-warm-soft">
            <Zap size={28} className="text-warm" aria-hidden />
          </span>
          <div className="flex flex-col">
            <span className="text-[0.8125rem] font-bold tracking-wider text-warm-ink">{t("helpTag")}</span>
            <span className="text-sm text-ink-soft">{t("helpFrom")}</span>
          </div>
        </div>
        <h2 id="help-title" className="m-0 text-[1.625rem] leading-tight font-extrabold tracking-tight">
          {t("helpTitle")}
        </h2>
        <p className="m-0 text-lg leading-relaxed">{t("helpBody")}</p>
        <dl className="m-0 overflow-hidden rounded-[20px] border border-line">
          <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
            <dt className="text-base text-ink-soft">{t("fan")}</dt>
            <dd className="m-0 flex items-center gap-2 text-[1.0625rem] font-bold">
              {t("fanLow")} <ArrowRight size={18} className="text-brand" aria-hidden />
              <span className="text-brand">{t("fanMed")}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
            <dt className="text-base text-ink-soft">{t("helpAc")}</dt>
            <dd className="m-0 text-[1.0625rem] font-bold">{t("helpAcSame")}</dd>
          </div>
          <div className="flex items-center justify-between px-4 py-3.5">
            <dt className="text-base text-ink-soft">{t("helpUntil")}</dt>
            <dd className="m-0 text-[1.0625rem] font-bold">{untilLabel}</dd>
          </div>
        </dl>
        <div className="flex items-start gap-2.5 rounded-2xl bg-brand-soft px-3.5 py-3 text-brand-ink">
          <ShieldCheck size={20} className="mt-0.5 shrink-0" aria-hidden />
          <span className="text-[0.9375rem] leading-relaxed">{t("helpComfort")}</span>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onAnswer(false)}
            className="min-h-[60px] rounded-[20px] border-2 border-line-strong px-2 text-lg font-bold hover:bg-surface-2"
          >
            {t("helpNo")}
          </button>
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className="min-h-[60px] rounded-[20px] bg-brand px-2 text-lg font-bold text-on-brand hover:bg-brand-hover"
          >
            {t("helpYes")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
