import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StaffShell } from "@/components/discom/staff-shell";
import { Team } from "@/components/discom/team";
import { canSeeTeam } from "@/lib/discom-roles";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = { title: "Staff and activity", robots: { index: false } };

export default async function TeamPage() {
  const user = await pageUser();
  if (!user || user === "unavailable") redirect("/discom/login");
  if (user.mustChange) redirect("/discom/account");
  if (!canSeeTeam(user.role)) redirect("/discom");
  return (
    <StaffShell user={user} title="Staff and activity" wide>
      <Team me={user} />
    </StaffShell>
  );
}
