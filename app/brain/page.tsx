import { redirect } from "next/navigation";

/** The Brain view is the home screen now; keep old links working. */
export default async function BrainRedirect({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  redirect(focus ? `/?focus=${encodeURIComponent(focus)}` : "/");
}
