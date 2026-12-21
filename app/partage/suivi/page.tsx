import type { Metadata } from "next";
import PublicFollowupShare from "@/components/experience/PublicFollowupShare";

export const metadata: Metadata = {
  title: "Suivi des invités — Poimén",
  description: "Accès conseillers pour consulter et mettre à jour les fiches de suivi et d’accompagnement.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SharedFollowupPage() {
  return <PublicFollowupShare />;
}
