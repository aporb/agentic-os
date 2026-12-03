import { BrainCircuit } from "lucide-react";
import { getOrCreateToken } from "@/lib/auth";
import { MemoryView } from "@/components/memory/memory-view";

export const dynamic = "force-dynamic";

export default function MemoryPage() {
  return (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <BrainCircuit className="h-5 w-5 text-violet-400" /> Memory
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[hsl(var(--fg-dim))]">
          Everything your assistant knows about you: what you told it to remember, your Claude Code and Codex chats, and your
          profile. It all lives in your vault on this machine.
        </p>
      </header>
      <MemoryView token={getOrCreateToken()} />
    </div>
  );
}
