// Who is signed in, for the DISCOM pages (the API routes use gate() in discom.ts).
import "server-only";
import { cookies } from "next/headers";
import type { DiscomUser } from "../discom-roles";
import { SESSION_COOKIE, userForToken } from "./discom";

export async function pageUser(): Promise<DiscomUser | null | "unavailable"> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    return await userForToken(token);
  } catch (err) {
    console.error("discom session:", (err as Error).message);
    return "unavailable";
  }
}
