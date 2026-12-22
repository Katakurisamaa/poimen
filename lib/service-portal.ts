import type { PlanningIntegrationData, WeekSchedule } from "@/types/planning-integration";
import { getSeatLocation, type PositionnementPlanData, type SeatAssignment, type SeatLocationInfo } from "@/types/positionnement-integration";

export const SERVICE_LINK_SENTINEL_MONTH = "__service_share_link__";

const VALID_MONTH_KEY = /^\d{4}-\d{2}$/;
const IGNORED_NAME_TOKENS = new Set([
  "TOUS",
  "TOUTES",
  "EN",
  "ATTENTE",
  "DU",
  "PD",
  "AUCUN",
  "AUCUNE",
  "COORDINATION",
  "ACCUEIL",
  "FANION",
  "STATISTIQUES",
  "PRESENTATION",
  "SALON",
  "LOUNGE",
  "RESTAURATION",
  "CONSEILLER",
  "MOBILE",
  "BACKUP",
  "LEAD",
  "OBS",
  "OBSERVATION",
  "SOUS",
  "RESERVE",
  "ET",
  "AVEC",
  "COORD",
]);

export function normalizeServiceName(value: string): string {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase();
}

export function isValidMonthKey(monthKey?: string | null): boolean {
  return typeof monthKey === "string" && VALID_MONTH_KEY.test(monthKey);
}

/**
 * Matches a counselor first name against a free-text planning/positionnement field
 * using accent-insensitive word boundaries so e.g. "LEA" does not match "LEANDRE".
 */
export function memberMatchesText(text: string | null | undefined, selectedName: string): boolean {
  const needle = normalizeServiceName(selectedName || "");
  if (!needle || needle.length < 2) return false;
  const hay = normalizeServiceName(text || "");
  if (!hay || hay === "/") return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`);
  return pattern.test(hay);
}

export function pickDefaultPlanningMonth(
  plannings: ReadonlyArray<{ month_key: string }>,
  todayIso: string
): string {
  const valid = plannings
    .map(p => p.month_key)
    .filter(isValidMonthKey)
    .sort((a, b) => b.localeCompare(a));
  if (valid.length === 0) return "";
  const currentMonth = todayIso.slice(0, 7);
  if (valid.includes(currentMonth)) return currentMonth;
  const upcoming = valid.filter(m => m > currentMonth).sort((a, b) => a.localeCompare(b));
  if (upcoming.length > 0) return upcoming[0];
  return valid[0];
}

export function pickDefaultPositionnementDate(
  plans: ReadonlyArray<{ date_culte: string }>,
  todayIso: string
): string {
  const valid = plans
    .map(p => (p.date_culte || "").slice(0, 10))
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => b.localeCompare(a));
  if (valid.length === 0) return "";
  const upcoming = valid.filter(d => d >= todayIso).sort((a, b) => a.localeCompare(b));
  if (upcoming.length > 0) return upcoming[0];
  return valid[0];
}

export interface CounselorWeekMatch {
  weekId: string;
  weekIndex: number;
  periode: string;
  roles: Array<{
    category: "jeune" | "samedi" | "ministeres" | "dimanche";
    label: string;
    detail: string;
    isObservation: boolean;
  }>;
}

export function extractCounselorPlanningSlots(
  planning: PlanningIntegrationData | null | undefined,
  selectedName: string
): CounselorWeekMatch[] {
  const needle = normalizeServiceName(selectedName || "");
  if (!planning || !needle) return [];

  const globalObs = (planning.globalObservationMembers || []).map(normalizeServiceName);
  const matches: CounselorWeekMatch[] = [];

  (planning.weeks || []).forEach((week: WeekSchedule, index: number) => {
    const weekObs = new Set([
      ...globalObs,
      ...((week.serviceDimanche?.observationMembers || []).map(normalizeServiceName)),
    ]);
    const isSundayObs = weekObs.has(needle);
    const roles: CounselorWeekMatch["roles"] = [];

    if (memberMatchesText(week.jeuneEtPriere?.lead, needle)) {
      roles.push({ category: "jeune", label: "Jeûne & Prière · Lead", detail: week.jeuneEtPriere.lead, isObservation: false });
    }
    if (memberMatchesText(week.jeuneEtPriere?.adjoint, needle)) {
      roles.push({ category: "jeune", label: "Jeûne & Prière · Backup", detail: week.jeuneEtPriere.adjoint, isObservation: false });
    }
    if (memberMatchesText(week.priereSamedi?.lead, needle)) {
      roles.push({ category: "samedi", label: "Prière Samedi · Lead", detail: week.priereSamedi.lead, isObservation: false });
    }
    if (memberMatchesText(week.priereSamedi?.adjoint, needle)) {
      roles.push({ category: "samedi", label: "Prière Samedi · Backup", detail: week.priereSamedi.adjoint, isObservation: false });
    }
    if (memberMatchesText(week.priereMinisteres?.conducteur, needle) || memberMatchesText(week.priereMinisteres?.sousReserve, needle)) {
      const detail = [week.priereMinisteres?.conducteur, week.priereMinisteres?.sousReserve].filter(Boolean).join(" · ");
      roles.push({ category: "ministeres", label: "Prière des Ministères", detail, isObservation: false });
    }

    const sunday = week.serviceDimanche;
    if (sunday) {
      if (memberMatchesText(sunday.coordination, needle)) {
        roles.push({ category: "dimanche", label: "Culte · Coordination", detail: sunday.coordination, isObservation: isSundayObs });
      }
      if (memberMatchesText(sunday.fanionStatsAccueil, needle)) {
        roles.push({ category: "dimanche", label: "Culte · Fanion & Statistiques", detail: sunday.fanionStatsAccueil, isObservation: isSundayObs });
      }
      if (memberMatchesText(sunday.salonLoungeRestauration, needle)) {
        roles.push({ category: "dimanche", label: "Culte · Salon Lounge / Restauration", detail: sunday.salonLoungeRestauration, isObservation: isSundayObs });
      }
      if (memberMatchesText(sunday.conseillerMobile, needle)) {
        roles.push({ category: "dimanche", label: "Culte · Conseiller mobile", detail: sunday.conseillerMobile, isObservation: isSundayObs });
      }
      if (memberMatchesText(sunday.accueil, needle)) {
        roles.push({ category: "dimanche", label: "Culte · Accueil", detail: sunday.accueil, isObservation: isSundayObs });
      }
    }

    if (roles.length > 0) {
      matches.push({
        weekId: week.id || `week-${index + 1}`,
        weekIndex: index,
        periode: week.periode || `Semaine ${index + 1}`,
        roles,
      });
    }
  });

  return matches;
}

export interface CounselorPositionMatch {
  isCoordinator: boolean;
  seats: Array<SeatAssignment & { location: SeatLocationInfo }>;
}

export function extractCounselorPositionnementSlots(
  plan: PositionnementPlanData | null | undefined,
  selectedName: string
): CounselorPositionMatch {
  const needle = normalizeServiceName(selectedName || "");
  if (!plan || !needle) return { isCoordinator: false, seats: [] };

  const isCoordinator = memberMatchesText(plan.coordination_generale, needle);
  const seats = (plan.seats || [])
    .filter(seat => memberMatchesText(seat.member, needle))
    .map(seat => ({ ...seat, location: getSeatLocation(seat.seatId) }));

  return { isCoordinator, seats };
}

function addCleanFirstName(target: Map<string, string>, raw?: string | null) {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed === "/") return;
  const cleaned = trimmed.replace(/\([^)]*\)/g, " ").trim();
  if (!cleaned) return;
  const segments = cleaned.split(/[+,/&]/);
  for (const segment of segments) {
    const firstWord = segment.trim().split(/\s+/)[0] || "";
    const normalized = normalizeServiceName(firstWord);
    if (normalized.length < 2 || normalized.length > 24) continue;
    if (!/^[A-Z][A-Z'-]+$/.test(normalized)) continue;
    if (IGNORED_NAME_TOKENS.has(normalized)) continue;
    if (!target.has(normalized)) {
      const display = firstWord.charAt(0).toLocaleUpperCase("fr-FR") + firstWord.slice(1).toLocaleLowerCase("fr-FR");
      target.set(normalized, display);
    }
  }
}

export function collectUniqueCounselorNames(
  plannings: ReadonlyArray<PlanningIntegrationData>,
  positionnements: ReadonlyArray<PositionnementPlanData>,
  extraTeamNames: ReadonlyArray<string> = []
): string[] {
  const byKey = new Map<string, string>();

  for (const name of extraTeamNames) {
    addCleanFirstName(byKey, name);
  }

  for (const plan of positionnements) {
    addCleanFirstName(byKey, plan.coordination_generale);
    for (const seat of plan.seats || []) {
      addCleanFirstName(byKey, seat.member);
    }
  }

  for (const planning of plannings) {
    for (const obs of planning.globalObservationMembers || []) {
      addCleanFirstName(byKey, obs);
    }
    for (const week of planning.weeks || []) {
      addCleanFirstName(byKey, week.jeuneEtPriere?.lead);
      addCleanFirstName(byKey, week.jeuneEtPriere?.adjoint);
      addCleanFirstName(byKey, week.priereSamedi?.lead);
      addCleanFirstName(byKey, week.priereSamedi?.adjoint);
      addCleanFirstName(byKey, week.serviceDimanche?.coordination);
      addCleanFirstName(byKey, week.serviceDimanche?.fanionStatsAccueil);
      addCleanFirstName(byKey, week.serviceDimanche?.salonLoungeRestauration);
      addCleanFirstName(byKey, week.serviceDimanche?.conseillerMobile);
      addCleanFirstName(byKey, week.serviceDimanche?.accueil);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
}

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [year, month] = monthKey.split("-").map(Number);
  const label = new Date(year, month - 1, 1).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toLocaleUpperCase("fr-FR") + label.slice(1);
}

export interface CrCulteRecord {
  id?: string;
  church_id?: string;
  date_culte: string;
  salle_reception: string;
  effectif_global: number;
  avec_coordonnees: number;
  adultes_hommes: number;
  adultes_femmes: number;
  ados: number;
  enfants: number;
  aps: number;
  piliers_12: string;
  sans_eglise_locale: number;
  avec_eglise_locale: number;
  autre_eglise_icc: string;
  cadeaux_offerts: number;
  salon_lounge_effectif: number;
  bibles_distribuees: number;
  cadeaux_recus: number;
  souhait_pcnc: number;
  souhait_suivi: number;
  desir_servir: number;
  rdv_pastoral: number;
  cdm_souhait: number;
  created_at?: string;
}

export function emptyCrCulte(dateIso: string): CrCulteRecord {
  return {
    date_culte: dateIso,
    salle_reception: "",
    effectif_global: 0,
    avec_coordonnees: 0,
    adultes_hommes: 0,
    adultes_femmes: 0,
    ados: 0,
    enfants: 0,
    aps: 0,
    piliers_12: "0",
    sans_eglise_locale: 0,
    avec_eglise_locale: 0,
    autre_eglise_icc: "0",
    cadeaux_offerts: 0,
    salon_lounge_effectif: 0,
    bibles_distribuees: 0,
    cadeaux_recus: 0,
    souhait_pcnc: 0,
    souhait_suivi: 0,
    desir_servir: 0,
    rdv_pastoral: 0,
    cdm_souhait: 0,
  };
}

export function formatCrCulteWhatsApp(cr: CrCulteRecord): string {
  const parts = (cr.date_culte || "").slice(0, 10).split("-");
  const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : cr.date_culte;
  const totalAdults = (cr.adultes_hommes || 0) + (cr.adultes_femmes || 0);
  const hStr = cr.adultes_hommes > 0 ? String(cr.adultes_hommes) : "/";
  const fStr = cr.adultes_femmes > 0 ? String(cr.adultes_femmes) : "/";
  const adosStr = cr.ados > 0 ? String(cr.ados) : "/";
  const enfantsStr = cr.enfants > 0 ? String(cr.enfants) : "/";
  const apsStr = cr.aps > 0 ? String(cr.aps) : "/";
  const autreIccVal = Number.parseInt(String(cr.autre_eglise_icc || ""), 10);
  const autreIccStr = Number.isNaN(autreIccVal) || autreIccVal === 0 ? "/" : String(autreIccVal);

  return `*CR GLOBAL CULTE du Dimanche ${formattedDate}*

📍Salle de réception: *${cr.salle_reception || "/"}*

🔹Effectif global des invités: ${cr.effectif_global || 0}

✔️ invités ayant laissé leurs coordonnées : *${cr.avec_coordonnees || 0}*

❶ Adultes: *${totalAdults}*
- Hommes : *${hStr}*
- Femmes : *${fStr}*
    •Ados : *${adosStr}*
    . Enfants : *${enfantsStr}*
    •Aps : *${apsStr}*
    •inscrit pour les 12 piliers : *${cr.piliers_12 || "?"}*

➡ Invités sans église locale: *${cr.sans_eglise_locale || 0}*

➡ Invités avec église locale: *${cr.avec_eglise_locale || 0}*

➡️ Autre église ICC: ${autreIccStr}

▶️Cadeaux offerts aux invités accueillis  : ${cr.cadeaux_offerts || 0}

📍 Salon Lounge

➡️ Effectif invité reçu: *${cr.salon_lounge_effectif || 0}*

▶️Bibles distribuées : *${cr.bibles_distribuees || 0}*

▶️ Cadeaux invités reçus : *${cr.cadeaux_recus || 0}*

- Souhait inscription au PCNC: *${cr.souhait_pcnc || 0}*

- Souhait suivi: *${cr.souhait_suivi || 0}*
- Désir servir: *${cr.desir_servir || 0}*
- Rdv Pastoral: *${cr.rdv_pastoral || 0}*
- CDM: *${cr.cdm_souhait || 0}* ( *Souhait*)

Bénédictions ✨❤️`;
}

export function formatSundayLabel(dateIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso || "");
  if (!match) return dateIso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const formatted = date.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const withOrdinal = formatted.replace(/\b1 /, "1er ");
  return withOrdinal.charAt(0).toLocaleUpperCase("fr-FR") + withOrdinal.slice(1);
}
