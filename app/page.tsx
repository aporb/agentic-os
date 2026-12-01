import { buildBrain, BRAIN_TYPES } from "@/lib/brain";
import { BrainView } from "@/components/brain/brain-view";
import { getOrCreateToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Home: the full-screen Brain view. The old dashboard lives at /today. */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  return <BrainView brain={buildBrain()} types={BRAIN_TYPES} token={getOrCreateToken()} focus={focus ?? null} />;
}
