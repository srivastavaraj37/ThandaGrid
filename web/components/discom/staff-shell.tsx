import Link from "next/link";
import { SiteHeader } from "@/components/site/site-header";
import type { DiscomUser } from "@/lib/discom-roles";
import { cn } from "@/lib/format";
import { AccountMenu } from "./account-menu";

/** The frame of the DISCOM pages around the dashboard. */
export function StaffShell({ user, title, wide, children }: { user: DiscomUser | null; title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas pb-16">
      <SiteHeader account={user && <AccountMenu user={user} />} />
      <main className={cn("wrap pt-8 md:pt-12", !wide && "max-w-2xl")}>
        {user && !user.mustChange && (
          <Link href="/discom" className="link inline-flex min-h-11 items-center">
            Back to the dashboard
          </Link>
        )}
        <h1 className="m-0 mt-1 mb-4 text-3xl leading-tight font-semibold md:text-4xl">{title}</h1>
        {children}
      </main>
    </div>
  );
}
