export type WorkspaceAccess = {
  role: string;
  hasFamily: boolean;
  isCellules?: boolean;
  familyName?: string;
  isSuperAdmin?: boolean;
  isConseiller?: boolean;
};
export type NavItem = {
  label: string;
  shortLabel?: string;
  href: string;
  icon: "home" | "people" | "followup" | "calendar" | "report" | "team" | "outreach" | "profile" | "admin" | "church" | "book" | "video" | "link" | "coffee";
  description: string;
  matches?: string[];
};

export function roleLabel(role: string) {
  const normalized = role.toLowerCase().trim().replaceAll("_", " ");
  const labels: Record<string, string> = {
    "super admin": "Administration centrale", admin: "Administrateur", berger: "Berger",
    second: "Second du berger", "second du berger": "Second du berger",
    "responsable de brebi": "Responsable de brebis", "responsable de brebis": "Responsable de brebis",
    "responsable cellules": "Responsable des cellules", "pilote cellules": "Pilote de cellule",
    responsable: "Responsable de brebis", "integration responsable": "Responsable de l’intégration",
    "integration second": "Second de l’intégration", "integration conseiller": "Conseiller",
    conseiller: "Conseiller", brebi: "Membre", membre: "Membre", "faiseur de disciple": "Faiseur de disciple",
  };
  return labels[normalized] || role || "Membre";
}

/** Presentation only: database policies and existing page guards remain authoritative. */
export function getNavigation(access: WorkspaceAccess): { primary: NavItem[]; secondary: NavItem[]; canSeeMembers: boolean; canSeeGuests: boolean } {
  const role = access.role.toLowerCase().trim().replaceAll("_", " ");
  const admin = !!access.isSuperAdmin || role === "admin" || role === "super admin";
  const integration = role.startsWith("integration ");
  const integrationLeader = ["integration responsable", "integration second"].includes(role);
  const familyLeader = access.hasFamily && ["berger", "second", "second du berger"].includes(role);
  const responsible = ["responsable", "responsable de brebi", "responsable de brebis"].includes(role);
  const counselor = !!access.isConseiller || ["conseiller", "integration conseiller"].includes(role);
  const profile: NavItem = { label: "Mon profil", href: "/dashboard/profil", icon: "profile", description: "Informations personnelles et compte" };
  const isNoe = (access.familyName || "").toUpperCase().includes("NOÉ") || (access.familyName || "").toUpperCase().includes("NOE");
  const meditationItem: NavItem = {
    label: isNoe ? "Méditation" : "Méditation Noé",
    shortLabel: "Méditation",
    href: "/dashboard/meditation",
    icon: "book",
    description: "Planning hebdomadaire de méditation — Famille de Noé",
  };

  if (admin) return {
    primary: [
      { label: "Écosystème", shortLabel: "Global", href: "/dashboard/admin?tab=ecosystem", icon: "admin", description: "Vue d’ensemble de l’organisation" },
      { label: "Églises", href: "/dashboard/admin?tab=churches", icon: "church", description: "Gérer les églises" },
      { label: "Approbations", shortLabel: "Demandes", href: "/dashboard/admin?tab=approvals", icon: "followup", description: "Examiner les demandes" },
    ],
    secondary: [
      { label: "Accès cellules", href: "/dashboard/admin/cellules-access", icon: "team", description: "Désigner les responsables des cellules" },
      profile,
    ],
    canSeeMembers: false, canSeeGuests: false,
  };
  const cellules = !!access.isCellules || role === "responsable cellules" || role === "pilote cellules" || role === "copilote cellules";
  if (!access.hasFamily && !integration && !cellules) return { primary: [], secondary: [], canSeeMembers: false, canSeeGuests: false };

  // Strict 5-drawer partition for Cellules de maison (matching Intégration)
  if (cellules && !access.hasFamily && !integration) {
    const isPilot = role === "pilote cellules" || role === "copilote cellules";
    return {
      primary: [
        { label: "Accueil", href: "/dashboard/cellules?tab=overview", icon: "home", description: "Actions du jour" },
        { label: isPilot ? "Ma cellule" : "Cellules", href: "/dashboard/cellules?tab=cells", icon: "team", description: isPilot ? "Membres, équipe et infos" : "Liste, carte et gestion" },
        { label: "Demandes", href: "/dashboard/cellules?tab=requests", icon: "people", description: "Nouvelles arrivées" },
        { label: isPilot ? "Pointage" : "Présences", href: "/dashboard/cellules?tab=attendance", icon: "calendar", description: "Appel du jeudi et suivi" },
      ],
      secondary: [
        { label: "Rapports", href: "/dashboard/cellules?tab=reports", icon: "report", description: "Présences et bilan mensuel" },
      ],
      canSeeMembers: false,
      canSeeGuests: false,
    };
  }

  const canSeeGuests = integrationLeader;
  const primary: NavItem[] = [];
  const secondary: NavItem[] = [];
  if (cellules) primary.push({ label: "Cellules de maison", shortLabel: "Cellules", href: "/dashboard/cellules", icon: "team", description: "Demandes, membres et présences" });

  // Strict 5-drawer partition for Intégration (zero duplicate routes across drawers)
  if (!access.hasFamily && (integration || counselor)) {
    primary.push({ label: "Accueil", href: "/dashboard", icon: "home", description: "Actions du jour" });
    primary.push({
      label: integrationLeader ? "Invités & Suivi" : "Mon suivi",
      shortLabel: integrationLeader ? "Invités" : "Suivi",
      href: "/dashboard/affectation",
      icon: "followup",
      description: integrationLeader ? "Suivi, affectations et annuaire" : "Vos contacts et suivis",
      matches: ["/dashboard/affectation", "/dashboard/invites"],
    });
    if (integration) {
      primary.push({
        label: integrationLeader ? "Culte & Équipe" : "Culte",
        shortLabel: "Culte",
        href: "/dashboard/planning-integration",
        icon: "calendar",
        description: integrationLeader ? "Planning, positions, équipe et visio" : "Planning, positions et visio",
        matches: [
          "/dashboard/planning-integration",
          "/dashboard/positionnement-integration",
          "/dashboard/equipe",
          "/dashboard/visio",
        ],
      });
      primary.push({
        label: "Rapports",
        href: integrationLeader ? "/dashboard/bilan-integration" : "/dashboard/cr-culte",
        icon: "report",
        description: integrationLeader ? "Bilans, CR culte et statistiques" : "CR culte et statistiques",
        matches: [
          "/dashboard/bilan-integration",
          "/dashboard/cr-culte",
          "/cr-culte",
          "/dashboard/rapports-integration",
        ],
      });
      secondary.push({ label: "Salon Lounge", href: "/dashboard/salon-lounge", icon: "coffee", description: "Fiches de réception et besoins" });
      secondary.push({ label: "Liens utiles", href: "/dashboard/liens", icon: "link", description: "Tous les liens courts et partage WhatsApp" });
      secondary.push({ label: "Évangélisation", href: "/dashboard/evangelisation", icon: "outreach", description: "Sorties et contacts" });
    } else {
      secondary.push({ label: "Salon Lounge", href: "/dashboard/salon-lounge", icon: "coffee", description: "Fiches de réception et besoins" });
      secondary.push({ label: "Liens utiles", href: "/dashboard/liens", icon: "link", description: "Tous les liens courts et partage WhatsApp" });
      secondary.push({ label: "Visio", href: "/dashboard/visio?type=integration", icon: "video", description: "Entretiens", matches: ["/dashboard/visio"] });
      secondary.push(profile);
    }
    return { primary, secondary, canSeeMembers: false, canSeeGuests };
  }

  if (familyLeader || counselor) primary.push({ label: "Accueil", href: "/dashboard", icon: "home", description: "Vos priorités du jour" });
  if (familyLeader) primary.push({ label: "Membres", href: "/dashboard/bergerie", icon: "people", description: "Membres de la bergerie", matches: ["/dashboard/bergerie", "/dashboard/invites"] });
  if (familyLeader) {
    primary.push({ label: "Activités", href: "/dashboard/activities", icon: "calendar", description: "Calendrier et présences" });
    if (isNoe) {
      primary.push(meditationItem);
    }
    secondary.push({ label: "Rapports", href: "/dashboard/reporting", icon: "report", description: "Bilan et export des rapports" });
    if (!isNoe) {
      secondary.push(meditationItem);
    }
  }
  if (familyLeader || responsible) secondary.push({ label: "Évangélisation", href: "/dashboard/evangelisation", icon: "outreach", description: "Rencontres et sorties" });
  secondary.push(profile);
  return { primary, secondary, canSeeMembers: familyLeader, canSeeGuests };
}

export function isNavigationActive(item: NavItem, pathname: string, tab: string | null) {
  const [path, query] = item.href.split("?");
  if (query && !item.matches) {
    const targetTab = new URLSearchParams(query).get("tab");
    if (path === "/dashboard/cellules") {
      const normalizedTab = tab === "report" ? "reports" : (tab || "overview");
      return pathname === path && normalizedTab === targetTab;
    }
    return pathname === path && (tab || "ecosystem") === targetTab;
  }
  return (item.matches || [path]).some(route => pathname === route || (route !== "/dashboard" && pathname.startsWith(`${route}/`)));
}
