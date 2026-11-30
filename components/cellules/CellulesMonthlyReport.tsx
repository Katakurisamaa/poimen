"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight, Copy, Download, MessageCircle, Sprout, TrendingUp, Users } from "lucide-react";
import {
  buildCsvReport,
  buildMonthlySummaryWhatsAppMessage,
  computeMonthlyReport,
  dateLabel,
  localDateString,
  monthLabel,
  shiftYearMonth,
  type CellRow,
} from "@/lib/cellules-helpers";
import styles from "./CellulesMonthlyReport.module.css";

export default function CellulesMonthlyReport({
  churchName,
  cells,
  members,
  meetings,
  attendance,
  month,
  onMonthChange,
  onOpenCell,
  onNotify,
}: {
  churchName: string;
  cells: CellRow[];
  members: CellRow[];
  meetings: CellRow[];
  attendance: CellRow[];
  month: string;
  onMonthChange: (nextMonth: string) => void;
  onOpenCell?: (cellId: string) => void;
  onNotify: (message: string) => void;
}) {
  const report = useMemo(
    () => computeMonthlyReport(cells, members, meetings, attendance, month),
    [cells, members, meetings, attendance, month],
  );
  const currentMonth = localDateString().slice(0, 7);
  const maxBarValue = useMemo(
    () => Math.max(1, ...report.thursdays.map(t => t.present + t.visitors)),
    [report.thursdays],
  );

  const exportCsv = () => {
    const csv = buildCsvReport(
      ["Cellule", "Commune", "Membres actifs", "Objectif taille", "Rencontres tenues", "Annulées", "Moyenne présents", "Visiteurs", "Présence (%)", "Nouvelles demandes", "Intégrations"],
      report.cellRows.map(r => [
        r.cellName,
        r.city,
        r.activeMembers,
        r.capacity,
        r.heldMeetings,
        r.cancelledMeetings,
        r.avgPresent,
        r.totalVisitors,
        r.rate,
        r.newRequests,
        r.integrated,
      ]),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bilan-cellules-${month}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify("Tableau Excel (CSV) téléchargé.");
  };

  const copyWhatsAppSummary = async () => {
    const text = buildMonthlySummaryWhatsAppMessage(churchName, report);
    try {
      await navigator.clipboard.writeText(text);
      onNotify("Résumé copié.");
    } catch {
      onNotify("Copie impossible sur cet appareil.");
    }
  };

  const openWhatsAppShare = () => {
    const text = buildMonthlySummaryWhatsAppMessage(churchName, report);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const formattedMonth = monthLabel(month);
  const capitalizedMonth = formattedMonth.charAt(0).toUpperCase() + formattedMonth.slice(1);

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <div className={styles.monthSwitcher}>
          <button type="button" aria-label="Mois précédent" onClick={() => onMonthChange(shiftYearMonth(month, -1))}>
            <ChevronLeft size={20} />
          </button>
          <strong aria-live="polite">{capitalizedMonth}</strong>
          <button type="button" aria-label="Mois suivant" onClick={() => onMonthChange(shiftYearMonth(month, 1))}>
            <ChevronRight size={20} />
          </button>
          {month !== currentMonth && (
            <button type="button" className={styles.todayBtn} onClick={() => onMonthChange(currentMonth)}>
              Ce mois-ci
            </button>
          )}
        </div>
        <div className={styles.exportActions}>
          <button type="button" className={styles.actionBtn} onClick={() => void copyWhatsAppSummary()}>
            <Copy size={16} /> Copier le résumé
          </button>
          <button type="button" className={styles.actionBtn} onClick={openWhatsAppShare}>
            <MessageCircle size={16} /> Envoyer sur WhatsApp
          </button>
          <button type="button" className={styles.primaryActionBtn} onClick={exportCsv}>
            <Download size={16} /> Télécharger Excel
          </button>
        </div>
      </div>

      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <span>Présence moyenne</span>
          <strong>{report.totals.avgRate}%</strong>
          <small>
            {report.totals.heldMeetings} rencontre{report.totals.heldMeetings > 1 ? "s" : ""} tenue{report.totals.heldMeetings > 1 ? "s" : ""}
            {report.totals.cancelledMeetings > 0 ? ` · ${report.totals.cancelledMeetings} sans rencontre` : ""}
          </small>
        </div>
        <div className={styles.kpiCard}>
          <span>Personnes accueillies</span>
          <strong>{report.totals.totalPresent + report.totals.totalVisitors}</strong>
          <small>
            {report.totals.totalPresent} membre{report.totals.totalPresent > 1 ? "s" : ""} · {report.totals.totalVisitors} visiteur{report.totals.totalVisitors > 1 ? "s" : ""}
          </small>
        </div>
        <div className={styles.kpiCard}>
          <span>Nouvelles demandes</span>
          <strong>{report.totals.newRequests}</strong>
          <small>
            {report.totals.integratedRequests} intégrée{report.totals.integratedRequests > 1 ? "s" : ""} ce mois
          </small>
        </div>
        <div className={styles.kpiCard}>
          <span>Prêtes à essaimer</span>
          <strong>{report.totals.readyToMultiplyCount}</strong>
          <small>
            {report.totals.readyToMultiplyCount === 0
              ? "Aucune cellule au seuil"
              : `${report.totals.readyToMultiplyCount} cellule${report.totals.readyToMultiplyCount > 1 ? "s" : ""} bien remplie${report.totals.readyToMultiplyCount > 1 ? "s" : ""}`}
          </small>
        </div>
      </div>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <span className={styles.kicker}>PAR SEMAINE</span>
            <h3>Présence jeudi par jeudi</h3>
          </div>
          <TrendingUp size={20} className={styles.headerIcon} />
        </div>
        {report.thursdays.length === 0 ? (
          <p className={styles.empty}>Aucune rencontre enregistrée pour {capitalizedMonth}.</p>
        ) : (
          <div className={styles.barChart}>
            {report.thursdays.map(point => {
              const total = point.present + point.visitors;
              const memberHeight = Math.round((point.present / maxBarValue) * 100);
              const visitorHeight = Math.round((point.visitors / maxBarValue) * 100);
              return (
                <div key={point.date} className={styles.barCol}>
                  <div className={styles.barValue}>
                    <strong>{total}</strong>
                    <span>{point.rate}%</span>
                  </div>
                  <div className={styles.barTrack} title={`${dateLabel(point.date)} : ${point.present} membres, ${point.visitors} visiteurs`}>
                    {point.visitors > 0 && (
                      <div className={styles.barVisitors} style={{ height: `${Math.max(5, visitorHeight)}%` }} />
                    )}
                    <div className={styles.barMembers} style={{ height: `${Math.max(point.present > 0 ? 7 : 0, memberHeight)}%` }} />
                  </div>
                  <div className={styles.barLabel}>
                    <strong>{dateLabel(point.date).replace(/\s+\d{4}$/, "")}</strong>
                    <small>{point.heldCells} cell.</small>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className={styles.legend}>
          <span><i className={styles.legendMember} /> Membres présents</span>
          <span><i className={styles.legendVisitor} /> Visiteurs de passage</span>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <span className={styles.kicker}>DÉTAIL PAR CELLULE</span>
            <h3>Vue d’ensemble</h3>
          </div>
          <Users size={20} className={styles.headerIcon} />
        </div>
        {report.cellRows.length === 0 ? (
          <p className={styles.empty}>Aucune cellule active à afficher.</p>
        ) : (
          <>
            {/* Desktop table */}
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Cellule</th>
                    <th>Membres</th>
                    <th>Rencontres</th>
                    <th>Moy. présents</th>
                    <th>Visiteurs</th>
                    <th>Présence</th>
                  </tr>
                </thead>
                <tbody>
                  {report.cellRows.map(row => {
                    const ready = row.activeMembers >= row.capacity;
                    return (
                      <tr key={row.cellId}>
                        <td>
                          <button type="button" className={styles.cellLink} onClick={() => onOpenCell?.(row.cellId)}>
                            <strong>{row.cellName}</strong>
                            <small>{row.city || "Commune non précisée"}</small>
                          </button>
                        </td>
                        <td>
                          <span className={styles.memberCountCell}>
                            {row.activeMembers}
                            {ready && <Sprout size={15} className={styles.multiplyIcon} aria-label="Prête à essaimer" />}
                          </span>
                        </td>
                        <td>{row.heldMeetings}</td>
                        <td>{row.avgPresent}</td>
                        <td>{row.totalVisitors}</td>
                        <td>
                          <span className={`${styles.ratePill} ${row.rate >= 70 ? styles.rateHigh : row.rate >= 45 ? styles.rateMid : styles.rateLow}`}>
                            {row.heldMeetings ? `${row.rate}%` : "—"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile friendly cards */}
            <div className={styles.mobileCards}>
              {report.cellRows.map(row => {
                const ready = row.activeMembers >= row.capacity;
                return (
                  <button type="button" key={row.cellId} className={styles.mobileRowCard} onClick={() => onOpenCell?.(row.cellId)}>
                    <div className={styles.mobileRowTop}>
                      <div>
                        <strong>{row.cellName}</strong>
                        <small>{row.city || "Commune non précisée"}</small>
                      </div>
                      <span className={`${styles.ratePill} ${row.rate >= 70 ? styles.rateHigh : row.rate >= 45 ? styles.rateMid : styles.rateLow}`}>
                        {row.heldMeetings ? `${row.rate}%` : "—"}
                      </span>
                    </div>
                    <div className={styles.mobileRowStats}>
                      <span><strong>{row.activeMembers}</strong> membres{ready ? " · prête à essaimer" : ""}</span>
                      <span><strong>{row.heldMeetings}</strong> jeudi{row.heldMeetings > 1 ? "s" : ""}</span>
                      <span><strong>{row.avgPresent}</strong> moy. présents</span>
                      {row.totalVisitors > 0 && <span><strong>+{row.totalVisitors}</strong> visiteur{row.totalVisitors > 1 ? "s" : ""}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
