import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/nav";
import { TopBar } from "@/components/top-bar";
import { ThemeProvider } from "@/components/theme-provider";
import { VoiceDock } from "@/components/voice/voice-dock";
import { getOrCreateToken } from "@/lib/auth";
import { getConfig } from "@/lib/config";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "Console — Agentic OS",
  description: "Your AI C-suite. On your machine. Yours to keep.",
  applicationName: "Agentic OS",
  appleWebApp: { capable: true, title: "Agentic OS", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#0b1220" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased font-sans">
        <ThemeProvider>
          <div className="flex min-h-screen flex-col md:flex-row">
            <Nav />
            <main className="flex-1 overflow-x-hidden flex flex-col">
              <TopBar />
              <div className="flex-1">{children}</div>
            </main>
          </div>
          <VoiceDock token={getOrCreateToken()} agent={getConfig().agent_name || "Celeste"} />
        </ThemeProvider>
      </body>
    </html>
  );
}
