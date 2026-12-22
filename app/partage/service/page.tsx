import type { Metadata } from "next";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import PublicServiceShare from "@/components/integration/PublicServiceShare";

export const metadata: Metadata = {
  title: "Service & Culte — Poimén",
  description: "Consultez et téléchargez en direct le planning du mois et le positionnement au culte.",
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Poimén",
    title: "Service & Culte — Planning & Positionnement",
    description: "Consultez vos semaines de service, votre place au culte et téléchargez les documents officiels.",
    url: absoluteSiteUrl("/partage/service"),
    images: [{ url: "/a/opengraph-image", width: 1200, height: 630, alt: "Poimén — Service & Culte" }],
  },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PartageServicePage() {
  return <PublicServiceShare />;
}
