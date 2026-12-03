import { Bot } from "lucide-react";
import { getOrCreateToken } from "@/lib/auth";
import { SessionsView } from "@/components/sessions/sessions-view";

export const dynamic = "force-dynamic";

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Bot className="h-5 w-5 text-emerald-400" /> Sessions
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[hsl(var(--fg-dim))]">
          Hand a coding task to Claude Code or Codex and watch it work. Each session runs in one folder, leaves its changes
          uncommitted for you to review, and reports back on the Brain view when it ends. You can also just say &quot;have Codex…&quot;
          to your assistant.
        </p>
      </header>
      <SessionsView token={getOrCreateToken()} defaultDir={process.cwd()} initialId={typeof id === "string" ? id : null} />
    </div>
  );
}
