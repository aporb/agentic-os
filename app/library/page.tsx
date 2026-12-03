import { Images } from "lucide-react";
import { getOrCreateToken } from "@/lib/auth";
import { LibrarySearch } from "@/components/library/library-search";

export const dynamic = "force-dynamic";

export default function LibraryPage() {
  return (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Images className="h-5 w-5 text-cyan-400" /> Library
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[hsl(var(--fg-dim))]">
          Every photo on this machine, searchable by what&apos;s in it. A local model captions each one once; nothing leaves your
          computer. Ask your assistant to &quot;index my photos&quot; to add new ones.
        </p>
      </header>
      <LibrarySearch token={getOrCreateToken()} />
    </div>
  );
}
