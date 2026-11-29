import type { Metadata } from "next";
import { FamilyApp } from "@/components/family/family-app";

export const metadata: Metadata = {
  title: "Family app",
  description: "Your room, your AC and your savings, in Hindi, Tamil or English.",
};

export default function HomePage() {
  return <FamilyApp />;
}
