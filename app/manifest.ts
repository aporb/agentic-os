import type { MetadataRoute } from "next";

/** Makes the Console installable as its own app window (Edge / Chrome: "Install Agentic OS"). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Agentic OS",
    short_name: "Agentic OS",
    description: "Your AI C-suite. On your machine. Yours to keep.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b1220",
    theme_color: "#0b1220",
    icons: [
      { src: "/app-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon/512-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Brain", url: "/brain" },
      { name: "Today", url: "/today" },
      { name: "Skills", url: "/skills" },
    ],
  };
}
