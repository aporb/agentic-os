"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";

type Photo = { id: number; path: string; name: string; caption: string; keywords: string };

export function LibrarySearch({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Photo[] | null>(null);
  const [indexed, setIndexed] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Photo | null>(null);
  const auth = { authorization: `Bearer ${token}` };
  const img = (id: number) => `/api/photos?img=${id}&t=${encodeURIComponent(token)}`;

  useEffect(() => {
    fetch("/api/photos", { headers: auth }).then((r) => r.json()).then((d) => setIndexed(d.indexed ?? null)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (!term) { setResults(null); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/photos?q=${encodeURIComponent(term)}`, { headers: auth });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? `search ${r.status}`);
        setResults(d.results);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div>
      <label className="mb-4 flex items-center gap-2 rounded-lg border border-[hsl(var(--border-default))] px-3 py-2">
        <Search className="h-4 w-4 text-[hsl(var(--fg-dim))]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder='Search by what is in the photo: "burger", "whiteboard", "dog at the beach"'
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-[hsl(var(--fg-dim))]" />
        {indexed !== null && <span className="font-mono text-[11px] text-[hsl(var(--fg-dim))]">{indexed} indexed</span>}
      </label>

      {error && <p className="mb-3 text-sm text-red-400">{error}</p>}
      {indexed === 0 && !q && (
        <p className="text-sm text-[hsl(var(--fg-dim))]">Nothing indexed yet. Ask your assistant to &quot;index my photos&quot;, or run <code>python scripts/photo_index.py index</code>.</p>
      )}
      {results && results.length === 0 && <p className="text-sm text-[hsl(var(--fg-dim))]">No photos match &quot;{q}&quot;.</p>}

      {results && results.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {results.map((p) => (
            <button key={p.id} onClick={() => setOpen(p)} title={p.path}
              className="group overflow-hidden rounded-lg border border-[hsl(var(--border-default))] text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img(p.id)} alt={p.caption} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-[1.02]" />
              <div className="p-2">
                <p className="truncate font-mono text-[11px] text-[hsl(var(--fg-dim))]">{p.name}</p>
                <p className="line-clamp-2 text-xs">{p.caption}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {open && (
        <div onClick={() => setOpen(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6">
          <div className="max-h-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img(open.id)} alt={open.caption} className="max-h-[78vh] w-auto rounded-lg" />
            <p className="mt-2 text-sm text-white">{open.caption}</p>
            <p className="mt-1 break-all font-mono text-[11px] text-white/60">{open.path}</p>
            <p className="mt-1 text-[11px] text-white/50">{open.keywords}</p>
          </div>
        </div>
      )}
    </div>
  );
}
