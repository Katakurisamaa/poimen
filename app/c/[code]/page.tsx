import { redirect } from "next/navigation";

export default async function ShortCellCodeRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ source?: string }>;
}) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const suffix = query.source ? `?source=${encodeURIComponent(query.source)}` : "";
  redirect(`/cellules/${encodeURIComponent(code)}${suffix}`);
}
