"use client";
import Link from "next/link";
import { getNavigation } from "@/lib/navigation";
import { useWorkspace } from "@/lib/use-workspace";
import styles from "./Experience.module.css";

export default function PeopleNavigation() {
  const workspace = useWorkspace();
  const navigation = getNavigation(workspace);

  if (!navigation.canSeeMembers) return null;

  return <nav className={`${styles.peopleNavigation} ${styles.ui}`} aria-label="Raccourcis">
    <Link href="/dashboard/bergerie">Membres</Link>
  </nav>;
}
