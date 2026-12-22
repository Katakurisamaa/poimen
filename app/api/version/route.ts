import { installedVersion } from "@/lib/pwa-updates";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ version: installedVersion }, {
    headers: { "Cache-Control": "no-store, max-age=0, must-revalidate" },
  });
}
