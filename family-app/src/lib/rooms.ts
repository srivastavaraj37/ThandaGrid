/**
 * One puck, many rooms. A room is an entry in the family's list; the puck it uses is `puckId` (or the room's own id
 * for the first room of a puck), and the puck keeps each room's remote signals and learning under its room number.
 */
import type { Device } from '@/lib/types';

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
