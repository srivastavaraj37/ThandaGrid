import Link from "next/link";
import { SiteHeader } from "@/components/site/site-header";
import type { DiscomUser } from "@/lib/discom-roles";
import { AccountMenu } from "./account-menu";
import { DiscomTabs } from "./discom-tabs";

/** The frame of the DISCOM pages around the dashboard. */
export function StaffShell({ user, title, team, children }: { user: DiscomUser | null; title: string; team?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas pb-16">
      <SiteHeader account={user && <AccountMenu user={user} />} />
      {team && <DiscomTabs current="team" role={user?.role} />}
      <main className="wrap pt-8 md:pt-10">
        {!team && user && !user.mustChange && (
          <Link href="/discom" className="link inline-flex min-h-11 items-center">
            Back to the dashboard
          </Link>
        )}
        <h1 className="m-0 mb-3 text-3xl leading-tight font-semibold md:text-4xl">{title}</h1>
        {children}
      </main>
    </div>
  );
}
