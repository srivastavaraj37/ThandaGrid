import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LiveApp } from "@/components/discom/live-app";
import { PlanningApp } from "@/components/discom/planning-app";
import { StaffShell } from "@/components/discom/staff-shell";
import { isDiscomApp } from "@/lib/config";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = {
  title: "DISCOM dashboard",
  description: "Real homes on each feeder, and one button to ask them for help on hot evenings. For DISCOM staff.",
};

export default async function DiscomPage() {
  if (isDiscomApp) return <PlanningApp user={null} />; // the Android build has no server and no sign-in, so nothing live
  const user = await pageUser();
  if (user === "unavailable")
    return (
      <StaffShell user={null} title="The dashboard cannot be opened right now">
        <p className="m-0">We could not check your sign-in. Reload the page in a minute.</p>
      </StaffShell>
    );
  if (!user) redirect("/discom/login");
  if (user.mustChange) redirect("/discom/account");
  return <LiveApp user={user} />;
}
