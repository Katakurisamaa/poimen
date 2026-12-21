"use client";

import { useMemo, useState } from "react";
import { Calendar, CircleAlert, UserCheck } from "lucide-react";
import PoimenLoader from "@/components/brand/PoimenLoader";
import TriageListView, { type CounselorOption } from "@/components/experience/TriageListView";
import CustomSelect from "@/components/ui/CustomSelect";
import type { AssignmentShareDateBasis } from "@/lib/assignment-history";
import { assignedCounselorId, legacyCounselorName } from "@/lib/counselor-assignment";
import styles from "./AssignmentSharing.module.css";

interface AssignedGuest {
  id: string;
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
  onAssign?: (guestId: string, counselorId: string | null) => Promise<void>;
  isLeader?: boolean;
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
  onAssign,
  isLeader = false,
}: Props<Guest>) {
  const [selection, setSelection] = useState(allCounselors);
  const uniqueGuests = useMemo(() => {
    const seen = new Set<string>();
    return guests.filter(guest => {
      if (seen.has(guest.id)) return false;
      seen.add(guest.id);
      return true;
    });
  }, [guests]);

  const groups = useMemo(() => {
    const byCounselor = new Map<string, { label: string; guests: Guest[] }>();
    for (const counselor of counselors) {
      const value = `id:${counselor.id}`;
      const name = counselor.display_name?.trim();
      if (!byCounselor.has(value)) {
        byCounselor.set(value, { label: name || counselor.email || "Conseiller", guests: [] });
      }
    }
    for (const guest of uniqueGuests) {
      const name = legacyCounselorName(guest.responsible);
      const id = assignedCounselorId(guest, counselors);
      const value = id ? `id:${id}` : `name:${name.toLocaleLowerCase("fr")}`;
      let group = byCounselor.get(value);
      if (!group) {
        group = { label: name || "Conseiller", guests: [] };
        byCounselor.set(value, group);
      }
      group.guests.push(guest);
    }
    return byCounselor;
  }, [counselors, uniqueGuests]);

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

  const visibleGuests = showAll ? uniqueGuests : (selectedGroup?.guests ?? []);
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
            options={[{ ...allCounselors, badge: uniqueGuests.length.toLocaleString("fr-BE") }, ...options]}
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
          {emptyMessage ? <Calendar size={26} aria-hidden="true" /> : loading ? <PoimenLoader size="md" ariaLabel="Chargement des affectations…" /> : <UserCheck size={26} aria-hidden="true" />}
          <p>{emptyMessage || (loading ? "Chargement des affectations…" : showAll ? "Aucun invité affecté pour cette période." : "Aucun invité affecté à ce conseiller pour cette période.")}</p>
        </div>
      ) : (
        <TriageListView
          key={`${fromDate}-${throughDate}-${selection.value}`}
          followup
          mode="all_guests"
          guests={visibleGuests}
          counselors={counselors}
          onAssign={onAssign}
          onOpenVoirPlus={onOpenGuest}
          isLeader={isLeader}
        />
      )}
    </section>
  );
}
