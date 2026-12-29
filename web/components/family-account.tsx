"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Field, Problem } from "@/components/discom/fields";
import { APP_FILE } from "@/lib/app-download";

/** What the app in the phone offers to this page: family-app/src/components/web/WebBridge.web.tsx */
interface FamilyApp {
  available: boolean;
  ready: boolean;
  email: string | null;
  account: "idle" | "loading" | "ready" | "failed";
  /** the room of this home's puck; null without one */
  puck: string | null;
  linked: boolean;
  /** the demo puck is in use */
  demo?: boolean;
  startDemo?: () => void;
  signIn: (email: string, password: string) => Promise<string | null>;
  create: (email: string, password: string) => Promise<string | null>;
  reset: (email: string) => Promise<string | null>;
  signOut: () => void;
  link: (onLinked: () => void) => { path: string; size: number; stop: () => void } | null;
}

const appInPhone = () =>
  ((document.getElementById("family-app") as HTMLIFrameElement | null)?.contentWindow as unknown as { tgApp?: FamilyApp } | null)?.tgApp ?? null;

function useFamilyApp() {
  const [app, setApp] = useState<FamilyApp | null>(null);
  useEffect(() => {
    const look = () => setApp(appInPhone());
    look();
    window.addEventListener("tg-app", look);
    return () => window.removeEventListener("tg-app", look);
  }, []);
  return app;
}

/** The column beside the phone: sign in, then link this browser once, then it stays out of the way. */
export function FamilyAccount({ children }: { children: React.ReactNode }) {
  const app = useFamilyApp();

  if (!process.env.NEXT_PUBLIC_FAMILY_LOGIN || (app && !app.available)) return children;
  if (!app?.ready) return <h1 className={TITLE}>The family app</h1>;
  if (!app.email) return <SignIn app={app} />;
  return <Home app={app} />;
}

/**
 * On a phone the app has the whole page. Sign-in comes first, or the demo; after that only one line stays above the app,
 * and only while there is something to do.
 */
export function FamilyPhone({ children }: { children: React.ReactNode }) {
  const app = useFamilyApp();
  const [signingIn, setSigningIn] = useState(false);
  const [linking, setLinking] = useState(false);
  // a copy of the app without sign-in, or one that never answers, is simply shown
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 15_000);
    return () => clearTimeout(timer);
  }, []);

  const login = !!process.env.NEXT_PUBLIC_FAMILY_LOGIN && (app ? app.available : !waited);
  const opening = login && !app?.ready;
  const email = app?.email ?? null;
  const signIn = login && !opening && !email && (signingIn || !app?.demo);
  const canLink = login && !!email && !!app?.puck && !app.linked;
  const cover = opening || signIn || (canLink && linking);

  return (
    <>
      {login && !opening && !cover && !email && app?.demo && (
        <Bar text="Have an account?" action="Sign in" onAction={() => setSigningIn(true)} />
      )}
      {canLink && !linking && <Bar text="You see your room here." action="Control the AC" onAction={() => setLinking(true)} />}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0" inert={cover}>
          {children}
        </div>
        {cover && (
          <div data-step={0} className="story absolute inset-0 overflow-y-auto">
            <div className="wrap mx-auto flex max-w-lg flex-col items-start gap-3 py-8">
              {opening && (
                <p role="status" className="m-0 text-lg">
                  Opening the family app…
                </p>
              )}
              {signIn && app && (
                <SignIn
                  app={app}
                  onDemo={() => {
                    if (!app.demo) app.startDemo?.();
                    setSigningIn(false);
                  }}
                />
              )}
              {canLink && linking && (
                <>
                  <h1 className={TITLE}>Control the AC from here</h1>
                  <LinkThis app={app} />
                  <p className="m-0">
                    On this phone it is easier in the app.{" "}
                    <a href={APP_FILE} download className="font-semibold underline underline-offset-4">
                      Download for Android
                    </a>
                  </p>
                  <button type="button" className={QUIET} onClick={() => setLinking(false)}>
                    Back to my home
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function Bar({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line bg-surface-2 px-4.5">
      <span>{text}</span>
      <button type="button" onClick={onAction} className="min-h-11 font-semibold whitespace-nowrap text-brand-ink underline underline-offset-4">
        {action}
      </button>
    </div>
  );
}

const TITLE = "m-0 text-3xl leading-tight font-semibold md:text-4xl lg:text-5xl";
const QUIET = "min-h-11 font-semibold underline-offset-4 hover:underline";

function SignIn({ app, onDemo }: { app: FamilyApp; onDemo?: () => void }) {
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setProblem(null);
    setSent(false);
    const wrong = await work();
    setBusy(false);
    setProblem(wrong);
    return !wrong;
  };
  const emailOk = () => {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return true;
    setSent(false);
    setProblem("Enter your email, like name@example.com.");
    return false;
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOk()) return;
    if (password.length < 6) return setProblem("The password has at least 6 characters.");
    void run(() => (creating ? app.create : app.signIn)(email.trim(), password));
  };

  return (
    <>
      <h1 className={TITLE}>Your home, on this screen</h1>
      <p className="m-0 opacity-80 lg:text-lg">{creating ? "The same account then works in the phone app." : "Use the account from your phone app."}</p>
      <form id="sign-in" onSubmit={submit} noValidate className="mt-1 flex w-full flex-col gap-4 text-ink">
        <Field label="Email" type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Password" type="password" name="password" autoComplete={creating ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
        {problem && <Problem>{problem}</Problem>}
        {sent && (
          <p role="status" className="m-0 rounded-lg bg-brand-soft px-4 py-3">
            If this email has an account, a link to set a new password is on its way.
          </p>
        )}
        <button type="submit" disabled={busy} className="btn btn-main min-h-13 rounded-lg text-lg disabled:opacity-60">
          {busy ? "One moment…" : creating ? "Create account" : "Sign in"}
        </button>
      </form>
      <div className="flex w-full flex-wrap justify-between gap-x-6">
        <button type="button" className={QUIET} onClick={() => (setCreating(!creating), setProblem(null), setSent(false))}>
          {creating ? "I have an account" : "Create an account"}
        </button>
        {!creating && (
          <button type="button" className={QUIET} disabled={busy} onClick={() => emailOk() && void run(() => app.reset(email.trim())).then(setSent)}>
            Forgot password?
          </button>
        )}
      </div>
      {onDemo ? (
        <div className="flex w-full flex-col gap-2 border-t border-current/15 pt-5">
          <button type="button" onClick={onDemo} className="btn min-h-13 rounded-lg border-current bg-transparent text-lg text-inherit">
            Try the demo
          </button>
          <p className="m-0 text-center opacity-80">No account needed. The room is simulated.</p>
        </div>
      ) : (
        <p className="m-0 w-full border-t border-current/15 pt-4 opacity-80">Just looking? Choose the demo puck on the phone. Its room is simulated.</p>
      )}
    </>
  );
}

function Home({ app }: { app: FamilyApp }) {
  return (
    <>
      <h1 className={TITLE}>{app.puck ?? "Your home"}</h1>
      {app.puck ? (
        app.linked ? (
          <p className="m-0 flex items-center gap-2 lg:text-lg">
            <Check size={20} strokeWidth={2.5} aria-hidden className="text-[var(--switch-on)]" />
            This browser controls your AC.
          </p>
        ) : (
          <LinkThis app={app} />
        )
      ) : (
        <p role="status" className="m-0 lg:text-lg">
          {app.account === "ready"
            ? "No puck in this account yet. Set it up in the phone app, and your home shows here."
            : app.account === "failed"
              ? "Could not reach your home’s data. Trying again."
              : app.account === "idle"
                ? "You are looking at the demo puck."
                : "Opening your home…"}
        </p>
      )}
      <p className="m-0 mt-2 flex flex-wrap items-center gap-x-3">
        <span className="opacity-80">{app.email}</span>
        <button type="button" className={QUIET} onClick={app.signOut}>
          Sign out
        </button>
      </p>
    </>
  );
}

const STEPS = ["Open ThandaGrid on your phone", "Settings, then Use on a computer", "Point the camera at this code"];

function LinkThis({ app }: { app: FamilyApp }) {
  const [code, setCode] = useState<{ path: string; size: number } | null>(null);
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  }, [app]);

  // a new code every 4 minutes: an old picture of it is worth nothing
  useEffect(() => {
    let stop: (() => void) | undefined;
    const fresh = () => {
      stop?.();
      const next = appRef.current.link(() => undefined);
      stop = next?.stop;
      setCode(next);
    };
    fresh();
    const timer = setInterval(fresh, 4 * 60_000);
    return () => {
      clearInterval(timer);
      stop?.();
    };
  }, []);

  return (
    <>
      <p className="m-0 lg:text-lg">You see your room. To control the AC from here, link this browser once.</p>
      <div className="flex w-full items-center gap-5 pt-1 max-sm:flex-col max-sm:items-start">
        {code && (
          <svg viewBox={`-2 -2 ${code.size + 4} ${code.size + 4}`} role="img" aria-label="Code to scan with the ThandaGrid app" shapeRendering="crispEdges" className="w-48 shrink-0 rounded-lg bg-white">
            <path d={code.path} fill="#17211d" />
          </svg>
        )}
        <ol className="m-0 flex list-none flex-col gap-3 p-0 leading-snug">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-2.5">
              <b className="font-semibold">{i + 1}</b>
              {s}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
