import { redirect } from "next/navigation";
import { decodeUuidShort } from "@/lib/short-links";

export default async function ShortInviteRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const churchId = decodeUuidShort(decodeURIComponent(id || ""));
  redirect(`/public-invite?church_id=${encodeURIComponent(churchId)}`);
}
