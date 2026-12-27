// Small pure decisions behind the live (real puck) screens, kept here so they are tested
// (web/lib/app.test.ts runs them; App A has no test runner of its own).
import { DEFAULT_CONFIG } from './tg-logic';
import type { ConnectionState, Telemetry } from './types';

/** A live reading older than this is not shown as the room's temperature (covers firmware that sends once a minute). */
export const LIVE_READING_MAX_AGE_MS = 90_000;

/** The puck saves one reading a minute, and the upload can take a minute: older than this, the puck is not online. */
export const SAVED_READING_MAX_AGE_MS = 4 * 60_000;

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
export const FIRST_READING_GRACE_MS = 30_000;

/** After setup or a Wi-Fi change the puck needs a little while to join Wi-Fi and the cloud: not "offline" yet. */
export const PUCK_START_GRACE_MS = 120_000;

/** A link drop shorter than this (app in the background, network hand-over) is not shown as a disconnect. */
export const CONNECTION_BLIP_MS = 20_000;

/** While the first new reading is on its way, the last one from this session stays on screen (with its age). */
export const KEEP_LAST_READING_MS = 30 * 60_000;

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
  const inGrace = onlineSince !== null && now - onlineSince < FIRST_READING_GRACE_MS;
  if (!inGrace) return 'waiting';
  // back from the background: keep the last real reading (it shows how old it is) until the next one lands
  const recent = !!telemetry.live && !!telemetry.receivedAt && now - telemetry.receivedAt <= KEEP_LAST_READING_MS;
  return recent ? 'live' : 'connecting';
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
}

/** The puck applies a choice on its next minute step, and old firmware reports once a minute: 2 minutes covers both. */
export const REQUEST_GRACE_MS = 120_000;
/** After that the AC signal itself may wait: the puck never sends IR more often than every 5 minutes. */
export const REQUEST_IR_WAIT_MS = 6 * 60_000;
export const HOLD_MS = 2 * 3600_000;

/**
 * Keeps the family's choice on screen while the puck has not applied it yet, instead of jumping back on the next
 * reading. The room reading is never touched. `done` means the puck shows the choice, or it did not take it in time.
 */
export function withFamilyRequest(incoming: Telemetry, req: FamilyRequest | null, now: number): { next: Telemetry; done: boolean } {
  if (!req) return { next: incoming, done: true };
  const age = now - req.at;
  if (incoming.acOn !== req.acOn) {
    if (age >= REQUEST_GRACE_MS) return { next: incoming, done: true };
  } else {
    if (req.setC === undefined || incoming.setTemp === req.setC) return { next: incoming, done: true };
    if (age >= (incoming.puckMode === 'USER_HOLD' ? REQUEST_IR_WAIT_MS : REQUEST_GRACE_MS)) return { next: incoming, done: true };
  }
  if (req.setC === undefined) return { next: { ...incoming, acOn: req.acOn }, done: false };
  // 16 to 20 °C may turn out to be "cool me fast", so 2 hours are promised only for other choices
  const overrideUntil = req.setC <= DEFAULT_CONFIG.fastMax ? null : req.at + HOLD_MS;
  return {
    next: { ...incoming, acOn: req.acOn, puckMode: 'USER_HOLD', pendingSet: req.setC, overrideUntil },
    done: false,
  };
}
