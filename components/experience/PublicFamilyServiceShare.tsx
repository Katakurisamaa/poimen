"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, CircleAlert, Eye, FileText, Loader2, Mail, Phone, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import PoimenLogo from "@/components/brand/PoimenLogo";
import GuestArrivalDetailsModal, { type GuestFullProfile } from "@/components/experience/GuestArrivalDetailsModal";
import CrCallCenterFddModal, { type FddCallCenterPrefilledCounts } from "@/components/experience/CrCallCenterFddModal";
import styles from "./PublicFamilyServiceShare.module.css";

interface PublicFamilyServiceResponse {
  ok: boolean;
  error?: string;
  familyName?: string;
  churchName?: string;
  arrivalDate?: string;
  expiresAt?: string;
  reportSummary?: FddCallCenterPrefilledCounts;
  guests?: GuestFullProfile[];
}

function formatDate(value?: string) {
  if (!value) return "date non précisée";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("fr-BE", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export default function PublicFamilyServiceShare() {
  const [token, setToken] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [churchName, setChurchName] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [reportSummary, setReportSummary] = useState<FddCallCenterPrefilledCounts | null>(null);
  const [guests, setGuests] = useState<GuestFullProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [error, setError] = useState("");
  const [selectedGuest, setSelectedGuest] = useState<GuestFullProfile | null>(null);
  const requestNumber = useRef(0);

  const loadShare = useCallback(async (shareToken: string) => {
    const currentRequest = ++requestNumber.current;
    setIsLoading(true);
    setError("");
    try {
      const rpcToken = /^[0-9a-f]{64}$/.test(shareToken) ? shareToken : await sha256Hex(shareToken);
      const { data, error: rpcError } = await supabase.rpc("get_public_family_service_share", {
        p_token: rpcToken,
      });
      if (rpcError) throw rpcError;
      const result = data as unknown as PublicFamilyServiceResponse;
      if (currentRequest !== requestNumber.current) return;
      if (!result?.ok) {
        setError(result?.error || "Ce lien n’est pas disponible.");
        setGuests([]);
        return;
      }
      setFamilyName(result.familyName || "Famille de disciples");
      setChurchName(result.churchName || "");
      setArrivalDate(result.arrivalDate || "");
      setExpiresAt(result.expiresAt || "");
      setReportSummary(result.reportSummary || null);
      setGuests(result.guests || []);
    } catch (requestError) {
      if (currentRequest !== requestNumber.current) return;
      const backendError = requestError as { code?: string; message?: string };
      const missingShareFunction = backendError?.code === "PGRST202" || /schema cache|could not find the function/i.test(backendError?.message || "");
      console.error("Public family service share request failed", backendError);
      setError(missingShareFunction
        ? "Le partage des familles de service n’est pas encore installé sur Supabase. Appliquez les migrations 202611030005 et 202611030006 dans l’ordre, puis rechargez la page."
        : `Impossible de charger les invités. Vérifiez votre connexion puis réessayez.${backendError?.code ? ` (code ${backendError.code})` : ""}`);
      setGuests([]);
    } finally {
      if (currentRequest === requestNumber.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const hashToken = window.location.hash.slice(1);
    if (!/^(?:[A-Za-z0-9_-]{22}|[0-9a-f]{64})$/.test(hashToken)) {
      setError("Ce lien est incomplet ou invalide. Demandez à la personne responsable de le renvoyer.");
      setIsLoading(false);
      return;
    }
    setToken(hashToken);
    void loadShare(hashToken);
    return () => { requestNumber.current += 1; };
  }, [loadShare]);

  const formattedExpiry = expiresAt ? new Date(expiresAt).toLocaleDateString("fr-BE") : "";
  const dateLabel = formatDate(arrivalDate);

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.brand}><PoimenLogo size="navigation" /></header>

        <section className={styles.hero}>
          <span className={styles.eyebrow}>ACCÈS PARTAGÉ À LA FAMILLE DE SERVICE</span>
          <h1>Invités du dimanche</h1>
          <p>Retrouvez les fiches remplies à l’accueil et préparez le compte rendu de votre service.</p>
          {arrivalDate && <div className={styles.dateBadge}><CalendarDays size={17} />{dateLabel}</div>}
        </section>

        {error ? (
          <section className={styles.notice} role="alert">
            <CircleAlert size={20} />
            <div>
              <strong>Lien indisponible</strong>
              <p>{error}</p>
              {token && <button type="button" onClick={() => void loadShare(token)}>Réessayer</button>}
            </div>
          </section>
        ) : isLoading ? (
          <div className={styles.loading}><Loader2 size={22} className={styles.spinner} /><span>Chargement des invités…</span></div>
        ) : (
          <>
            <section className={styles.summaryCard}>
              <div>
                <span className={styles.summaryLabel}>FAMILLE DE SERVICE</span>
                <h2>{familyName}</h2>
                <p>{churchName ? `${churchName} · ` : ""}{dateLabel}</p>
              </div>
              <span className={styles.count}>{guests.length} invité{guests.length === 1 ? "" : "s"}</span>
            </section>

            <section className={styles.reportCard}>
              <div className={styles.reportIcon}><FileText size={20} /></div>
              <div className={styles.reportCopy}>
                <h2>Compte rendu du call center</h2>
                <p>Remplissez le modèle manuellement, puis téléchargez le rapport en PDF.</p>
                <span>Le brouillon reste enregistré sur cet appareil.</span>
              </div>
              <button type="button" className={styles.reportButton} onClick={() => setIsReportOpen(true)}>
                <FileText size={16} /> Préparer le compte rendu
              </button>
            </section>

            {guests.length === 0 ? (
              <section className={styles.empty}>
                <Users size={25} />
                <h2>Aucun invité pour cette date</h2>
                <p>Aucune fiche d’invité n’a été enregistrée pour le dimanche {dateLabel}.</p>
              </section>
            ) : (
              <section className={styles.results} aria-live="polite">
                <div className={styles.resultsHeader}>
                  <div><span className={styles.resultsKicker}>FICHES D’ACCUEIL</span><h2>Les invités reçus</h2></div>
                  <span className={styles.count}>{guests.length} personne{guests.length === 1 ? "" : "s"}</span>
                </div>
                <div className={styles.guestList}>
                  {guests.map(guest => (
                    <article className={styles.guestCard} key={guest.id}>
                      <div className={styles.guestTop}>
                        <div className={styles.avatar} aria-hidden="true">{guest.firstName?.[0]}{guest.lastName?.[0]}</div>
                        <div className={styles.guestIdentity}>
                          {guest.civility && <span>{guest.civility}</span>}
                          <h3>{guest.firstName} {guest.lastName}</h3>
                          <p>{guest.event || "Visite"} · {formatDate(guest.arrivalDate)}</p>
                        </div>
                      </div>
                      <div className={styles.guestActions}>
                        {guest.phone && <a href={`tel:${guest.phone}`}><Phone size={15} /> Appeler</a>}
                        {guest.email && <a href={`mailto:${guest.email}`}><Mail size={15} /> E-mail</a>}
                        <button type="button" onClick={() => setSelectedGuest(guest)}><Eye size={15} /> Voir toutes les informations</button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <footer className={styles.footer}>
          <span>Lecture seule · Toutes les réponses renseignées sur les fiches sont consultables.</span>
          {formattedExpiry && <span>Ce lien expire le {formattedExpiry}.</span>}
        </footer>
      </div>

      <GuestArrivalDetailsModal isOpen={Boolean(selectedGuest)} onClose={() => setSelectedGuest(null)} guest={selectedGuest} />
      {isReportOpen && (
        <CrCallCenterFddModal
          isOpen
          onClose={() => setIsReportOpen(false)}
          churchName={churchName || "CHARLEROI"}
          familyName={familyName}
          familyId={`public-${familyName}`}
          initialDate={arrivalDate}
          lockDate
          prefilledCounts={reportSummary || undefined}
        />
      )}
    </main>
  );
}
