"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { discomCall } from "@/lib/discom-client";
import { Field, Problem } from "./fields";

const SAY: Record<number, string> = {
  401: "The user ID or the password is not right.",
  429: "Too many wrong tries. Wait 15 minutes, then try again.",
  503: "Sign-in is not available right now. Try again in a few minutes.",
};

export function LoginForm() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) return setProblem("Enter your user ID and your password.");
    setBusy(true);
    setProblem(null);
    const r = await discomCall<{ user: { mustChange: boolean } }>("login", { login, password });
    if (r.ok) return window.location.assign(r.data.user.mustChange ? "/discom/account" : "/discom");
    setBusy(false);
    setPassword("");
    setProblem(SAY[r.status] ?? "Could not reach the server. Check the internet and try again.");
  };

  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col px-[clamp(1.125rem,5vw,4.5rem)] py-5">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 text-ink no-underline">
            <Image src="/icons/logo.svg" alt="" width={30} height={30} unoptimized priority />
            <span className="text-xl font-semibold">ThandaGrid</span>
          </Link>
          <ThemeToggle />
        </header>
        <main className="my-auto w-full max-w-md py-12">
          <h1 className="m-0 text-4xl leading-tight font-semibold">DISCOM sign in</h1>
          <p className="m-0 mt-2 mb-8 text-ink-soft">For electricity company staff.</p>
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <Field label="User ID" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={login} onChange={(e) => setLogin(e.target.value)} />
            <Field label="Password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            {problem && <Problem>{problem}</Problem>}
            <button type="submit" disabled={busy} className="btn btn-main min-h-12 disabled:opacity-60">
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="m-0 mt-6 text-ink-soft">No account, or forgot your password? Ask your DISCOM admin.</p>
        </main>
        <p className="m-0 text-ink-soft">
          At home?{" "}
          <Link href="/home" className="link">
            Open the family app
          </Link>
        </p>
      </div>
      <aside className="glow-block relative hidden overflow-hidden text-white lg:block">
        <p className="m-0 max-w-xl px-14 pt-20 text-3xl leading-snug font-semibold">See the evening peak coming, and ask homes for help in one tap.</p>
        <p className="m-0 px-14 pt-3 text-white/80">The picture shows a simulated evening.</p>
        <div className="absolute top-72 left-14 w-[62rem] overflow-hidden rounded-lg shadow-2xl">
          <Image src="/site/dashboard.webp" alt="" width={1440} height={900} className="block h-auto w-full dark:hidden" />
          <Image src="/site/dashboard-dark.webp" alt="" width={1440} height={900} className="hidden h-auto w-full dark:block" />
        </div>
      </aside>
    </div>
  );
}
