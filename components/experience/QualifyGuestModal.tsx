"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X, Check, UserCheck, Calendar, CalendarClock, BookOpen, Heart,
  MessageSquare, Loader2, UserMinus, PhoneOff, AlertCircle, Church, MoreHorizontal
} from "lucide-react";
import type { ConserveGuestPayload } from "@/app/actions/auth";
import type { RetirePayload } from "@/components/experience/RetireGuestModal";
import { formatChosenLocalChurchQuestion, loyaltyToday } from "@/lib/guest-loyalty";
import { addCalendarDays, defaultRetryDay, isFailedCallMotif, SANS_SUITE_MOTIFS } from "@/lib/followup-queue";
import styles from "./QualifyGuestModal.module.css";

export interface RecontactGuestPayload {
  retryOn: string | null;
  neDecrochePas: boolean;
  fauxNumero: boolean;
  raisonEchec: string;
  commentaireSuivi: string;
  markAttempt: boolean;
}

const MOTIF_ICONS = {
  faux_numero: PhoneOff,
  numero_errone: AlertCircle,
  autre_eglise: Church,
  autre: MoreHorizontal,
} as const;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  churchName?: string | null;
  guest: {
    id: string;
    civility: string;
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
    appelAbouti?: boolean;
    retryOn?: string | null;
    neDecrochePas?: boolean;
    fauxNumero?: boolean;
    raisonEchec?: string;
    prevuRevenir?: boolean;
    estRevenuCulte?: boolean;
    choisiNotreEglise?: boolean;
    groupeWhatsapp?: boolean;
    interetFormation?: boolean;
    pcnc?: boolean;
    interetCDM?: boolean;
    integreCDM?: boolean;
    cdmHostFirstName?: string;
    piliers1?: boolean;
    souhaitSuivi?: boolean;
    souhaiteEtreContacte?: boolean;
    rdvPastoral?: boolean;
    visiteDomicile?: boolean;
    aps?: boolean;
    commentaireSuivi?: string;
  } | null;
  onConfirm: (payload: ConserveGuestPayload) => Promise<void>;
  onRecontact?: (payload: RecontactGuestPayload) => Promise<void>;
  onRetire?: (payload: RetirePayload) => Promise<void>;
}

export default function QualifyGuestModal({ isOpen, onClose, churchName, guest, onConfirm, onRecontact, onRetire }: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);

  const today = loyaltyToday();

  // Outcome & retry states (same 3-way CR flow as /s)
  const [appelAbouti, setAppelAbouti] = useState(false);
  const [recontact, setRecontact] = useState(false);
  const [retryOn, setRetryOn] = useState<string | null>(null);
  const [neDecrochePas, setNeDecrochePas] = useState(false);
  const [raisonEchec, setRaisonEchec] = useState("");
  const [showRetireBox, setShowRetireBox] = useState(false);
  const [retireMotif, setRetireMotif] = useState("");

  // Short CR fields
  const [prevuRevenir, setPrevuRevenir] = useState(false);
  const [estRevenuCulte, setEstRevenuCulte] = useState(false);
  const [choisiNotreEglise, setChoisiNotreEglise] = useState(false);
  const [groupeWhatsapp, setGroupeWhatsapp] = useState(false);
  const [interetFormation, setInteretFormation] = useState(false);
  const [pcnc, setPcnc] = useState(false);
  const [interetCDM, setInteretCDM] = useState(false);
  const [integreCDM, setIntegreCDM] = useState(false);
  const [cdmHostFirstName, setCdmHostFirstName] = useState("");
  const [formError, setFormError] = useState("");
  const [piliers1, setPiliers1] = useState(false);
  const [souhaitSuivi, setSouhaitSuivi] = useState(false);
  const [neSouhaitePlusEtreContacte, setNeSouhaitePlusEtreContacte] = useState(false);
  const [rdvPastoral, setRdvPastoral] = useState(false);
  const [visiteDomicile, setVisiteDomicile] = useState(false);
  const [aps, setAps] = useState(false);
  const [commentaireSuivi, setCommentaireSuivi] = useState("");

  useEffect(() => {
    if (!isOpen || !guest) return;
    const initialAppel = Boolean(guest.appelAbouti);
    const hasRetryState = Boolean(guest.retryOn || guest.neDecrochePas || guest.raisonEchec?.trim());
    setAppelAbouti(initialAppel);
    setRecontact(!initialAppel && hasRetryState);
    setRetryOn(guest.retryOn || null);
    setNeDecrochePas(Boolean(guest.neDecrochePas));
    setRaisonEchec(guest.raisonEchec || "");
    setShowRetireBox(false);
    setRetireMotif("");

    setPrevuRevenir(Boolean(guest.prevuRevenir));
    setEstRevenuCulte(Boolean(guest.estRevenuCulte));
    setChoisiNotreEglise(Boolean(guest.choisiNotreEglise));
    setGroupeWhatsapp(Boolean(guest.groupeWhatsapp));
    setInteretFormation(Boolean(guest.interetFormation));
    setPcnc(Boolean(guest.pcnc));
    setInteretCDM(Boolean(guest.interetCDM));
    setIntegreCDM(Boolean(guest.integreCDM));
    setCdmHostFirstName(guest.cdmHostFirstName || "");
    setFormError("");
    setPiliers1(Boolean(guest.piliers1));
    setSouhaitSuivi(Boolean(guest.souhaitSuivi));
    setNeSouhaitePlusEtreContacte(guest.souhaiteEtreContacte === false);
    setRdvPastoral(Boolean(guest.rdvPastoral));
    setVisiteDomicile(Boolean(guest.visiteDomicile));
    setAps(Boolean(guest.aps));
    setCommentaireSuivi(guest.commentaireSuivi || "");
  }, [isOpen, guest]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, submitting]);

  if (!isOpen || !guest || typeof document === "undefined") return null;

  const isRecontactOutcome = !showRetireBox && !appelAbouti && (recontact || neDecrochePas || Boolean(retryOn) || Boolean(raisonEchec.trim()));

  const handleToggleAppelAbouti = () => {
    setFormError("");
    const next = !appelAbouti;
    setAppelAbouti(next);
    if (next) {
      setRecontact(false);
      setRetryOn(null);
      setNeDecrochePas(false);
    }
  };

  const handleToggleRecontact = () => {
    setFormError("");
    if (recontact) {
      setRecontact(false);
      setRetryOn(null);
      setNeDecrochePas(false);
      setRaisonEchec("");
    } else {
      setAppelAbouti(false);
      setRecontact(true);
      setRetryOn(prev => prev || defaultRetryDay(today));
    }
  };

  const handlePickRetryDate = (day: string | null) => {
    setFormError("");
    setRetryOn(day);
    if (day) {
      setAppelAbouti(false);
      setRecontact(true);
    } else {
      setRecontact(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (showRetireBox) {
      if (!retireMotif) {
        setFormError("Choisissez un motif de classement sans suite.");
        return;
      }
      if (!onRetire) return;
      setFormError("");
      setSubmitting(true);
      try {
        await onRetire({
          motif: retireMotif,
          commentaire: commentaireSuivi.trim(),
          appelAbouti: appelAbouti || (!isFailedCallMotif(retireMotif) && ["autre_eglise", "pas_interesse", "demenagement"].includes(retireMotif)),
        });
        onClose();
      } catch (err) {
        console.error("Error retiring guest", err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (appelAbouti) {
      if (interetCDM && integreCDM && !cdmHostFirstName.trim()) {
        setFormError("Indiquez le nom du pilote de la cellule de maison avant de valider.");
        return;
      }
      setFormError("");
      setSubmitting(true);
      try {
        await onConfirm({
          prevuRevenir,
          estRevenuCulte,
          choisiNotreEglise,
          groupeWhatsapp,
          interetFormation,
          pcnc: interetFormation ? pcnc : false,
          interetCDM,
          integreCDM: interetCDM ? integreCDM : false,
          cdmHostFirstName: interetCDM && integreCDM ? cdmHostFirstName.trim() : "",
          piliers1,
          souhaitSuivi: neSouhaitePlusEtreContacte ? false : souhaitSuivi,
          neSouhaitePlusEtreContacte,
          rdvPastoral,
          visiteDomicile,
          aps,
          commentaireSuivi: commentaireSuivi.trim(),
        });
        onClose();
      } catch (err) {
        console.error("Error submitting qualification", err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (isRecontactOutcome && onRecontact) {
      setFormError("");
      setSubmitting(true);
      try {
        await onRecontact({
          retryOn: retryOn || (recontact ? defaultRetryDay(today) : null),
          neDecrochePas,
          fauxNumero: false,
          raisonEchec: raisonEchec.trim(),
          commentaireSuivi: commentaireSuivi.trim(),
          markAttempt: recontact || neDecrochePas,
        });
        onClose();
      } catch (err) {
        console.error("Error scheduling recontact", err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setFormError("Cochez « Appel abouti », « À recontacter » ou « Sans suite » avant d’enregistrer.");
  };

  return createPortal(
    <div className={styles.backdrop} onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qualify-modal-title"
      >
        <div className={styles.mobileHandle} />

        <div className={styles.header}>
          <div className={styles.titleArea}>
            <span className={styles.badgeCategory}>
              <UserCheck size={13} /> Compte rendu d’appel
            </span>
            <h2 id="qualify-modal-title" className={styles.personName}>
              {guest.civility} {guest.firstName} {guest.lastName}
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

        <form onSubmit={handleSubmit} className={styles.content}>
          {/* 3-way outcome bar: Appel abouti / À recontacter / Sans suite */}
          {!showRetireBox && (
            <div className={styles.outcomeRow}>
              <button
                type="button"
                aria-pressed={appelAbouti}
                className={`${styles.checkItem} ${appelAbouti ? styles.checkItemActive : ""}`}
                onClick={handleToggleAppelAbouti}
              >
                <span className={styles.checkboxSquare}>
                  {appelAbouti && <Check size={13} />}
                </span>
                <span className={styles.checkLabel}>Appel abouti</span>
              </button>

              {onRecontact && (
                <button
                  type="button"
                  aria-pressed={recontact}
                  className={`${styles.checkItem} ${recontact ? styles.checkItemWarn : ""}`}
                  onClick={handleToggleRecontact}
                >
                  <span className={styles.checkboxSquare}>
                    {recontact && <Check size={13} />}
                  </span>
                  <span className={styles.checkLabel}>À recontacter</span>
                </button>
              )}

              {onRetire && (
                <button
                  type="button"
                  className={styles.retireTriggerBtn}
                  onClick={() => {
                    setFormError("");
                    setRetireMotif("");
                    setShowRetireBox(true);
                  }}
                >
                  <UserMinus size={14} /> Sans suite
                </button>
              )}
            </div>
          )}

          {showRetireBox ? (
            <div className={styles.retirePanel}>
              <div className={styles.retirePanelHead}>
                <span className={styles.pilotLabel}>Motif du classement sans suite *</span>
                <span className={styles.retireHint}>
                  La fiche de {guest.firstName} passera dans « Terminés » et restera réactivable.
                </span>
              </div>
              <div className={styles.motifGrid} role="radiogroup" aria-label="Motif du classement sans suite">
                {SANS_SUITE_MOTIFS
                  .filter(m => !appelAbouti || !isFailedCallMotif(m.value))
                  .map(m => {
                    const Icon = MOTIF_ICONS[m.value];
                    const active = retireMotif === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.motifCard} ${active ? styles.motifCardActive : ""}`}
                        onClick={() => {
                          setRetireMotif(m.value);
                          if (formError) setFormError("");
                        }}
                      >
                        <span className={styles.motifIconWrap} aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <span className={styles.motifCardLabel}>{m.label}</span>
                        <span className={styles.motifRadio} aria-hidden="true">
                          {active && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
              </div>
              <div className={styles.commentArea}>
                <label htmlFor="qualify-retire-note" className={styles.commentLabel}>Note (facultatif)</label>
                <textarea
                  id="qualify-retire-note"
                  value={commentaireSuivi}
                  onChange={e => setCommentaireSuivi(e.target.value)}
                  placeholder="Précision éventuelle sur le motif…"
                  className={styles.textarea}
                  rows={2}
                />
              </div>
            </div>
          ) : (
            <>
              {!appelAbouti && !isRecontactOutcome && (
                <p className={styles.retireHint}>
                  Sélectionnez le résultat de l’appel (<strong>Appel abouti</strong>, <strong>À recontacter</strong> ou <strong>Sans suite</strong>) pour afficher les champs correspondants.
                </p>
              )}

              {isRecontactOutcome && (
                <div className={styles.categoryGroup}>
                  <span className={styles.groupLabel}>
                    <CalendarClock size={14} /> Détails pour recontacter
                  </span>
                  <button
                    type="button"
                    aria-pressed={neDecrochePas}
                    className={`${styles.checkItem} ${neDecrochePas ? styles.checkItemWarn : ""}`}
                    onClick={() => {
                      setFormError("");
                      const next = !neDecrochePas;
                      setNeDecrochePas(next);
                      if (next && !retryOn) {
                        setRecontact(true);
                        setRetryOn(defaultRetryDay(today));
                      }
                    }}
                  >
                    <span className={styles.checkboxSquare}>
                      {neDecrochePas && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Ne décroche pas suite à plusieurs relances</span>
                  </button>

                  {onRecontact && (
                    <div className={styles.retryStrip}>
                      <span className={styles.retryStripLabel}>Date pour recontacter :</span>
                      <div className={styles.retryQuickRow}>
                        <button type="button" className={styles.quickDateBtn} onClick={() => handlePickRetryDate(addCalendarDays(today, 1))}>Demain</button>
                        <button type="button" className={styles.quickDateBtn} onClick={() => handlePickRetryDate(addCalendarDays(today, 3))}>+3 j</button>
                        <button type="button" className={styles.quickDateBtn} onClick={() => handlePickRetryDate(addCalendarDays(today, 7))}>+7 j</button>
                        <input
                          type="date"
                          min={today}
                          value={retryOn || ""}
                          aria-label={`Date pour recontacter ${guest.firstName}`}
                          className={styles.retryDateInput}
                          onChange={e => handlePickRetryDate(e.target.value || null)}
                        />
                        {retryOn && (
                          <button type="button" className={styles.quickDateBtn} onClick={() => handlePickRetryDate(null)}>Effacer</button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className={styles.commentArea}>
                    <label htmlFor="qualify-raison-echec" className={styles.commentLabel}>Raison de l’échec d’appel / Note</label>
                    <textarea
                      id="qualify-raison-echec"
                      value={raisonEchec}
                      onChange={e => setRaisonEchec(e.target.value)}
                      placeholder="Ex : répondeur, occupé, rappel demandé…"
                      className={styles.textarea}
                      style={{ minHeight: 62 }}
                      rows={2}
                    />
                  </div>
                </div>
              )}

              {appelAbouti && (
                <>
              {/* Section Présence & Culte */}
              <div className={styles.categoryGroup}>
                <span className={styles.groupLabel}>
                  <Calendar size={14} /> Culte &amp; Présence
                </span>
                <div className={styles.checklistGrid}>
                  <button
                    type="button"
                    aria-pressed={prevuRevenir}
                    className={`${styles.checkItem} ${prevuRevenir ? styles.checkItemActive : ""}`}
                    onClick={() => setPrevuRevenir(!prevuRevenir)}
                  >
                    <span className={styles.checkboxSquare}>
                      {prevuRevenir && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Prévoit de revenir au culte</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={estRevenuCulte}
                    className={`${styles.checkItem} ${estRevenuCulte ? styles.checkItemActive : ""}`}
                    onClick={() => setEstRevenuCulte(!estRevenuCulte)}
                  >
                    <span className={styles.checkboxSquare}>
                      {estRevenuCulte && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Est déjà revenu(e)</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={groupeWhatsapp}
                    className={`${styles.checkItem} ${groupeWhatsapp ? styles.checkItemActive : ""}`}
                    onClick={() => setGroupeWhatsapp(!groupeWhatsapp)}
                  >
                    <span className={styles.checkboxSquare}>
                      {groupeWhatsapp && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Groupe WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={choisiNotreEglise}
                    className={`${styles.checkItem} ${choisiNotreEglise ? styles.checkItemActive : ""}`}
                    onClick={() => setChoisiNotreEglise(!choisiNotreEglise)}
                  >
                    <span className={styles.checkboxSquare}>
                      {choisiNotreEglise && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>{formatChosenLocalChurchQuestion(churchName)}</span>
                  </button>
                </div>
              </div>

              {/* Section Intégration & Formations */}
              <div className={styles.categoryGroup}>
                <span className={styles.groupLabel}>
                  <BookOpen size={14} /> Intégration &amp; Parcours
                </span>
                <div className={styles.conditionalList}>
                  <div className={styles.conditionalGroup}>
                    <button
                      type="button"
                      aria-pressed={interetFormation}
                      className={`${styles.checkItem} ${interetFormation ? styles.checkItemActive : ""}`}
                      onClick={() => {
                        const next = !interetFormation;
                        setInteretFormation(next);
                        if (!next) setPcnc(false);
                      }}
                    >
                      <span className={styles.checkboxSquare}>
                        {interetFormation && <Check size={13} />}
                      </span>
                      <span className={styles.checkLabel}>Intérêt pour le PCNC</span>
                    </button>
                    {interetFormation && (
                      <div className={styles.conditionalChild}>
                        <button
                          type="button"
                          aria-pressed={pcnc}
                          className={`${styles.checkItem} ${pcnc ? styles.checkItemActive : ""}`}
                          onClick={() => setPcnc(!pcnc)}
                        >
                          <span className={styles.checkboxSquare}>
                            {pcnc && <Check size={13} />}
                          </span>
                          <span className={styles.checkLabel}>Enregistré pour la prochaine session</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className={styles.conditionalGroup}>
                    <button
                      type="button"
                      aria-pressed={interetCDM}
                      className={`${styles.checkItem} ${interetCDM ? styles.checkItemActive : ""}`}
                      onClick={() => {
                        const next = !interetCDM;
                        setInteretCDM(next);
                        if (!next) {
                          setIntegreCDM(false);
                          setCdmHostFirstName("");
                          setFormError("");
                        }
                      }}
                    >
                      <span className={styles.checkboxSquare}>
                        {interetCDM && <Check size={13} />}
                      </span>
                      <span className={styles.checkLabel}>Intérêt Cellule (CDM)</span>
                    </button>
                    {interetCDM && (
                      <div className={styles.conditionalChild}>
                        <button
                          type="button"
                          aria-pressed={integreCDM}
                          className={`${styles.checkItem} ${integreCDM ? styles.checkItemActive : ""}`}
                          onClick={() => {
                            const next = !integreCDM;
                            setIntegreCDM(next);
                            if (!next) {
                              setCdmHostFirstName("");
                              setFormError("");
                            }
                          }}
                        >
                          <span className={styles.checkboxSquare}>
                            {integreCDM && <Check size={13} />}
                          </span>
                          <span className={styles.checkLabel}>A intégré une CDM</span>
                        </button>
                        {integreCDM && (
                          <div className={styles.pilotField}>
                            <label htmlFor="qualify-cdm-host" className={styles.pilotLabel}>Nom du pilote *</label>
                            <input
                              id="qualify-cdm-host"
                              type="text"
                              className={styles.pilotInput}
                              value={cdmHostFirstName}
                              onChange={(e) => {
                                setCdmHostFirstName(e.target.value);
                                if (formError) setFormError("");
                              }}
                              placeholder="Nom du pilote de la cellule"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-pressed={piliers1}
                    className={`${styles.checkItem} ${piliers1 ? styles.checkItemActive : ""}`}
                    onClick={() => setPiliers1(!piliers1)}
                  >
                    <span className={styles.checkboxSquare}>
                      {piliers1 && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Inscrit 12 Piliers</span>
                  </button>
                </div>
              </div>

              {/* Section Accompagnement Pastoral */}
              <div className={styles.categoryGroup}>
                <span className={styles.groupLabel}>
                  <Heart size={14} /> Accompagnement Pastoral
                </span>
                <div className={styles.checklistGrid}>
                  <button
                    type="button"
                    aria-pressed={souhaitSuivi}
                    className={`${styles.checkItem} ${souhaitSuivi ? styles.checkItemActive : ""}`}
                    onClick={() => {
                      const next = !souhaitSuivi;
                      setSouhaitSuivi(next);
                      if (next) setNeSouhaitePlusEtreContacte(false);
                    }}
                  >
                    <span className={styles.checkboxSquare}>
                      {souhaitSuivi && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Souhait de suivi</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={neSouhaitePlusEtreContacte}
                    className={`${styles.checkItem} ${neSouhaitePlusEtreContacte ? styles.checkItemDanger : ""}`}
                    onClick={() => {
                      const next = !neSouhaitePlusEtreContacte;
                      setNeSouhaitePlusEtreContacte(next);
                      if (next) setSouhaitSuivi(false);
                    }}
                  >
                    <span className={styles.checkboxSquare}>
                      {neSouhaitePlusEtreContacte && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Ne souhaite plus être contacté</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={rdvPastoral}
                    className={`${styles.checkItem} ${rdvPastoral ? styles.checkItemActive : ""}`}
                    onClick={() => setRdvPastoral(!rdvPastoral)}
                  >
                    <span className={styles.checkboxSquare}>
                      {rdvPastoral && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>RDV Pastoral demandé</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={visiteDomicile}
                    className={`${styles.checkItem} ${visiteDomicile ? styles.checkItemActive : ""}`}
                    onClick={() => setVisiteDomicile(!visiteDomicile)}
                  >
                    <span className={styles.checkboxSquare}>
                      {visiteDomicile && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Visite à domicile</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={aps}
                    className={`${styles.checkItem} ${aps ? styles.checkItemActive : ""}`}
                    onClick={() => setAps(!aps)}
                  >
                    <span className={styles.checkboxSquare}>
                      {aps && <Check size={13} />}
                    </span>
                    <span className={styles.checkLabel}>Fiche APS</span>
                  </button>
                </div>
              </div>

              {/* Commentaire libre */}
              <div className={styles.commentArea}>
                <label htmlFor="first-contact-note" className={styles.commentLabel}>
                  <MessageSquare size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 6 }} />
                  Note de premier échange
                </label>
                <textarea
                  id="first-contact-note"
                  value={commentaireSuivi}
                  onChange={(e) => setCommentaireSuivi(e.target.value)}
                  placeholder="Ex : Échange chaleureux, touché(e) par la louange, demande la prière pour son travail…"
                  className={styles.textarea}
                  rows={3}
                />
              </div>
                </>
              )}
            </>
          )}

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className={styles.footer}>
            {showRetireBox ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowRetireBox(false);
                    setFormError("");
                  }}
                  disabled={submitting}
                  className="btn btn-outline btn-sm"
                >
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={submitting || !retireMotif}
                  className={styles.dangerSubmitBtn}
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <UserMinus size={14} />}
                  Confirmer sans suite
                </button>
              </>
            ) : (
              <>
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
                  disabled={submitting}
                  className={isRecontactOutcome ? styles.warnSubmitBtn : styles.submitBtn}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Enregistrement…
                    </>
                  ) : appelAbouti ? (
                    <>
                      <UserCheck size={15} /> Enregistrer → En suivi
                    </>
                  ) : isRecontactOutcome ? (
                    <>
                      <CalendarClock size={15} /> Placer dans À recontacter
                    </>
                  ) : (
                    <>
                      <Check size={15} /> Enregistrer
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
