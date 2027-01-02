import type { Metadata } from "next";
import { Lost } from "@/components/site/lost";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <Lost title="This page is not here" text="The address may be old or mistyped. Everything on ThandaGrid starts from the home page." />;
}
