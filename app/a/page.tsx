import type { Metadata } from "next";
import PublicAssignmentShare from "@/components/experience/PublicAssignmentShare";

export const metadata: Metadata = {
  title: "Affectations partagées — Poimén",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ShortSharedAssignmentsPage() {
  return <PublicAssignmentShare />;
}
