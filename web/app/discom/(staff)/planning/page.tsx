import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlanningApp } from "@/components/discom/planning-app";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = {
  title: "Planning, DISCOM dashboard",
  description: "Try an evening on simulated feeders before asking real homes. For DISCOM staff.",
};

export default async function PlanningPage() {
  const user = await pageUser();
  if (!user || user === "unavailable") redirect("/discom"); // signs in, or says why it cannot open
  if (user.mustChange) redirect("/discom/account");
  return <PlanningApp user={user} />;
}
