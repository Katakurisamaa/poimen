"use client";

import { Suspense } from "react";
import CellulesWorkspace from "@/components/cellules/CellulesWorkspace";
import PoimenLoader from "@/components/brand/PoimenLoader";

export default function CellulesPage() {
  return (
    <Suspense fallback={<PoimenLoader variant="page" label="Chargement de vos cellules…" />}>
      <CellulesWorkspace />
    </Suspense>
  );
}
