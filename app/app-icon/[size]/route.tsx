import { appIcon } from "@/lib/app-icon";

/** /app-icon/192, /app-icon/512, /app-icon/512-maskable: icons for the installed app. */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  const m = /^(\d{2,4})(-maskable)?$/.exec(size);
  const px = m ? Number(m[1]) : NaN;
  if (!m || px < 16 || px > 1024) return new Response("not found", { status: 404 });
  const res = appIcon(px, !!m[2]);
  res.headers.set("cache-control", "public, max-age=86400");
  return res;
}
