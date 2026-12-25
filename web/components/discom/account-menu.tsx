"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { discomCall } from "@/lib/discom-client";
import { canChangePassword, canSeeTeam, type DiscomUser, ROLES } from "@/lib/discom-roles";

const item = "flex min-h-11 w-full items-center px-4 text-left text-ink no-underline hover:bg-surface-2";

/** Who is signed in, and the way out. */
export function AccountMenu({ user }: { user: DiscomUser }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open]);

  const signOut = async () => {
    setFailed(false);
    const r = await discomCall("logout", {});
    if (r.ok) window.location.assign("/discom/login");
    else setFailed(true);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={`Account: ${user.name}, ${ROLES[user.role].label}`}
        className="flex h-11 items-center gap-2 rounded-md px-1.5 hover:bg-surface-2"
      >
        <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-brand font-semibold text-on-brand">
          {[...user.name][0]?.toUpperCase()}
        </span>
        <span className="hidden max-w-36 truncate font-semibold xl:block">{user.name}</span>
        <ChevronDown size={16} aria-hidden className="max-sm:hidden" />
      </button>
      {open && (
        <div className="absolute top-full right-0 z-40 mt-1 w-64 overflow-hidden rounded-md border border-line bg-surface shadow-lg max-sm:fixed max-sm:top-16 max-sm:right-3">
          <p className="m-0 border-b border-line px-4 py-3">
            <span className="block truncate font-semibold">{user.name}</span>
            <span className="block text-ink-soft">{ROLES[user.role].label}</span>
          </p>
          {!user.mustChange && canSeeTeam(user.role) && (
            <Link href="/discom/team" className={item}>
              Staff and activity
            </Link>
          )}
          {!user.mustChange && canChangePassword(user.role) && (
            <Link href="/discom/account" className={item}>
              Change password
            </Link>
          )}
          <button type="button" onClick={signOut} className={item}>
            Sign out
          </button>
          {failed && (
            <p role="alert" className="m-0 px-4 pb-3 text-warm">
              Not signed out. Check the internet and try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
