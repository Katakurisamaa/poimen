import { redirect } from "next/navigation";
import { decodeUuidShort } from "@/lib/short-links";

export default async function ShortSalonLoungeRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const churchId = decodeUuidShort(decodeURIComponent(id || ""));
  redirect(`/salon-lounge?church_id=${encodeURIComponent(churchId)}`);
}
