import { redirect } from "next/navigation";
import { decodeUuidShort } from "@/lib/short-links";

export default async function ShortGuestRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const guestId = decodeUuidShort(decodeURIComponent(id || ""));
  redirect(`/dashboard/affectation?guestId=${encodeURIComponent(guestId)}`);
}
