export interface MemberExportSource {
  firstName: string;
  lastName: string;
  phone: string;
  date_entree?: string;
  est_baptise?: boolean;
  commentaire_baptise?: string;
  est_cdm?: boolean;
  pilote_cdm?: string;
  commentaire_cdm?: string;
  formations?: string[];
  commentaire_pcnc?: string;
  est_star?: boolean;
  departement_star?: string;
  commentaire_star?: string;
}

export const PCNC_CODES = ["001", "101", "201", "301"] as const;

export type ExportValue = string | Date | boolean | null;
export const MEMBER_STATUS_MARKS = { yes: "✓", no: "✗" } as const;
export const MEMBER_STATUS_FIELDS = { baptism: "est_baptise", cdm: "est_cdm", star: "est_star" } as const;
export type MemberStatusColumn = keyof typeof MEMBER_STATUS_FIELDS;

const memberNameOrder = new Intl.Collator("fr-BE", { sensitivity: "base" });

export function memberLeadershipRank(status: string) {
  return status === "Berger" ? 0 : status === "Second" ? 1 : 2;
}

type MemberTableRow = MemberExportSource & { status: string };

export function compareTableMembers(a: MemberTableRow, b: MemberTableRow, column: MemberStatusColumn) {
  const field = MEMBER_STATUS_FIELDS[column];
  return memberLeadershipRank(a.status) - memberLeadershipRank(b.status)
    || Number(Boolean(b[field])) - Number(Boolean(a[field]))
    || memberNameOrder.compare(a.firstName, b.firstName)
    || memberNameOrder.compare(a.lastName, b.lastName);
}

const hasPcncTraining = (member: MemberExportSource) => PCNC_CODES.some(code => member.formations?.includes(code));

const baptizedLabel = (count: number) => `baptisé${count === 1 ? "" : "s"}`;
const MEMBER_EXPORT_INDICATORS = [
  { id: "baptism", label: "Baptême", yes: baptizedLabel, no: (count: number) => `non ${baptizedLabel(count)}`, matches: (m: MemberExportSource) => Boolean(m.est_baptise) },
  { id: "cdm", label: "CDM", yes: "en CDM", no: "hors CDM", matches: (m: MemberExportSource) => Boolean(m.est_cdm) },
  { id: "pcnc", label: "PCNC", yes: "avec formation", no: "sans formation", matches: hasPcncTraining },
  { id: "star", label: "S.T.A.R.", yes: "au service STAR", no: "hors STAR", matches: (m: MemberExportSource) => Boolean(m.est_star) },
] as const;

export type MemberExportIndicatorId = (typeof MEMBER_EXPORT_INDICATORS)[number]["id"];

interface ExportColumn {
  id: string;
  label: string;
  pdfWidth: number;
  excelWidth: number;
  align?: "center";
  indicator?: MemberExportIndicatorId;
  value: (member: MemberExportSource) => ExportValue;
}

function entryDate(value?: string) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date;
}

export const MEMBER_EXPORT_COLUMNS = [
  { id: "name", label: "Nom et prénom", pdfWidth: 150, excelWidth: 34, value: m => `${m.firstName} ${m.lastName}`.trim() },
  { id: "phone", label: "Téléphone", pdfWidth: 125, excelWidth: 24, value: m => m.phone || null },
  { id: "entryDate", label: "Date d’entrée", pdfWidth: 92, excelWidth: 21, align: "center", value: m => entryDate(m.date_entree) },
  { id: "baptism", label: "Baptême", pdfWidth: 70, excelWidth: 16, align: "center", indicator: "baptism", value: m => Boolean(m.est_baptise) },
  { id: "baptismComment", label: "Commentaire baptême", pdfWidth: 159, excelWidth: 42, indicator: "baptism", value: m => !m.est_baptise && m.commentaire_baptise || null },
  { id: "cdm", label: "C.D.M.", pdfWidth: 62, excelWidth: 15, align: "center", indicator: "cdm", value: m => Boolean(m.est_cdm) },
  { id: "cdmLead", label: "Pilote CDM", pdfWidth: 115, excelWidth: 28, indicator: "cdm", value: m => m.est_cdm && m.pilote_cdm || "Aucun" },
  { id: "cdmComment", label: "Commentaire CDM", pdfWidth: 159, excelWidth: 42, indicator: "cdm", value: m => !m.est_cdm && m.commentaire_cdm || null },
  { id: "pcnc", label: "P.C.N.C.", pdfWidth: 128, excelWidth: 23, indicator: "pcnc", value: m => PCNC_CODES.filter(code => m.formations?.includes(code)).join(", ") || null },
  { id: "pcncComment", label: "Commentaire PCNC", pdfWidth: 159, excelWidth: 42, indicator: "pcnc", value: m => m.commentaire_pcnc || null },
  { id: "star", label: "S.T.A.R.", pdfWidth: 66, excelWidth: 15, align: "center", indicator: "star", value: m => Boolean(m.est_star) },
  { id: "starDepartment", label: "Département S.T.A.R.", pdfWidth: 122, excelWidth: 28, indicator: "star", value: m => m.est_star ? m.departement_star || null : "Aucun" },
  { id: "starComment", label: "Commentaire S.T.A.R.", pdfWidth: 159, excelWidth: 42, indicator: "star", value: m => !m.est_star && m.commentaire_star || null },
] as const satisfies ReadonlyArray<ExportColumn>;

export type MemberExportColumnId = (typeof MEMBER_EXPORT_COLUMNS)[number]["id"];

export interface MemberExport {
  family: string;
  church: string;
  filename: string;
  summary: string;
  indicators: string[];
  columns: readonly ExportColumn[];
  rows: ExportValue[][];
}

export const countMembersLabel = (count: number) => `${count} membre${count === 1 ? "" : "s"}`;
export const NO_EXPORTED_MEMBERS = "Aucun membre ne correspond aux filtres et à la recherche.";

export function prepareMemberExport({ members, accessibleMembers, selected, family, church, activeIndicators, fullFamily }: {
  members: readonly MemberExportSource[];
  accessibleMembers: readonly MemberExportSource[];
  selected: ReadonlySet<MemberExportColumnId>;
  family: string;
  church: string;
  activeIndicators: readonly MemberExportIndicatorId[];
  fullFamily: boolean;
}): MemberExport {
  const columns: readonly ExportColumn[] = MEMBER_EXPORT_COLUMNS.filter(column => selected.has(column.id));
  const filename = [family, church].map(label => label.trim()).filter(Boolean).join(" - ")
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 150).replace(/[. ]+$/, "") || "Membres";
  const total = accessibleMembers.length;
  const totalLabel = fullFamily ? "au total" : total === 1 ? "accessible" : "accessibles";
  const exportedLabel = members.length === total ? "" : `  ·  ${members.length} exporté${members.length === 1 ? "" : "s"}`;
  const indicators = MEMBER_EXPORT_INDICATORS.flatMap(indicator => {
    const included = activeIndicators.includes(indicator.id) || columns.some(column => column.indicator === indicator.id);
    if (!included) return [];
    const yes = accessibleMembers.filter(indicator.matches).length;
    const no = total - yes;
    const yesLabel = typeof indicator.yes === "function" ? indicator.yes(yes) : indicator.yes;
    const noLabel = typeof indicator.no === "function" ? indicator.no(no) : indicator.no;
    return [`${indicator.label}  ·  ${yes} ${yesLabel}  /  ${no} ${noLabel}`];
  });

  return {
    family,
    church,
    filename,
    summary: `${countMembersLabel(total)} ${totalLabel}${exportedLabel}`,
    indicators,
    columns,
    rows: members.map(member => columns.map(column => column.value(member))),
  };
}

export function downloadMemberFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
