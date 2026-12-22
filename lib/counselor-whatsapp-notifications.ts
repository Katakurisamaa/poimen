/**
 * Messages WhatsApp et règles de rappel des conseillers de l'intégration.
 * L'envoi reste manuel : WhatsApp s'ouvre avec un brouillon prérempli.
 */

export interface CounselorInfo {
  id?: string;
  name: string;
  phone?: string;
}

export interface GuestNotificationTarget {
  id: string;
  name: string;
  assignedTo?: boolean;
  arrivalDate?: string;
  assignedAt?: string;
  callSucceeded?: boolean;
  hasCallAttempt?: boolean;
  lastCallAttemptAt?: string;
  noAnswerAfterSeveralAttempts?: boolean;
  invalidPhone?: boolean;
  phone?: string;
  wantsContact?: boolean | null;
  followupStatus?: string;
  followupComplete?: boolean;
  lastReminderSentAt?: string;
  lastReminderSentBy?: string;
}

export const MIN_REMINDER_DELAY_HOURS = 72;

export function reminderHistoryKey(guestId: string, counselorId: string): string {
  return `${guestId}:${counselorId}`;
}

/** Normalize a phone number into the international format expected by wa.me. */
export function cleanCounselorPhone(raw?: string): string {
  if (!raw) return "";
  let digits = raw.replace(/[^\d+]/g, "").trim();

  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (/^330[1-9]\d{8}$/.test(digits)) digits = `33${digits.slice(3)}`;
  if (/^0[1-9]\d{8}$/.test(digits)) digits = `33${digits.slice(1)}`;

  return digits;
}

export function isValidWhatsAppPhone(raw?: string): boolean {
  const digits = cleanCounselorPhone(raw);
  return /^\d{8,15}$/.test(digits) && !/^0/.test(digits);
}

/** Generate a wa.me link. A missing or invalid number opens WhatsApp's contact picker. */
export function buildCounselorWhatsAppUrl(phone: string | undefined, message: string): string {
  const clean = isValidWhatsAppPhone(phone) ? cleanCounselorPhone(phone) : "";
  return clean
    ? `https://wa.me/${clean}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

function parseDateValue(value?: string): Date | null {
  if (!value) return null;
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const frenchDate = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : frenchDate
      ? new Date(Number(frenchDate[3]), Number(frenchDate[2]) - 1, Number(frenchDate[1]))
      : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function hoursSince(value: string | undefined, now: Date): number | null {
  const date = parseDateValue(value);
  if (!date) return null;
  return Math.max(0, (now.getTime() - date.getTime()) / 3_600_000);
}

function formatDate(dateStr?: string): string | null {
  const date = parseDateValue(dateStr);
  if (!date) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

export function formatNotificationDate(dateStr?: string): string {
  return formatDate(dateStr) || "date non renseignée";
}

export function formatReminderTimestamp(dateStr?: string): string {
  const date = parseDateValue(dateStr);
  if (!date) return "date non renseignée";
  const day = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  return `${day} à ${time}`;
}

export function calculateDaysElapsed(dateStr?: string, now = new Date()): number | undefined {
  const elapsed = hoursSince(dateStr, now);
  return elapsed === null ? undefined : Math.floor(elapsed / 24);
}

export interface ReminderEligibility {
  eligible: boolean;
  reason?: string;
  daysElapsed?: number;
  referenceDate?: string;
  referenceIsEstimated: boolean;
  hasAttempt: boolean;
}

/**
 * A reminder is proposed after 72 hours from assignment. Historical rows may
 * lack assigned_at; in that case arrivalDate is a labelled estimate. After
 * that first delay, the team can prepare another reminder at any time; the
 * last reminder date is shown as context instead of acting as a hard lock.
 */
export function getReminderEligibility(
  guest: GuestNotificationTarget,
  now = new Date()
): ReminderEligibility {
  const status = (guest.followupStatus || "").toLowerCase();
  const hasAttempt = Boolean(guest.hasCallAttempt || guest.lastCallAttemptAt || guest.noAnswerAfterSeveralAttempts);
  const referenceDate = guest.assignedAt || guest.arrivalDate;
  const referenceIsEstimated = !guest.assignedAt && Boolean(guest.arrivalDate);

  if (guest.callSucceeded || guest.followupComplete || status === "conserve" || status === "sans_suite") {
    return { eligible: false, reason: "Le suivi est déjà clôturé ou pris en charge.", referenceDate, referenceIsEstimated, hasAttempt };
  }
  if (status === "a_affecter" || guest.assignedTo === false) {
    return { eligible: false, reason: "Aucun conseiller n'est assigné à cette personne.", referenceDate, referenceIsEstimated, hasAttempt };
  }
  if (guest.wantsContact === false) {
    return { eligible: false, reason: "La personne ne souhaite pas être contactée.", referenceDate, referenceIsEstimated, hasAttempt };
  }
  if (guest.invalidPhone || !isValidWhatsAppPhone(guest.phone)) {
    return { eligible: false, reason: "Aucun numéro de téléphone exploitable n'est renseigné.", referenceDate, referenceIsEstimated, hasAttempt };
  }

  const ageHours = hoursSince(referenceDate, now);
  if (ageHours === null) {
    return { eligible: false, reason: "La date d'affectation est inconnue.", referenceIsEstimated, hasAttempt };
  }
  const daysElapsed = Math.floor(ageHours / 24);
  if (ageHours < MIN_REMINDER_DELAY_HOURS) {
    return { eligible: false, reason: "La première relance est proposée après trois jours.", daysElapsed, referenceDate, referenceIsEstimated, hasAttempt };
  }

  return { eligible: true, daysElapsed, referenceDate, referenceIsEstimated, hasAttempt };
}

/** Convert a mapped guest or raw database row into the small notification payload. */
export function toGuestNotificationTarget(guest: any): GuestNotificationTarget {
  const rawComment = String(guest.rawCommentaireSuivi ?? guest.commentaire_suivi ?? guest.commentaireSuivi ?? "");
  const attemptMatches = [...rawComment.matchAll(/\[TENTATIVE:([^\]]+)\]/g)];
  const lastCallAttemptAt = guest.lastCallAttemptAt
    || guest.contactAttemptAt
    || attemptMatches.at(-1)?.[1]
    || undefined;
  const fallbackAttempt = /Appel tenté|Contact établi|Appel abouti/i.test(rawComment);
  const successfulContactInNotes = /Contact établi|Appel abouti/i.test(rawComment);

  return {
    id: String(guest.id || ""),
    name: guest.name || [guest.civility, guest.firstName ?? guest.first_name, guest.lastName ?? guest.last_name].filter(Boolean).join(" ") || "Invité(e)",
    assignedTo: Boolean(guest.assignedTo ?? guest.assigned_to ?? (guest.responsible && guest.responsible !== "Non assigné")),
    arrivalDate: guest.arrivalDate || guest.arrival_date || undefined,
    assignedAt: guest.assignedAt || guest.assigned_at || undefined,
    callSucceeded: Boolean(guest.callSucceeded ?? guest.appelAbouti ?? guest.appel_abouti) || successfulContactInNotes,
    hasCallAttempt: Boolean(guest.hasCallAttempt || lastCallAttemptAt || fallbackAttempt || guest.neDecrochePas || guest.ne_decroche_pas),
    lastCallAttemptAt,
    noAnswerAfterSeveralAttempts: Boolean(guest.noAnswerAfterSeveralAttempts ?? guest.neDecrochePas ?? guest.ne_decroche_pas),
    invalidPhone: Boolean(guest.invalidPhone ?? guest.fauxNumero ?? guest.faux_numero),
    phone: guest.phone || undefined,
    wantsContact: guest.wantsContact ?? guest.souhaiteEtreContacte ?? guest.souhaite_etre_contacte ?? null,
    followupStatus: guest.followupStatus || guest.statutAffectation || guest.statut_affectation || undefined,
    followupComplete: Boolean(guest.followupComplete ?? guest.suiviTermine),
    lastReminderSentAt: guest.lastReminderSentAt || undefined,
    lastReminderSentBy: guest.lastReminderSentBy || undefined
  };
}

function personalizedGreeting(counselorName: string): string {
  const cleanName = counselorName.trim();
  return cleanName ? `Bonjour ${cleanName},` : "Bonjour,";
}

const COMPACT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function compactGuestId(id: string): string {
  const clean = (id || "").trim();
  if (!COMPACT_UUID_RE.test(clean)) return clean;
  const hex = clean.replace(/-/g, "");
  let binary = "";
  for (let i = 0; i < 32; i += 2) {
    binary += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  const b64 = typeof btoa === "function" ? btoa(binary) : Buffer.from(hex, "hex").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function directGuestShortLink(baseUrl: string, guests: GuestNotificationTarget[]): string {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
  return guests.length === 1 && guests[0]?.id
    ? `${cleanBaseUrl}/g/${encodeURIComponent(compactGuestId(guests[0].id))}`
    : `${cleanBaseUrl}/g`;
}

export function generateAssignmentNotificationMessage(params: {
  counselorName: string;
  guests: GuestNotificationTarget[];
  baseUrl?: string;
}): string {
  const { counselorName, guests, baseUrl = "" } = params;
  const directLink = directGuestShortLink(baseUrl, guests);
  const guestList = guests.map(guest =>
    `• *${guest.name}*${guest.arrivalDate ? ` — culte du ${formatNotificationDate(guest.arrivalDate)}` : ""}`
  ).join("\n");
  const assignmentLead = guests.length === 1
    ? "Une personne t'est confiée pour un premier contact :"
    : `${guests.length} personnes te sont confiées pour un premier contact :`;

  return `*Affectation à suivre — Poimén*\n\n${personalizedGreeting(counselorName)}\n\n${assignmentLead}\n\n${guestList}\n\n👉 Ouvrir ${guests.length === 1 ? "la fiche" : "les fiches"} : ${directLink}\n\nMerci pour ton accueil et ton accompagnement.\n*Ministère de l'Intégration*`;
}

export function generateReminderNotificationMessage(params: {
  counselorName: string;
  guests: GuestNotificationTarget[];
  baseUrl?: string;
}): string {
  const { counselorName, guests, baseUrl = "" } = params;
  const directLink = directGuestShortLink(baseUrl, guests);

  const guestLines = guests.map(guest => {
    const eligibility = getReminderEligibility(guest);
    const dateLabel = guest.assignedAt
      ? `affectation du ${formatNotificationDate(guest.assignedAt)}`
      : guest.arrivalDate
        ? `culte du ${formatNotificationDate(guest.arrivalDate)}`
        : "date d'accueil non renseignée";
    const context = guest.lastCallAttemptAt
      ? ` — dernière tentative le ${formatNotificationDate(guest.lastCallAttemptAt)}`
      : guest.noAnswerAfterSeveralAttempts
        ? " — plusieurs tentatives sans réponse"
        : eligibility.hasAttempt
          ? " — une tentative est déjà notée"
          : " — aucune tentative n'est notée";
    return `• *${guest.name}* (${dateLabel}${context})`;
  }).join("\n");

  const singular = guests.length === 1;
  return `*Petit rappel de suivi — Poimén*\n\n${personalizedGreeting(counselorName)}\n\nPeux-tu faire un point sur ${singular ? "cette personne" : "ces personnes"} ? Le suivi disponible dans Poimén est indiqué ci-dessous :\n\n${guestLines}\n\nSi le contact a été établi, merci de renseigner la fiche. Sinon, indique la dernière tentative ou la difficulté rencontrée afin que nous adaptions la suite.\n\n👉 Ouvrir ${singular ? "la fiche" : "les fiches"} : ${directLink}\n\nMerci pour ton engagement auprès des personnes accueillies.\n*Ministère de l'Intégration*`;
}
