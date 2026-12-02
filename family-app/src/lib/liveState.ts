// Small pure decisions behind the live (real puck) screens, kept here so they are tested
// (web/lib/app.test.ts runs them; App A has no test runner of its own).
import type { ConnectionState, Telemetry } from './types';

/**
 * What Home may show. In live mode only readings that really came from the puck are shown (never sample or
 * demo values); when the puck is offline or has sent nothing yet, a clearly marked demo puck is offered.
 */
export function homeReadingState(mockMode: boolean, telemetry: Pick<Telemetry, 'live'>, connection: ConnectionState) {
  const noLiveReading = !mockMode && !telemetry.live;
  return { noLiveReading, offerDemo: !mockMode && (connection !== 'online' || noLiveReading) };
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
