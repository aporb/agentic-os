import Link from "next/link";
import { ScanSearch } from "lucide-react";
import { getOrCreateToken } from "@/lib/auth";
import { listTeardowns, readProgress } from "@/lib/teardowns";

export const dynamic = "force-dynamic";

export default function TeardownsPage() {
  const items = listTeardowns();
  const live = readProgress();
  const token = encodeURIComponent(getOrCreateToken());

  return (
    <div className="min-h-full bg-[#05070a] px-4 py-6 text-white/85">
      <div className="container mx-auto max-w-5xl">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
              <ScanSearch className="h-5 w-5 text-emerald-400" /> Teardowns
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-white/50">
              Sites and apps your assistant took apart with REA. Each one is an evidence-backed blueprint in your
              vault: the stack, what it loads, how it works, and how to build your own version.
            </p>
          </div>
          {live.status === "running" && (
            <Link href="/" className="rounded-full border border-emerald-400/60 px-3 py-1 font-mono text-[11px] text-emerald-300">
              ● taking {live.target} apart, watch it live
            </Link>
          )}
        </header>

        {items.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-white/[0.03] p-6 text-sm text-white/60">
            No teardowns yet. Say <span className="font-mono text-emerald-300">&ldquo;reverse engineer &lt;site&gt;&rdquo;</span> to
            your assistant, or run <code className="font-mono text-xs">node scripts/teardown.mjs &lt;site&gt;</code> with the Node that
            has <code className="font-mono text-xs">rea-agents</code> installed.
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((t) => (
              <li key={t.slug}>
                <Link
                  href={`/teardowns/${t.slug}`}
                  className="group flex h-full flex-col overflow-hidden rounded-lg border border-white/10 bg-[#0b0f14] transition-colors hover:border-emerald-400/50"
                >
                  <div className="relative h-36 bg-black">
                    {t.hasSnapshot && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/teardown?img=${t.slug}&t=${token}`} alt="" className="h-full w-full object-cover object-top opacity-85 group-hover:opacity-100" />
                    )}
                    <span className="absolute left-2 top-2 rounded bg-emerald-400 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#04120c]">
                      via REA
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-bold text-white">{t.title}</span>
                      <span className="font-mono text-[10px] text-white/35">{t.captured.slice(0, 10)}</span>
                    </div>
                    {t.summary && <p className="line-clamp-3 text-xs leading-relaxed text-white/55">{t.summary}</p>}
                    {t.stack.length > 0 && (
                      <div className="mt-auto flex flex-wrap gap-1 pt-1">
                        {t.stack.slice(0, 5).map((s) => (
                          <span key={s} className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-white/70">{s}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
