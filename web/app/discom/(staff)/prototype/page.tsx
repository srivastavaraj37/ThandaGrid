import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DeviceApp } from "@/components/device/device-app";
import { canSeePrototype } from "@/lib/discom-roles";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = { title: "Our prototype, DISCOM dashboard", robots: { index: false } };

/** The live readings and the event log of our own test puck. Real room, so only reviewers see it. */
export default async function PrototypePage() {
  const user = await pageUser();
  if (!user || user === "unavailable") redirect("/discom"); // signs in, or says why it cannot open
  if (!canSeePrototype(user.role)) redirect("/discom");
  return <DeviceApp user={user} />;
}
