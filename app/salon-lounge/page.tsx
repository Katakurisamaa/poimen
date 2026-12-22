"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Church, Coffee, Loader2, Plus, Send } from "lucide-react";
import PoimenLogo from "@/components/brand/PoimenLogo";
import PoimenLoader from "@/components/brand/PoimenLoader";
import CustomSelect from "@/components/ui/CustomSelect";
import SalonLoungeFormFields from "@/components/integration/SalonLoungeFormFields";
import {
  emptySalonLoungeForm,
  validateSalonLoungeForm,
  type SalonLoungeFormData,
  type SalonLoungeValidationIssue,
} from "@/lib/salon-lounge";
import {
  getPublicSalonLoungeChurchesAction,
  submitPublicSalonLoungeAction,
} from "@/app/actions/auth";
import styles from "./SalonLoungePublic.module.css";

type ChurchOption = { id: string; name: string; city?: string | null };

export default function PublicSalonLoungePage() {
  const [churches, setChurches] = useState<ChurchOption[]>([]);
  const [selectedChurchId, setSelectedChurchId] = useState("");
  const [isUrlLocked, setIsUrlLocked] = useState(false);
  const [loadingChurches, setLoadingChurches] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [formData, setFormData] = useState<SalonLoungeFormData>(() => emptySalonLoungeForm());
  const [issue, setIssue] = useState<SalonLoungeValidationIssue | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [savedMemberName, setSavedMemberName] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingChurches(true);
      setLoadError("");
      try {
        const res = await getPublicSalonLoungeChurchesAction();
        if (cancelled) return;
        if (!res.success) {
          setLoadError(res.error || "Impossible de charger les églises.");
          return;
        }
        setChurches(res.churches);
        const idFromUrl = new URLSearchParams(window.location.search).get("church_id");
        const matched = res.churches.find(c => c.id === idFromUrl);
        if (matched) {
          setSelectedChurchId(matched.id);
          setIsUrlLocked(true);
        }
      } catch {
        if (!cancelled) setLoadError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
      } finally {
        if (!cancelled) setLoadingChurches(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeChurch = churches.find(c => c.id === selectedChurchId);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    if (!selectedChurchId) {
      setSubmitError("Sélectionnez votre église avant d’enregistrer la fiche.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const foundIssue = validateSalonLoungeForm(formData);
    setIssue(foundIssue);
    setSubmitError("");
    if (foundIssue) {
      setSubmitError(foundIssue.message);
      requestAnimationFrame(() => {
        const fieldEl = formRef.current?.querySelector<HTMLElement>(`[data-field="${foundIssue.field}"]`);
        fieldEl?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPublicSalonLoungeAction({
        churchId: selectedChurchId,
        data: formData,
      });
      if (!res.success) {
        setSubmitError(res.error || "Impossible d’enregistrer la fiche.");
        return;
      }
      setSavedMemberName(res.memberFullName);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmitError("Erreur réseau lors de l’envoi. Réessayez.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetForNextMember = () => {
    setFormData(prev =>
      emptySalonLoungeForm({
        receptionDate: prev.receptionDate,
        leaderFirstName: prev.leaderFirstName,
        partnerCounselorFirstName: prev.partnerCounselorFirstName,
      })
    );
    setSavedMemberName("");
    setIssue(null);
    setSubmitError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <div className={styles.brandRow}>
          <PoimenLogo />
        </div>

        <header className={styles.hero}>
          <span className={styles.eyebrow}>
            <Coffee size={15} aria-hidden="true" />
            Salon Lounge · Intégration
          </span>
          <h1>Fiche Salon Lounge</h1>
          <p>
            Enregistrez la réception du nouveau membre, ses souhaits d’intégration et les suites à donner en direct dans Poimén.
          </p>
          {activeChurch && (
            <span className={styles.churchTag}>
              <Church size={14} aria-hidden="true" />
              {activeChurch.name}
            </span>
          )}
        </header>

        {loadingChurches ? (
          <div className={styles.stateCard}>
            <PoimenLoader label="Préparation de la fiche Salon Lounge…" />
          </div>
        ) : loadError ? (
          <div className={styles.stateCard} role="alert">
            <h2>Chargement impossible</h2>
            <p>{loadError}</p>
            <button type="button" className={styles.secondaryBtn} onClick={() => window.location.reload()}>
              Réessayer
            </button>
          </div>
        ) : savedMemberName ? (
          <section className={styles.stateCard} aria-live="polite">
            <span className={styles.successIcon} aria-hidden="true">
              <CheckCircle2 size={32} />
            </span>
            <h2>Fiche enregistrée</h2>
            <p>
              La réception Salon Lounge de <span className={styles.savedName}>{savedMemberName}</span> a bien été transmise à l’équipe Intégration
              {activeChurch ? ` (${activeChurch.name})` : ""}.
            </p>
            <div className={styles.stateActions}>
              <button type="button" className={styles.submitBtn} onClick={resetForNextMember}>
                <Plus size={16} aria-hidden="true" />
                <span>Enregistrer une autre fiche</span>
              </button>
            </div>
          </section>
        ) : (
          <form ref={formRef} onSubmit={handleSubmit} className={styles.card} noValidate>
            <div className={styles.cardBody}>
              {!isUrlLocked && (
                <div className={styles.churchSelector}>
                  <label>
                    Église locale <span>*</span>
                  </label>
                  <CustomSelect
                    ariaLabel="Choisir votre église"
                    value={selectedChurchId}
                    onChange={id => {
                      setSelectedChurchId(id);
                      if (submitError) setSubmitError("");
                    }}
                    placeholder="Sélectionner votre église"
                    searchable={churches.length > 6}
                    options={churches.map(c => ({
                      value: c.id,
                      label: c.city ? `${c.name} — ${c.city}` : c.name,
                    }))}
                  />
                </div>
              )}

              <p className={styles.requiredNote}>Les champs marqués d’un * sont obligatoires.</p>

              {submitError && (
                <p className={styles.errorBox} role="alert">
                  {submitError}
                </p>
              )}

              <SalonLoungeFormFields
                value={formData}
                onChange={patch => {
                  setFormData(prev => ({ ...prev, ...patch }));
                  if (issue && patch[issue.field] !== undefined) {
                    setIssue(null);
                    setSubmitError("");
                  }
                }}
                churchName={activeChurch?.name}
                issue={issue}
              />
            </div>

            <div className={styles.actions}>
              <button type="submit" className={styles.submitBtn} disabled={submitting}>
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} aria-hidden="true" />}
                <span>{submitting ? "Enregistrement en cours…" : "Enregistrer la fiche Salon Lounge"}</span>
              </button>
            </div>
          </form>
        )}

        <footer className={styles.footer}>
          <span>Poimén · Espace Intégration</span>
        </footer>
      </div>
    </main>
  );
}
