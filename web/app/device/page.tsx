import type { Metadata } from "next";
import { DeviceApp } from "@/components/device/device-app";

export const metadata: Metadata = {
  title: "Device",
  description: "The real ThandaPuck: live readings, history and event log.",
};

export default function DevicePage() {
  return <DeviceApp />;
}
