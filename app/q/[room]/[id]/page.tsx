import { redirect } from "next/navigation";
import { decodeUuidShort } from "@/lib/short-links";

export default async function ShortTrainingRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ room: string; id: string }>;
  searchParams: Promise<{ p?: string; view?: string }>;
}) {
  const [{ room, id }, query] = await Promise.all([params, searchParams]);
  const training = decodeUuidShort(decodeURIComponent(id || ""));
  const next = new URLSearchParams({ room, training });
  if (query.p === "1" || query.view === "projection") {
    next.set("view", "projection");
  }
  redirect(`/formation?${next.toString()}`);
}
