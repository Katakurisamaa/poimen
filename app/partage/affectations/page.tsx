import type { Metadata } from "next";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import PublicAssignmentShare from "@/components/experience/PublicAssignmentShare";

export const metadata: Metadata = {
  title: "Mes affectations — Poimén",
  description: "Consultez les personnes qui vous ont été confiées par l’équipe d’intégration.",
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Poimén",
    title: "Mes affectations",
    description: "Consultez les personnes qui vous ont été confiées par l’équipe d’intégration.",
    url: absoluteSiteUrl("/partage/affectations"),
    images: [{ url: "/a/opengraph-image", width: 1200, height: 630, alt: "Poimén — Mes affectations" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Mes affectations — Poimén",
    description: "Consultez les personnes qui vous ont été confiées par l’équipe d’intégration.",
    images: ["/a/opengraph-image"],
  },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SharedAssignmentsPage() {
  return <PublicAssignmentShare />;
}
