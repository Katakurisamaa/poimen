export type CellRow = Record<string, any>;

export const DEFAULT_CELL_CAPACITY = 12;
export const OVERDUE_REQUEST_HOURS = 72;
export const STALE_MEETING_DAYS = 14;

export const CELL_STATUS_LABELS: Record<string, string> = {
  pending: "À traiter",
  contacting: "Contact en cours",
  active: "Intégrée",
  not_joined: "Pas encore intégrée",
  declined: "Refusée",
  transferred: "Orientée",
  inactive: "Inactive",
};

export const CELL_ATTENDANCE_LABELS: Record<string, string> = {
  present: "Présent",
  absent: "Absent",
  excused: "Excusé",
  not_reported: "Non renseigné",
};

export const CELL_SOURCE_LABELS: Record<string, string> = {
  cell_qr: "QR cellule",
  general_qr: "QR général",
  integration: "Orientée par Intégration",
  added_by_pilot: "Ajoutée par l’équipe",
  added_by_manager: "Ajoutée par le responsable",
};

export function localDateString(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function nextThursdayDateString(date = new Date()): string {
  const daysUntilThursday = (4 - date.getDay() + 7) % 7;
  return localDateString(new Date(date.getFullYear(), date.getMonth(), date.getDate() + daysUntilThursday));
}

const cellDateFormatter = new Intl.DateTimeFormat("fr-BE", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" });
const cellDayPattern = /^\d{4}-\d{2}-\d{2}$/;

export function cellCalendarDate(value: string | Date = new Date()): string {
  if (typeof value === "string" && cellDayPattern.test(value)) return value;
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "";
  const parts = cellDateFormatter.formatToParts(date);
  return ["year", "month", "day"].map(part => parts.find(item => item.type === part)?.value ?? "").join("-");
}

export function shiftCellDate(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function currentCellThursday(now = new Date()) {
  const today = cellCalendarDate(now);
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return shiftCellDate(today, 3 - ((day + 6) % 7));
}

export function isMemberOnCellSheet(member: CellRow, date: string, row?: CellRow) {
  if (row && ((row.status && row.status !== "not_reported") || row.comment)) return true;
  const joined = member.joined_at ? cellCalendarDate(member.joined_at) : "";
  if (joined && joined > date) return false;
  if (member.status === "active") return !member.created_at || joined !== "" || cellCalendarDate(member.created_at) <= date || Boolean(row);
  const ended = member.reviewed_at ? cellCalendarDate(member.reviewed_at) : "";
  if (joined && ended && ended <= date) return false;
  return Boolean(row || (joined && ended && ended > date));
}

export function dateLabel(value?: string): string {
  if (!value) return "";
  const iso = value.slice(0, 10);
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium" }).format(parsed);
}

export function monthLabel(yearMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return yearMonth;
  const parsed = new Date(`${yearMonth}-01T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return yearMonth;
  return new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric" }).format(parsed);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return localDateString().slice(0, 7);
  const next = new Date(y, m - 1 + deltaMonths, 1, 12);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

export function hoursSince(isoDate?: string | null, now = new Date()): number | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return Math.max(0, (now.getTime() - parsed.getTime()) / 3_600_000);
}

export function daysSince(isoDate?: string | null, now = new Date()): number | null {
  const hours = hoursSince(isoDate, now);
  return hours === null ? null : Math.floor(hours / 24);
}

export function initials(first = "", last = ""): string {
  return `${first.trim()[0] || ""}${last.trim()[0] || ""}`.toUpperCase() || "?";
}

export function attendanceKey(meetingId: string, memberId: string): string {
  return `${meetingId}:${memberId}`;
}

/** Normalize a phone number to international digits (supports BE 04xx, FR 06/07, +/00 prefixes). */
export function normalizeCellPhone(raw?: string | null, defaultCountryCode = "32"): string {
  if (!raw) return "";
  let digits = String(raw).replace(/[^\d+]/g, "").trim();
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("+")) digits = digits.slice(1);
  else if (/^04\d{8}$/.test(digits)) digits = `32${digits.slice(1)}`; // Belgian mobile 04xx xx xx xx
  else if (/^0[1-9]\d{7}$/.test(digits)) digits = `${defaultCountryCode}${digits.slice(1)}`; // Belgian landline 9 digits
  else if (/^0[1-9]\d{8}$/.test(digits)) digits = `33${digits.slice(1)}`; // French 10 digits
  if (/^320[1-9]\d{7,8}$/.test(digits)) digits = `32${digits.slice(3)}`;
  if (/^330[1-9]\d{8}$/.test(digits)) digits = `33${digits.slice(3)}`;
  return digits.replace(/\D/g, "");
}

export function isValidWhatsAppPhone(raw?: string | null): boolean {
  const digits = normalizeCellPhone(raw);
  return /^\d{8,15}$/.test(digits) && !digits.startsWith("0");
}

export function buildCellWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const clean = isValidWhatsAppPhone(phone) ? normalizeCellPhone(phone) : "";
  return clean
    ? `https://wa.me/${clean}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildWelcomeRequestWhatsAppMessage(opts: {
  firstName: string;
  cellName: string;
  nextThursday?: string;
  pilotFirstName?: string;
}): string {
  const greeting = opts.firstName ? `Bonjour ${opts.firstName},` : "Bonjour,";
  const intro = opts.pilotFirstName
    ? `C’est ${opts.pilotFirstName}, pilote de la cellule de maison « ${opts.cellName} ».`
    : `Je vous contacte au nom de la cellule de maison « ${opts.cellName} ».`;
  const thursday = opts.nextThursday ? ` Notre prochaine rencontre a lieu jeudi ${dateLabel(opts.nextThursday)} à partir de 19 h 00.` : " Nos rencontres ont lieu chaque jeudi à partir de 19 h 00.";
  return `${greeting}\n\n${intro} Merci beaucoup pour votre demande !${thursday}\n\nQuand seriez-vous disponible pour un bref échange afin de faire connaissance ?`;
}

export function buildAddressShareWhatsAppMessage(opts: {
  firstName: string;
  cellName: string;
  address?: string | null;
  meetingArea?: string | null;
  city?: string | null;
  nextThursday?: string;
}): string {
  const greeting = opts.firstName ? `Bonjour ${opts.firstName},` : "Bonjour,";
  const place = opts.address?.trim() || [opts.meetingArea, opts.city].filter(Boolean).join(", ") || "Lieu à confirmer";
  const thursday = opts.nextThursday ? `jeudi ${dateLabel(opts.nextThursday)} à 19 h 00` : "jeudi à 19 h 00";
  const mapsUrl = buildGoogleMapsUrl(opts.address, opts.meetingArea, opts.city);
  return `${greeting}\n\nBienvenue dans la cellule « ${opts.cellName} » ! Voici l’adresse de notre rencontre (${thursday}) :\n📍 ${place}${mapsUrl ? `\n🗺️ Itinéraire : ${mapsUrl}` : ""}\n\nÀ très vite !`;
}

export function buildAbsenceCheckInWhatsAppMessage(opts: {
  firstName: string;
  cellName: string;
}): string {
  const greeting = opts.firstName ? `Bonjour ${opts.firstName},` : "Bonjour,";
  return `${greeting}\n\nOn pense bien à toi dans la cellule « ${opts.cellName} » ! Tout va bien de ton côté ? N’hésite pas à nous donner de tes nouvelles ou à nous partager un sujet de prière. On serait vraiment heureux de te revoir jeudi à 19 h.`;
}

export function buildQrShareWhatsAppMessage(opts: {
  title: string;
  url: string;
  city?: string;
  meetingArea?: string;
}): string {
  const area = [opts.meetingArea, opts.city].filter(Boolean).join(", ");
  return `${opts.title}${area ? ` (${area})` : ""}\nChaque jeudi à partir de 19 h 00.\n\nRejoignez-nous ou envoyez votre demande ici :\n${opts.url}`;
}

export function buildGoogleMapsUrl(
  address?: string | null,
  meetingArea?: string | null,
  city?: string | null,
  latitude?: number | null,
  longitude?: number | null,
): string {
  const query = [address, meetingArea, city].map(s => String(s || "").trim()).filter(Boolean).join(", ");
  if (query) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  if (typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
  }
  return "";
}

/** Generate a strong Cellules password (14 chars, guaranteed upper/lower/digit/symbol). */
export function generateSecureCellPassword(length = 14): string {
  const targetLength = Math.max(12, Math.min(32, length));
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*-_+?";
  const all = upper + lower + digits + symbols;

  const randomIndex = (max: number): number => {
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
  };

  const chars = [
    upper[randomIndex(upper.length)],
    upper[randomIndex(upper.length)],
    lower[randomIndex(lower.length)],
    lower[randomIndex(lower.length)],
    digits[randomIndex(digits.length)],
    digits[randomIndex(digits.length)],
    symbols[randomIndex(symbols.length)],
  ];
  while (chars.length < targetLength) {
    chars.push(all[randomIndex(all.length)]);
  }
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function buildStaffCredentialsMessage(opts: {
  firstName: string;
  role: "pilote" | "copilote" | "responsable";
  cellName?: string;
  email: string;
  password: string;
  loginUrl: string;
  isReset?: boolean;
}): string {
  const roleText = opts.role === "responsable" ? "responsable des Cellules de maison" : opts.role === "pilote" ? `pilote de la cellule « ${opts.cellName || ""} »` : `copilote de la cellule « ${opts.cellName || ""} »`;
  const intro = opts.isReset
    ? `Bonjour ${opts.firstName},\n\nVotre mot de passe d’accès Cellules de maison a été réinitialisé.`
    : `Bonjour ${opts.firstName},\n\nVotre espace Poimén (${roleText}) est prêt.`;
  return `${intro}\n\n🔗 Connexion : ${opts.loginUrl}\n📧 Email : ${opts.email}\n🔑 Mot de passe Cellules : ${opts.password}\n\n(Ce mot de passe est propre à l’espace Cellules et vous pourrez le modifier depuis « Mon profil ».)`;
}

/** Rolling attendance rate across held meetings (optionally filtered by cellId, month, or lastNHeld per cell). */
export function computeRollingAttendanceRate(
  meetings: CellRow[],
  attendance: CellRow[],
  options: { cellId?: string; month?: string; lastNHeld?: number } = {},
): { rate: number; presentCount: number; reportedCount: number; meetingCount: number } {
  let filtered = meetings.filter(m => m.held !== false && (!options.cellId || m.cell_id === options.cellId));
  if (options.month) {
    filtered = filtered.filter(m => String(m.meeting_date || "").startsWith(options.month!));
  } else if (options.lastNHeld && options.lastNHeld > 0) {
    // Keep up to lastNHeld meetings per cell so one active cell doesn't drown out others
    const byCell = new Map<string, CellRow[]>();
    for (const meeting of filtered) {
      const list = byCell.get(meeting.cell_id) || [];
      list.push(meeting);
      byCell.set(meeting.cell_id, list);
    }
    const picked: CellRow[] = [];
    for (const list of byCell.values()) {
      list.sort((a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date)));
      picked.push(...list.slice(0, options.lastNHeld));
    }
    filtered = picked;
  }

  const meetingIds = new Set(filtered.map(m => m.id));
  const reported = attendance.filter(
    row => meetingIds.has(row.meeting_id) && (row.status === "present" || row.status === "absent"),
  );
  const presentCount = reported.filter(row => row.status === "present").length;
  const rate = reported.length ? Math.round((presentCount / reported.length) * 100) : 0;
  return { rate, presentCount, reportedCount: reported.length, meetingCount: filtered.length };
}

export interface MemberAttendanceDot {
  meetingId: string;
  meetingDate: string;
  status: "present" | "absent" | "excused" | "not_reported";
}

export function computeMemberRecentAttendance(
  memberId: string,
  cellMeetings: CellRow[],
  attendanceMap: Map<string, CellRow>,
  limit = 5,
): { dots: MemberAttendanceDot[]; rate: number | null; presentCount: number; reportedCount: number } {
  const held = cellMeetings
    .filter(m => m.held !== false)
    .slice()
    .sort((a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date)))
    .slice(0, limit);

  const dots: MemberAttendanceDot[] = held.map(m => {
    const row = attendanceMap.get(attendanceKey(m.id, memberId));
    const status = (row?.status || "not_reported") as MemberAttendanceDot["status"];
    return { meetingId: m.id, meetingDate: m.meeting_date, status };
  });

  const reported = dots.filter(d => d.status === "present" || d.status === "absent");
  const presentCount = reported.filter(d => d.status === "present").length;
  const rate = reported.length ? Math.round((presentCount / reported.length) * 100) : null;
  return { dots: dots.reverse(), rate, presentCount, reportedCount: reported.length };
}

export interface MemberToContactItem {
  member: CellRow;
  absencesCount: number;
  recentMeetingsCount: number;
  lastAbsenceDate: string;
  followedUpRecently: boolean;
  lastFollowupAt: string | null;
  lastFollowupNote: string | null;
}

export function computeMembersToContact(
  activeMembers: CellRow[],
  meetings: CellRow[],
  attendance: CellRow[],
): MemberToContactItem[] {
  const heldByCell = new Map<string, CellRow[]>();
  for (const m of meetings) {
    if (m.held === false) continue;
    const list = heldByCell.get(m.cell_id) || [];
    list.push(m);
    heldByCell.set(m.cell_id, list);
  }
  for (const list of heldByCell.values()) {
    list.sort((a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date)));
  }

  const attendanceMap = new Map<string, CellRow>();
  for (const row of attendance) {
    attendanceMap.set(attendanceKey(row.meeting_id, row.member_id), row);
  }

  const results: MemberToContactItem[] = [];
  for (const member of activeMembers) {
    const recent = (heldByCell.get(member.cell_id) || []).slice(0, 3);
    if (recent.length < 2) continue;
    const absentMeetings = recent.filter(m => attendanceMap.get(attendanceKey(m.id, member.id))?.status === "absent");
    if (absentMeetings.length < 2) continue;

    const lastAbsenceDate = String(absentMeetings[0].meeting_date || "");
    const lastFollowupAt = member.last_followup_at || extractFallbackFollowupDate(member.comments) || null;
    const lastFollowupNote = member.last_followup_note || extractFallbackFollowupNote(member.comments) || null;
    const followedUpRecently = Boolean(
      lastFollowupAt && lastAbsenceDate && String(lastFollowupAt).slice(0, 10) >= lastAbsenceDate.slice(0, 10),
    );
    results.push({
      member,
      absencesCount: absentMeetings.length,
      recentMeetingsCount: recent.length,
      lastAbsenceDate,
      followedUpRecently,
      lastFollowupAt,
      lastFollowupNote,
    });
  }
  // Uncontacted first, then most absences
  return results.sort((a, b) => Number(a.followedUpRecently) - Number(b.followedUpRecently) || b.absencesCount - a.absencesCount);
}

function extractFallbackFollowupDate(comments?: string | null): string | null {
  if (!comments) return null;
  const matches = [...comments.matchAll(/\[RELANCE:(\d{4}-\d{2}-\d{2})\]/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

function extractFallbackFollowupNote(comments?: string | null): string | null {
  if (!comments) return null;
  const matches = [...comments.matchAll(/\[RELANCE:\d{4}-\d{2}-\d{2}\]\s*([^\n]+)/g)];
  return matches.length ? matches[matches.length - 1][1].trim() : null;
}

export interface CellHealthSummary {
  cellId: string;
  activeCount: number;
  pendingCount: number;
  overduePendingCount: number;
  hasPilot: boolean;
  hasTeam: boolean;
  hasCoordinates: boolean;
  lastHeldMeetingDate: string | null;
  daysSinceLastMeeting: number | null;
  staleAttendance: boolean;
  rollingRate: number;
  rollingMeetingCount: number;
  capacity: number;
  capacityRatio: number;
  readyToMultiply: boolean;
  nearMultiplication: boolean;
  alerts: { key: string; label: string; severity: "warn" | "info" | "success" }[];
}

export function computeCellHealth(
  cell: CellRow,
  cellMembers: CellRow[],
  cellMeetings: CellRow[],
  attendance: CellRow[],
  cellStaff: CellRow[],
  now = new Date(),
): CellHealthSummary {
  const activeCount = cellMembers.filter(m => m.status === "active").length;
  const pending = cellMembers.filter(m => m.status === "pending" || m.status === "contacting");
  const pendingCount = pending.length;
  const overduePendingCount = pending.filter(m => {
    const h = hoursSince(m.requested_at || m.created_at, now);
    return h !== null && h >= OVERDUE_REQUEST_HOURS;
  }).length;

  const hasPilot = cellStaff.some(s => s.role === "pilote");
  const hasTeam = cellStaff.some(s => s.role === "pilote" || s.role === "copilote");
  const hasCoordinates = typeof cell.latitude === "number" && Number.isFinite(cell.latitude) && typeof cell.longitude === "number" && Number.isFinite(cell.longitude);

  const heldMeetings = cellMeetings
    .filter(m => m.held !== false)
    .slice()
    .sort((a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date)));
  const lastHeldMeetingDate = heldMeetings[0]?.meeting_date || null;
  const daysSinceLastMeeting = lastHeldMeetingDate ? daysSince(`${lastHeldMeetingDate}T19:00:00`, now) : null;
  const staleAttendance = hasTeam && activeCount > 0 && (daysSinceLastMeeting === null || daysSinceLastMeeting >= STALE_MEETING_DAYS);

  const rolling = computeRollingAttendanceRate(cellMeetings, attendance, { cellId: cell.id, lastNHeld: 4 });
  const capacity = typeof cell.target_capacity === "number" && cell.target_capacity >= 2 ? cell.target_capacity : DEFAULT_CELL_CAPACITY;
  const capacityRatio = capacity > 0 ? Math.min(1.5, activeCount / capacity) : 0;
  const readyToMultiply = activeCount >= capacity;
  const nearMultiplication = !readyToMultiply && activeCount >= Math.max(2, Math.ceil(capacity * 0.8));

  const alerts: CellHealthSummary["alerts"] = [];
  if (!hasPilot) alerts.push({ key: "no_pilot", label: "Sans pilote", severity: "warn" });
  if (overduePendingCount > 0) alerts.push({ key: "overdue", label: `${overduePendingCount} demande${overduePendingCount > 1 ? "s" : ""} > 72 h`, severity: "warn" });
  if (staleAttendance) alerts.push({ key: "stale", label: lastHeldMeetingDate ? "Aucun pointage récent" : "Jamais pointée", severity: "warn" });
  if (!hasCoordinates) alerts.push({ key: "no_gps", label: "Sans GPS", severity: "info" });
  if (readyToMultiply) alerts.push({ key: "multiply", label: "Prête à multiplier", severity: "success" });

  return {
    cellId: cell.id,
    activeCount,
    pendingCount,
    overduePendingCount,
    hasPilot,
    hasTeam,
    hasCoordinates,
    lastHeldMeetingDate,
    daysSinceLastMeeting,
    staleAttendance,
    rollingRate: rolling.rate,
    rollingMeetingCount: rolling.meetingCount,
    capacity,
    capacityRatio,
    readyToMultiply,
    nearMultiplication,
    alerts,
  };
}

export interface MonthlyThursdayPoint {
  date: string;
  heldCells: number;
  cancelledCells: number;
  present: number;
  absent: number;
  excused: number;
  visitors: number;
  rate: number;
}

export interface MonthlyCellRow {
  cellId: string;
  cellName: string;
  city: string;
  activeMembers: number;
  capacity: number;
  heldMeetings: number;
  cancelledMeetings: number;
  avgPresent: number;
  totalVisitors: number;
  rate: number;
  newRequests: number;
  integrated: number;
}

export interface MonthlyReportData {
  month: string;
  thursdays: MonthlyThursdayPoint[];
  cellRows: MonthlyCellRow[];
  totals: {
    heldMeetings: number;
    cancelledMeetings: number;
    totalPresent: number;
    totalVisitors: number;
    avgRate: number;
    newRequests: number;
    integratedRequests: number;
    conversionRate: number;
    avgResponseHours: number | null;
    readyToMultiplyCount: number;
  };
}

export function computeMonthlyReport(
  cells: CellRow[],
  members: CellRow[],
  meetings: CellRow[],
  attendance: CellRow[],
  month: string,
): MonthlyReportData {
  const monthMeetings = meetings.filter(m => String(m.meeting_date || "").startsWith(month));
  const attendanceByMeeting = new Map<string, CellRow[]>();
  for (const row of attendance) {
    const list = attendanceByMeeting.get(row.meeting_id) || [];
    list.push(row);
    attendanceByMeeting.set(row.meeting_id, list);
  }

  // Group by Thursday date
  const byDate = new Map<string, CellRow[]>();
  for (const m of monthMeetings) {
    const d = String(m.meeting_date).slice(0, 10);
    const list = byDate.get(d) || [];
    list.push(m);
    byDate.set(d, list);
  }
  const thursdays: MonthlyThursdayPoint[] = [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, list]) => {
      const held = list.filter(m => m.held !== false);
      const cancelled = list.filter(m => m.held === false);
      let present = 0;
      let absent = 0;
      let excused = 0;
      let visitors = 0;
      for (const m of held) {
        visitors += Number(m.visitor_count) || 0;
        for (const r of attendanceByMeeting.get(m.id) || []) {
          if (r.status === "present") present++;
          else if (r.status === "absent") absent++;
          else if (r.status === "excused") excused++;
        }
      }
      const denom = present + absent;
      return {
        date,
        heldCells: held.length,
        cancelledCells: cancelled.length,
        present,
        absent,
        excused,
        visitors,
        rate: denom ? Math.round((present / denom) * 100) : 0,
      };
    });

  // Requests created in that month
  const monthRequests = members.filter(m => String(m.requested_at || m.created_at || "").startsWith(month));
  const integratedInMonth = members.filter(m => m.status === "active" && String(m.joined_at || m.reviewed_at || "").startsWith(month));
  const reviewedWithDelay = monthRequests
    .filter(m => m.reviewed_at && (m.requested_at || m.created_at))
    .map(m => {
      const start = new Date(m.requested_at || m.created_at).getTime();
      const end = new Date(m.reviewed_at).getTime();
      return end >= start ? (end - start) / 3_600_000 : null;
    })
    .filter((v): v is number => v !== null);
  const avgResponseHours = reviewedWithDelay.length
    ? Math.round(reviewedWithDelay.reduce((acc, v) => acc + v, 0) / reviewedWithDelay.length)
    : null;

  const cellRows: MonthlyCellRow[] = cells.map(cell => {
    const cMeetings = monthMeetings.filter(m => m.cell_id === cell.id);
    const held = cMeetings.filter(m => m.held !== false);
    const cancelled = cMeetings.filter(m => m.held === false);
    let present = 0;
    let absent = 0;
    let visitors = 0;
    for (const m of held) {
      visitors += Number(m.visitor_count) || 0;
      for (const r of attendanceByMeeting.get(m.id) || []) {
        if (r.status === "present") present++;
        else if (r.status === "absent") absent++;
      }
    }
    const denom = present + absent;
    const activeMembers = members.filter(m => m.cell_id === cell.id && m.status === "active").length;
    const capacity = typeof cell.target_capacity === "number" && cell.target_capacity >= 2 ? cell.target_capacity : DEFAULT_CELL_CAPACITY;
    return {
      cellId: cell.id,
      cellName: cell.name || "Cellule",
      city: cell.city || "",
      activeMembers,
      capacity,
      heldMeetings: held.length,
      cancelledMeetings: cancelled.length,
      avgPresent: held.length ? Math.round((present / held.length) * 10) / 10 : 0,
      totalVisitors: visitors,
      rate: denom ? Math.round((present / denom) * 100) : 0,
      newRequests: monthRequests.filter(m => m.cell_id === cell.id).length,
      integrated: integratedInMonth.filter(m => m.cell_id === cell.id).length,
    };
  });

  const totalPresent = thursdays.reduce((sum, t) => sum + t.present, 0);
  const totalAbsent = thursdays.reduce((sum, t) => sum + t.absent, 0);
  const totalVisitors = thursdays.reduce((sum, t) => sum + t.visitors, 0);
  const heldMeetings = thursdays.reduce((sum, t) => sum + t.heldCells, 0);
  const cancelledMeetings = thursdays.reduce((sum, t) => sum + t.cancelledCells, 0);
  const avgRate = totalPresent + totalAbsent ? Math.round((totalPresent / (totalPresent + totalAbsent)) * 100) : 0;
  const convertedFromMonth = monthRequests.filter(m => m.status === "active").length;
  const conversionRate = monthRequests.length ? Math.round((convertedFromMonth / monthRequests.length) * 100) : 0;
  const readyToMultiplyCount = cellRows.filter(row => row.activeMembers >= row.capacity).length;

  return {
    month,
    thursdays,
    cellRows,
    totals: {
      heldMeetings,
      cancelledMeetings,
      totalPresent,
      totalVisitors,
      avgRate,
      newRequests: monthRequests.length,
      integratedRequests: integratedInMonth.length,
      conversionRate,
      avgResponseHours,
      readyToMultiplyCount,
    },
  };
}

export function buildMonthlySummaryWhatsAppMessage(churchName: string, report: MonthlyReportData): string {
  const titleMonth = monthLabel(report.month);
  const lines = [
    `📊 *Bilan Cellules de maison — ${churchName}*`,
    `📅 ${titleMonth.charAt(0).toUpperCase() + titleMonth.slice(1)}`,
    "",
    `• Rencontres tenues : *${report.totals.heldMeetings}*${report.totals.cancelledMeetings ? ` (${report.totals.cancelledMeetings} annulée${report.totals.cancelledMeetings > 1 ? "s" : ""})` : ""}`,
    `• Taux de présence moyen : *${report.totals.avgRate}%*`,
    `• Cumul présences membres : *${report.totals.totalPresent}*${report.totals.totalVisitors ? ` (+${report.totals.totalVisitors} visiteur${report.totals.totalVisitors > 1 ? "s" : ""})` : ""}`,
    `• Nouvelles demandes : *${report.totals.newRequests}* · Intégrations : *${report.totals.integratedRequests}*`,
  ];
  if (report.totals.readyToMultiplyCount > 0) {
    lines.push(`• Cellules au seuil de multiplication : *${report.totals.readyToMultiplyCount}*`);
  }
  if (report.cellRows.length > 0) {
    lines.push("", "*Détail par cellule :*");
    for (const row of report.cellRows) {
      lines.push(`- ${row.cellName} (${row.city || "—"}) : ${row.activeMembers}/${row.capacity} membres · ${row.rate}% prés. (${row.heldMeetings} j.)${row.totalVisitors ? ` · +${row.totalVisitors} vis.` : ""}`);
    }
  }
  return lines.join("\n");
}

/** Escape CSV cells safely against formula injection (=, +, -, @, tab, CR) and quoting. */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCsvReport(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const sep = ";";
  const lines = [
    headers.map(escapeCsvCell).join(sep),
    ...rows.map(row => row.map(escapeCsvCell).join(sep)),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export type CellReportMode = "week" | "month" | "year";

export function cellReportPeriod(mode: CellReportMode, anchor: string) {
  const year = anchor.slice(0, 4);
  const month = anchor.slice(0, 7);
  if (mode === "year") return { start: `${year}-01-01`, end: `${year}-12-31`, label: year };
  if (mode === "month") return { start: `${month}-01`, end: shiftCellDate(`${shiftYearMonth(month, 1)}-01`, -1), label: monthLabel(month) };
  const day = new Date(`${anchor}T12:00:00Z`).getUTCDay();
  const start = shiftCellDate(anchor, -((day + 6) % 7));
  const end = shiftCellDate(start, 6);
  return { start, end, label: `${dateLabel(start)} – ${dateLabel(end)}` };
}

export function shiftCellReportAnchor(mode: CellReportMode, anchor: string, direction: -1 | 1) {
  if (mode === "week") return shiftCellDate(anchor, 7 * direction);
  return `${shiftYearMonth(anchor.slice(0, 7), (mode === "year" ? 12 : 1) * direction)}-01`;
}

type CellReportCounts = { present: number; absent: number; excused: number; pending: number; held: number; cancelled: number; visitors: number };
const blankCellCounts = (): CellReportCounts => ({ present: 0, absent: 0, excused: 0, pending: 0, held: 0, cancelled: 0, visitors: 0 });

function addCellCounts(total: CellReportCounts, counts: CellReportCounts) {
  total.present += counts.present;
  total.absent += counts.absent;
  total.excused += counts.excused;
  total.pending += counts.pending;
  total.held += counts.held;
  total.cancelled += counts.cancelled;
  total.visitors += counts.visitors;
}

export function cellPresenceRate(counts: Pick<CellReportCounts, "present" | "absent" | "excused">) {
  const reported = counts.present + counts.absent;
  return reported ? Math.round(counts.present / reported * 100) : null;
}

export function computeCellAttendanceReport(
  cells: CellRow[], members: CellRow[], meetings: CellRow[], attendance: CellRow[],
  mode: CellReportMode, anchor: string,
) {
  const period = cellReportPeriod(mode, anchor);
  const inPeriod = (day: string) => day >= period.start && day <= period.end;
  const cellIds = new Set(cells.map(cell => cell.id));
  const rosterByCell = new Map<string, CellRow[]>();
  const attendanceByMeeting = new Map<string, Map<string, CellRow>>();
  for (const member of members) {
    if (!cellIds.has(member.cell_id)) continue;
    const roster = rosterByCell.get(member.cell_id) ?? [];
    roster.push(member);
    rosterByCell.set(member.cell_id, roster);
  }
  for (const row of attendance) {
    const sheet = attendanceByMeeting.get(row.meeting_id) ?? new Map<string, CellRow>();
    sheet.set(row.member_id, row);
    attendanceByMeeting.set(row.meeting_id, sheet);
  }
  const totals = { ...blankCellCounts(), members: 0 };
  const byCell = new Map(cells.map(cell => [cell.id, { id: String(cell.id), name: String(cell.name || "Cellule"), city: String(cell.city || ""), members: 0, arrivals: 0, ...blankCellCounts() }]));
  const trend = new Map<string, CellReportCounts>();
  const arrivals: { id: string; name: string; cell: string; date: string }[] = [];
  for (const [cellId, cell] of byCell) {
    for (const member of rosterByCell.get(cellId) ?? []) {
      if (member.status === "active") cell.members += 1;
      if (!member.joined_at) continue;
      const date = cellCalendarDate(member.joined_at);
      if (!inPeriod(date)) continue;
      arrivals.push({ id: String(member.id), name: [member.first_name, member.last_name].filter(Boolean).join(" "), cell: cell.name, date });
      cell.arrivals += 1;
    }
    totals.members += cell.members;
  }

  for (const meeting of meetings) {
    const cell = byCell.get(meeting.cell_id);
    const date = String(meeting.meeting_date ?? "").slice(0, 10);
    if (!cell || !inPeriod(date)) continue;
    const counts = blankCellCounts();
    if (meeting.held === false) counts.cancelled = 1;
    else {
      counts.held = 1;
      counts.visitors = Number(meeting.visitor_count) || 0;
      const sheet = attendanceByMeeting.get(meeting.id);
      for (const member of rosterByCell.get(meeting.cell_id) ?? []) {
        const row = sheet?.get(member.id);
        if (!isMemberOnCellSheet(member, date, row)) continue;
        if (row?.status === "present") counts.present += 1;
        else if (row?.status === "absent") counts.absent += 1;
        else if (row?.status === "excused") counts.excused += 1;
        else counts.pending += 1;
      }
    }
    addCellCounts(cell, counts);
    addCellCounts(totals, counts);
    const bucket = mode === "year" ? date.slice(0, 7) : date;
    const point = trend.get(bucket) ?? blankCellCounts();
    addCellCounts(point, counts);
    trend.set(bucket, point);
  }
  return {
    period, totals, cells: [...byCell.values()],
    arrivals: arrivals.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "fr")),
    trend: [...trend].sort(([a], [b]) => a.localeCompare(b)).map(([date, counts]) => ({ date, ...counts })),
  };
}
