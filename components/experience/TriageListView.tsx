"use client";

import { useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { 
  Phone, Mail, Calendar, User, Eye, UserCheck, UserMinus, Bell,
  AlertTriangle, CheckCircle2, ShieldCheck, Clock, UserPlus, PhoneCall,
  Home, Trash2, Search, X, MoreHorizontal, Edit3, MessageSquare,
  PhoneMissed, RotateCcw, CalendarClock, Check
} from "lucide-react";
import CustomSelect from "@/components/ui/CustomSelect";
import { assignedCounselorId, resolveAssignedCounselor } from "@/lib/counselor-assignment";
import { formatNotificationDate, formatReminderTimestamp, getReminderEligibility, reminderHistoryKey, toGuestNotificationTarget } from "@/lib/counselor-whatsapp-notifications";
import { formatFollowupMotif, formatRetryBadge } from "@/lib/followup-queue";
import styles from "./TriageListView.module.css";

export interface CounselorOption {
  id: string;
  display_name: string;
  email: string;
  phone?: string;
}

interface TriageListViewProps {
  mode: "unassigned" | "my_assignments" | "my_retries" | "my_closed" | "completed" | "retired" | "all_guests" | "reminders";
  guests: any[];
  counselors: CounselorOption[];
  today?: string;
  onAssign?: (guestId: string, counselorId: string | null) => Promise<void>;
  onOpenVoirPlus: (guest: any) => void;
  onOpenConserver?: (guest: any) => void;
  onOpenEnSuivi?: (guest: any) => void;
  onOpenRetirer?: (guest: any) => void;
  onLogFailedAttempt?: (guest: any) => void;
  onScheduleRetry?: (guest: any, day: string | null) => void;
  onReopenGuest?: (guest: any) => void;
  onOpenCrWhatsApp?: (guest: any) => void;
  onNotifyCounselorWhatsApp?: (guest: any, counselor: CounselorOption, type: "assignment" | "reminder") => void;
  latestReminderByGuest?: Record<string, string>;
  latestReminderActorByGuest?: Record<string, string>;
  reminderHistoryLoading?: boolean;
  reminderHistoryAvailable?: boolean;
  onDeleteGuest?: (guestId: string) => Promise<void>;
  onEditGuest?: (guest: any) => void;
  isLeader?: boolean;
  followup?: boolean;
}

const formatDisplayDate = (d?: string) => {
  if (!d) return "—";
  try {
    const parts = d.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
    }
    return d;
  } catch {
    return d;
  }
};

const MOTIF_LABELS: Record<string, string> = {
  ne_decroche_pas: "Ne décroche pas",
  faux_numero: "Faux numéro",
  numero_errone: "Numéro erroné",
  pas_de_numero: "Pas de numéro",
  autre_eglise: "Persévère ailleurs",
  pas_interesse: "Ne souhaite plus être contacté",
  demenagement: "Déménagement",
  retire_depuis_mes_ames: "Retiré du suivi",
  autre: "Autre motif"
};

function parseRetiredComment(raw?: string): { humanNote: string; lastCall: string } {
  if (!raw) return { humanNote: "", lastCall: "" };

  // 1. Strip technical bracket metadata tags [TAG:value] or [TAG]
  const text = raw
    .replace(/\[[A-Za-z0-9_]+:[^\]]*\]/gi, " ")
    .replace(/\[(?:FAUX_NUMERO|PAS_DE_NUMERO|NE_DECROCHE_PAS|A_CONTACTER)\]/gi, " ")
    .replace(/Retir[ée] directement depuis l'onglet Mes [âa]mes/gi, " ")
    .trim();

  // 2. Identify automated call and email events
  const callRegex = /(?:Appel tenté le \d{1,2}\/\d{1,2}\/\d{2,4}[^)]*\)|Contact établi\s*\([^)]*\)|Contact établi par e-mail le \d{1,2}\/\d{1,2}\/\d{2,4}|Appel abouti le \d{1,2}\/\d{1,2}\/\d{2,4})/gi;

  const matches = text.match(callRegex);
  let lastCall = "";
  if (matches && matches.length > 0) {
    const reversed = [...matches].reverse();
    const contactEvent = reversed.find(m => /contact établi/i.test(m)) || reversed[0];
    lastCall = contactEvent.trim();
  }

  // 3. Remove automated call snippets to isolate genuine human note
  let humanNote = text
    .replace(callRegex, " ")
    .replace(/\s+/g, " ")
    .trim();

  // If humanNote contains only punctuation or whitespace, clear it
  if (/^[\s,;.:!?-]+$/.test(humanNote)) {
    humanNote = "";
  } else {
    humanNote = humanNote.replace(/^[\s,;:]+/, "").trim();
  }

  return { humanNote, lastCall };
}

export default function TriageListView({
  mode,
  guests,
  counselors,
  today = "",
  onAssign,
  onOpenVoirPlus,
  onOpenConserver,
  onOpenEnSuivi,
  onOpenRetirer,
  onLogFailedAttempt,
  onScheduleRetry,
  onReopenGuest,
  onOpenCrWhatsApp,
  onNotifyCounselorWhatsApp,
  latestReminderByGuest = {},
  latestReminderActorByGuest = {},
  reminderHistoryLoading = false,
  reminderHistoryAvailable = true,
  onDeleteGuest,
  onEditGuest,
  isLeader = false,
  followup = false
}: TriageListViewProps) {
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [activeMenuGuestId, setActiveMenuGuestId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!activeMenuGuestId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveMenuGuestId(null);
      }
    };

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      // Do not close if clicking inside CustomSelect popup / dropdown, or inside the panel or trigger
      if (
        target.closest?.('[role="listbox"]') ||
        target.closest?.(`.${styles.rowToolsPanel}`) ||
        target.closest?.(`.${styles.btnActionsTrigger}`)
      ) {
        return;
      }
      setActiveMenuGuestId(null);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [activeMenuGuestId]);

  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
  const query = normalize(search.trim());
  const visibleGuests = guests.filter(guest => normalize([guest.firstName, guest.lastName, guest.phone, guest.email].filter(Boolean).join(" ")).includes(query));

  const counselorSelectOptions = useMemo(() => [
    { value: "", label: "— Sélectionner un conseiller —" },
    ...counselors.map(c => ({
      value: c.id,
      label: c.display_name || c.email
    }))
  ], [counselors]);

  const handleSelectCounselor = async (guestId: string, counselorId: string) => {
    if (!onAssign) return;
    setAssigningId(guestId);
    try {
      await onAssign(guestId, counselorId || null);
      setActiveMenuGuestId(current => (current === guestId ? null : current));
    } finally {
      setAssigningId(null);
    }
  };

  const counselorNameMap = useMemo(() => {
    const map = new Map<string, string>();
    counselors.forEach(c => map.set(c.id, c.display_name || c.email));
    return map;
  }, [counselors]);

  if (guests.length === 0) {
    return (
      <div className={`${styles.emptyState} ${followup ? styles.followupEmpty : ""}`}>
        <div className={styles.emptyIcon}>
          {mode === "unassigned" && <ShieldCheck size={26} />}
          {mode === "my_assignments" && <UserCheck size={26} />}
          {mode === "my_retries" && <CalendarClock size={26} />}
          {(mode === "completed" || mode === "my_closed") && <CheckCircle2 size={26} />}
          {mode === "retired" && <Clock size={26} />}
          {mode === "all_guests" && <User size={26} />}
          {mode === "reminders" && <Bell size={26} />}
        </div>
        <h3 className={styles.emptyTitle}>
          {mode === "unassigned" && "Aucun invité en attente d'affectation"}
          {mode === "my_assignments" && "Personne à contacter pour le moment"}
          {mode === "my_retries" && "Aucune personne à recontacter"}
          {mode === "my_closed" && "Aucun accompagnement terminé"}
          {mode === "completed" && "Aucune personne fidélisée pour le moment"}
          {mode === "retired" && "Aucune personne dans Sans suite"}
          {mode === "all_guests" && "Aucun invité trouvé"}
          {mode === "reminders" && "Aucune relance à afficher"}
        </h3>
        <p className={styles.emptySubtitle}>
          {mode === "unassigned" && "Tous les nouveaux arrivants sont affectés."}
          {mode === "my_assignments" && "Tous vos nouveaux invités ont déjà été contactés ou placés dans À recontacter."}
          {mode === "my_retries" && "Les personnes marquées « À recontacter » et les rappels programmés échus apparaissent ici."}
          {mode === "my_closed" && "L’historique des suivis terminés et dossiers sans suite apparaît ici."}
          {mode === "completed" && "Les suivis ouverts et terminés sont inclus."}
          {mode === "retired" && "Aucun dossier clôturé."}
          {mode === "all_guests" && "Aucun invité pour ces critères."}
          {mode === "reminders" && "Aucune relance en attente."}
        </p>
      </div>
    );
  }

  return (
    <div className={`${styles.container} ${followup ? styles.followup : mode === "all_guests" || mode === "reminders" ? styles.guestDirectory : ""}`} data-mode={mode}>
      {(followup || mode !== "all_guests") && (
        <div className={styles.searchToolbar}>
          <div className={styles.searchField}>
            <Search size={18} aria-hidden="true" className={styles.searchIcon} />
            <input
              type="text"
              aria-label="Rechercher par nom, téléphone ou e-mail"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Nom, téléphone ou e-mail…"
              autoComplete="off"
            />
            {search && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setSearch("")}
                aria-label="Effacer la recherche"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <span className={styles.searchResultBadge} data-empty={followup && !query} role="status">
            {(!followup || query) && `${visibleGuests.length} résultat${visibleGuests.length === 1 ? "" : "s"}`}
          </span>
        </div>
      )}
      {/* Summary info banner */}
      <div className={styles.summaryBanner} hidden={followup || mode === "all_guests"}>
        <div className={styles.summaryText}>
          {mode === "unassigned" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> invité{guests.length > 1 ? "s" : ""} non affecté{guests.length > 1 ? "s" : ""} (classés du plus récent au plus ancien)
            </>
          )}
          {mode === "my_assignments" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> personne{guests.length > 1 ? "s" : ""} à contacter pour premier échange et qualification
            </>
          )}
          {mode === "my_retries" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> personne{guests.length > 1 ? "s" : ""} à recontacter
            </>
          )}
          {mode === "my_closed" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> dossier{guests.length > 1 ? "s" : ""} clôturé{guests.length > 1 ? "s" : ""} (suivis terminés et sans suite)
            </>
          )}
          {mode === "completed" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> personne{guests.length > 1 ? "s" : ""} fidélisée{guests.length > 1 ? "s" : ""}
            </>
          )}
          {mode === "retired" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> dossier{guests.length > 1 ? "s" : ""} sans suite clôturé{guests.length > 1 ? "s" : ""}
            </>
          )}
          {mode === "all_guests" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> invité{guests.length > 1 ? "s" : ""} enregistré{guests.length > 1 ? "s" : ""} (supervision globale)
            </>
          )}
          {mode === "reminders" && (
            <>
              <span className={styles.summaryHighlight}>{guests.length}</span> personne{guests.length > 1 ? "s" : ""} affectée{guests.length > 1 ? "s" : ""} · l’envoi reste manuel et la date de dernière relance est affichée sur chaque fiche
            </>
          )}
        </div>
      </div>

      {/* Cards list */}
      <div className={styles.cardsGrid}>
        {visibleGuests.length === 0 && <div className={styles.emptyState}><h3 className={styles.emptyTitle}>Aucun résultat pour cette recherche</h3><p className={styles.emptySubtitle}>Essayez un autre nom, téléphone ou e-mail.</p><button type="button" className={styles.btnVoirPlus} onClick={() => setSearch("")}>Effacer la recherche</button></div>}
        {visibleGuests.map((g) => {
          const initials = `${(g.firstName || "")[0] || ""}${(g.lastName || "")[0] || ""}`.toUpperCase() || "IN";
          const primaryContact = g.phone ? g.phone : g.email ? g.email : null;
          const isPhone = Boolean(g.phone);
          const completed = g.suiviTermine || g.motifRetrait === "suivi_termine";
          const motifLabel = mode === "completed"
            ? (completed ? "Fidélisé · suivi terminé" : "Fidélisé · suivi ouvert")
            : mode === "my_closed"
              ? (completed ? "Suivi terminé" : `Sans suite · ${formatFollowupMotif(g.motifRetrait)}`)
              : (g.motifRetrait ? (MOTIF_LABELS[g.motifRetrait] || g.motifRetrait) : (g.raisonEchec || "Sans suite"));
          const retiredByName = g.retirePar ? (counselorNameMap.get(g.retirePar) || "Conseiller") : null;
          const retryBadge = mode === "my_retries" && today ? formatRetryBadge(g.retryOn, today) : null;

          return (
            <div key={g.id} className={styles.card}>
              <div className={styles.personMain}>
                <div className={styles.avatarCircle} aria-hidden="true">{initials}</div>
                <div className={styles.infoWrap}>
                  <div className={styles.nameRow}>
                    <span className={styles.personFullName}>
                      {g.civility} {g.firstName} {g.lastName}
                    </span>
                    {!followup && g.age && <span className={styles.badgeAge}>{g.age}</span>}
                    {mode === "my_assignments" && g.toContactAgain && (
                      <span className={styles.badgeInFollowup}>Mise à jour suivi</span>
                    )}
                    {mode === "my_retries" && (
                      <>
                        <span className={retryBadge?.overdue ? styles.badgeMotif : styles.badgeRetry}>
                          <Bell size={12} /> {retryBadge ? retryBadge.label : "À recontacter"}
                        </span>
                        {g.appelAbouti && (
                          <span className={styles.badgeInFollowup}>En suivi</span>
                        )}
                      </>
                    )}
                    {(mode === "retired" || mode === "completed" || mode === "my_closed") && (
                      <span className={(mode === "completed" || (mode === "my_closed" && completed)) ? styles.badgeCompleted : styles.badgeMotif}>
                        {(mode === "completed" || (mode === "my_closed" && completed)) ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />} {motifLabel}
                      </span>
                    )}
                  </div>
                    {(mode === "all_guests" || mode === "reminders") && (
                      <div className={styles.directoryBadges}>
                        {g.famille_disciple && g.famille_disciple !== "AUCUNE" && (
                          <span className={styles.badgeFamily}>
                            <Home size={12} /> {g.famille_disciple}
                          </span>
                        )}
                        {(() => {
                          const counselorName = g.assigned_to 
                            ? (counselorNameMap.get(g.assigned_to) || g.responsible || "") 
                            : (g.responsible && g.responsible !== "Non assigné" ? g.responsible : "");
                          const counselorFirstName = counselorName ? counselorName.trim().split(" ")[0] : "";
                          return counselorFirstName ? (
                            <span className={styles.badgeCounselor} title={`Conseiller : ${counselorName}`}>
                              <UserCheck size={12} /> <span>{counselorFirstName}</span>
                            </span>
                          ) : (
                            <span className={styles.badgeUnassigned}>
                              <UserPlus size={12} /> À affecter
                            </span>
                          );
                        })()}
                      </div>
                    )}

                  <div className={styles.metaRow}>
                    <span className={styles.metaItem}>
                      <Calendar size={13} /> Arrivé(e) le {formatDisplayDate(g.arrivalDate)}
                    </span>

                    {mode === "reminders" && (
                      <span className={styles.metaItem}>
                        <UserCheck size={13} /> Affecté(e) le {formatNotificationDate(g.assignedAt || g.arrivalDate)}{!g.assignedAt && g.arrivalDate ? " · estimé" : ""}
                      </span>
                    )}

                    {primaryContact && (
                      <span className={styles.metaItem}>
                        {isPhone ? <Phone size={13} /> : <Mail size={13} />}
                        {isPhone ? (
                          <a href={`tel:${primaryContact.replace(/\s+/g, "")}`} className={styles.contactLink}>
                            {primaryContact}
                          </a>
                        ) : (
                          <a href={`mailto:${primaryContact}`} className={styles.contactLink}>
                            {primaryContact}
                          </a>
                        )}
                      </span>
                    )}

                    {(mode === "retired" || (mode === "completed" && completed)) && retiredByName && (
                      <span className={styles.metaItem}>
                        <User size={13} /> {mode === "completed" ? "Suivi terminé par" : "Retiré par"} {retiredByName}
                      </span>
                    )}
                  </div>

                  {/* Comment snippet and call history in retired/closed mode */}
                  {(mode === "retired" || mode === "completed" || mode === "my_closed") && (() => {
                    const { humanNote, lastCall } = parseRetiredComment(g.commentaireSuivi);
                    if (!humanNote && !lastCall) return null;
                    return (
                      <div className={styles.retiredFeedbackWrap}>
                        {humanNote && (
                          <div className={styles.reportSnippet}>
                            &ldquo;{humanNote}&rdquo;
                          </div>
                        )}
                        {lastCall && (
                          <div className={styles.callSnippet}>
                            <PhoneCall size={12} className={styles.callIcon} />
                            <span>Dernier échange : {lastCall}</span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Actions based on mode */}
              <div className={styles.actionsWrap}>
                {mode === "unassigned" && (
                  <>
                    <div className={styles.assignSelectTrigger}>
                      <CustomSelect
                        size="sm"
                        value={g.assigned_to || ""}
                        onChange={(val) => handleSelectCounselor(g.id, val)}
                        disabled={assigningId === g.id}
                        placeholder={assigningId === g.id ? "Affectation..." : "Affecter à..."}
                        ariaLabel={`Affecter ${g.firstName} ${g.lastName} à un conseiller`}
                        options={counselorSelectOptions}
                        searchable={true}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Voir la fiche
                    </button>
                  </>
                )}

                {mode === "my_assignments" && (
                  <>
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Fiche
                    </button>
                    {g.toContactAgain && onOpenEnSuivi ? (
                      <button
                        type="button"
                        className={styles.btnConserver}
                        onClick={() => onOpenEnSuivi(g)}
                        title="Ouvrir la fiche de suivi complète pour la mettre à jour"
                      >
                        <Edit3 size={14} /> Mettre à jour
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.btnConserver}
                        onClick={() => onOpenConserver && onOpenConserver(g)}
                        title="Ouvrir le compte rendu d’appel (Appel abouti, À recontacter ou Sans suite)"
                      >
                        <UserCheck size={14} /> Faire le CR
                      </button>
                    )}
                  </>
                )}

                {mode === "my_retries" && (
                  <>
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Fiche
                    </button>
                    {!g.appelAbouti ? (
                      <button
                        type="button"
                        className={styles.btnConserver}
                        onClick={() => onOpenConserver && onOpenConserver(g)}
                        title="Ouvrir le compte rendu d’appel"
                      >
                        <UserCheck size={14} /> Faire le CR
                      </button>
                    ) : (
                      <>
                        {onOpenEnSuivi && (
                          <button
                            type="button"
                            className={styles.btnVoirPlus}
                            onClick={() => onOpenEnSuivi(g)}
                            title="Ouvrir la fiche de suivi complète"
                          >
                            <Edit3 size={14} /> Suivi
                          </button>
                        )}
                        {onScheduleRetry && (
                          <input
                            type="date"
                            min={today || undefined}
                            value={g.retryOn || ""}
                            aria-label={`Date pour recontacter ${g.firstName} ${g.lastName}`}
                            className={styles.retryDateInput}
                            onChange={e => onScheduleRetry(g, e.target.value || null)}
                          />
                        )}
                        {onScheduleRetry && (
                          <button
                            type="button"
                            className={styles.btnConserver}
                            onClick={() => onScheduleRetry(g, null)}
                            title="Marquer le rappel comme effectué et retourner dans En suivi"
                          >
                            <Check size={14} /> Rappel fait
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}

                {mode === "my_closed" && (
                  <>
                    {onReopenGuest && (
                      <button
                        type="button"
                        className={styles.btnConserver}
                        onClick={() => onReopenGuest(g)}
                        title="Réactiver cet accompagnement"
                      >
                        <RotateCcw size={14} /> Réactiver
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Voir la fiche
                    </button>
                  </>
                )}

                {mode === "retired" && (
                  <>
                    {isLeader && onAssign && (
                      <div className={styles.assignSelectTrigger}>
                        <CustomSelect
                          size="sm"
                          value=""
                          onChange={(val) => handleSelectCounselor(g.id, val)}
                          disabled={assigningId === g.id}
                          placeholder={assigningId === g.id ? "Réaffectation..." : "Réaffecter à..."}
                          ariaLabel={`Réaffecter ${g.firstName} ${g.lastName} à un conseiller`}
                          options={counselorSelectOptions}
                          searchable={true}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Voir la fiche
                    </button>
                  </>
                )}

                {mode === "completed" && (
                  <>
                    {onOpenCrWhatsApp && (
                      <button
                        type="button"
                        className={styles.btnWhatsAppCr}
                        onClick={() => onOpenCrWhatsApp(g)}
                        title="Générer le CR d'appel WhatsApp"
                      >
                        <MessageSquare size={14} /> CR WhatsApp
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.btnVoirPlus}
                      onClick={() => onOpenVoirPlus(g)}
                      title="Voir les informations saisies au formulaire"
                    >
                      <Eye size={14} /> Voir la fiche
                    </button>
                  </>
                )}

                {(mode === "all_guests" || mode === "reminders") && (
                  <>
                    {onNotifyCounselorWhatsApp && (() => {
                      if (reminderHistoryLoading) return null;
                      const c = resolveAssignedCounselor(g, counselors);
                      if (!c) return null;
                      if (!c.id) {
                        return <span className={styles.whatsappReminderStatus} title="Aucun profil conseiller ne permet de rattacher cette relance à son historique.">Profil conseiller manquant</span>;
                      }
                      const historyKey = reminderHistoryKey(g.id, c.id);
                      const lastReminder = latestReminderByGuest[historyKey];
                      const lastReminderActor = latestReminderActorByGuest[historyKey];
                      const readiness = getReminderEligibility(toGuestNotificationTarget({
                        ...g,
                        lastReminderSentAt: lastReminder,
                        lastReminderSentBy: lastReminderActor
                      }));
                      return (
                        <>
                          {reminderHistoryAvailable && lastReminder && (
                            <span className={styles.whatsappReminderStatus}>
                              Relancé le {formatReminderTimestamp(lastReminder)}{lastReminderActor ? ` · ${lastReminderActor}` : ""}
                            </span>
                          )}
                          {readiness.eligible ? (
                            <button
                              type="button"
                              className={styles.btnWhatsAppCr}
                              onClick={() => onNotifyCounselorWhatsApp(g, c, "reminder")}
                              title="Préparer une relance WhatsApp"
                            >
                              <MessageSquare size={14} /> Relancer
                            </button>
                          ) : null}
                        </>
                      );
                    })()}
                    <button type="button" className={styles.btnVoirPlus} onClick={() => onOpenVoirPlus(g)}>
                      <Eye size={15} /> Voir la fiche
                    </button>
                    {isLeader && onEditGuest && (
                      <button
                        type="button"
                        className={styles.btnEdit}
                        onClick={() => onEditGuest(g)}
                        title="Modifier les informations du formulaire"
                      >
                        <Edit3 size={14} /> Modifier
                      </button>
                    )}
                    {((isLeader && onAssign) || onDeleteGuest || (isLeader && onEditGuest)) && (() => {
                      const isMenuOpen = activeMenuGuestId === g.id;
                      const panelBody = (
                        <>
                          <div className={styles.mobileDragHandle} aria-hidden="true" />
                          <div className={styles.panelHeader}>
                            <div className={styles.panelTitle}>
                              <strong>Actions rapides</strong>
                              <small>{g.firstName} {g.lastName}</small>
                            </div>
                            <button
                              type="button"
                              className={styles.panelCloseBtn}
                              onClick={() => setActiveMenuGuestId(null)}
                              title="Fermer"
                              aria-label="Fermer"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          <div className={styles.panelContent}>
                            {isLeader && onEditGuest && (
                              <button
                                type="button"
                                className={styles.btnEditTool}
                                onClick={() => {
                                  setActiveMenuGuestId(null);
                                  onEditGuest(g);
                                }}
                              >
                                <Edit3 size={15} /> Modifier le formulaire
                              </button>
                            )}

                            {isLeader && onAssign && (
                              <div className={styles.assignmentField}>
                                <span>Conseiller en charge</span>
                                <CustomSelect
                                  size="sm"
                                  value={assignedCounselorId(g, counselors) || ""}
                                  onChange={(val) => handleSelectCounselor(g.id, val)}
                                  disabled={assigningId === g.id}
                                  placeholder={assigningId === g.id ? "Affectation en cours..." : "Choisir un conseiller"}
                                  options={counselorSelectOptions}
                                  searchable
                                />
                              </div>
                            )}

                            {onDeleteGuest && (
                              <button
                                type="button"
                                className={styles.btnDelete}
                                onClick={() => {
                                  setActiveMenuGuestId(null);
                                  onDeleteGuest(g.id);
                                }}
                              >
                                <Trash2 size={15} /> Supprimer définitivement
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            className={styles.mobileCloseBtn}
                            onClick={() => setActiveMenuGuestId(null)}
                          >
                            Fermer
                          </button>
                        </>
                      );

                      return (
                        <div className={`${styles.rowTools} ${isMenuOpen ? styles.rowToolsOpen : ""}`}>
                          <button
                            type="button"
                            className={`${styles.btnActionsTrigger} ${isMenuOpen ? styles.btnActionsTriggerActive : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuGuestId(isMenuOpen ? null : g.id);
                            }}
                            aria-expanded={isMenuOpen}
                            aria-haspopup="dialog"
                            aria-label={`Actions pour ${g.firstName} ${g.lastName}`}
                            title="Options et actions"
                          >
                            <MoreHorizontal size={18} />
                            <span>Actions</span>
                          </button>

                          {isMenuOpen && typeof document !== "undefined" && createPortal(
                            <div
                              className={styles.modalOverlay}
                              onClick={() => setActiveMenuGuestId(null)}
                              aria-hidden="true"
                            >
                              <div
                                className={styles.rowToolsPanel}
                                role="dialog"
                                aria-modal="true"
                                aria-label={`Actions pour ${g.firstName} ${g.lastName}`}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {panelBody}
                              </div>
                            </div>,
                            document.body
                          )}
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
