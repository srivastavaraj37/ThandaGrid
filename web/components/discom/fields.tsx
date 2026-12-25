"use client";

import { Eye, EyeOff } from "lucide-react";
import { type InputHTMLAttributes, useId, useState } from "react";

const box = "h-12 w-full rounded-md border border-line-strong bg-surface px-3.5 text-ink hover:border-ink";

export function Field({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const secret = input.type === "password";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="relative">
        <input {...input} id={id} type={secret && shown ? "text" : input.type} aria-describedby={hint ? `${id}-hint` : undefined} className={secret ? `${box} pr-13` : box} />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(!shown)}
            aria-label={shown ? "Hide the password" : "Show the password"}
            className="absolute inset-y-0.5 right-0.5 flex w-11 items-center justify-center rounded-md text-ink-soft hover:text-ink"
          >
            {shown ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
          </button>
        )}
      </div>
      {hint && (
        <span id={`${id}-hint`} className="text-ink-soft">
          {hint}
        </span>
      )}
    </div>
  );
}

export function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="m-0 rounded-md bg-warm-soft px-4 py-3 text-warm-ink">
      {children}
    </p>
  );
}
