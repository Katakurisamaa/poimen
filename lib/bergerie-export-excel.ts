import ExcelJS from "exceljs";
import { MEMBER_STATUS_MARKS, NO_EXPORTED_MEMBERS, type MemberExport } from "./bergerie-export";

const INK = "FF172230";
const GOLD = "FFFFDA88";
const PAPER = "FFFFFFFF";
const STRIPE = "FFF2F6FA";
const RULE = "FFD6DFE8";
const SLATE = "FF334354";

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const font = (size: number, argb: string, bold = false): Partial<ExcelJS.Font> => ({ name: "Calibri", size, color: { argb }, bold });

function wrappedLines(value: string, width: number) {
  // Leave room for wider glyphs and the cell's left indentation.
  const lineCapacity = Math.max(8, Math.floor(width * 0.88) - 2);
  return value.split(/\r?\n/).reduce((total, line) => total + Math.max(1, Math.ceil(line.length / lineCapacity)), 0);
}

export async function createMemberExcel(data: MemberExport) {
  const workbook = new ExcelJS.Workbook();
  workbook.title = data.family;
  workbook.subject = data.church;

  const totalColumns = data.columns.length;
  const headerRow = 5 + data.indicators.length;
  const sheet = workbook.addWorksheet("Membres", {
    views: [{ state: "frozen", ySplit: headerRow, showGridLines: false }],
  });

  const widths = data.columns.map(column => column.excelWidth);
  const totalWidth = widths.reduce((total, width) => total + width, 0);
  widths[0] += Math.max(0, 54 - totalWidth);
  sheet.columns = widths.map(width => ({ width }));

  const bannerWidth = Math.max(54, totalWidth);
  function banner(row: number, text: string, size: number, bold = false, background = PAPER) {
    if (totalColumns > 1) sheet.mergeCells(row, 1, row, totalColumns);
    const cell = sheet.getCell(row, 1);
    cell.value = text;
    cell.font = font(size, bold ? INK : SLATE, bold);
    cell.fill = fill(background);
    cell.alignment = { vertical: "middle", indent: 1, wrapText: true };
    const widthAtFontSize = bannerWidth * 11 / size;
    sheet.getRow(row).height = 7 + wrappedLines(text, widthAtFontSize) * (size + 5);
  }

  banner(1, data.family, 22, true);
  banner(2, data.church, 12);
  banner(3, data.summary, 12, true, STRIPE);
  data.indicators.forEach((indicator, index) => banner(index + 4, indicator, 12, false, STRIPE));
  sheet.getRow(headerRow - 1).height = 10;

  const header = sheet.getRow(headerRow);
  header.height = 34;
  data.columns.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.label;
    cell.font = font(11, GOLD, true);
    cell.fill = fill(INK);
    cell.alignment = { vertical: "middle", indent: 1, wrapText: true };
    cell.border = { bottom: { style: "medium", color: { argb: "FFD6B15D" } } };
  });

  if (!data.rows.length) banner(headerRow + 1, NO_EXPORTED_MEMBERS, 12);
  data.rows.forEach((values, rowIndex) => {
    const row = sheet.getRow(headerRow + rowIndex + 1);
    const rowFill = fill(rowIndex % 2 ? STRIPE : PAPER);
    let maxLines = 1;
    values.forEach((value, index) => {
      const column = data.columns[index];
      const cell = row.getCell(index + 1);
      if (typeof value === "boolean") {
        cell.value = value ? MEMBER_STATUS_MARKS.yes : MEMBER_STATUS_MARKS.no;
        cell.font = { ...font(13, value ? "FF25654D" : "FF875557"), name: "Segoe UI Symbol" };
      } else {
        cell.value = value;
        cell.font = font(12, INK, column.id === "name");
      }
      cell.fill = rowFill;
      cell.border = { bottom: { style: "hair", color: { argb: RULE } } };
      cell.alignment = column.align === "center"
        ? { vertical: "middle", horizontal: "center", wrapText: true }
        : { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
      if (value instanceof Date) cell.numFmt = "dd/mm/yyyy";
      if (column.id === "phone") cell.numFmt = "@";
      if (typeof value === "string") maxLines = Math.max(maxLines, wrappedLines(value, widths[index]));
    });
    row.height = Math.min(409, 10 + maxLines * 17);
  });

  sheet.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow + data.rows.length, column: totalColumns },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
