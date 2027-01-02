// Software updates of the puck. The signed file lies in a private storage bucket: it holds the puck's own cloud login, so only
// a puck (with its secret) may read it. What is offered to whom is in latest.json, written by scripts/release-puck.mjs.
import "server-only";

const BUCKET = "firmware";
export interface Release {
  /** the puck this file was built for: its name is part of the program and of the signature */
  device: string;
  v: string;
  size: number;
  sha: string;
  sig: string;
  /** what is new, for the family */
  notes?: { en?: string; hi?: string; ta?: string };
}

export function releaseOk(x: unknown): x is Release {
  const r = x as Release;
  return !!r && /^[A-Za-z0-9_-]{1,40}$/.test(r.device) && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(r.v) && Number.isInteger(r.size) && r.size > 100_000 && r.size < 4_000_000 && /^[0-9a-f]{64}$/.test(r.sha) && /^[A-Za-z0-9+/=]{60,120}$/.test(r.sig);
}

async function read(path: string): Promise<Response | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return res?.ok ? res : null;
}

/** The newest release for this puck, or null. */
export async function releaseFor(device: string): Promise<Release | null> {
  const list = (await (await read("latest.json"))?.json().catch(() => null)) as unknown;
  const r = Array.isArray(list) ? list.find((x) => releaseOk(x) && x.device.toLowerCase() === device.toLowerCase()) : null;
  return (r as Release | undefined) ?? null;
}
export const releaseFile = async (r: Release) => (await read(`${r.device}-${r.v}.bin`))?.arrayBuffer() ?? null;
