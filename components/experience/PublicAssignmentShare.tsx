"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CircleAlert, Eye, Loader2, Phone, Mail, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import CustomSelect from "@/components/ui/CustomSelect";
import PoimenLogo from "@/components/brand/PoimenLogo";
import GuestArrivalDetailsModal, { type GuestFullProfile } from "@/components/experience/GuestArrivalDetailsModal";
import type { AssignmentShareDateBasis } from "@/lib/assignment-history";
import styles from "./PublicAssignmentShare.module.css";

interface ShareCounselor {
  id: string | null;
  name: string;
}

interface PublicShareResponse {
  ok: boolean;
  error?: string;
  dateBasis?: AssignmentShareDateBasis;
  arrivalDate?: string;
  startDate?: string;
  endDate?: string;
  expiresAt?: string;
  counselors?: ShareCounselor[];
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

function counselorKey(counselor: ShareCounselor) {
  return counselor.id ? `id:${counselor.id}` : `name:${counselor.name.toLocaleLowerCase("fr")}`;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export default function PublicAssignmentShare() {
  const [token, setToken] = useState("");
  const [counselors, setCounselors] = useState<ShareCounselor[]>([]);
  const [guests, setGuests] = useState<GuestFullProfile[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dateBasis, setDateBasis] = useState<AssignmentShareDateBasis>("arrival");
  const [expiresAt, setExpiresAt] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedGuest, setSelectedGuest] = useState<GuestFullProfile | null>(null);
  const requestNumber = useRef(0);

  const selectedCounselor = useMemo(
    () => counselors.find(counselor => counselorKey(counselor) === selectedKey) || null,
    [counselors, selectedKey]
  );

  const loadShare = useCallback(async (counselor: ShareCounselor | null) => {
    const currentRequest = ++requestNumber.current;
    setIsLoading(true);
    setError("");
    try {
      // New links use a compact 22-character fragment; older 64-character links still work.
      const rpcToken = /^[0-9a-f]{64}$/.test(token) ? token : await sha256Hex(token);
      const { data, error: rpcError } = await supabase.rpc("get_public_assignment_share", {
        p_token: rpcToken,
        p_counselor_id: counselor?.id || null,
        p_counselor_name: counselor?.name || null,
      });
      if (rpcError) throw rpcError;
      const result = data as unknown as PublicShareResponse;
      if (currentRequest !== requestNumber.current) return;
      if (!result?.ok) {
        setError(result?.error || "Ce lien n’est pas disponible.");
        setCounselors([]);
        setGuests([]);
        return;
      }
      setCounselors(result.counselors || []);
      setGuests(result.guests || []);
      setStartDate(result.startDate || result.arrivalDate || "");
      setEndDate(result.endDate || result.arrivalDate || "");
      setDateBasis(result.dateBasis === "assignment" ? "assignment" : "arrival");
      setExpiresAt(result.expiresAt || "");
    } catch (requestError) {
      if (currentRequest === requestNumber.current) {
        const backendError = requestError as { code?: string; message?: string };
        const missingFormField = backendError?.code === "42703" || /column .* does not exist/i.test(backendError?.message || "");
        const missingShareFunction = backendError?.code === "PGRST202" || /schema cache|could not find the function/i.test(backendError?.message || "");
        console.error("Public assignment share request failed", backendError);
        setError(missingFormField
          ? "La base de données doit recevoir la migration 202611030003_public_assignment_share_form_fields.sql pour afficher les fiches complètes."
          : missingShareFunction
            ? "La fonction de partage doit être installée sur Supabase. Appliquez les migrations de partage puis rechargez la page."
            : `Impossible de charger les affectations. Vérifiez votre connexion puis réessayez.${backendError?.code ? ` (code ${backendError.code})` : ""}`);
        setGuests([]);
      }
    } finally {
      if (currentRequest === requestNumber.current) setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const hashToken = window.location.hash.slice(1);
    if (!/^(?:[A-Za-z0-9_-]{22}|[0-9a-f]{64})$/.test(hashToken)) {
      setError("Ce lien est incomplet ou invalide. Demandez à l’équipe d’intégration de vous le renvoyer.");
      setIsLoading(false);
      return;
    }
    setToken(hashToken);
  }, []);

  useEffect(() => {
    if (!token) return;
    setSelectedKey("");
    void loadShare(null);
    return () => { requestNumber.current += 1; };
  }, [loadShare, token]);

  const handleCounselorChange = (key: string) => {
    setSelectedKey(key);
    const counselor = counselors.find(candidate => counselorKey(candidate) === key) || null;
    void loadShare(counselor);
  };

  const formattedExpiry = expiresAt ? new Date(expiresAt).toLocaleDateString("fr-BE") : "";
  const periodLabel = dateBasis === "assignment" ? "Affectations" : "Arrivées";

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.brand}>
          <PoimenLogo size="navigation" />
        </header>

        <section className={styles.hero}>
          <span className={styles.eyebrow}>ACCÈS PARTAGÉ PAR L’ÉQUIPE D’INTÉGRATION</span>
          <h1>Mes affectations</h1>
          <p>Choisissez votre nom pour consulter les personnes qui vous ont été confiées.</p>
          {startDate && endDate && (
            <div className={styles.dateBadge}>
              <CalendarDays size={17} />
              {periodLabel} du {formatDate(startDate)}{startDate !== endDate && ` au ${formatDate(endDate)}`}
            </div>
          )}
        </section>

        {error ? (
          <section className={styles.notice} role="alert">
            <CircleAlert size={20} />
            <div><strong>Lien indisponible</strong><p>{error}</p></div>
          </section>
        ) : (
          <>
            <section className={styles.selectorCard}>
              <span className={styles.selectorLabel}>Votre nom</span>
              <CustomSelect
                value={selectedKey}
                onChange={handleCounselorChange}
                options={counselors.map(counselor => ({ value: counselorKey(counselor), label: counselor.name }))}
                placeholder="Sélectionnez votre nom"
                ariaLabel="Choisir son nom parmi les conseillers"
                searchable={counselors.length >= 6}
                disabled={isLoading && counselors.length === 0}
                style={{ width: "100%" }}
              />
              <p>Ce lien donne accès aux fiches d’affectation de cette période, sans connexion à un compte.</p>
            </section>

            {isLoading ? (
              <div className={styles.loading}><Loader2 size={22} className={styles.spinner} /><span>Chargement des affectations…</span></div>
            ) : !selectedCounselor ? (
              counselors.length === 0 ? (
                <div className={styles.empty}><Users size={25} /><p>Aucun conseiller n’est disponible pour cette liste.</p></div>
              ) : null
            ) : guests.length === 0 ? (
              <div className={styles.empty}>
                <Users size={25} />
                <h2>Aucune affectation sur cette période</h2>
                <p>Aucune personne n’a été affectée à {selectedCounselor.name} sur la période sélectionnée.</p>
              </div>
            ) : (
              <section className={styles.results} aria-live="polite">
                <div className={styles.resultsHeader}>
                  <div><span className={styles.resultsKicker}>CONSEILLER</span><h2>{selectedCounselor.name}</h2></div>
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
                        <button type="button" onClick={() => setSelectedGuest(guest)}><Eye size={15} /> Voir la fiche</button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <footer className={styles.footer}>
          <span>Lecture seule · Les fiches sont filtrées par date {dateBasis === "assignment" ? "d’affectation" : "d’arrivée"}.</span>
          {formattedExpiry && <span>Ce lien expire le {formattedExpiry}.</span>}
        </footer>
      </div>
      <GuestArrivalDetailsModal isOpen={Boolean(selectedGuest)} onClose={() => setSelectedGuest(null)} guest={selectedGuest} />
    </main>
  );
}
