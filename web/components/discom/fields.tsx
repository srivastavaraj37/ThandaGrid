"use client";

import { Check, Eye, EyeOff } from "lucide-react";
import { type InputHTMLAttributes, type KeyboardEvent, useId, useState } from "react";
import { type DiscomRole, ROLES, STAFF_ROLES } from "@/lib/discom-roles";
import { cn } from "@/lib/format";

const box = "h-13 w-full rounded-lg border border-line-strong bg-surface px-4 text-lg text-ink transition-colors hover:border-ink";

export function Field({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const secret = input.type === "password";
  const readCaps = (e: KeyboardEvent) => setCaps(e.getModifierState("CapsLock"));
  const note = secret && caps ? "Caps Lock is on." : hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          {...input}
          {...(secret && { onKeyDown: readCaps, onKeyUp: readCaps, onBlur: () => setCaps(false) })}
          id={id}
          type={secret && shown ? "text" : input.type}
          aria-describedby={note ? `${id}-note` : undefined}
          className={cn(box, secret && "pr-13")}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(!shown)}
            aria-label={shown ? "Hide the password" : "Show the password"}
            className="absolute inset-y-1 right-1 flex w-11 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {shown ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
          </button>
        )}
      </div>
      {note && (
        <span id={`${id}-note`} className="text-ink-soft">
          {note}
        </span>
      )}
    </div>
  );
}

/** A rule that ticks itself off while the person types. */
export function Rule({ met, children }: { met: boolean; children: React.ReactNode }) {
  return (
    <li className={cn("flex items-center gap-2.5 transition-colors", met ? "text-ink" : "text-ink-soft")}>
      <span aria-hidden className={cn("flex h-5 w-5 items-center justify-center rounded-full border transition-colors", met ? "border-[var(--switch-on)] bg-[var(--switch-on)] text-white" : "border-line-strong")}>
        {met && <Check size={13} strokeWidth={3} />}
      </span>
      {children}
      <span className="sr-only">{met ? "(done)" : "(not yet)"}</span>
    </li>
  );
}

/** What a person may do, as one group of rows. */
export function RolePicker({ value, onChange }: { value: DiscomRole; onChange: (r: DiscomRole) => void }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 font-semibold">What this person may do</legend>
      <div className="overflow-hidden rounded-lg border border-line-strong">
        {STAFF_ROLES.map((r, i) => (
          <label
            key={r}
            className={cn(
              "flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-surface-2 has-checked:bg-surface-2 has-focus-visible:outline-3 has-focus-visible:-outline-offset-3 has-focus-visible:outline-brand",
              i > 0 && "border-t border-line",
            )}
          >
            <input type="radio" name="role" checked={value === r} onChange={() => onChange(r)} className="h-5 w-5 shrink-0 accent-[var(--switch-on)] outline-none" />
            <span className="leading-snug">
              <b className="block font-semibold">{ROLES[r].label}</b>
              <span className="text-ink-soft">{ROLES[r].about}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="m-0 rounded-lg bg-warm-soft px-4 py-3 text-warm-ink">
      {children}
    </p>
  );
}
