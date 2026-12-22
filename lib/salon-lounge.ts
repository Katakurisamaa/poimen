export const SALON_LOUNGE_PCNC_OPTIONS = [
  "Souhaite s’inscrire",
  "S’est déjà inscrit(e) et y participe",
  "A été inscrit(e) lors de l’échange",
  "Pas pour le moment",
  "Non",
  "Déjà fait",
] as const;

export const SALON_LOUNGE_GI_OPTIONS = [
  "Oui",
  "Non",
  "Pas pour l’instant",
  "Déjà intégré au GI",
] as const;

export const SALON_LOUNGE_RDV_OPTIONS = [
  "Oui",
  "Non",
  "Pas pour l’instant",
  "Déjà reçu",
] as const;

export const SALON_LOUNGE_VIE_OPTIONS = [
  "Oui",
  "Non",
  "Pas pour l’instant",
  "Déjà visité",
] as const;

export const SALON_LOUNGE_BINOME_OPTIONS = [
  "Oui",
  "Non",
  "Pas pour l’instant",
] as const;

export const SALON_LOUNGE_SERVE_OPTIONS = [
  "Oui",
  "Non",
  "Pas pour l’instant",
] as const;

export const SALON_LOUNGE_MONTHS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

export interface SalonLoungeFormData {
  receptionDate: string;
  arrivalPeriod: string;
  leaderFirstName: string;
  partnerCounselorFirstName: string;
  memberFullName: string;
  memberPhone: string;
  pcncStatus: string;
  impactGroupsInterest: string;
  pastoralAppointment: string;
  lifeGroupVisit: string;
  partnerAccompaniment: string;
  desireToServe: string;
  serviceDepartment: string;
  interests: string;
  exchangeComment: string;
}

export interface SalonLoungeEntry extends SalonLoungeFormData {
  id: string;
  churchId: string;
  createdBy?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export type SalonLoungeFilterTag =
  | "all"
  | "actionable"
  | "rdv_pastoral"
  | "serve"
  | "vie_visit"
  | "gi"
  | "pcnc"
  | "binome";

export type SalonLoungeSort = "newest" | "oldest" | "name_asc";

export interface SalonLoungeFilterCriteria {
  query?: string;
  tag?: SalonLoungeFilterTag;
  month?: string;
  receptionDate?: string;
  arrivalPeriod?: string;
  leader?: string;
  partner?: string;
  pcncStatus?: string;
  impactGroupsInterest?: string;
  pastoralAppointment?: string;
  lifeGroupVisit?: string;
  partnerAccompaniment?: string;
  desireToServe?: string;
  sort?: SalonLoungeSort;
}

export interface SalonLoungeValidationIssue {
  field: keyof SalonLoungeFormData;
  message: string;
}

export function todayIsoDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function currentArrivalPeriod(now = new Date()): string {
  const month = SALON_LOUNGE_MONTHS[now.getMonth()] || "Janvier";
  return `${month} ${now.getFullYear()}`;
}

export function emptySalonLoungeForm(overrides?: Partial<SalonLoungeFormData>): SalonLoungeFormData {
  return {
    receptionDate: todayIsoDate(),
    arrivalPeriod: currentArrivalPeriod(),
    leaderFirstName: "",
    partnerCounselorFirstName: "",
    memberFullName: "",
    memberPhone: "",
    pcncStatus: "",
    impactGroupsInterest: "",
    pastoralAppointment: "",
    lifeGroupVisit: "",
    partnerAccompaniment: "",
    desireToServe: "",
    serviceDepartment: "",
    interests: "",
    exchangeComment: "",
    ...overrides,
  };
}

function cleanShort(value: unknown, max = 140): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanLong(value: unknown, max = 1200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeChoice(value: unknown, allowed: readonly string[]): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  const canonical = raw.replace(/'/g, "’");
  const match = allowed.find(option => option === raw || option === canonical);
  return match || "";
}

export function sanitizeSalonLoungeForm(raw: Partial<SalonLoungeFormData> | null | undefined): SalonLoungeFormData {
  const input = raw || {};
  const rawDate = cleanShort(input.receptionDate, 10);
  const receptionDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";
  return {
    receptionDate,
    arrivalPeriod: cleanShort(input.arrivalPeriod, 80),
    leaderFirstName: cleanShort(input.leaderFirstName, 80),
    partnerCounselorFirstName: cleanShort(input.partnerCounselorFirstName, 80),
    memberFullName: cleanShort(input.memberFullName, 140),
    memberPhone: cleanShort(input.memberPhone, 40),
    pcncStatus: normalizeChoice(input.pcncStatus, SALON_LOUNGE_PCNC_OPTIONS),
    impactGroupsInterest: normalizeChoice(input.impactGroupsInterest, SALON_LOUNGE_GI_OPTIONS),
    pastoralAppointment: normalizeChoice(input.pastoralAppointment, SALON_LOUNGE_RDV_OPTIONS),
    lifeGroupVisit: normalizeChoice(input.lifeGroupVisit, SALON_LOUNGE_VIE_OPTIONS),
    partnerAccompaniment: normalizeChoice(input.partnerAccompaniment, SALON_LOUNGE_BINOME_OPTIONS),
    desireToServe: normalizeChoice(input.desireToServe, SALON_LOUNGE_SERVE_OPTIONS),
    serviceDepartment: cleanLong(input.serviceDepartment, 300),
    interests: cleanLong(input.interests, 600),
    exchangeComment: cleanLong(input.exchangeComment, 1500),
  };
}

export function validateSalonLoungeForm(raw: Partial<SalonLoungeFormData> | null | undefined): SalonLoungeValidationIssue | null {
  const d = sanitizeSalonLoungeForm(raw);
  if (!d.receptionDate) return { field: "receptionDate", message: "Indiquez la date de réception au salon lounge." };
  if (!d.arrivalPeriod) return { field: "arrivalPeriod", message: "Indiquez la période d’arrivée (mois et année)." };
  if (!d.leaderFirstName) return { field: "leaderFirstName", message: "Indiquez le prénom du leader au salon lounge." };
  if (!d.partnerCounselorFirstName) return { field: "partnerCounselorFirstName", message: "Indiquez le prénom du conseiller binôme." };
  if (!d.memberFullName) return { field: "memberFullName", message: "Indiquez le nom et prénom du nouveau membre." };
  if (!d.memberPhone) return { field: "memberPhone", message: "Indiquez le numéro de téléphone du nouveau membre." };
  if (!d.pcncStatus) return { field: "pcncStatus", message: "Sélectionnez une réponse pour le PCNC." };
  if (!d.impactGroupsInterest) return { field: "impactGroupsInterest", message: "Sélectionnez une réponse pour les groupes d’impact." };
  if (!d.pastoralAppointment) return { field: "pastoralAppointment", message: "Sélectionnez une réponse pour le RDV pastoral." };
  if (!d.lifeGroupVisit) return { field: "lifeGroupVisit", message: "Sélectionnez une réponse pour la visite des groupes de VIE." };
  if (!d.partnerAccompaniment) return { field: "partnerAccompaniment", message: "Sélectionnez une réponse pour l’accompagnement en binôme." };
  if (!d.desireToServe) return { field: "desireToServe", message: "Sélectionnez une réponse sur le désir de servir." };
  return null;
}

export function mapDbRowToSalonLoungeEntry(row: Record<string, any>): SalonLoungeEntry {
  return {
    id: String(row.id || ""),
    churchId: String(row.church_id || ""),
    receptionDate: String(row.reception_date || "").slice(0, 10),
    arrivalPeriod: String(row.arrival_period || ""),
    leaderFirstName: String(row.leader_first_name || ""),
    partnerCounselorFirstName: String(row.partner_counselor_first_name || ""),
    memberFullName: String(row.member_full_name || ""),
    memberPhone: String(row.member_phone || ""),
    pcncStatus: String(row.pcnc_status || ""),
    impactGroupsInterest: String(row.impact_groups_interest || ""),
    pastoralAppointment: String(row.pastoral_appointment || ""),
    lifeGroupVisit: String(row.life_group_visit || ""),
    partnerAccompaniment: String(row.partner_accompaniment || ""),
    desireToServe: String(row.desire_to_serve || ""),
    serviceDepartment: String(row.service_department || ""),
    interests: String(row.interests || ""),
    exchangeComment: String(row.exchange_comment || ""),
    createdBy: row.created_by ?? null,
    createdAt: String(row.created_at || ""),
    updatedAt: row.updated_at ?? null,
  };
}

export function toSalonLoungeDbRecord(data: SalonLoungeFormData) {
  return {
    reception_date: data.receptionDate,
    arrival_period: data.arrivalPeriod,
    leader_first_name: data.leaderFirstName,
    partner_counselor_first_name: data.partnerCounselorFirstName,
    member_full_name: data.memberFullName,
    member_phone: data.memberPhone,
    pcnc_status: data.pcncStatus,
    impact_groups_interest: data.impactGroupsInterest,
    pastoral_appointment: data.pastoralAppointment,
    life_group_visit: data.lifeGroupVisit,
    partner_accompaniment: data.partnerAccompaniment,
    desire_to_serve: data.desireToServe,
    service_department: data.serviceDepartment,
    interests: data.interests,
    exchange_comment: data.exchangeComment,
  };
}

export function hasSalonLoungeActionNeeded(entry: SalonLoungeEntry): boolean {
  return (
    entry.pastoralAppointment === "Oui" ||
    entry.desireToServe === "Oui" ||
    entry.lifeGroupVisit === "Oui" ||
    entry.impactGroupsInterest === "Oui" ||
    entry.partnerAccompaniment === "Oui" ||
    entry.pcncStatus === "Souhaite s’inscrire"
  );
}

export function summarizeSalonLoungeEntries(entries: ReadonlyArray<SalonLoungeEntry>) {
  return {
    total: entries.length,
    actionable: entries.filter(hasSalonLoungeActionNeeded).length,
    rdvPastoral: entries.filter(e => e.pastoralAppointment === "Oui").length,
    serve: entries.filter(e => e.desireToServe === "Oui").length,
    vieVisit: entries.filter(e => e.lifeGroupVisit === "Oui").length,
    gi: entries.filter(e => e.impactGroupsInterest === "Oui").length,
    pcncToEnroll: entries.filter(e => e.pcncStatus === "Souhaite s’inscrire" || e.pcncStatus === "A été inscrit(e) lors de l’échange").length,
    binome: entries.filter(e => e.partnerAccompaniment === "Oui").length,
  };
}

export function filterSalonLoungeEntries(
  entries: ReadonlyArray<SalonLoungeEntry>,
  options: SalonLoungeFilterCriteria
): SalonLoungeEntry[] {
  const q = (options.query || "").trim().toLowerCase();
  const tag = options.tag || "all";
  const month = (options.month || "").trim();
  const receptionDate = (options.receptionDate || "").trim();
  const arrivalPeriod = (options.arrivalPeriod || "").trim();
  const leader = (options.leader || "").trim().toLowerCase();
  const partner = (options.partner || "").trim().toLowerCase();
  const pcncStatus = (options.pcncStatus || "").trim();
  const impactGroupsInterest = (options.impactGroupsInterest || "").trim();
  const pastoralAppointment = (options.pastoralAppointment || "").trim();
  const lifeGroupVisit = (options.lifeGroupVisit || "").trim();
  const partnerAccompaniment = (options.partnerAccompaniment || "").trim();
  const desireToServe = (options.desireToServe || "").trim();
  const sort = options.sort || "newest";

  const filtered = entries.filter(entry => {
    if (month && month !== "all" && !entry.receptionDate.startsWith(month)) return false;
    if (receptionDate && receptionDate !== "all" && entry.receptionDate !== receptionDate) return false;
    if (arrivalPeriod && arrivalPeriod !== "all" && entry.arrivalPeriod !== arrivalPeriod) return false;
    if (leader && leader !== "all" && entry.leaderFirstName.trim().toLowerCase() !== leader) return false;
    if (partner && partner !== "all" && entry.partnerCounselorFirstName.trim().toLowerCase() !== partner) return false;
    if (pcncStatus && pcncStatus !== "all" && entry.pcncStatus !== pcncStatus) return false;
    if (impactGroupsInterest && impactGroupsInterest !== "all" && entry.impactGroupsInterest !== impactGroupsInterest) return false;
    if (pastoralAppointment && pastoralAppointment !== "all" && entry.pastoralAppointment !== pastoralAppointment) return false;
    if (lifeGroupVisit && lifeGroupVisit !== "all" && entry.lifeGroupVisit !== lifeGroupVisit) return false;
    if (partnerAccompaniment && partnerAccompaniment !== "all" && entry.partnerAccompaniment !== partnerAccompaniment) return false;
    if (desireToServe && desireToServe !== "all" && entry.desireToServe !== desireToServe) return false;

    if (tag === "actionable" && !hasSalonLoungeActionNeeded(entry)) return false;
    if (tag === "rdv_pastoral" && entry.pastoralAppointment !== "Oui") return false;
    if (tag === "serve" && entry.desireToServe !== "Oui") return false;
    if (tag === "vie_visit" && entry.lifeGroupVisit !== "Oui") return false;
    if (tag === "gi" && entry.impactGroupsInterest !== "Oui") return false;
    if (tag === "pcnc" && entry.pcncStatus !== "Souhaite s’inscrire" && entry.pcncStatus !== "A été inscrit(e) lors de l’échange") return false;
    if (tag === "binome" && entry.partnerAccompaniment !== "Oui") return false;

    if (!q) return true;
    const haystack = [
      entry.memberFullName,
      entry.memberPhone,
      entry.leaderFirstName,
      entry.partnerCounselorFirstName,
      entry.arrivalPeriod,
      entry.pcncStatus,
      entry.serviceDepartment,
      entry.interests,
      entry.exchangeComment,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) => {
    if (sort === "name_asc") {
      return a.memberFullName.localeCompare(b.memberFullName, "fr");
    }
    const cmp = a.receptionDate.localeCompare(b.receptionDate) || a.createdAt.localeCompare(b.createdAt);
    return sort === "oldest" ? cmp : -cmp;
  });
}

export function countDistribution(
  entries: ReadonlyArray<SalonLoungeEntry>,
  pick: (entry: SalonLoungeEntry) => string,
  orderedKeys?: readonly string[]
): Array<{ label: string; count: number; pct: number }> {
  const total = entries.length;
  const counts = new Map<string, number>();
  if (orderedKeys) {
    for (const key of orderedKeys) counts.set(key, 0);
  }
  for (const entry of entries) {
    const val = (pick(entry) || "").trim();
    if (!val) continue;
    counts.set(val, (counts.get(val) || 0) + 1);
  }
  const list = Array.from(counts.entries()).map(([label, count]) => ({
    label,
    count,
    pct: total > 0 ? Math.round((count / total) * 100) : 0,
  }));
  return orderedKeys ? list : list.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}

export function formatSalonLoungeSummaryText(entry: SalonLoungeEntry, churchName?: string): string {
  const lines = [
    `☕ *FICHE SALON LOUNGE${churchName ? ` — ${churchName.toUpperCase()}` : ""}*`,
    "",
    `👤 *${entry.memberFullName}*`,
    `📞 ${entry.memberPhone}`,
    `📅 Reçu(e) le : ${entry.receptionDate} · Arrivée : ${entry.arrivalPeriod}`,
    `🤝 Leader : ${entry.leaderFirstName} · Binôme : ${entry.partnerCounselorFirstName}`,
    "",
    `• PCNC : *${entry.pcncStatus}*`,
    `• Groupes d’impact : *${entry.impactGroupsInterest}*`,
    `• RDV pastoral : *${entry.pastoralAppointment}*`,
    `• Visite groupes de VIE : *${entry.lifeGroupVisit}*`,
    `• Accompagnement binôme : *${entry.partnerAccompaniment}*`,
    `• Désire servir : *${entry.desireToServe}*`,
  ];
  if (entry.serviceDepartment) lines.push(`• Département souhaité : ${entry.serviceDepartment}`);
  if (entry.interests) lines.push(`• Centres d’intérêt : ${entry.interests}`);
  if (entry.exchangeComment) lines.push(`• Commentaire : ${entry.exchangeComment}`);
  return lines.join("\n");
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildSalonLoungeCsv(entries: ReadonlyArray<SalonLoungeEntry>): string {
  const headers = [
    "Date de réception",
    "Période d’arrivée",
    "Leader salon lounge",
    "Conseiller binôme",
    "Nouveau membre",
    "Téléphone",
    "PCNC",
    "Groupes d’impact",
    "RDV pastoral",
    "Visite groupes de VIE",
    "Accompagnement binôme",
    "Désire servir",
    "Département souhaité",
    "Centre d’intérêt",
    "Commentaire échange",
  ];
  const rows = entries.map(e => [
    e.receptionDate,
    e.arrivalPeriod,
    e.leaderFirstName,
    e.partnerCounselorFirstName,
    e.memberFullName,
    e.memberPhone,
    e.pcncStatus,
    e.impactGroupsInterest,
    e.pastoralAppointment,
    e.lifeGroupVisit,
    e.partnerAccompaniment,
    e.desireToServe,
    e.serviceDepartment,
    e.interests,
    e.exchangeComment,
  ]);
  return "\uFEFF" + [headers, ...rows].map(row => row.map(escapeCsvCell).join(";")).join("\r\n");
}
