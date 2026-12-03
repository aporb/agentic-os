import { ImageResponse } from "next/og";

/**
 * The Agentic OS app icon, drawn at request time (no image assets to ship):
 * a dark tile with the Brain view's ring and core. `maskable` fills the whole
 * square so launchers can crop it to any shape.
 */
export function appIcon(size: number, maskable = false): ImageResponse {
  const pad = maskable ? 0 : Math.round(size * 0.06);
  const tile = size - pad * 2;
  const ring = Math.round(tile * (maskable ? 0.5 : 0.62));
  const stroke = Math.max(2, Math.round(size * 0.055));
  const core = Math.round(tile * 0.17);
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: "transparent" }}>
        <div
          style={{
            width: tile, height: tile, display: "flex", alignItems: "center", justifyContent: "center",
            borderRadius: maskable ? 0 : Math.round(tile * 0.22),
            background: "linear-gradient(145deg, #0b1220 0%, #111c33 100%)",
          }}
        >
          <div
            style={{
              width: ring, height: ring, display: "flex", alignItems: "center", justifyContent: "center",
              borderRadius: "50%", border: `${stroke}px solid #22d3ee`, boxShadow: `0 0 ${Math.round(size * 0.08)}px #22d3ee88`,
            }}
          >
            <div style={{ width: core, height: core, borderRadius: "50%", background: "#a5f3fc" }} />
          </div>
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
