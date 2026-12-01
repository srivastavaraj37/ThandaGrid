import type { Metadata } from "next";
import { FamilyFrame } from "@/components/family-frame";

export const metadata: Metadata = {
  title: "Family app",
  description: "The ThandaGrid family app: your room, your AC and your savings.",
};

export default function HomePage() {
  return <FamilyFrame />;
}
