// Small pure decisions behind the live (real puck) screens, kept here so they are tested
// (web/lib/app.test.ts runs them; App A has no test runner of its own).
import type { ConnectionState, Telemetry } from './types';

/** A live reading older than this is not shown as the room's temperature (covers firmware that sends once a minute). */
export const LIVE_READING_MAX_AGE_MS = 90_000;

/**
 * demo: simulated puck, clearly labelled. live: a recent reading that really came from the puck.
 * connecting / offline / waiting: no temperature is shown at all, so an old or sample number never looks live.
 */
export type PuckView = 'demo' | 'live' | 'connecting' | 'offline' | 'waiting';

export function puckView(
  mockMode: boolean,
  telemetry: Pick<Telemetry, 'live' | 'receivedAt'>,
  connection: ConnectionState,
  now: number,
): PuckView {
  if (mockMode) return 'demo';
  if (connection !== 'online') return connection === 'connecting' ? 'connecting' : 'offline';
  const fresh = !!telemetry.live && !!telemetry.receivedAt && now - telemetry.receivedAt <= LIVE_READING_MAX_AGE_MS;
  return fresh ? 'live' : 'waiting';
}

/** Demo puck readings are never marked live, even when it starts from a cached real reading. */
export function asDemoReading<T extends Telemetry>(t: T): T {
  return { ...t, live: false };
}

/**
 * The sign-in is kept on the phone (local session) whenever there is no phone account to restore it:
 * the demo build, the demo puck, or the website copy (no native phone sign-in there).
 * The live Android app signs in with the phone number (Firebase) instead.
 */
export function usesLocalSession(useMockBuild: boolean, phoneSignInAvailable: boolean, mockMode = false): boolean {
  return useMockBuild || !phoneSignInAvailable || mockMode;
}
