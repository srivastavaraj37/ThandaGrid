/**
 * One puck, many rooms. A room is an entry in the family's list; the puck it uses is `puckId` (or the room's own id
 * for the first room of a puck), and the puck keeps each room's remote signals and learning under its room number.
 */
import type { Device } from './types';

export const MAX_ROOMS_PER_PUCK = 8;

export function puckOf(d: Pick<Device, 'id' | 'puckId'>): string {
  return d.puckId ?? d.id;
}

export function roomOf(d: Pick<Device, 'puckRoom'>): number {
  return d.puckRoom ?? 0;
}

export function samePuck(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * In a browser: the room to show when the puck reports room `n`, or null to stay. A browser only looks, so it follows the
 * puck, and never moves the puck to another room by being opened. Only a room picked here, in a linked browser, stands.
 */
export function roomToFollow(devices: Device[], shown: Device, n: number, pickedHere: boolean): string | null {
  if (pickedHere || roomOf(shown) === n) return null;
  return devices.find((d) => samePuck(puckOf(d), puckOf(shown)) && roomOf(d) === n)?.id ?? null;
}

/** The first room number this puck does not use yet, or null when all 8 are taken. */
export function nextRoomFor(devices: Device[], puck: string): number | null {
  const used = new Set(devices.filter((d) => samePuck(puckOf(d), puck)).map(roomOf));
  for (let n = 0; n < MAX_ROOMS_PER_PUCK; n++) if (!used.has(n)) return n;
  return null;
}

/** The list id of room n of a puck: the first room keeps the puck's own id. */
export function roomId(puck: string, room: number): string {
  return room === 0 ? puck : `${puck}~r${room}`;
}
