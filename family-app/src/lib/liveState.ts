// Small pure decisions behind the live (real puck) screens, kept here so they are tested
// (web/lib/app.test.ts runs them; App A has no test runner of its own).
import { DEFAULT_CONFIG } from './tg-logic';
import type { ConnectionState, Telemetry } from './types';

/** A live reading older than this is not shown as the room's temperature (covers firmware that sends once a minute). */
export const LIVE_READING_MAX_AGE_MS = 90_000;

/** The puck saves one reading a minute, and the upload can take a minute: older than this, the puck is not online. */
export const SAVED_READING_MAX_AGE_MS = 5 * 60_000;

/**
 * saved: the puck is online, but its reading comes from the cloud copy and nothing can be sent to it from here.
 * demo: simulated puck, clearly labelled. live: a recent reading that really came from the puck.
 * connecting / offline / waiting: no temperature is shown at all, so an old or sample number never looks live.
 */
export type PuckView = 'demo' | 'live' | 'saved' | 'connecting' | 'offline' | 'waiting';

/**
 * Right after the puck comes online its first reading is still on the way (a few seconds).
 * Until then the app keeps saying "Connecting", so the family never sees "no reading" flash up in between.
 */
export const FIRST_READING_GRACE_MS = 12_000;

/** After setup or a Wi-Fi change the puck needs a little while to join Wi-Fi and the cloud: not "offline" yet. */
export const PUCK_START_GRACE_MS = 120_000;

export function puckView(
  mockMode: boolean,
  telemetry: Pick<Telemetry, 'live' | 'receivedAt' | 'saved'>,
  connection: ConnectionState,
  now: number,
  onlineSince: number | null = null,
  startingUntil: number | null = null,
): PuckView {
  if (mockMode) return 'demo';
  if (connection !== 'online') {
    if (telemetry.saved && telemetry.live && telemetry.receivedAt && now - telemetry.receivedAt <= SAVED_READING_MAX_AGE_MS) return 'saved';
    const starting = startingUntil !== null && now < startingUntil;
    return connection === 'connecting' || starting ? 'connecting' : 'offline';
  }
  const fresh = !!telemetry.live && !!telemetry.receivedAt && now - telemetry.receivedAt <= LIVE_READING_MAX_AGE_MS;
  if (fresh) return 'live';
  // just online: the first new reading is on its way. An older one stays on screen as the last one, never as live.
  return onlineSince !== null && now - onlineSince < FIRST_READING_GRACE_MS ? 'connecting' : 'waiting';
}

/** After "Try again" the app looks for the puck this long before it says offline again. */
export const RETRY_GRACE_MS = 20_000;

/**
 * What an answer on the direct Wi-Fi link means. A puck that is on but has no sensor reading (just started, or the
 * sensor is not connected) answers 503 "no fresh reading": it is reached, there is only no temperature to show.
 */
export function directAnswer(status: number, body: unknown): 'reading' | 'noReading' | 'notThere' {
  if (status === 200) return 'reading';
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
  return status === 503 && error === 'no fresh reading' ? 'noReading' : 'notThere';
}

/** Pause before asking on the direct link again. Quick while the puck is not reached at all, so it is back within seconds. */
export function directPollMs(fails: number, onlineThroughCloud: boolean): number {
  if (fails < 3) return 1000;
  return onlineThroughCloud ? 10_000 : 2500;
}

/** While the app is open the puck is heard every few seconds, also without a sensor. Silent for this long: ask again. */
export const PUCK_QUIET_MS = 12_000;
/** Silent for this long it is not reached: longer than the puck needs to start again or to change its Wi-Fi. */
export const PUCK_GONE_MS = 60_000;

/**
 * Whether the puck itself is really there. The cloud's saved "online" is not enough: it can be left over from another
 * network, and commands then went nowhere while the app said Live. heardAt 0: not heard yet; askedAt: when the app began listening.
 */
export function puckHeard(heardAt: number, askedAt: number, now: number): 'heard' | 'waiting' | 'gone' {
  if (heardAt > 0 && now - heardAt < PUCK_QUIET_MS) return 'heard';
  return now - Math.max(heardAt, askedAt) < PUCK_GONE_MS ? 'waiting' : 'gone';
}

/** Heard this short a while ago, the puck stays "online": the line may be opening again, and a tap waits for it and is sent. */
export const PUCK_HOLD_MS = 20_000;
/** Back in the app after a longer time: this long for the first answer before anything is called "connecting". */
export const PUCK_RETURN_MS = 12_000;

/**
 * What the app says about the puck, from one thing only: when the puck itself was last heard, on any way. Which way is open
 * just now, and the cloud's saved "offline" note (left over when the puck uses the other line), never change it alone.
 */
export function connectionNow(heardAt: number, askedAt: number, now: number): ConnectionState {
  if (heardAt > 0 && (now - heardAt < PUCK_HOLD_MS || now - askedAt < PUCK_RETURN_MS)) return 'online';
  return now - Math.max(heardAt, askedAt) < PUCK_GONE_MS ? 'connecting' : 'offline';
}

/** True as soon as one way delivered the command; false only when every way failed. A slow way never holds up a quick one. */
export function firstDelivered(ways: Promise<boolean>[]): Promise<boolean> {
  return new Promise((resolve) => {
    let left = ways.length;
    if (!left) resolve(false);
    const failed = () => {
      if (--left === 0) resolve(false);
    };
    for (const way of ways) way.then((ok) => (ok ? resolve(true) : failed()), failed);
  });
}

/** Demo puck readings are never marked live, even when it starts from a cached real reading. */
export function asDemoReading<T extends Telemetry>(t: T): T {
  // a choice still waiting for an answer belongs to the puck that was asked: a fresh demo puck has nothing pending
  return { ...t, live: false, pendingSet: undefined };
}

/**
 * The sign-in is kept on the phone (local session) whenever there is no phone account to restore it:
 * the demo build, the demo puck, or the website copy (no native phone sign-in there).
 * The live Android app signs in with the phone number (Firebase) instead.
 */
export function usesLocalSession(useMockBuild: boolean, phoneSignInAvailable: boolean, mockMode = false): boolean {
  return useMockBuild || !phoneSignInAvailable || mockMode;
}

/** What the family just asked for in the app, until the puck's own readings show it. */
export interface FamilyRequest {
  /** set temperature in whole degrees C; absent when only the AC power was changed */
  setC?: number;
  acOn: boolean;
  at: number;
  /** false until the puck has said it carried out this very command. A reading that only shows the same number may be
   * an older one: 22, 21, 20 and back to 21 passes 21 twice. */
  confirmed?: boolean;
}

/** The puck applies a choice on its next minute step, and old firmware reports once a minute: 2 minutes covers both. */
export const REQUEST_GRACE_MS = 120_000;
/** After that the AC signal itself may wait: the puck never sends IR more often than every 5 minutes. */
export const REQUEST_IR_WAIT_MS = 6 * 60_000;
/** The app stops sending a command again after 20 s: the puck's answer to it does not come later than that. */
export const CONFIRM_WAIT_MS = 20_000;
export const HOLD_MS = 2 * 3600_000;

/**
 * Keeps the family's choice on screen while the puck has not applied it yet, instead of jumping back on the next
 * reading. The room reading is never touched. `done` means the puck shows the choice, or it did not take it in time.
 */
export function withFamilyRequest(incoming: Telemetry, req: FamilyRequest | null, now: number): { next: Telemetry; done: boolean } {
  if (!req) return { next: incoming, done: true };
  const age = now - req.at;
  const waiting = req.confirmed === false && age < CONFIRM_WAIT_MS;
  if (waiting) {
    // the choice stays on screen as it is
  } else if (incoming.acOn !== req.acOn) {
    if (age >= REQUEST_GRACE_MS) return { next: incoming, done: true };
  } else {
    if (req.setC === undefined || incoming.setTemp === req.setC) return { next: incoming, done: true };
    if (age >= (incoming.puckMode === 'USER_HOLD' ? REQUEST_IR_WAIT_MS : REQUEST_GRACE_MS)) return { next: incoming, done: true };
  }
  if (req.setC === undefined) {
    // switched on, the puck holds the family's temperature for 2 hours: the texts must not still say the AC is off
    const puckMode = incoming.acOn === req.acOn ? incoming.puckMode : req.acOn ? 'USER_HOLD' : 'OFF';
    return { next: { ...incoming, acOn: req.acOn, puckMode }, done: false };
  }
  // 16 to 20 °C may turn out to be "cool me fast", so 2 hours are promised only for other choices
  const overrideUntil = req.setC <= DEFAULT_CONFIG.fastMax ? null : req.at + HOLD_MS;
  return {
    next: { ...incoming, acOn: req.acOn, puckMode: 'USER_HOLD', pendingSet: incoming.setTemp === req.setC ? undefined : req.setC, overrideUntil },
    done: false,
  };
}
