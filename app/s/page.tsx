import type { Metadata } from "next";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import PublicFollowupShare from "@/components/experience/PublicFollowupShare";

export const metadata: Metadata = {
  title: "Suivi des invités — Poimén",
  description: "Accès conseillers pour consulter et mettre à jour les fiches de suivi et d’accompagnement.",
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Poimén",
    title: "Suivi des invités",
    description: "Consultez et mettez à jour vos fiches de suivi d’intégration.",
    url: absoluteSiteUrl("/s"),
    images: [{ url: "/a/opengraph-image", width: 1200, height: 630, alt: "Poimén — Suivi des invités" }],
  },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ShortFollowupSharePage() {
  return <PublicFollowupShare />;
}
