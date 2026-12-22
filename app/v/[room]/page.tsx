import { redirect } from "next/navigation";

export default async function ShortVisioRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ room: string }>;
  searchParams: Promise<{ n?: string; name?: string; t?: string; title?: string }>;
}) {
  const [{ room }, query] = await Promise.all([params, searchParams]);
  const next = new URLSearchParams({ room });
  const name = query.n || query.name;
  const title = query.t || query.title;
  if (name) next.set("name", name);
  if (title) next.set("title", title);
  redirect(`/visio?${next.toString()}`);
}
