import { PlanningApp } from "@/components/discom/planning-app";
import { HomePage } from "@/components/site/home-page";
import { isDiscomApp } from "@/lib/config";

export default function Overview() {
  return isDiscomApp ? <PlanningApp user={null} /> : <HomePage />;
}
