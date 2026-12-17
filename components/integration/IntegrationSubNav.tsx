"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Calendar, Church, ClipboardCheck, FileText, Users, Video } from "lucide-react";
import { useWorkspace } from "@/lib/use-workspace";
import styles from "./IntegrationSubNav.module.css";

export type IntegrationDrawerGroup = "operations" | "reports";

export default function IntegrationSubNav({ group }: { group?: IntegrationDrawerGroup }) {
  const pathname = usePathname();
  const workspace = useWorkspace();
  const role = workspace.role.toLowerCase().trim().replaceAll("_", " ");
  const isLeader = ["integration responsable", "integration second", "super admin", "admin"].includes(role);
  const isIntegration = !workspace.hasFamily && (role.startsWith("integration ") || role === "conseiller" || workspace.isConseiller);

  if (!isIntegration) return null;

  const resolvedGroup: IntegrationDrawerGroup = group ?? (
    pathname.startsWith("/dashboard/bilan-integration") ||
    pathname.startsWith("/dashboard/cr-culte") ||
    pathname.startsWith("/dashboard/rapports-integration")
      ? "reports"
      : "operations"
  );

  const items = resolvedGroup === "reports"
    ? [
        ...(isLeader ? [{
          href: "/dashboard/bilan-integration",
          label: "Bilan mensuel",
          icon: BarChart3,
          active: pathname.startsWith("/dashboard/bilan-integration"),
        }] : []),
        {
          href: "/dashboard/cr-culte",
          label: "CR Culte",
          icon: ClipboardCheck,
          active: pathname.startsWith("/dashboard/cr-culte"),
        },
        {
          href: "/dashboard/rapports-integration",
          label: isLeader ? "Statistiques & CR" : "Mon CR & Stats",
          icon: FileText,
          active: pathname.startsWith("/dashboard/rapports-integration"),
        },
      ]
    : [
        {
          href: "/dashboard/planning-integration",
          label: "Planning",
          icon: Calendar,
          active: pathname.startsWith("/dashboard/planning-integration"),
        },
        {
          href: "/dashboard/positionnement-integration",
          label: "Positions",
          icon: Church,
          active: pathname.startsWith("/dashboard/positionnement-integration"),
        },
        ...(isLeader ? [{
          href: "/dashboard/equipe",
          label: "Équipe",
          icon: Users,
          active: pathname.startsWith("/dashboard/equipe"),
        }] : []),
        {
          href: "/dashboard/visio?type=integration",
          label: "Visio",
          icon: Video,
          active: pathname.startsWith("/dashboard/visio"),
        },
      ];

  return (
    <nav
      className={styles.navWrapper}
      aria-label={resolvedGroup === "reports" ? "Tiroir Rapports" : "Tiroir Culte et Équipe"}
    >
      <div className={styles.pillGroup}>
        {items.map(item => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={`${styles.pill} ${item.active ? styles.pillActive : ""}`}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
