import { jsPDF } from "jspdf";
import { NO_EXPORTED_MEMBERS, type ExportValue, type MemberExport } from "./bergerie-export";

const INK = "#122422";
const SLATE = "#3D5451";
const ACCENT = "#0E6257";
const RULE = "#D5E0DD";
const STRIPE = "#F0F5F3";
const MARGIN = 36;
const BODY_SIZE = 12;
const LINE_HEIGHT = 16;
const CELL_X = 10;
const CELL_Y = 8;
const entryDateFormat = new Intl.DateTimeFormat("fr-BE", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC",
});

function pdfText(value: Exclude<ExportValue, boolean>) {
  if (value instanceof Date) return entryDateFormat.format(value);
  return value?.normalize("NFC").replace(/\p{Cc}/gu, character => character === "\n" ? character : " ").trim() || "-";
}

function drawStatusMark(doc: jsPDF, value: boolean, x: number, y: number) {
  doc.setDrawColor(value ? "#0E6B53" : "#B82D32").setLineWidth(1.8).setLineCap("round");
  if (value) {
    doc.lines([[3.5, 3.5], [6.5, -7]], x - 5, y);
  } else {
    doc.line(x - 3.5, y - 3.5, x + 3.5, y + 3.5);
    doc.line(x - 3.5, y + 3.5, x + 3.5, y - 3.5);
  }
}

function splitColumns(columns: MemberExport["columns"], width: number) {
  const nameIndex = columns.findIndex(column => column.id === "name");
  const groups: number[][] = [];
  let indices: number[] = [];
  let used = 0;

  columns.forEach((column, index) => {
    if (indices.length && used + column.pdfWidth > width) {
      groups.push(indices);
      indices = nameIndex >= 0 ? [nameIndex] : [];
      used = nameIndex >= 0 ? columns[nameIndex].pdfWidth : 0;
    }
    indices.push(index);
    used += column.pdfWidth;
  });
  if (indices.length) groups.push(indices);
  return groups;
}

export function createMemberPdf(data: MemberExport) {
  const desiredWidth = data.columns.reduce((total, column) => total + column.pdfWidth, 0);
  const doc = new jsPDF({
    orientation: desiredWidth <= 595 - 2 * MARGIN ? "portrait" : "landscape",
    unit: "pt",
    format: "a4",
    compress: true,
    putOnlyUsedFonts: true,
  });
  doc.setProperties({ title: data.family, subject: data.church });
  doc.setLanguage("fr-BE");

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;
  const right = pageWidth - MARGIN;
  const tableBottom = pageHeight - 72;
  const groups = splitColumns(data.columns, width);
  const pages: { first: number; last: number; group: number }[] = [];
  let y = 0;
  let tableTop = 0;

  function drawPageHeader() {
    const labelX = MARGIN + 13;
    const titleSize = 24;
    const titleLeading = 29;
    doc.setFont("helvetica", "bold").setFontSize(titleSize).setTextColor(INK);
    const title: string[] = doc.splitTextToSize(pdfText(data.family), width - 20);
    const titleY = MARGIN + 22;
    doc.setFillColor(ACCENT).roundedRect(MARGIN, MARGIN + 4, 3, 23, 1.5, 1.5, "F");
    doc.text(title, labelX, titleY, { lineHeightFactor: titleLeading / titleSize });

    doc.setFont("helvetica", "normal").setFontSize(BODY_SIZE);
    const church: string[] = doc.splitTextToSize(pdfText(data.church), width - 20);
    const churchY = titleY + (title.length - 1) * titleLeading + 19;
    doc.setTextColor(SLATE);
    doc.text(church, labelX, churchY, { lineHeightFactor: LINE_HEIGHT / BODY_SIZE });

    const boxY = churchY + (church.length - 1) * LINE_HEIGHT + 14;
    const columnsPerLine = data.indicators.length > 1 ? 2 : 1;
    const indicatorWidth = (width - 2 * 13) / columnsPerLine;
    const indicatorLines = data.indicators.map(indicator =>
      doc.splitTextToSize(indicator, indicatorWidth - 10) as string[],
    );
    const rows = [];
    for (let i = 0; i < indicatorLines.length; i += columnsPerLine) {
      const cells = indicatorLines.slice(i, i + columnsPerLine);
      rows.push({ cells, height: Math.max(...cells.map(lines => lines.length)) * LINE_HEIGHT });
    }

    const boxHeight = 30 + rows.reduce((height, row) => height + row.height + 2, 0);
    doc.setFillColor(STRIPE).roundedRect(MARGIN, boxY, width, boxHeight, 6, 6, "F");
    doc.setFont("helvetica", "bold").setTextColor(INK);
    doc.text(data.summary, labelX, boxY + 19);
    doc.setFont("helvetica", "normal").setTextColor(SLATE);
    let indicatorY = boxY + 38;
    rows.forEach(row => {
      row.cells.forEach((lines, index) => {
        doc.text(lines, labelX + index * indicatorWidth, indicatorY, { lineHeightFactor: LINE_HEIGHT / BODY_SIZE });
      });
      indicatorY += row.height + 2;
    });
    return boxY + boxHeight + 14;
  }

  groups.forEach((indices, groupIndex) => {
    const groupWidth = indices.reduce((total, index) => total + data.columns[index].pdfWidth, 0);
    let left = MARGIN;
    const layout = indices.map(index => {
      const column = data.columns[index];
      const cellWidth = column.pdfWidth * width / groupWidth;
      const cell = { column, index, left, width: cellWidth };
      left += cellWidth;
      return cell;
    });

    function beginPage(rowIndex: number) {
      if (pages.length) doc.addPage();
      pages.push({ first: rowIndex + 1, last: rowIndex + 1, group: groupIndex + 1 });
      y = drawPageHeader();
      doc.setFont("helvetica", "bold").setFontSize(BODY_SIZE);
      const labels: string[][] = layout.map(cell => doc.splitTextToSize(cell.column.label, cell.width - CELL_X * 2));
      const height = Math.max(...labels.map(lines => lines.length)) * LINE_HEIGHT + 2 * CELL_Y;
      doc.setFillColor(INK).rect(MARGIN, y, width, height, "F");
      doc.setTextColor("#FFFFFF");
      layout.forEach((cell, i) => {
        const center = cell.column.align === "center";
        doc.text(labels[i], cell.left + (center ? cell.width / 2 : CELL_X), y + CELL_Y + BODY_SIZE, {
          align: center ? "center" : "left", lineHeightFactor: LINE_HEIGHT / BODY_SIZE,
        });
      });
      doc.setFillColor(ACCENT).rect(MARGIN, y + height - 2, width, 2, "F");
      y += height;
      tableTop = y;
    }

    beginPage(0);
    if (!data.rows.length) {
      doc.setFont("helvetica", "normal").setFontSize(BODY_SIZE).setTextColor(SLATE);
      doc.text(NO_EXPORTED_MEMBERS, MARGIN + CELL_X, y + 22);
    }
    data.rows.forEach((row, rowIndex) => {
      const lines: string[][] = layout.map(cell => {
        const value = row[cell.index];
        if (typeof value === "boolean") return [""];
        doc.setFont("helvetica", cell.column.id === "name" ? "bold" : "normal").setFontSize(BODY_SIZE);
        return doc.splitTextToSize(pdfText(value), cell.width - 2 * CELL_X);
      });
      const totalLines = Math.max(...lines.map(value => value.length));
      const rowHeight = totalLines * LINE_HEIGHT + 2 * CELL_Y;
      if (y > tableTop && y + rowHeight > tableBottom) beginPage(rowIndex);

      // Only a row taller than a full page needs to be continued on a second page.
      let offset = 0;
      while (offset < totalLines) {
        const availableLines = Math.max(1, Math.floor((tableBottom - y - 2 * CELL_Y) / LINE_HEIGHT));
        const lineCount = Math.min(availableLines, totalLines - offset);
        const height = lineCount * LINE_HEIGHT + 2 * CELL_Y;
        doc.setFillColor(rowIndex % 2 === 0 ? "#FFFFFF" : STRIPE).rect(MARGIN, y, width, height, "F");
        doc.setDrawColor(RULE).setLineWidth(0.45).line(MARGIN, y + height, right, y + height);
        layout.forEach((cell, i) => {
          const value = row[cell.index];
          if (typeof value === "boolean") {
            if (offset === 0) drawStatusMark(doc, value, cell.left + cell.width / 2, y + CELL_Y + LINE_HEIGHT / 2);
            return;
          }
          let content = lines[i].slice(offset, offset + lineCount);
          const isName = cell.column.id === "name";
          if (!content.length && isName) content = lines[i].slice(0, lineCount);
          if (!content.length) return;
          const center = cell.column.align === "center";
          doc.setFont("helvetica", isName ? "bold" : "normal").setFontSize(BODY_SIZE).setTextColor(INK);
          doc.text(content, cell.left + (center ? cell.width / 2 : CELL_X), y + CELL_Y + BODY_SIZE, {
            align: center ? "center" : "left", lineHeightFactor: LINE_HEIGHT / BODY_SIZE,
          });
        });
        pages[pages.length - 1].last = rowIndex + 1;
        y += height;
        offset += lineCount;
        if (offset < totalLines) beginPage(rowIndex);
      }
    });
  });

  pages.forEach(({ first, last, group }, i) => {
    doc.setPage(i + 1);
    const footer = pageHeight - 40;
    doc.setDrawColor(RULE).setLineWidth(0.6).line(MARGIN, footer - 15, right, footer - 15);
    doc.setFont("helvetica", "normal").setFontSize(11).setTextColor(SLATE);
    const rowLabel = !data.rows.length ? "Aucun membre exporté" : first === last ? `Membre ${first}` : `Membres ${first} à ${last}`;
    const groupLabel = groups.length > 1 ? `Groupe de colonnes ${group} / ${groups.length}  ·  ` : "";
    doc.text(`${groupLabel}${rowLabel}`, MARGIN, footer);
    doc.text(`Page ${i + 1} / ${pages.length}`, right, footer, { align: "right" });
  });

  return doc.output("blob");
}
