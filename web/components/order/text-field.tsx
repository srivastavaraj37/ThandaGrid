import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/format";

type TextProps = { group?: string; label: string; name: string; value: string; onValue: (v: string) => void; problem?: string; long?: boolean } & Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "autoFocus" | "inputMode" | "autoComplete" | "maxLength" | "placeholder"
>;

export function Text({ group = "order", label, name, onValue, problem, long, ...rest }: TextProps) {
  const id = `${group}-${name}`;
  const shared = {
    ...rest,
    id,
    name,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onValue(e.target.value),
    "aria-invalid": !!problem,
    "aria-describedby": problem ? `${id}-problem` : undefined,
    className: cn(
      "w-full rounded-md border bg-surface px-4 text-lg text-ink transition-colors placeholder:text-ink-soft",
      long ? "block min-h-22 resize-y py-3" : "h-13",
      problem ? "border-warm" : "border-line-strong hover:border-ink",
    ),
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {long ? <textarea rows={2} {...shared} /> : <input {...shared} />}
      {problem && (
        <span id={`${id}-problem`} className="text-warm-ink">
          {problem}
        </span>
      )}
    </div>
  );
}
