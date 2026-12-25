import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/discom/login-form";
import { pageUser } from "@/lib/server/discom-page";

export const metadata: Metadata = { title: "DISCOM sign in", description: "Sign in to the ThandaGrid dashboard for DISCOM staff.", robots: { index: false } };

export default async function LoginPage() {
  const user = await pageUser();
  if (user && user !== "unavailable") redirect("/discom");
  return <LoginForm />;
}
