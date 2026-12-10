"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Eye } from "lucide-react";
import { listIntegrationAssignmentHistory } from "@/app/actions/auth";
import CustomDatePicker from "@/components/ui/CustomDatePicker";
import CustomSelect from "@/components/ui/CustomSelect";
import { ASSIGNMENT_PERIODS, getAssignmentPeriod, type AssignmentHistoryScope, type AssignmentPeriod } from "@/lib/assignment-history";
import shareStyles from "./AssignmentSharing.module.css";
import styles from "./AssignmentHistory.module.css";

interface Props<Guest extends { id: string }> {
  churchId: string;
  canViewTeam: boolean;
  guests: Guest[];
  onOpenGuest: (guest: Guest) => void;
}

type HistoryResult = Awaited<ReturnType<typeof listIntegrationAssignmentHistory>>;
const pageSize = 30;
const dateLabel = new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium", timeZone: "Europe/Brussels" });
const timestampLabel = new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Brussels" });
const formatDate = (date: string) => dateLabel.format(new Date(`${date}T12:00:00Z`));

export default function AssignmentHistory<Guest extends { id: string }>({ churchId, canViewTeam, guests, onOpenGuest }: Props<Guest>) {
  const [period, setPeriod] = useState<AssignmentPeriod | "custom">("today");
  const [{ fromDate, throughDate }, setDates] = useState(() => getAssignmentPeriod("today"));
  const [requestedScope, setScope] = useState<AssignmentHistoryScope>("mine");
  const [counselorFilter, setCounselorFilter] = useState("all");
  const [showPastAssignments, setShowPastAssignments] = useState(false);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [refresh, setRefresh] = useState(0);
  const [request, setRequest] = useState<{ key: string; result: HistoryResult } | null>(null);

  const scope = canViewTeam ? requestedScope : "mine";
  const validDates = Boolean(fromDate && throughDate && fromDate <= throughDate);
  const requestKey = `${churchId}/${scope}/${fromDate}/${throughDate}/${refresh}`;

  useEffect(() => {
    const reload = () => setRefresh(previous => previous + 1);
    window.addEventListener("poimen:soul-updated", reload);
    return () => window.removeEventListener("poimen:soul-updated", reload);
  }, []);

  useEffect(() => {
    if (!validDates) return;
    let active = true;
    void listIntegrationAssignmentHistory({ churchId, fromDate, throughDate, scope }).then(result => {
      if (active) setRequest({ key: requestKey, result });
    }).catch(() => {
      if (active) setRequest({ key: requestKey, result: { success: false, error: "Impossible de charger l’historique des affectations." } });
    });
    return () => { active = false; };
  }, [churchId, fromDate, requestKey, scope, throughDate, validDates]);

  const resetList = () => {
    setCounselorFilter("all");
    setVisibleCount(pageSize);
  };

  const choosePeriod = (value: AssignmentPeriod | "custom") => {
    setPeriod(value);
    if (value !== "custom") setDates(getAssignmentPeriod(value));
    resetList();
  };

  const current = request?.key === requestKey ? request.result : null;
  const entries = current?.success ? current.entries : [];
  const guestsById = useMemo(() => new Map(guests.map(guest => [guest.id, guest])), [guests]);

  const activeEntries = entries.filter(entry => entry.is_current);
  const pastTotalCount = entries.length - activeEntries.length;
  const visiblePool = showPastAssignments ? entries : activeEntries;

  const counselorOptions = new Map<string, { value: string; label: string; count: number }>();
  for (const entry of visiblePool) {
    const option = counselorOptions.get(entry.counselor_id);
    const increment = entry.is_current ? 1 : 0;
    if (option) option.count += increment;
    else counselorOptions.set(entry.counselor_id, { value: entry.counselor_id, label: entry.counselor_name, count: increment });
  }
  const selectedCounselor = counselorOptions.has(counselorFilter) ? counselorFilter : "all";
  const filtered = selectedCounselor === "all" ? visiblePool : visiblePool.filter(entry => entry.counselor_id === selectedCounselor);
  const currentCount = filtered.filter(entry => entry.is_current).length;
  const pastCountInView = filtered.length - currentCount;
  const options = Array.from(counselorOptions.values())
    .sort((a, b) => a.label.localeCompare(b.label, "fr"))
    .map(option => ({ value: option.value, label: option.label, badge: option.count.toLocaleString("fr-BE") }));

  return (
    <section className={styles.history} aria-label="Historique des affectations">
      <div className={shareStyles.shareCard}>
        <div className={shareStyles.cardHeader}><div><h2>Date d’affectation</h2></div></div>
        <div className={styles.periods} role="group" aria-label="Période des affectations">
          {ASSIGNMENT_PERIODS.map(option => (
            <button key={option.value} type="button" aria-pressed={period === option.value} onClick={() => choosePeriod(option.value)}>
              {option.label}
            </button>
          ))}
          <button type="button" aria-pressed={period === "custom"} onClick={() => choosePeriod("custom")}>Période personnalisée</button>
        </div>
        {period === "custom" && (
          <div className={shareStyles.controls}>
            <div className={shareStyles.field}>
              <span>Du</span>
              <CustomDatePicker ariaLabel="Début de la période d’affectation" value={fromDate} onChange={date => { setDates({ fromDate: date, throughDate }); resetList(); }} />
            </div>
            <div className={shareStyles.field}>
              <span>Au</span>
              <CustomDatePicker ariaLabel="Fin de la période d’affectation" value={throughDate} onChange={date => { setDates({ fromDate, throughDate: date }); resetList(); }} />
            </div>
          </div>
        )}
      </div>

      <div className={styles.toolbar}>
        <div className={shareStyles.audiencePicker} role="group" aria-label="Auteur des affectations">
          <button type="button" aria-pressed={scope === "mine"} onClick={() => { setScope("mine"); resetList(); }} className={`${shareStyles.audienceOption} ${scope === "mine" ? shareStyles.selectedAudience : ""}`}>Mes affectations</button>
          {canViewTeam && <button type="button" aria-pressed={scope === "team"} onClick={() => { setScope("team"); resetList(); }} className={`${shareStyles.audienceOption} ${scope === "team" ? shareStyles.selectedAudience : ""}`}>Toute l’équipe</button>}
        </div>
        {options.length > 0 && (
          <CustomSelect
            className={styles.counselorFilter}
            ariaLabel="Filtrer l’historique par conseiller"
            value={selectedCounselor}
            onChange={value => { setCounselorFilter(value); setVisibleCount(pageSize); }}
            options={[{ value: "all", label: "Tous les conseillers", badge: activeEntries.length.toLocaleString("fr-BE") }, ...options]}
            searchable={options.length >= 6}
          />
        )}
      </div>

      <div className={styles.summary}>
        <div className={styles.summaryMeta}>
          {validDates && <span>{fromDate === throughDate ? formatDate(fromDate) : `Du ${formatDate(fromDate)} au ${formatDate(throughDate)}`}</span>}
          {current?.success && (
            <span role="status">
              {showPastAssignments && pastCountInView > 0
                ? `${currentCount.toLocaleString("fr-BE")} actuelle${currentCount > 1 ? "s" : ""} · ${pastCountInView.toLocaleString("fr-BE")} ancienne${pastCountInView > 1 ? "s" : ""}`
                : `${currentCount.toLocaleString("fr-BE")} affectation${currentCount > 1 ? "s" : ""}`}
            </span>
          )}
        </div>
        {current?.success && pastTotalCount > 0 && (
          <label className={styles.pastToggle}>
            <input
              type="checkbox"
              checked={showPastAssignments}
              onChange={event => {
                setShowPastAssignments(event.target.checked);
                setVisibleCount(pageSize);
              }}
            />
            <span>Voir les anciennes affectations ({pastTotalCount.toLocaleString("fr-BE")})</span>
          </label>
        )}
      </div>

      {!validDates ? (
        <div className={styles.empty}><p>{!fromDate || !throughDate ? "Choisissez les deux dates." : "La date de début doit précéder ou être égale à la date de fin."}</p></div>
      ) : !current ? (
        <div className={styles.empty} role="status"><p>Chargement de l’historique…</p></div>
      ) : !current.success ? (
        <div className={styles.empty}><p role="alert">{current.error}</p><button type="button" className="btn btn-subtle btn-sm" onClick={() => setRefresh(previous => previous + 1)}>Réessayer</button></div>
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>
          <CalendarDays size={24} aria-hidden="true" />
          {!showPastAssignments && pastTotalCount > 0 ? (
            <>
              <p>Toutes les affectations de cette période ont été réaffectées depuis.</p>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setShowPastAssignments(true)}>
                Voir les {pastTotalCount.toLocaleString("fr-BE")} ancienne{pastTotalCount > 1 ? "s" : ""} affectation{pastTotalCount > 1 ? "s" : ""}
              </button>
            </>
          ) : (
            <>
              <p>{scope === "mine" ? "Aucune affectation enregistrée à votre nom pour cette période." : "Aucune affectation enregistrée pour cette période."}</p>
              {scope === "mine" && canViewTeam && <p>Les anciennes affectations dont la date est connue sont visibles dans « Toute l’équipe ».</p>}
            </>
          )}
        </div>
      ) : (
        <>
          <ul className={styles.list}>
            {filtered.slice(0, visibleCount).map(entry => {
              const guest = guestsById.get(entry.guest_id);
              return (
                <li key={entry.id} className={`${styles.entry} ${!entry.is_current ? styles.entryPast : ""}`}>
                  <div className={styles.person}>
                    <strong>{[entry.first_name, entry.last_name].filter(Boolean).join(" ") || "Nom non renseigné"}</strong>
                    <span>
                      Confié à {entry.counselor_name}
                      {!entry.is_current && <span className={styles.pastBadge}>Ancienne affectation</span>}
                    </span>
                  </div>
                  <div className={styles.timestamp}>
                    <time dateTime={entry.assigned_at}>{timestampLabel.format(new Date(entry.assigned_at))}</time>
                    {!entry.has_author && <span>Auteur non enregistré</span>}
                  </div>
                  {guest && <button type="button" className="btn btn-subtle btn-sm" onClick={() => onOpenGuest(guest)}><Eye size={15} aria-hidden="true" /> Voir la fiche</button>}
                </li>
              );
            })}
          </ul>
          {filtered.length > visibleCount && <button type="button" className={`btn btn-subtle ${styles.more}`} onClick={() => setVisibleCount(previous => previous + pageSize)}>Afficher plus</button>}
        </>
      )}
    </section>
  );
}
