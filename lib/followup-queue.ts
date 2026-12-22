export type FollowupQueue = "pending" | "retry" | "active" | "completed";

export interface FollowupGuest {
  motifRetrait?: string | null;
  statutAffectation?: string | null;
  suiviTermine?: boolean | null;
  appelAbouti: boolean;
  retryOn?: string | null;
  neDecrochePas: boolean;
  fauxNumero: boolean;
  raisonEchec: string;
}

/**
 * Clean reset payload applied when moving an "En suivi" guest back to "À contacter"
 * so the counselor can perform a brand-new CR from scratch.
 * Arrival identity, assignment, and attendance history remain untouched.
 */
export const FOLLOWUP_RESET_DB_FIELDS = {
  statut_affectation: "en_attente_contact",
  motif_retrait: null,
  retire_at: null,
  appel_abouti: false,
  ne_decroche_pas: false,
  faux_numero: false,
  raison_echec: "",
  souhait_suivi: false,
  souhaite_etre_contacte: true,
  groupe_whatsapp: false,
  prevu_revenir: false,
  est_revenu_culte: false,
  choisi_notre_eglise: false,
  interet_formation: false,
  priere_partage: false,
  interet_cdm: false,
  integre_cdm: false,
  prenom_hote_cdm: null,
  dans_famille_disciple: false,
  famille_disciple: "AUCUNE",
  interet_bapteme: false,
  rdv_pastoral: false,
  visite_domicile: false,
  cocktail_bienvenue: false,
  pcnc: false,
  p101: false,
  p201: false,
  p301: false,
  termine_pcnc: false,
  bapteme_eau: false,
  veut_servir: false,
  devenu_star: false,
  departement_star: null,
  piliers_1: false,
  piliers_2: false,
  piliers_3: false,
  piliers_4: false,
  termine_12_piliers: false,
  commentaire_suivi: "",
} as const;

export const SANS_SUITE_MOTIFS = [
  { value: "faux_numero", label: "Faux numéro" },
  { value: "numero_errone", label: "Numéro erroné" },
  { value: "autre_eglise", label: "Persévère ailleurs" },
  { value: "autre", label: "Autre motif" },
] as const;

export const FOLLOWUP_MOTIF_LABELS: Record<string, string> = {
  suivi_termine: "Suivi terminé",
  ne_decroche_pas: "Ne décroche pas",
  faux_numero: "Faux numéro",
  numero_errone: "Numéro erroné",
  pas_de_numero: "Pas de numéro",
  autre_eglise: "Persévère ailleurs",
  pas_interesse: "Ne souhaite plus être contacté",
  demenagement: "Déménagement",
  retire_depuis_mes_ames: "Retiré du suivi",
  autre: "Autre motif",
};

export function formatFollowupMotif(motif?: string | null): string {
  if (!motif) return "Clôturé sans relance";
  return FOLLOWUP_MOTIF_LABELS[motif] || motif;
}

export function isFailedCallMotif(motif: string): boolean {
  return motif === "ne_decroche_pas" || motif === "faux_numero" || motif === "numero_errone" || motif === "pas_de_numero";
}

export function isFollowupClosed(guest: Pick<FollowupGuest, "statutAffectation" | "suiviTermine" | "motifRetrait">): boolean {
  return (
    guest.statutAffectation === "sans_suite" ||
    guest.suiviTermine === true ||
    guest.motifRetrait === "suivi_termine"
  );
}

/**
 * Strictly disjoint, collectively exhaustive (MECE) 4-stage partition for counselor follow-up:
 * - completed : all closed dossiers (suivi_termine + sans_suite)
 * - retry     : failed attempts without first contact, uncontacted scheduled retries, OR contacted guests whose reminder is due (retryOn <= today)
 * - active    : contacted guests whose follow-up continues (including future reminders retryOn > today)
 * - pending   : assigned guests awaiting a first/fresh contact CR
 */
export function followupQueue(guest: FollowupGuest, today?: string): FollowupQueue {
  if (isFollowupClosed(guest)) return "completed";
  const isContacted = Boolean(guest.appelAbouti || guest.statutAffectation === "conserve");
  if (guest.retryOn && (!today || guest.retryOn <= today)) return "retry";
  if (isContacted) return "active";
  if (guest.retryOn || guest.neDecrochePas || guest.raisonEchec?.trim()) return "retry";
  return "pending";
}

export function dueToday(guest: FollowupGuest, today: string): boolean {
  const queue = followupQueue(guest, today);
  return queue === "pending" || (queue === "retry" && (!guest.retryOn || guest.retryOn <= today));
}

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addCalendarDays(day: string, offsetDays: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function defaultRetryDay(day: string): string {
  return addCalendarDays(day, 3);
}

const brusselsDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels" });

// An explicit reminder also applies to guests already reached. Older attempts
// only imply a reminder until the first successful contact.
export function readRetryDay(raw: string, reached: boolean): string | null {
  const reminder = raw.match(/\[RAPPEL:([^\]]+)\]/i)?.[1]?.trim();
  if (reminder === "fait") return null;
  if (isCalendarDay(reminder)) return reminder;
  if (reached) return null;
  const attempt = [...raw.matchAll(/\[TENTATIVE:([^\]]+)\]/gi)].at(-1)?.[1]?.trim();
  if (!attempt || !Number.isFinite(Date.parse(attempt))) return null;
  return defaultRetryDay(brusselsDay.format(new Date(attempt)));
}

export function setRetryDay(raw: string, day: string | null, attempt?: Date): string {
  let text = raw.replace(/\[RAPPEL:[^\]]*\]\s*/gi, "").trim();
  if (attempt) {
    text = text.replace(/\[TENTATIVE:[^\]]*\]\s*/gi, "").trim();
    text = "[TENTATIVE:" + attempt.toISOString() + "] " + text;
  }
  return (day ? "[RAPPEL:" + day + "] " + text : text).trim();
}

// An explicit dismissal supersedes the legacy +3 day fallback without erasing the attempt.
export function dismissRetry(raw: string): string {
  const cleaned = setRetryDay(raw, null);
  return /\[TENTATIVE:/i.test(cleaned) ? "[RAPPEL:fait] " + cleaned : cleaned;
}

export function clearClosedMetadataTags(raw: string): string {
  return raw
    .replace(/\[STATUT:[^\]]*\]\s*/gi, "")
    .replace(/\[MOTIF_RETRAIT:[^\]]*\]\s*/gi, "")
    .replace(/\[RETIRE_PAR:[^\]]*\]\s*/gi, "")
    .replace(/\[RETIRE_AT:[^\]]*\]\s*/gi, "")
    .replace(/\[A_CONTACTER\]\s*/gi, "")
    .trim();
}

// Preserves all technical metadata tags while replacing only the human-readable note.
export function replaceFollowupNote(raw: string, note: string): string {
  const tags = /\[(?:[A-Za-z0-9_]+:[^\]]*|FAUX_NUMERO|NE_DECROCHE_PAS|CHOISI_NOTRE_EGLISE)\]/gi;
  return [...(raw.match(tags) || []), note.replace(tags, "").trim()].filter(Boolean).join(" ").trim();
}

export function formatRetryBadge(retryOn: string | null | undefined, today: string): { label: string; overdue: boolean; dueNow: boolean } | null {
  if (!retryOn || !isCalendarDay(retryOn)) return null;
  if (retryOn < today) {
    const [y, m, d] = retryOn.split("-").map(Number);
    const short = new Date(y, m - 1, d).toLocaleDateString("fr-BE", { day: "numeric", month: "short" });
    return { label: `En retard · ${short}`, overdue: true, dueNow: true };
  }
  if (retryOn === today) {
    return { label: "Rappel aujourd’hui", overdue: false, dueNow: true };
  }
  const [y, m, d] = retryOn.split("-").map(Number);
  const short = new Date(y, m - 1, d).toLocaleDateString("fr-BE", { day: "numeric", month: "short" });
  return { label: `Rappel le ${short}`, overdue: false, dueNow: false };
}
