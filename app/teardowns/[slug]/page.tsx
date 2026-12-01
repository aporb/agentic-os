import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrCreateToken } from "@/lib/auth";
import { renderTeardown } from "@/lib/teardowns";
import { SpeakButton } from "@/components/voice/speak-button";

export const dynamic = "force-dynamic";

export default async function TeardownPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const token = getOrCreateToken();
  const t = await renderTeardown(slug, token);
  if (!t) notFound();

  return (
    <div className="min-h-full bg-[#05070a] px-4 py-6 text-white/80">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <Link href="/teardowns" className="text-white/45 hover:text-white">← all teardowns</Link>
          <div className="flex gap-2">
            <SpeakButton token={token} html={t.html} className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-white/70 hover:text-white" />
            <Link href={`/?focus=${encodeURIComponent(`wiki/teardowns/${t.slug}.md`)}`} className="rounded border border-white/15 px-2 py-0.5 text-white/70 hover:text-white">
              Show in Brain
            </Link>
            <Link href={`/wiki/teardowns/${t.slug}`} className="rounded border border-white/15 px-2 py-0.5 text-white/70 hover:text-white">
              Edit in wiki
            </Link>
          </div>
        </div>
        <h1 className="font-mono text-lg">
          <span className="font-bold tracking-[0.15em] text-emerald-400">TEARDOWN</span>{" "}
          <span className="text-white">{t.title}</span>
        </h1>
        {t.target && <p className="mt-0.5 font-mono text-[11px] text-white/40">{t.target}</p>}
        <article className="teardown-report mt-4" dangerouslySetInnerHTML={{ __html: t.html }} />
      </div>
    </div>
  );
}
