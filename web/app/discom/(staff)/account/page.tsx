import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/discom/password-form";
import { StaffPass } from "@/components/discom/staff-pass";
import { StaffShell } from "@/components/discom/staff-shell";
import { canChangePassword, ROLES } from "@/lib/discom-roles";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = { title: "Change password", robots: { index: false } };

export default async function AccountPage() {
  const user = await pageUser();
  if (!user || user === "unavailable") redirect("/discom/login");
  if (!canChangePassword(user.role)) redirect("/discom");
  return (
    <StaffShell user={user} title={user.mustChange ? "Choose your own password" : "Change your password"}>
      <p className="m-0 mb-7 max-w-lg text-ink-soft">
        {user.mustChange
          ? `Welcome, ${user.name}. Your account is ready: ${ROLES[user.role].label}. Replace the temporary password before you start.`
          : "You will be signed out on every device. Then sign in with the new password."}
      </p>
      <div className="flex flex-col gap-10 lg:flex-row-reverse lg:items-start lg:justify-end lg:gap-20">
        <StaffPass name={user.name} login={user.login} role={user.role} />
        <PasswordForm login={user.login} temporary={user.mustChange} />
      </div>
    </StaffShell>
  );
}
