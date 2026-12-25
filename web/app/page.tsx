import { DiscomApp } from "@/components/discom/discom-app";
import { HomePage } from "@/components/site/home-page";
import { isDiscomApp } from "@/lib/config";

export default function Overview() {
  return isDiscomApp ? <DiscomApp user={null} /> : <HomePage />;
}
