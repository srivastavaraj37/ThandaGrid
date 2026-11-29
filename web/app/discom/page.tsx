import type { Metadata } from "next";
import { DiscomApp } from "@/components/discom/discom-app";

export const metadata: Metadata = {
  title: "DISCOM dashboard",
  description: "Live AC load per feeder, ask for help on hot evenings, verified savings per home. Simulated fleet.",
};

export default function DiscomPage() {
  return <DiscomApp />;
}
