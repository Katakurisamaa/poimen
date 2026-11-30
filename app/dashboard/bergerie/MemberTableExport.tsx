"use client";

import { useId, useRef, useState } from "react";
import { Download, FileSpreadsheet, FileText, X } from "lucide-react";
import {
  countMembersLabel, downloadMemberFile, MEMBER_EXPORT_COLUMNS, prepareMemberExport,
  type MemberExportColumnId, type MemberExportIndicatorId, type MemberExportSource,
} from "@/lib/bergerie-export";
import styles from "./MemberTableExport.module.css";

const ALL_COLUMNS = MEMBER_EXPORT_COLUMNS.map(column => column.id);
const INITIAL_COLUMNS: readonly MemberExportColumnId[] = ["name", "phone", "entryDate", "baptism", "cdm", "pcnc", "star"];
type Format = "pdf" | "xlsx";

export default function MemberTableExport({ members, accessibleMembers, family, church, activeIndicators, fullFamily }: {
  members: readonly MemberExportSource[];
  accessibleMembers: readonly MemberExportSource[];
  family: string;
  church: string;
  activeIndicators: readonly MemberExportIndicatorId[];
  fullFamily: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const instructionId = useId();
  const [selected, setSelected] = useState(() => new Set(INITIAL_COLUMNS));
  const [busy, setBusy] = useState<Format | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const noMembers = accessibleMembers.length === 0;
  const canDownload = !busy && selected.size > 0 && !noMembers;

  function open() {
    setNotice(null);
    dialogRef.current?.showModal();
  }

  function toggle(id: MemberExportColumnId) {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setNotice(null);
  }

  async function download(format: Format) {
    if (!canDownload) return;
    setBusy(format);
    setNotice(null);
    const label = format === "pdf" ? "PDF" : "Excel";
    try {
      const data = prepareMemberExport({ members, accessibleMembers, selected, family, church, activeIndicators, fullFamily });
      const blob = format === "pdf"
        ? (await import("@/lib/bergerie-export-pdf")).createMemberPdf(data)
        : await (await import("@/lib/bergerie-export-excel")).createMemberExcel(data);
      downloadMemberFile(blob, `${data.filename}.${format}`);
      setNotice({ text: `Téléchargement ${label} lancé.` });
    } catch {
      setNotice({ text: `Impossible de créer le fichier ${label}. Tu peux réessayer.`, error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-outline btn-sm" aria-haspopup="dialog"
        disabled={noMembers} title={noMembers ? "Aucun membre à exporter" : undefined}
        onClick={open}>
        <Download size={15} aria-hidden="true" /> Exporter
      </button>

      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId} aria-describedby={instructionId}
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <div className={styles.content}>
          <header className={styles.header}>
            <div>
              <h2 id={titleId}>Exporter le tableau</h2>
              <p id={instructionId}>{countMembersLabel(members.length)} selon la recherche et les filtres actifs. Les statistiques sont calculées avant la recherche et les filtres.</p>
            </div>
            <button type="button" className={styles.close} onClick={() => dialogRef.current?.close()}
              disabled={Boolean(busy)} aria-label="Fermer" autoFocus>
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          <fieldset className={styles.fieldset} disabled={Boolean(busy)}>
            <legend>Colonnes à inclure</legend>
            <div className={styles.selectionActions}>
              <span role="status">{selected.size} sur {ALL_COLUMNS.length} sélectionnées</span>
              <button type="button" onClick={() => { setSelected(new Set(ALL_COLUMNS)); setNotice(null); }}
                disabled={selected.size === ALL_COLUMNS.length}>Tout cocher</button>
              <button type="button" onClick={() => { setSelected(new Set()); setNotice(null); }}
                disabled={selected.size === 0}>Tout décocher</button>
            </div>
            <div className={styles.columns}>
              {MEMBER_EXPORT_COLUMNS.map(column => (
                <label key={column.id} className={styles.option}>
                  <input type="checkbox" checked={selected.has(column.id)} onChange={() => toggle(column.id)} />
                  {column.label}
                </label>
              ))}
            </div>
          </fieldset>

          <footer className={styles.footer}>
            <p className={styles.hint}>Le PDF passe sur plusieurs pages si nécessaire pour garder une police lisible.</p>
            {notice && <p className={notice.error ? styles.error : styles.notice} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
            <div className={styles.downloads}>
              <button type="button" className="btn btn-outline" disabled={!canDownload} onClick={() => download("xlsx")}>
                <FileSpreadsheet size={17} aria-hidden="true" /> {busy === "xlsx" ? "Préparation d’Excel…" : "Télécharger Excel"}
              </button>
              <button type="button" className="btn btn-primary" disabled={!canDownload} onClick={() => download("pdf")}>
                <FileText size={17} aria-hidden="true" /> {busy === "pdf" ? "Préparation du PDF…" : "Télécharger PDF"}
              </button>
            </div>
          </footer>
        </div>
      </dialog>
    </>
  );
}
