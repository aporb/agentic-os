import { MonitorSmartphone } from "lucide-react";
import { SitePreview } from "@/components/preview/site-preview";

export default function PreviewPage() {
  return (
    <div className="flex h-full flex-col px-4 py-5">
      <header className="mb-3">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <MonitorSmartphone className="h-5 w-5 text-cyan-400" /> Preview
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[hsl(var(--fg-dim))]">
          Check a site you&apos;re building at desktop, tablet and phone sizes. Point it at any local dev server, like the
          ones your assistant starts when it rebuilds an app.
        </p>
      </header>
      <SitePreview />
    </div>
  );
}
