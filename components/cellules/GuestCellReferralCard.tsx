"use client";

import { ArrowRight, CheckCircle2, Home, MapPin, RefreshCw } from "lucide-react";
import styles from "./GuestCellReferralCard.module.css";

export interface GuestCellReferralInfo {
  cellId: string;
  cellName: string;
  status: string;
}

export interface GuestCellReferralCardProps {
  guestFirstName: string;
  guestAddress?: string;
  interetCDM: boolean;
  integreCDM: boolean;
  cdmHostFirstName?: string;
  referral?: GuestCellReferralInfo | null;
  syncedAttendanceCount?: number;
  disabled?: boolean;
  onOpenModal: () => void;
}

export default function GuestCellReferralCard({
  guestFirstName,
  guestAddress,
  interetCDM,
  integreCDM,
  cdmHostFirstName,
  referral,
  syncedAttendanceCount = 0,
  disabled = false,
  onOpenModal,
}: GuestCellReferralCardProps) {
  const firstName = guestFirstName?.trim() || "cette personne";
  const cleanAddress = guestAddress?.trim() || "";
  const isIntegrated = integreCDM || referral?.status === "active";

  if (isIntegrated) {
    return (
      <div className={`${styles.card} ${styles.cardSuccess}`}>
        <div className={styles.top}>
          <div className={styles.titleRow}>
            <span className={styles.iconBox} aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
            <div className={styles.titleText}>
              <span className={styles.title}>
                {referral?.cellName ? referral.cellName : "Intégré(e) en cellule"}
              </span>
            </div>
          </div>
          <span className={`${styles.statusPill} ${styles.statusPillSuccess}`}>Intégré(e)</span>
        </div>

        {(cdmHostFirstName || syncedAttendanceCount > 0) && (
          <div style={{ display: "grid", gap: 4 }}>
            {cdmHostFirstName && (
              <p className={styles.subtitle}>
                Hôte / Pilote : <strong style={{ color: "var(--cream)" }}>{cdmHostFirstName}</strong>
              </p>
            )}
            {syncedAttendanceCount > 0 && (
              <div className={styles.metaRow}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>
                  {syncedAttendanceCount} présence{syncedAttendanceCount > 1 ? "s" : ""} du jeudi synchronisée{syncedAttendanceCount > 1 ? "s" : ""} automatiquement
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (referral) {
    const statusLabel = referral.status === "contacting" ? "Contact en cours" : "Demande envoyée";
    const statusHelp = referral.status === "contacting"
      ? `Le pilote de la cellule est déjà en contact avec ${firstName}.`
      : `Le pilote a été prévenu et va contacter ${firstName}.`;

    return (
      <div className={`${styles.card} ${styles.cardWarm}`}>
        <div className={styles.top}>
          <div className={styles.titleRow}>
            <span className={styles.iconBox} aria-hidden="true">
              <Home size={17} />
            </span>
            <div className={styles.titleText}>
              <span className={styles.title}>{referral.cellName}</span>
            </div>
          </div>
          <span className={styles.statusPill}>{statusLabel}</span>
        </div>

        <p className={styles.subtitle}>{statusHelp}</p>

        {!disabled && (
          <button type="button" className={styles.ctaSecondary} onClick={onOpenModal}>
            <MapPin size={16} />
            Choisir une autre cellule
          </button>
        )}
      </div>
    );
  }

  if (interetCDM) {
    return (
      <div className={`${styles.card} ${styles.cardWarm}`}>
        <div className={styles.titleRow}>
          <span className={styles.iconBox} aria-hidden="true">
            <Home size={17} />
          </span>
          <div className={styles.titleText}>
            <span className={styles.title}>Prêt(e) pour une cellule</span>
            <p className={styles.subtitle}>Trouvez la cellule la plus proche et prévenez son pilote.</p>
          </div>
        </div>

        <div className={`${styles.metaRow} ${!cleanAddress ? styles.metaRowMuted : ""}`}>
          <MapPin size={15} aria-hidden="true" />
          <span>
            {cleanAddress
              ? <>Secteur : <strong style={{ color: "var(--cream)" }}>{cleanAddress}</strong></>
              : "Aucune adresse sur la fiche — vous pourrez la saisir à l’étape suivante."}
          </span>
        </div>

        {!disabled && (
          <button type="button" className={styles.ctaPrimary} onClick={onOpenModal}>
            Trouver sa cellule la plus proche
            <ArrowRight size={16} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.titleRow}>
        <span className={styles.iconBox} aria-hidden="true">
          <Home size={17} />
        </span>
        <div className={styles.titleText}>
          <span className={styles.title}>Orientation cellule de maison</span>
          <p className={styles.subtitle}>
            {cleanAddress
              ? `Secteur connu : ${cleanAddress}`
              : "Trouvez la cellule la plus proche et prévenez directement son pilote."}
          </p>
        </div>
      </div>

      {!disabled && (
        <button type="button" className={styles.ctaSecondary} onClick={onOpenModal}>
          <MapPin size={16} />
          Orienter vers une cellule
        </button>
      )}
    </div>
  );
}
