"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, MessageCircle, Send, Copy, Check, RotateCcw, Phone, Bell, Info, Clock, AlertTriangle } from "lucide-react";
import {
  buildCounselorWhatsAppUrl,
  generateAssignmentNotificationMessage,
  generateReminderNotificationMessage,
  formatReminderTimestamp,
  getReminderEligibility,
  isValidWhatsAppPhone,
  type GuestNotificationTarget
} from "@/lib/counselor-whatsapp-notifications";
import styles from "./CounselorNotificationWhatsAppModal.module.css";

const MAX_REMINDER_BATCH_SIZE = 8;

export interface CounselorNotificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  counselor: {
    id?: string;
    name: string;
    phone?: string;
    email?: string;
  } | null;
  guests: GuestNotificationTarget[];
  initialType?: "assignment" | "reminder";
  reminderHistoryAvailable?: boolean;
  onRecordReminderSent?: (guestIds: string[], counselorId: string) => Promise<{ success: boolean; error?: string }>;
}

function renderWhatsAppPreview(message: string) {
  return message.split(/(\*[^*\n]+\*)/g).map((part, index) => {
    if (part.startsWith("*") && part.endsWith("*")) {
      return <strong key={index}>{part.slice(1, -1)}</strong>;
    }
    return <span key={index}>{part}</span>;
  });
}

export default function CounselorNotificationWhatsAppModal({
  isOpen,
  onClose,
  counselor,
  guests,
  initialType = "assignment",
  reminderHistoryAvailable = true,
  onRecordReminderSent
}: CounselorNotificationModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isReminder = initialType === "reminder";
  const [phone, setPhone] = useState(counselor?.phone || "");
  const [selectedGuestIds, setSelectedGuestIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [whatsAppOpened, setWhatsAppOpened] = useState(false);
  const [savingReminder, setSavingReminder] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedReminder, setSavedReminder] = useState(false);

  const guestSignature = guests.map(guest => `${guest.id}:${guest.lastReminderSentAt || ""}`).join("|");
  const eligibleGuests = useMemo(
    () => isReminder
      ? guests
        .filter(guest => getReminderEligibility(guest).eligible)
        .sort((a, b) => (a.lastReminderSentAt || "").localeCompare(b.lastReminderSentAt || "")
          || (getReminderEligibility(a).referenceDate || "9999").localeCompare(getReminderEligibility(b).referenceDate || "9999"))
      : guests,
    [guests, isReminder]
  );

  useEffect(() => {
    if (!isOpen) return;
    setSelectedGuestIds(isReminder
      ? eligibleGuests.slice(0, MAX_REMINDER_BATCH_SIZE).map(guest => guest.id)
      : guests.map(guest => guest.id));
    setPhone(counselor?.phone || "");
    setWhatsAppOpened(false);
    setSaveError("");
    setSavedReminder(false);
  }, [isOpen, guestSignature, initialType, counselor?.id, counselor?.phone, eligibleGuests, guests, isReminder]);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )).filter(element => element.offsetParent !== null);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [isOpen]);

  const baseUrl = useMemo(() => typeof window === "undefined" ? "https://poimen.app" : window.location.origin, []);
  const selectedGuests = useMemo(
    () => guests
      .filter(guest => selectedGuestIds.includes(guest.id))
      .sort((a, b) => (a.assignedAt || a.arrivalDate || "9999").localeCompare(b.assignedAt || b.arrivalDate || "9999")),
    [guests, selectedGuestIds]
  );
  const selectionKey = selectedGuests
    .map(guest => `${guest.id}:${guest.name}:${guest.assignedAt || guest.arrivalDate || ""}:${guest.lastCallAttemptAt || ""}`)
    .sort()
    .join(",");
  const draftKey = `${initialType}:${counselor?.id || ""}:${counselor?.name || ""}:${selectionKey}`;
  const defaultMessage = useMemo(() => {
    if (!counselor || selectedGuests.length === 0) return "";
    const params = { counselorName: counselor.name, guests: selectedGuests, baseUrl };
    return isReminder
      ? generateReminderNotificationMessage(params)
      : generateAssignmentNotificationMessage(params);
  }, [counselor, selectedGuests, isReminder, baseUrl]);
  const customMessage = drafts[draftKey] ?? defaultMessage;
  const hasCustomDraft = customMessage !== defaultMessage;
  const validPhone = isValidWhatsAppPhone(phone);

  if (!isOpen || !counselor || typeof document === "undefined") return null;

  const initials = counselor.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join("") || "C";
  const hasEligibleGuest = eligibleGuests.length > 0;
  const historyDisabled = isReminder && !reminderHistoryAvailable;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(customMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setSaveError("La copie automatique est indisponible. Sélectionne le texte pour le copier.");
    }
  };

  const handleOpenWhatsApp = () => {
    if (!customMessage.trim()) return;
    const whatsappWindow = window.open(buildCounselorWhatsAppUrl(phone, customMessage), "_blank");
    if (!whatsappWindow) {
      setSaveError("WhatsApp n'a pas pu s'ouvrir. Autorise l'ouverture de cette fenêtre puis réessaie.");
      return;
    }
    whatsappWindow.opener = null;
    setWhatsAppOpened(true);
    setSaveError("");
  };

  const handleMarkAsSent = async () => {
    if (!onRecordReminderSent || !counselor.id || selectedGuests.length === 0 || savingReminder) return;
    setSavingReminder(true);
    setSaveError("");
    try {
      const result = await onRecordReminderSent(selectedGuests.map(guest => guest.id), counselor.id);
      if (!result.success) {
        setSaveError(result.error || "Impossible d'enregistrer cette confirmation.");
        return;
      }
      setSavedReminder(true);
      setWhatsAppOpened(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Impossible d'enregistrer cette confirmation.");
    } finally {
      setSavingReminder(false);
    }
  };

  const handleToggleGuest = (guestId: string, checked: boolean) => {
    setSelectedGuestIds(current => checked
      ? current.includes(guestId) ? current : [...current, guestId]
      : current.filter(id => id !== guestId));
    setWhatsAppOpened(false);
    setSavedReminder(false);
    setSaveError("");
  };

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      role="presentation"
    >
      <div ref={dialogRef} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className={styles.header}>
          <div className={styles.headerTitleWrap}>
            <span className={styles.kicker}><MessageCircle size={14} /> WhatsApp · Suivi conseiller</span>
            <h2 id={titleId} className={styles.title}>
              {isReminder ? "Rappel de suivi" : "Annonce d’affectation"}
            </h2>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        <div className={styles.content}>
          <div className={styles.counselorBar}>
            <div className={styles.counselorIdentity}>
              <div className={styles.counselorAvatar} aria-hidden="true">{initials}</div>
              <div>
                <div className={styles.counselorNameText}>{counselor.name}</div>
                <div className={styles.counselorSubtext}>
                  {selectedGuests.length} personne{selectedGuests.length > 1 ? "s" : ""} sélectionnée{selectedGuests.length > 1 ? "s" : ""}
                </div>
              </div>
            </div>

            <label className={styles.phoneField}>
              <Phone size={14} aria-hidden="true" />
              <input
                type="tel"
                className={styles.phoneInput}
                value={phone}
                onChange={event => {
                  setPhone(event.target.value);
                  setWhatsAppOpened(false);
                }}
                placeholder="Numéro WhatsApp"
                autoComplete="tel"
                aria-label="Numéro WhatsApp du conseiller"
                aria-invalid={Boolean(phone.trim()) && !validPhone}
              />
            </label>
          </div>

          {isReminder && (
            <section className={styles.selectionSection} aria-label="Personnes à rappeler">
              <div className={styles.sectionHeading}>
                <span><Bell size={15} /> Suivis à inclure</span>
                <small>{eligibleGuests.length} prêt{eligibleGuests.length > 1 ? "s" : ""} · {selectedGuests.length}/{MAX_REMINDER_BATCH_SIZE} sélectionné{selectedGuests.length > 1 ? "s" : ""}</small>
              </div>
              {guests.length === 0 ? (
                <p className={styles.emptyMessage}>Aucun suivi n’est actuellement assigné à ce conseiller.</p>
              ) : (
                <div className={styles.guestSelectionList}>
                  {guests.map(guest => {
                    const readiness = getReminderEligibility(guest);
                    const checked = selectedGuestIds.includes(guest.id);
                    const previousReminderText = guest.lastReminderSentAt
                      ? ` · dernière relance le ${formatReminderTimestamp(guest.lastReminderSentAt)}${guest.lastReminderSentBy ? ` · ${guest.lastReminderSentBy}` : ""}`
                      : " · aucune relance enregistrée";
                    return (
                      <label key={guest.id} className={`${styles.guestSelection} ${!readiness.eligible ? styles.guestSelectionDisabled : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!readiness.eligible || (!checked && selectedGuestIds.length >= MAX_REMINDER_BATCH_SIZE)}
                          onChange={event => handleToggleGuest(guest.id, event.target.checked)}
                        />
                        <span className={styles.guestSelectionText}>
                          <strong>{guest.name}</strong>
                          <small>{readiness.eligible
                            ? `${readiness.referenceIsEstimated ? "Relance disponible · délai estimé depuis le culte" : "Relance disponible · délai depuis l’affectation"}${previousReminderText}`
                            : `${readiness.reason}${previousReminderText}`}</small>
                        </span>
                        {readiness.eligible && <Clock size={14} aria-hidden="true" />}
                      </label>
                    );
                  })}
                </div>
              )}
              <p className={styles.cooldownNote}>
                La première relance est proposée après 72 h. Ensuite, tu peux en préparer une autre quand tu le juges utile ; vérifie la date ci-dessus pour choisir le bon rythme.
              </p>
              {eligibleGuests.length > MAX_REMINDER_BATCH_SIZE && (
                <p className={styles.cooldownNote}>
                  Maximum {MAX_REMINDER_BATCH_SIZE} personnes par message. Après l’envoi, rouvre la relance pour préparer le lot suivant.
                </p>
              )}
            </section>
          )}

          {historyDisabled && (
            <div className={styles.warningNote} role="status">
              <AlertTriangle size={15} /> L’historique des rappels n’est pas disponible. Le message peut être ouvert, mais la confirmation d’envoi ne pourra pas être enregistrée.
            </div>
          )}

          {Boolean(phone.trim()) && !validPhone ? (
            <div className={styles.warningNote} role="status">
              <AlertTriangle size={15} /> Le numéro semble incomplet. WhatsApp s’ouvrira sans destinataire ; tu pourras choisir la conversation.
            </div>
          ) : (
            <div className={styles.hintNote}>
              <Info size={14} /> {phone.trim() ? "WhatsApp s’ouvrira sur la conversation du conseiller." : "Aucun numéro enregistré : tu pourras choisir le contact dans WhatsApp."}
            </div>
          )}

          <div className={styles.previewWrap}>
            <div className={styles.previewHeader}>
              <label htmlFor={`${titleId}-message`}>Texte du message</label>
              {hasCustomDraft && (
                <button type="button" className={styles.resetBtn} onClick={() => setDrafts(current => {
                  const next = { ...current };
                  delete next[draftKey];
                  return next;
                })}>
                  <RotateCcw size={12} /> Rétablir le modèle
                </button>
              )}
            </div>

            {customMessage && (
              <div className={styles.messageBubble} aria-label="Aperçu du message WhatsApp">
                {renderWhatsAppPreview(customMessage)}
              </div>
            )}
            <textarea
              id={`${titleId}-message`}
              className={styles.messageTextarea}
              value={customMessage}
              onChange={event => {
                setDrafts(current => ({ ...current, [draftKey]: event.target.value }));
                setWhatsAppOpened(false);
              }}
              rows={8}
              aria-label="Texte du message WhatsApp, modifiable avant ouverture"
              disabled={isReminder && selectedGuests.length === 0}
            />
          </div>

          {saveError && <p className={styles.errorNote} role="alert">{saveError}</p>}
          {savedReminder && (
            <p className={styles.successNote} role="status">
              Confirmation enregistrée pour {selectedGuests.length} suivi{selectedGuests.length > 1 ? "s" : ""}. WhatsApp ne transmet pas d’accusé automatique : cette trace correspond à ta confirmation.
            </p>
          )}
          {whatsAppOpened && isReminder && !savedReminder && (
            <p className={styles.successNote} role="status">
              WhatsApp est ouvert. Après avoir appuyé sur Envoyer dans WhatsApp, reviens ici pour confirmer l’envoi.
            </p>
          )}
        </div>

        <div className={styles.footer}>
          <button type="button" className={styles.btnCopy} onClick={handleCopy} disabled={!customMessage.trim()}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copié" : "Copier le texte"}
          </button>
          <button
            type="button"
            className={styles.btnWhatsAppSend}
            onClick={handleOpenWhatsApp}
            disabled={!customMessage.trim() || (isReminder && !hasEligibleGuest) || savedReminder}
            title="Ouvrir WhatsApp avec le message prérempli"
          >
            <Send size={16} /> Ouvrir WhatsApp
          </button>
          {isReminder && whatsAppOpened && !savedReminder && (
            <button
              type="button"
              className={styles.btnConfirmSent}
              onClick={() => void handleMarkAsSent()}
              disabled={savingReminder || historyDisabled || !onRecordReminderSent}
            >
              {savingReminder ? "Enregistrement…" : "Marquer comme envoyé"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
