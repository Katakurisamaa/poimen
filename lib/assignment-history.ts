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
