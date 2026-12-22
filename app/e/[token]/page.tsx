import { redirect } from "next/navigation";

export default async function ShortChurchSetupRedirect({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  redirect(`/setup-church?token=${encodeURIComponent(token)}`);
}
