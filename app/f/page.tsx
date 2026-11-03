import type { Metadata } from "next";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import PublicFamilyServiceShare from "@/components/experience/PublicFamilyServiceShare";

export const metadata: Metadata = {
  title: "Invités de la famille de service — Poimén",
  description: "Consultez les fiches d’accueil des invités et préparez le compte rendu du call center.",
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Poimén",
    title: "Invités de la famille de service",
    description: "Fiches d’accueil et compte rendu du dimanche.",
    url: absoluteSiteUrl("/f"),
    images: [{ url: "/f/opengraph-image", width: 1200, height: 630, alt: "Poimén — Invités de la famille de service" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Invités de la famille de service — Poimén",
    description: "Fiches d’accueil et compte rendu du dimanche.",
    images: ["/f/opengraph-image"],
  },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function FamilyServiceSharePage() {
  return <PublicFamilyServiceShare />;
}
