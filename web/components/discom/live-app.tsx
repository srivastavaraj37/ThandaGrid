"use client";

// Live: the feeders that have real homes, the grid help request running on them and the ones before it. Real time, no
// simulation. This is the only screen that can send a request to a home.
import { useState } from "react";
import { AppRuntime } from "@/components/app-runtime";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { discomCall } from "@/lib/discom-client";
import { type FeederLive, type HelpRequest, useFeedersLive } from "@/lib/discom-live";
import { canAsk, type DiscomUser } from "@/lib/discom-roles";
import { cn, fmtInt, homesText, istTime as at } from "@/lib/format";
import { useShortcuts } from "@/lib/shortcuts";
import { AccountMenu } from "./account-menu";
import { AskHelpSheet } from "./ask-help-sheet";
import { DiscomTabs } from "./discom-tabs";
import { HomeRow } from "./home-row";

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const feederName = (id: string) => `Feeder ${id.slice(1)}`;

/** What to say when the server did not take a request. */
function whyNot(status: number): string {
  if (status === 401) return "You were signed out. Sign in again.";
  if (status === 403) return "Your account may not send requests.";
  if (status === 429) return "Too many requests. Wait a minute.";
  if (status === 502) return "The request did not reach the homes. Try again.";
  return "Could not reach the server. Nothing was sent. Check the internet and try again.";
}

export function LiveApp({ user }: { user: DiscomUser }) {
  const { live, failed, refresh } = useFeedersLive();
  const [asking, setAsking] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayAsk = canAsk(user.role);
  const feeders = Object.entries(live ?? {});

  const openAsk = (feeder: string) => {
    setProblem(null);
    setAsking(feeder);
  };
  // the server checks who is signed in, sets the times, writes it down and passes it to the pucks and phones on this feeder
  const send = async (feeder: string, active: boolean) => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    const r = await discomCall("request", { feeder, active });
    if (r.ok) await refresh();
    else setProblem(whyNot(r.status));
    setSending(false);
    if (r.ok) setAsking(null);
  };

  // opens the question only; the request is sent by its own button
  useShortcuts({ a: () => mayAsk && feeders.length > 0 && !feeders[0][1].request && openAsk(feeders[0][0]) });

  return (
    <div className="min-h-dvh bg-canvas">
      <AppRuntime role="discom" />
      <SiteHeader account={<AccountMenu user={user} />} />
      <DiscomTabs current="live" role={user.role} />
      <main className="flex flex-col gap-10">
        {failed && (
          <p role="alert" className="wrap mt-0 -mb-10 bg-warm-soft py-3 text-warm-ink">
            {live ? "Connection lost. What you see may be old. Trying again…" : "Could not load the feeders. Trying again…"}
          </p>
        )}
        {!live && !failed && <p className="wrap my-0 min-h-72 pt-10 text-ink-soft">Loading…</p>}
        {feeders.map(([id, f]) => (
          <Feeder
            key={id}
            name={feederName(id)}
            live={f}
            mayAsk={mayAsk}
            sending={sending}
            problem={asking ? null : problem}
            onAsk={() => openAsk(id)}
            onEnd={() => void send(id, false)}
          />
        ))}
        <div className="wrap">
          <p className="m-0 max-w-3xl text-ink-soft">
            You see how many homes answered, never which one or how warm its room is. Only homes with a real ThandaPuck are shown here.
            This is our test feeder: no DISCOM line is connected to it yet.
          </p>
        </div>
      </main>
      <SiteFooter />
      <AskHelpSheet
        feederName={asking ? feederName(asking) : null}
        homes={asking ? (live?.[asking]?.homes ?? 0) : 0}
        sending={sending}
        problem={problem}
        onConfirm={() => asking && void send(asking, true)}
        onClose={() => setAsking(null)}
      />
    </div>
  );
}

function Feeder({
  name,
  live,
  mayAsk,
  sending,
  problem,
  onAsk,
  onEnd,
}: {
  name: string;
  live: FeederLive;
  mayAsk: boolean;
  sending: boolean;
  problem: string | null;
  onAsk: () => void;
  onEnd: () => void;
}) {
  const r = live.request;
  const offline = live.homes - live.online;
  return (
    <section aria-label={name}>
      <div role="status" className="grid-band" data-on={r ? "" : undefined}>
        <div className="wrap grid items-end gap-x-16 gap-y-10 pt-10 md:grid-cols-[minmax(0,1fr)_auto] md:pt-14">
          <div className="flex flex-col gap-6 md:pb-14">
            <div>
              <h1 className="m-0 text-xl font-semibold">{name}</h1>
              <h2 className="m-0 mt-1 text-5xl leading-[1.02] font-semibold text-balance md:text-6xl">{r ? "Grid help is on" : "No request running"}</h2>
              <p className="mt-4 mb-0 max-w-xl text-lg">
                {r
                  ? `Since ${at(r.start)}${r.by ? `, sent by ${r.by}` : ""}. It stops by itself at ${at(r.end)}.`
                  : "On a hard evening, ask these homes to run a little warmer. Every family can say no."}
              </p>
              {r && offline > 0 && (
                <p className="mt-2 mb-0 max-w-xl text-lg">
                  {live.homes === 1 ? "The puck is offline." : `${fmtInt(offline)} pucks are offline.`} An offline puck gets the request when it is back online.
                </p>
              )}
            </div>
            {r && (
              <dl className="m-0 grid max-w-lg grid-cols-3 gap-6">
                <Answer label="Said yes" n={r.yes} />
                <Answer label="Said no" n={r.no} />
                <Answer label="No answer yet" n={live.homes - r.yes - r.no} />
              </dl>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="button"
                onClick={r ? onEnd : onAsk}
                disabled={!mayAsk || sending}
                className={cn(
                  "flex h-13 items-center justify-center rounded-md border-2 border-dusk-ink px-7 text-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55",
                  r ? "hover:bg-dusk-ink hover:text-dusk" : "bg-dusk-ink text-dusk hover:opacity-85",
                )}
              >
                {r ? "End grid help" : "Ask for help"}
              </button>
              {!mayAsk && <span>Your account can only view</span>}
            </div>
            {problem && (
              <p role="alert" className="m-0 max-w-xl rounded-md bg-canvas px-4 py-3 text-ink">
                {problem}
              </p>
            )}
          </div>
          <HomeRow homes={live.homes} online={live.online} answers={r ? { yes: r.yes, no: r.no } : null} />
        </div>
        <div className="bg-[var(--house)] text-white">
          <dl className="wrap my-0 grid grid-cols-2 gap-x-8 gap-y-3 py-4 md:grid-cols-3">
            <Figure label="Homes with a ThandaPuck" value={fmtInt(live.homes)} />
            <Figure label="Online now" value={fmtInt(live.online)} sub={offline > 0 ? `${homesText(offline)} offline` : undefined} />
            <Figure label="AC load" value="Not measured" sub="Needs a power meter on the AC line" className="max-md:col-span-2" />
          </dl>
        </div>
      </div>

      <div className="wrap pt-14">
        <h2 className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">Past requests</h2>
        {live.past.length === 0 ? (
          <p className="m-0 mt-2 text-ink-soft">None yet.</p>
        ) : (
          <ul className="m-0 mt-5 list-none border-t-2 border-ink p-0">
            {live.past.map((p) => (
              <Past key={`${p.start}-${p.end}`} r={p} homes={live.homes} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Past({ r, homes }: { r: HelpRequest; homes: number }) {
  const silent = homes - r.yes - r.no;
  return (
    <li className="grid gap-x-8 gap-y-0.5 border-b border-line py-3.5 md:grid-cols-[17rem_minmax(0,1fr)_auto]">
      <span className="font-semibold">
        {day.format(new Date(r.start * 1000))}, {at(r.start)} to {at(r.end)}
      </span>
      <span className="text-ink-soft">
        {r.by ? `Sent by ${r.by}` : "Sender not recorded"}
        {r.endedBy ? `, ended by ${r.endedBy}` : ""}
      </span>
      <span>{[r.yes && `${r.yes} yes`, r.no && `${r.no} no`, silent > 0 && `${silent} did not answer`].filter(Boolean).join(", ")}</span>
    </li>
  );
}

function Figure({ label, value, sub, className }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className={className}>
      <dt>{label}</dt>
      <dd className="m-0">
        <span className="block text-2xl leading-tight font-semibold">{value}</span>
        {sub && <span>{sub}</span>}
      </dd>
    </div>
  );
}

function Answer({ label, n }: { label: string; n: number }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="leading-snug">{label}</dt>
      <dd className="m-0 text-5xl leading-tight font-semibold">{fmtInt(n)}</dd>
    </div>
  );
}
