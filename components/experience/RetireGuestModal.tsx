"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { 
  X, UserMinus, AlertTriangle, PhoneOff, PhoneForwarded, 
  Church, ShieldAlert, MessageSquare, Loader2, PhoneCall, Check
} from "lucide-react";
import { isFailedCallMotif } from "@/lib/followup-queue";
import styles from "./RetireGuestModal.module.css";

export interface RetirePayload {
  motif: string;
  autreEglise?: string;
  commentaire: string;
  appelAbouti?: boolean;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  guest: {
    id: string;
    civility: string;
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
    appelAbouti?: boolean;
  } | null;
  onConfirm: (payload: RetirePayload) => Promise<void>;
}

const MOTIFS = [
  { id: "faux_numero", label: "Faux numéro", icon: PhoneOff },
  { id: "numero_errone", label: "Numéro erroné", icon: PhoneForwarded },
  { id: "autre_eglise", label: "Persévère ailleurs", icon: Church },
  { id: "autre", label: "Autre motif", icon: AlertTriangle }
];

export default function RetireGuestModal({ isOpen, onClose, guest, onConfirm }: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedMotif, setSelectedMotif] = useState<string>("faux_numero");
  const [autreEglise, setAutreEglise] = useState<string>("");
  const [commentaire, setCommentaire] = useState<string>("");
  const [appelAbouti, setAppelAbouti] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    if (!isOpen || !guest) return;
    setSelectedMotif(guest.appelAbouti ? "autre_eglise" : "faux_numero");
    setAutreEglise("");
    setCommentaire("");
    setAppelAbouti(Boolean(guest.appelAbouti));
    setErrorMsg("");
  }, [isOpen, guest]);

  const handleSelectMotif = (motifId: string) => {
    setSelectedMotif(motifId);
    if (isFailedCallMotif(motifId)) {
      setAppelAbouti(false);
    } else if (motifId === "autre_eglise" || motifId === "pas_interesse" || motifId === "demenagement") {
      setAppelAbouti(true);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !guest || typeof document === "undefined") return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!selectedMotif || (appelAbouti && isFailedCallMotif(selectedMotif))) {
      setErrorMsg("Choisissez un motif compatible avec le résultat de l’appel.");
      return;
    }

    if (!commentaire.trim()) {
      setErrorMsg("Veuillez renseigner un commentaire ou rapport pour justifier le retrait.");
      return;
    }

    if (selectedMotif === "autre_eglise" && !autreEglise.trim()) {
      setErrorMsg("Veuillez préciser le nom de l'église fréquentée.");
      return;
    }

    setErrorMsg("");
    setSubmitting(true);
    try {
      await onConfirm({
        motif: selectedMotif,
        autreEglise: selectedMotif === "autre_eglise" ? autreEglise.trim() : undefined,
        commentaire: commentaire.trim(),
        appelAbouti,
      });
      onClose();
    } catch (err) {
      console.error("Error retiring guest", err);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className={styles.backdrop} onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div 
        ref={modalRef} 
        className={styles.modal} 
        role="dialog" 
        aria-modal="true" 
        aria-labelledby="retire-modal-title"
      >
        <div className={styles.mobileHandle} />

        <div className={styles.header}>
          <div className={styles.titleArea}>
            <span className={styles.badgeCategory}>
              <UserMinus size={13} /> Clôturer sans relance
            </span>
            <h2 id="retire-modal-title" className={styles.personName}>
              Clôturer sans relance · {guest.civility} {guest.firstName} {guest.lastName}
            </h2>
          </div>
          <button 
            type="button" 
            onClick={onClose} 
            disabled={submitting}
            className={styles.closeBtn} 
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={styles.formWrapper}>
          <div className={styles.content}>
            <div className={styles.warningBox}>
            Cette personne sera transférée dans l&apos;onglet <strong>Sans relance</strong> avec le motif renseigné. Elle restera consultable dans l&apos;annuaire général des invités de l&apos;église.
          </div>

          {/* Sélection du motif */}
          <div className={styles.motifSection}>
            <span className={styles.sectionLabel}>Motif principal</span>
            <div className={styles.motifList}>
              {MOTIFS.filter(item => !appelAbouti || !isFailedCallMotif(item.id)).map((item) => {
                const isSelected = selectedMotif === item.id;
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    className={`${styles.motifOption} ${isSelected ? styles.motifOptionActive : ""}`}
                    onClick={() => handleSelectMotif(item.id)}
                  >
                    <div className={styles.radioCircle}>
                      {isSelected && <div className={styles.radioDot} />}
                    </div>
                    <Icon size={16} color={isSelected ? "var(--red)" : "var(--muted)"} />
                    <span className={styles.motifText}>{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Précision autre église si sélectionné */}
          {selectedMotif === "autre_eglise" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label htmlFor="autre-eglise-input" className={styles.sectionLabel}>
                Nom de l&apos;autre église
              </label>
              <input
                id="autre-eglise-input"
                type="text"
                value={autreEglise}
                onChange={(e) => setAutreEglise(e.target.value)}
                placeholder="Ex : Assemblée de Dieu, Église Protestante..."
                className={styles.inputField}
              />
            </div>
          )}

          {/* Précision du statut de l'appel */}
          <div className={styles.callStatusSection}>
            <div className={styles.callStatusHeader}>
              <span className={styles.sectionLabel}>L&apos;appel téléphonique a-t-il abouti ?</span>
              <span className={styles.callStatusHint}>
                Indiquez si vous avez pu échanger directement de vive voix avec la personne.
              </span>
            </div>

            <div className={styles.callStatusGrid}>
              <button
                type="button"
                className={`${styles.callStatusBtn} ${appelAbouti ? styles.callStatusBtnSuccessActive : ""}`}
                onClick={() => {
                  if (isFailedCallMotif(selectedMotif)) setSelectedMotif("");
                  setAppelAbouti(true);
                }}
              >
                <div className={styles.callStatusIconWrapper}>
                  <PhoneCall size={16} />
                </div>
                <div className={styles.callStatusTextCol}>
                  <span className={styles.callStatusMainLabel}>Oui, appel abouti</span>
                  <span className={styles.callStatusSubLabel}>Échange téléphonique établi</span>
                </div>
                {appelAbouti && <Check size={16} className={styles.callStatusCheckmark} />}
              </button>

              <button
                type="button"
                className={`${styles.callStatusBtn} ${!appelAbouti ? styles.callStatusBtnDangerActive : ""}`}
                onClick={() => setAppelAbouti(false)}
              >
                <div className={styles.callStatusIconWrapper}>
                  <PhoneOff size={16} />
                </div>
                <div className={styles.callStatusTextCol}>
                  <span className={styles.callStatusMainLabel}>Non, appel non abouti</span>
                  <span className={styles.callStatusSubLabel}>Injoignable, faux numéro ou pas d&apos;appel</span>
                </div>
                {!appelAbouti && <Check size={16} className={styles.callStatusCheckmark} />}
              </button>
            </div>
          </div>

          {/* Rapport / Commentaire obligatoire */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label htmlFor="retire-comment" className={styles.sectionLabel}>
              <MessageSquare size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 6 }} />
              Rapport &amp; Commentaire détaillé (obligatoire)
            </label>
            <textarea
              id="retire-comment"
              value={commentaire}
              onChange={(e) => {
                setCommentaire(e.target.value);
                if (errorMsg) setErrorMsg("");
              }}
              placeholder="Expliquez brièvement le déroulement des tentatives d'appel ou la raison exacte de la clôture..."
              className={styles.textarea}
              rows={3}
            />
          </div>

          {errorMsg && (
            <div style={{ color: "var(--red)", fontSize: 13, fontWeight: 500 }}>
              {errorMsg}
            </div>
          )}
          </div>

          <div className={styles.footer}>
            <button 
              type="button" 
              onClick={onClose} 
              disabled={submitting}
              className="btn btn-outline btn-sm"
            >
              Annuler
            </button>
            <button 
              type="submit" 
              disabled={submitting || !selectedMotif}
              className={styles.submitBtn}
            >
              {submitting ? (
                <>
                  <Loader2 size={15} className="spinner" /> Enregistrement...
                </>
              ) : (
                <>
                  <UserMinus size={15} /> Confirmer la clôture sans relance
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
