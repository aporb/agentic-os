"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Monitor, RotateCw, Smartphone, Tablet, X } from "lucide-react";

const DEVICES = {
  desktop: { label: "Desktop", w: 1440, h: 900, Icon: Monitor },
  tablet: { label: "Tablet", w: 834, h: 1112, Icon: Tablet },
  phone: { label: "Phone", w: 390, h: 844, Icon: Smartphone },
} as const;
type Device = keyof typeof DEVICES;
const KEY = "aos.preview";

function normalize(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (/^\d{2,5}$/.test(s)) s = `localhost:${s}`; // "3000" → localhost:3000
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  try { return new URL(s).toString(); } catch { return null; }
}

export function SitePreview() {
  const [input, setInput] = useState("localhost:3000");
  const [url, setUrl] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");
  const [nonce, setNonce] = useState(0);
  const [scale, setScale] = useState(1);
  const [history, setHistory] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const stage = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { url?: string; device?: Device; history?: string[] };
      if (s.url) { setInput(s.url.replace(/^http:\/\//, "")); setUrl(s.url); }
      if (s.device && s.device in DEVICES) setDevice(s.device);
      if (Array.isArray(s.history)) setHistory(s.history.filter((item): item is string => typeof item === "string").slice(0, 5));
    } catch { /* first visit */ }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(KEY, JSON.stringify({ url, device, history })); } catch { /* not remembered */ }
  }, [url, device, history, loaded]);

  // Scale the device frame down to fit the space available.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => {
      const d = DEVICES[device];
      setScale(Math.min(1, (el.clientWidth - 32) / d.w, (el.clientHeight - 32) / d.h));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [device]);

  const d = DEVICES[device];
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const u = normalize(input);
    if (u) {
      setUrl(u);
      setNonce((n) => n + 1);
      setHistory((current) => [u, ...current.filter((item) => item !== u)].slice(0, 5));
    }
  };

  const loadAddress = (address: string) => { setInput(address.replace(/^http:\/\//, "")); setUrl(address); setNonce((n) => n + 1); };

  return (
    <div className="flex min-h-[70vh] flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={go} className="flex min-w-[260px] flex-1 items-center gap-2 rounded-lg border border-[hsl(var(--border-default))] px-3 py-1.5">
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="localhost:3000 or a port number"
            aria-label="Address to preview" className="flex-1 bg-transparent font-mono text-sm outline-none" />
          <button type="submit" className="rounded-md bg-cyan-500/15 px-3 py-1 text-xs text-cyan-300 hover:bg-cyan-500/25">Preview</button>
        </form>
        <div className="flex rounded-lg border border-[hsl(var(--border-default))] p-0.5">
          {(Object.keys(DEVICES) as Device[]).map((k) => {
            const { label, Icon } = DEVICES[k];
            return (
              <button key={k} onClick={() => setDevice(k)} title={`${label} (${DEVICES[k].w}×${DEVICES[k].h})`} aria-pressed={device === k}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs ${device === k ? "bg-[hsl(var(--border-default))]/60" : "text-[hsl(var(--fg-dim))]"}`}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            );
          })}
        </div>
        {url && (
          <>
            <button onClick={() => setNonce((n) => n + 1)} title="Reload" className="rounded-lg border border-[hsl(var(--border-default))] p-2"><RotateCw className="h-3.5 w-3.5" /></button>
            <a href={url} target="_blank" rel="noreferrer" title="Open in a new window" className="rounded-lg border border-[hsl(var(--border-default))] p-2"><ExternalLink className="h-3.5 w-3.5" /></a>
          </>
        )}
      </div>

      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Recent preview addresses">
          {history.map((address) => (
            <span key={address} className="inline-flex max-w-full items-center rounded-full border border-[hsl(var(--border-default))] text-[hsl(var(--fg-dim))]">
              <button type="button" onClick={() => loadAddress(address)} title={address}
                className="max-w-[260px] truncate rounded-l-full px-2.5 py-1 text-xs hover:bg-[hsl(var(--border-default))]/40">
                {address.replace(/^https?:\/\//, "")}
              </button>
              <button type="button" onClick={() => setHistory((current) => current.filter((item) => item !== address))}
                title={`Remove ${address}`} aria-label={`Remove ${address} from recent addresses`}
                className="rounded-r-full p-1 hover:bg-[hsl(var(--border-default))]/60">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div ref={stage} className="relative flex flex-1 items-start justify-center overflow-hidden rounded-xl border border-[hsl(var(--border-default))] bg-black/30 p-4">
        {!url ? (
          <p className="self-center text-sm text-[hsl(var(--fg-dim))]">Enter a local address (e.g. 3000) and press Preview.</p>
        ) : (
          <div style={{ width: d.w * scale, height: d.h * scale }} className="shrink-0">
            <div style={{ width: d.w, height: d.h, transform: `scale(${scale})`, transformOrigin: "top left" }}
              className={`overflow-hidden bg-white shadow-2xl ${device === "desktop" ? "rounded-md" : "rounded-[28px] ring-8 ring-neutral-800"}`}>
              <iframe key={`${url}-${nonce}`} src={url} title="Site preview" className="h-full w-full border-0" />
            </div>
            <p className="mt-2 text-center font-mono text-[11px] text-[hsl(var(--fg-dim))]">
              {d.w}×{d.h}{scale < 1 ? ` at ${Math.round(scale * 100)}%` : ""} · {url}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
