"use client";

import { Lost } from "@/components/site/lost";

export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return <Lost title="Something went wrong" text="This page did not load properly. Your AC and your ThandaPuck are not affected." again={reset} />;
}
