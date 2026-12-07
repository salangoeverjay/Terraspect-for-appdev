import { requireStaffPage } from "@/lib/server/auth";
import { Screen } from "./screen";

/** Staff only (admin, planner): everyone else is sent to the dashboard. */
export default async function Page() {
  await requireStaffPage();
  return <Screen />;
}
