"use client";

import { Suspense } from "react";
import { LoaderCircle } from "lucide-react";
import CellulesWorkspace from "@/components/cellules/CellulesWorkspace";
import styles from "./Cellules.module.css";

export default function CellulesPage() {
  return (
    <Suspense fallback={<main className={styles.loading}><LoaderCircle className={styles.spin} size={24} />Chargement de vos cellules…</main>}>
      <CellulesWorkspace />
    </Suspense>
  );
}
