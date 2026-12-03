import { Mail } from "lucide-react";
import { getOrCreateToken } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { InboxView } from "@/components/inbox/inbox-view";

export const dynamic = "force-dynamic";

export default function InboxPage() {
  const name = getConfig().agent_name;
  const agent = name && name !== "your assistant" ? name : "Celeste";
  return (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <header className="mb-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Mail className="h-5 w-5 text-sky-400" /> Inbox
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[hsl(var(--fg-dim))]">
          The mail that needs you, with {agent} drafting replies. Nothing is sent until you press Send.
        </p>
      </header>
      <InboxView token={getOrCreateToken()} agent={agent} />
    </div>
  );
}
