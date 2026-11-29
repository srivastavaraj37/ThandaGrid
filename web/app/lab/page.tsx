import type { Metadata } from "next";
import { LabApp } from "@/components/lab/lab-app";

export const metadata: Metadata = {
  title: "Simulation lab",
  description: "Season energy, evening peak and comfort for one room, baseline vs ThandaGrid, plus a validation against the field study.",
};

export default function LabPage() {
  return <LabApp />;
}
