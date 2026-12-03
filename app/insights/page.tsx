import { Dashboard } from "@/components/insights/dashboard";
import { getOrCreateToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default function InsightsPage() {
  const token = getOrCreateToken();
  return <Dashboard token={token} />;
}
