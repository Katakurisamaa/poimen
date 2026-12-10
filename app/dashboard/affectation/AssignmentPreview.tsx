"use client";

import { useMemo, useState } from "react";
import { Calendar, CircleAlert, Loader2, UserCheck } from "lucide-react";
import TriageListView, { type CounselorOption } from "@/components/experience/TriageListView";
import CustomSelect from "@/components/ui/CustomSelect";
import type { AssignmentShareDateBasis } from "@/lib/assignment-history";
import styles from "./AssignmentSharing.module.css";

interface AssignedGuest {
  assigned_to?: string | null;
  responsible: string;
}

interface Props<Guest extends AssignedGuest> {
  fromDate: string;
  throughDate: string;
  dateBasis: AssignmentShareDateBasis;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  guests: Guest[];
  counselors: CounselorOption[];
  onOpenGuest: (guest: Guest) => void;
}

const allCounselors = { value: "all", label: "Tous les conseillers" };

export default function AssignmentPreview<Guest extends AssignedGuest>({
  fromDate,
  throughDate,
  dateBasis,
  loading,
  error,
  onRetry,
  guests,
  counselors,
  onOpenGuest,
}: Props<Guest>) {
  const [selection, setSelection] = useState(allCounselors);
  const groups = useMemo(() => {
    const byCounselor = new Map<string, { label: string; guests: Guest[] }>();
    const byName = new Map<string, string | null>();
    for (const counselor of counselors) {
      const value = `id:${counselor.id}`;
      const name = counselor.display_name?.trim();
      byCounselor.set(value, { label: name || counselor.email || "Conseiller", guests: [] });
      if (name) {
        const key = name.toLocaleLowerCase("fr");
        byName.set(key, byName.has(key) ? null : value);
      }
    }
    for (const guest of guests) {
      const name = guest.responsible?.trim();
      const key = name?.toLocaleLowerCase("fr") || "";
      // Older records may only have a name. Keep ambiguous names separate from profile IDs.
      const value = guest.assigned_to ? `id:${guest.assigned_to}` : (byName.get(key) || `name:${key}`);
      let group = byCounselor.get(value);
      if (!group) {
        group = { label: name && key !== "non assigné" ? name : "Conseiller", guests: [] };
        byCounselor.set(value, group);
      }
      group.guests.push(guest);
    }
    return byCounselor;
  }, [counselors, guests]);

  const showAll = selection.value === allCounselors.value;
  const selectedGroup = groups.get(selection.value);
  const options = Array.from(groups, ([value, group]) => ({
    value,
    label: group.label,
    badge: group.guests.length.toLocaleString("fr-BE"),
  }));
  if (!showAll && !selectedGroup) {
    options.push({ ...selection, badge: "0" });
  }
  options.sort((a, b) => a.label.localeCompare(b.label, "fr"));

  const visibleGuests = showAll ? guests : (selectedGroup?.guests ?? []);
  const count = visibleGuests.length;
  const countLabel = `${count.toLocaleString("fr-BE")} invité${count === 1 ? " affecté" : "s affectés"}`;

  const emptyMessage = !fromDate || !throughDate
    ? `Choisissez une date ou une période ${dateBasis === "assignment" ? "d’affectation" : "d’arrivée"}.`
    : fromDate > throughDate
      ? "La date de début doit être antérieure ou égale à la date de fin."
      : "";
  const showResults = !emptyMessage && !loading && !error;

  return (
    <section className={styles.preview} aria-label="Aperçu des affectations">
      <header className={styles.previewHeader}>
        <h2>Aperçu des affectations</h2>
        {showResults && <span role="status">{countLabel}</span>}
      </header>
      {showResults && options.length > 0 && (
        <div className={`${styles.field} ${styles.previewFilter}`}>
          <span>Conseiller</span>
          <CustomSelect
            ariaLabel={`Filtrer les affectations par conseiller (${selectedGroup?.label || selection.label})`}
            value={selection.value}
            onChange={value => setSelection(options.find(option => option.value === value) || allCounselors)}
            options={[allCounselors, ...options]}
            searchable={options.length >= 6}
            messages={{ search: "Rechercher un conseiller…", clearSearch: "Effacer la recherche", noResults: "Aucun conseiller trouvé" }}
          />
        </div>
      )}
      {error ? (
        <div className="people-empty" style={{ padding: "32px 16px" }}>
          <CircleAlert size={26} aria-hidden="true" />
          <p role="alert">{error}</p>
          <button type="button" className="btn btn-subtle btn-sm" onClick={onRetry}>Réessayer</button>
        </div>
      ) : !showResults || count === 0 ? (
        <div className="people-empty" style={{ padding: "32px 16px" }}>
          {emptyMessage ? <Calendar size={26} aria-hidden="true" /> : loading ? <Loader2 size={26} className="animate-spin" aria-hidden="true" /> : <UserCheck size={26} aria-hidden="true" />}
          <p>{emptyMessage || (loading ? "Chargement des affectations…" : showAll ? "Aucun invité affecté pour cette période." : "Aucun invité affecté à ce conseiller pour cette période.")}</p>
        </div>
      ) : (
        <TriageListView
          key={`${fromDate}-${throughDate}-${selection.value}`}
          followup
          mode="all_guests"
          guests={visibleGuests}
          counselors={counselors}
          onOpenVoirPlus={onOpenGuest}
        />
      )}
    </section>
  );
}
