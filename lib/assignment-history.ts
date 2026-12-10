export const ASSIGNMENT_PERIODS = [
  { value: "today", label: "Aujourd’hui", days: 0 },
  { value: "yesterday", label: "Hier", days: 1 },
  { value: "fortnight", label: "14 derniers jours", days: 13 },
  { value: "month", label: "30 derniers jours", days: 29 },
] as const;

export type AssignmentPeriod = typeof ASSIGNMENT_PERIODS[number]["value"];
export type AssignmentHistoryScope = "mine" | "team";
export type AssignmentShareDateBasis = "arrival" | "assignment";

export interface AssignmentHistoryEntry {
  id: string;
  guest_id: string;
  first_name: string;
  last_name: string;
  counselor_id: string;
  counselor_name: string;
  assigned_at: string;
  has_author: boolean;
  is_current: boolean;
}

type HistoryRecord = Omit<AssignmentHistoryEntry, "is_current">;

export interface CurrentAssignment {
  id: string;
  assigned_to: string | null;
  assigned_at: string | null;
  archived: boolean | null;
}

const ISO_TIMESTAMP_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)$/i;

function normalizeTimestamp(value?: string | null) {
  if (!value) return null;
  const trimmed = value.trim();
  const match = ISO_TIMESTAMP_RE.exec(trimmed);
  if (!match) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? `${parsed}:000` : trimmed;
  }
  const [, datePart, timePart, fraction = "", offsetRaw] = match;
  const normalizedOffset = offsetRaw.toUpperCase() === "Z"
    ? "Z"
    : offsetRaw.length === 3
      ? `${offsetRaw}:00`
      : offsetRaw.includes(":")
        ? offsetRaw
        : `${offsetRaw.slice(0, 3)}:${offsetRaw.slice(3)}`;
  const epochSeconds = Date.parse(`${datePart}T${timePart}${normalizedOffset}`);
  if (!Number.isFinite(epochSeconds)) return trimmed;
  const micros = fraction.padEnd(6, "0").slice(0, 6);
  return `${epochSeconds}:${micros}`;
}

export function sameAssignmentTimestamp(a?: string | null, b?: string | null) {
  if (!a || !b) return false;
  if (a === b) return true;
  return normalizeTimestamp(a) === normalizeTimestamp(b);
}

export function markCurrentAssignments(history: readonly HistoryRecord[], guests: readonly CurrentAssignment[]) {
  const byGuest = new Map(guests.map(guest => [guest.id, guest]));
  return history.map(entry => {
    const guest = byGuest.get(entry.guest_id);
    const matchesCounselor = Boolean(guest && !guest.archived && guest.assigned_to === entry.counselor_id);
    const matchesTime = Boolean(guest && (!guest.assigned_at || sameAssignmentTimestamp(guest.assigned_at, entry.assigned_at)));
    const isCurrent = matchesCounselor && matchesTime;
    if (isCurrent) byGuest.delete(entry.guest_id);
    return { ...entry, is_current: isCurrent };
  });
}

const calendarDate = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit",
});

export function getAssignmentPeriod(period: AssignmentPeriod, now = new Date()) {
  const dateParts = calendarDate.formatToParts(now);
  const today = ["year", "month", "day"].map(part => dateParts.find(item => item.type === part)?.value).join("-");
  const date = new Date(`${today}T00:00:00Z`);
  const { days } = ASSIGNMENT_PERIODS.find(option => option.value === period)!;
  date.setUTCDate(date.getUTCDate() - days);
  const fromDate = date.toISOString().slice(0, 10);
  return { fromDate, throughDate: period === "yesterday" ? fromDate : today };
}

export function isAssignmentDate(value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
