import { buildVaultGraph } from "@/lib/graph";
import { GraphView } from "@/components/graph/graph-view";

export const dynamic = "force-dynamic";

export default async function GraphPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string; q?: string }>;
}) {
  const { focus, q } = await searchParams;
  const graph = buildVaultGraph();

  return (
    <div className="flex flex-col">
      <section className="hero-glow border-b border-[hsl(var(--border-default))] px-6 py-6">
        <div className="container mx-auto max-w-6xl">
          <h1 className="text-2xl font-semibold tracking-tight">Graph</h1>
          <p className="mt-2 max-w-2xl text-sm text-[hsl(var(--fg-secondary))]">
            Your second brain as a network. Every note is a node, every
            [[wikilink]] an edge. Pick a note to see what it connects to.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-4 font-mono text-[10px] text-[hsl(var(--fg-dim))]">
            <span>
              <span className="text-[hsl(var(--fg-secondary))]">{graph.nodes.length}</span> notes
            </span>
            <span>
              <span className="text-[hsl(var(--fg-secondary))]">{graph.links.length}</span> connections
            </span>
          </div>
        </div>
      </section>

      <section className="px-4 py-4 md:px-6">
        <div className="container mx-auto max-w-6xl">
          {graph.nodes.length === 0 ? (
            <div className="py-16 text-center">
              <div className="label-uppercase mb-2">Vault is empty</div>
              <p className="mx-auto max-w-sm text-sm text-[hsl(var(--fg-secondary))]">
                Notes appear here once the vault has markdown files. Link them
                with [[wikilinks]] to draw edges.
              </p>
            </div>
          ) : (
            <GraphView graph={graph} focus={focus ?? null} initialQuery={q ?? ""} />
          )}
        </div>
      </section>
    </div>
  );
}
