"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { EveningCity } from "@/components/site/evening-city";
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
    <div className="dusk-sky relative flex min-h-dvh flex-col overflow-hidden">
      <header className="wrap relative z-10 flex items-center justify-between py-4">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 text-current no-underline">
          <Image src="/icons/logo.svg" alt="" width={30} height={30} unoptimized priority />
          <span className="text-xl font-semibold">ThandaGrid</span>
        </Link>
        <div className="flex items-center gap-2 [&_button]:text-current [&_button]:hover:bg-white/20">
          <Link href="/home" className="hidden min-h-11 items-center px-2 text-current underline-offset-4 hover:underline sm:flex">
            Family app
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <div className="absolute inset-x-0 bottom-0 h-44 lg:h-[58dvh]">
        <EveningCity />
      </div>
      <main className="wrap pointer-events-none relative z-10 my-auto flex items-start gap-14 pt-2 pb-52 lg:pb-14">
        <div className="login-card pointer-events-auto w-full max-w-[27rem] shrink-0 rounded-2xl border border-transparent bg-surface p-6 text-ink max-lg:mx-auto max-sm:shrink sm:p-9 dark:border-line">
          <h1 className="m-0 text-3xl leading-tight font-semibold">DISCOM sign in</h1>
          <p className="m-0 mt-1 mb-7 text-ink-soft">For electricity company staff.</p>
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <Field label="User ID" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={login} onChange={(e) => setLogin(e.target.value)} />
            <Field label="Password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            {problem && <Problem>{problem}</Problem>}
            <button type="submit" disabled={busy} className="btn btn-main btn-go min-h-13 rounded-lg text-lg disabled:opacity-60">
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="m-0 mt-6 border-t border-line pt-5 text-ink-soft">No account, or forgot your password? Ask your DISCOM admin.</p>
        </div>
        <p className="m-0 pt-1 leading-snug max-lg:hidden">
          <b className="block text-4xl leading-tight font-semibold">1,000 homes on a hot evening</b>
          <span className="mt-1 block text-lg">Simulated. The outlined floors are the load ThandaGrid takes away.</span>
        </p>
      </main>
    </div>
  );
}
