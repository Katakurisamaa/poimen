"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Download, TrendingUp, UserPlus, Users } from "lucide-react";
import CustomSelect from "@/components/ui/CustomSelect";
import {
  buildCsvReport, cellCalendarDate, cellPresenceRate, computeCellAttendanceReport, dateLabel, monthLabel, shiftCellDate, shiftCellReportAnchor,
  type CellReportMode, type CellRow,
} from "@/lib/cellules-helpers";
import styles from "./CellulesAttendanceReport.module.css";

const modes = [{ id: "week", label: "Semaine" }, { id: "month", label: "Mois" }, { id: "year", label: "Année" }] as const;
const formatNumber = new Intl.NumberFormat("fr-BE");
const number = (value: number) => formatNumber.format(value);
const percent = (rate: number | null) => rate === null ? "—" : `${rate} %`;

export default function CellulesAttendanceReport({ cells, members, meetings, attendance, onOpenSheets }: {
  cells: CellRow[]; members: CellRow[]; meetings: CellRow[]; attendance: CellRow[]; onOpenSheets: (cellId: string, date?: string) => void;
}) {
  const [mode, setMode] = useState<CellReportMode>("week");
  const [anchor, setAnchor] = useState(() => cellCalendarDate());
  const [cell, setCell] = useState("all");
  const [arrivalDate, setArrivalDate] = useState("");
  const scope = useMemo(() => cell === "all" ? cells : cells.filter(item => item.id === cell), [cell, cells]);
  const report = useMemo(() => computeCellAttendanceReport(scope, members, meetings, attendance, mode, anchor), [scope, members, meetings, attendance, mode, anchor]);
  const arrivals = arrivalDate ? report.arrivals.filter(entry => entry.date === arrivalDate) : report.arrivals;
  const maxAttendance = Math.max(1, ...report.trend.map(point => point.present));

  const navigate = (direction: -1 | 1) => {
    setAnchor(shiftCellReportAnchor(mode, anchor, direction));
    setArrivalDate("");
  };

  const openCell = (cellId: string) => {
    if (mode === "week") { onOpenSheets(cellId, shiftCellDate(report.period.start, 3)); return; }
    setCell(cellId);
  };

  const exportCsv = () => {
    const csv = buildCsvReport(["Cellule", "Début", "Fin", "Membres actifs", "Arrivées", "Rencontres tenues", "Présences", "Absences", "Excusés", "À pointer", "Taux de présence (%)", "Visiteurs"], report.cells.map(row => [
      row.name, report.period.start, report.period.end, row.members, row.arrivals, row.held, row.present, row.absent, row.excused, row.pending, cellPresenceRate(row), row.visitors,
    ]));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `presences-cellules-${report.period.start}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={styles.report}>
      <div className={styles.toolbar}>
        <div className={styles.modes} aria-label="Période du bilan" role="group">
          {modes.map(option => <button key={option.id} type="button" aria-pressed={mode === option.id} onClick={() => { setMode(option.id); setArrivalDate(""); }}>{option.label}</button>)}
        </div>
        <div className={styles.period}>
          <button type="button" aria-label="Période précédente" onClick={() => navigate(-1)}><ChevronLeft size={18} /></button>
          <strong aria-live="polite">{report.period.label}</strong>
          <button type="button" aria-label="Période suivante" disabled={report.period.end >= cellCalendarDate()} onClick={() => navigate(1)}><ChevronRight size={18} /></button>
        </div>
        {cells.length > 1 && <div className={styles.cellFilter}><CustomSelect ariaLabel="Filtrer par cellule" value={cell} onChange={setCell}
          options={[{ value: "all", label: "Toutes les cellules" }, ...cells.map(item => ({ value: item.id, label: item.name, sublabel: item.city }))]} /></div>}
      </div>

      <div className={styles.metrics}>
        <div><Users size={18} /><span>Membres actifs</span><strong>{number(report.totals.members)}</strong><small>Effectif actuel</small></div>
        <div><CalendarDays size={18} /><span>Présences</span><strong>{number(report.totals.present)}</strong><small>{number(report.totals.held)} rencontre{report.totals.held > 1 ? "s" : ""} tenue{report.totals.held > 1 ? "s" : ""}</small></div>
        <div><TrendingUp size={18} /><span>Taux de présence</span><strong>{percent(cellPresenceRate(report.totals))}</strong><small>{number(report.totals.pending)} statut{report.totals.pending > 1 ? "s" : ""} à pointer</small></div>
        <div><UserPlus size={18} /><span>Arrivées</span><strong>{number(report.arrivals.length)}</strong><small>Sur la période</small></div>
      </div>

      <section className={styles.panel} aria-labelledby="cell-report-title">
        <header><div><h2 id="cell-report-title">Par cellule</h2><p>Taux calculé sur les présences et les absences non excusées.</p></div><button type="button" className={styles.secondary} disabled={!report.cells.length} onClick={exportCsv}><Download size={15} /> Exporter</button></header>
        {!report.cells.length ? <p className={styles.empty}>Aucune cellule à afficher.</p> : <div className={styles.tableWrap}>
          <table role="table"><thead role="rowgroup"><tr role="row"><th scope="col">Cellule</th><th scope="col">Membres actifs</th><th scope="col">Présences</th><th scope="col">Absences</th><th scope="col">À pointer</th><th scope="col">Taux</th><th scope="col">Arrivées</th></tr></thead>
            <tbody role="rowgroup">{report.cells.map(row => <tr role="row" key={row.id}>
              <th scope="row" role="rowheader">{mode === "week" || (scope.length > 1 && cell === "all") ? <button type="button" onClick={() => openCell(row.id)}>{row.name}</button> : row.name}{row.city && <small>{row.city}</small>}</th>
              <td role="cell" data-label="Membres actifs">{number(row.members)}</td><td role="cell" data-label="Présences">{number(row.present)}</td><td role="cell" data-label="Absences">{number(row.absent + row.excused)}{row.excused > 0 && <small className={styles.includingExcused}>{number(row.excused)} excusé{row.excused > 1 ? "s" : ""}</small>}</td>
              <td role="cell" data-label="À pointer">{number(row.pending)}</td><td role="cell" data-label="Taux"><span className={styles.rate}>{percent(cellPresenceRate(row))}</span></td><td role="cell" data-label="Arrivées">{number(row.arrivals)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>

      {report.trend.length > 0 && <section className={styles.panel} aria-labelledby="cell-trend-title">
        <header><div><h2 id="cell-trend-title">{mode === "year" ? "Présences par mois" : "Présences du jeudi"}</h2><p>{report.totals.visitors > 0 && `${number(report.totals.visitors)} visiteurs · `}{number(report.totals.cancelled)} rencontre{report.totals.cancelled === 1 ? " annulée" : "s annulées"}</p></div></header>
        <ul className={styles.trend}>{report.trend.map(point => <li key={point.date}>
          <div><span>{mode === "year" ? monthLabel(point.date) : dateLabel(point.date)}</span><strong>{number(point.present)}</strong></div>
          <div className={styles.track} aria-hidden="true"><i style={{ width: `${point.present / maxAttendance * 100}%` }} /></div>
        </li>)}</ul>
      </section>}

      <section className={styles.panel} aria-labelledby="cell-arrivals-title">
        <header><div><h2 id="cell-arrivals-title">Arrivées</h2><p>Personnes qui ont rejoint une cellule pendant la période.</p></div></header>
        <div className={styles.dateFilter}><label>Filtrer par date <input type="date" min={report.period.start} max={report.period.end} value={arrivalDate} onInput={event => setArrivalDate(event.currentTarget.value)} onChange={event => setArrivalDate(event.currentTarget.value)} /></label>
          {arrivalDate && <button type="button" className={styles.secondary} onClick={() => setArrivalDate("")}>Toute la période</button>}
        </div>
        {arrivals.length ? <ul className={styles.arrivals}>{arrivals.map(entry => <li key={entry.id}><div><strong>{entry.name}</strong><span>{entry.cell}</span></div><time dateTime={entry.date}>{dateLabel(entry.date)}</time></li>)}</ul>
          : <p className={styles.empty}>{arrivalDate ? "Aucune arrivée enregistrée à cette date." : "Aucune arrivée enregistrée sur cette période."}</p>}
      </section>
    </div>
  );
}
