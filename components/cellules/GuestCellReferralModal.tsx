"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  Check,
  ChevronDown,
  Home,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { listCellsForIntegrationReferral, referGuestToHouseCell } from "@/app/actions/cellules";
import { belgianLocality } from "@/lib/belgian-locality";
import { rankedCells, type AddressMatch, type Point } from "@/lib/cellules-proximity";
import { geocodeAddressQuery } from "@/lib/geocode-address";
import PoimenLoader from "@/components/brand/PoimenLoader";
import styles from "./GuestCellReferralModal.module.css";

export interface ReferralGuestTarget {
  id: string;
  firstName: string;
  lastName: string;
  address?: string;
  phone?: string;
  email?: string;
}

export interface ReferralCellItem {
  id: string;
  name: string;
  city?: string | null;
  meeting_area?: string | null;
  meeting_day?: string | null;
  meeting_time?: string | null;
  pilotName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface ReferralResultInfo {
  guestId: string;
  cellId: string;
  cellName: string;
  alreadyExists?: boolean;
  savedAddress?: string;
}

const emptySubscribe = () => () => {};

export default function GuestCellReferralModal({
  isOpen,
  onClose,
  churchId,
  guest,
  onReferred,
  initialCells,
}: {
  isOpen: boolean;
  onClose: () => void;
  churchId: string;
  guest: ReferralGuestTarget | null;
  onReferred?: (info: ReferralResultInfo) => void;
  initialCells?: ReferralCellItem[];
}) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  if (!isOpen || !guest || !mounted) return null;

  return createPortal(
    <GuestCellReferralModalContent
      key={`${churchId}:${guest.id}:${guest.address || ""}`}
      onClose={onClose}
      churchId={churchId}
      guest={guest}
      onReferred={onReferred}
      initialCells={initialCells}
    />,
    document.body,
  );
}

function GuestCellReferralModalContent({
  onClose,
  churchId,
  guest,
  onReferred,
  initialCells,
}: {
  onClose: () => void;
  churchId: string;
  guest: ReferralGuestTarget;
  onReferred?: (info: ReferralResultInfo) => void;
  initialCells?: ReferralCellItem[];
}) {
  const initialAddress = (guest.address || "").trim();
  const initialLocal = initialAddress ? belgianLocality(initialAddress) : null;
  const withoutPostcode = initialAddress.replace(/\b\d{4}\b/g, "").trim();
  const hasExtraStreetDetail = Boolean(
    initialLocal &&
      (/\d/.test(withoutPostcode) ||
        /\b(rue|avenue|av\.?|boulevard|bd\.?|chauss[eé]e|place|clos|dr[eè]ve|all[eé]e|impasse|square|chemin|quai|straat|laan|plein)\b/i.test(
          withoutPostcode,
        )),
  );
  const needsAutoGeocode = Boolean(initialAddress.length >= 3 && (!initialLocal || hasExtraStreetDetail));

  const [cells, setCells] = useState<ReferralCellItem[]>(() => initialCells || []);
  const [loading, setLoading] = useState(() => !initialCells);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedCellId, setSelectedCellId] = useState("");
  const [note, setNote] = useState("");

  const [addressInput, setAddressInput] = useState(initialAddress);
  const [origin, setOrigin] = useState<AddressMatch | null>(() =>
    initialLocal
      ? { latitude: initialLocal.latitude, longitude: initialLocal.longitude, label: initialLocal.label }
      : null,
  );
  const [locating, setLocating] = useState(() => needsAutoGeocode);
  const [geoError, setGeoError] = useState("");
  const [saveAddressToGuest, setSaveAddressToGuest] = useState(() => !initialAddress);

  const geocodeAbortRef = useRef<AbortController | null>(null);
  const geocodeSeqRef = useRef(0);

  // Load church cells unless pre-provided
  useEffect(() => {
    if (initialCells) return;
    let cancelled = false;
    void listCellsForIntegrationReferral(churchId)
      .then(res => {
        if (cancelled) return;
        setLoading(false);
        if (!res.success) {
          setError(res.error || "Impossible de charger les cellules de l’église.");
          setCells([]);
          return;
        }
        setError("");
        setCells(res.cells || []);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setError("Impossible de charger les cellules de l’église.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [churchId, initialCells]);

  // Automatically geocode pre-filled street / international address via Photon/OpenStreetMap
  useEffect(() => {
    if (!needsAutoGeocode) return;
    const controller = new AbortController();
    geocodeAbortRef.current = controller;
    const seq = ++geocodeSeqRef.current;

    void geocodeAddressQuery(initialAddress, controller.signal).then(res => {
      if (seq !== geocodeSeqRef.current || controller.signal.aborted) return;
      setLocating(false);
      if (res.ok) {
        setOrigin(res.match);
        setGeoError("");
      } else if (!initialLocal) {
        setGeoError(res.error);
      }
    });

    return () => {
      controller.abort();
    };
  }, [initialAddress, initialLocal, needsAutoGeocode]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, submitting]);

  const handleLocateAddress = async () => {
    geocodeAbortRef.current?.abort();
    const seq = ++geocodeSeqRef.current;
    const trimmed = addressInput.trim();
    if (!trimmed) {
      setOrigin(null);
      setGeoError("");
      setLocating(false);
      return;
    }

    const controller = new AbortController();
    geocodeAbortRef.current = controller;
    setLocating(true);
    setGeoError("");

    const res = await geocodeAddressQuery(trimmed, controller.signal);
    if (seq !== geocodeSeqRef.current) return;
    setLocating(false);

    if (res.ok) {
      setOrigin(res.match);
      setGeoError("");
      setSelectedCellId(""); // Highlight the newly calculated closest cell
    } else if (res.error) {
      setOrigin(null);
      setGeoError(res.error);
    }
  };

  const ranked = useMemo(() => {
    const pt: Point | null = origin ? { latitude: origin.latitude, longitude: origin.longitude } : null;
    const sorted = rankedCells(cells, pt);
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(c =>
      `${c.name || ""} ${c.city || ""} ${c.meeting_area || ""} ${c.pilotName || ""}`.toLowerCase().includes(q),
    );
  }, [cells, origin, search]);

  const effectiveSelectedCellId =
    selectedCellId && ranked.some(c => c.id === selectedCellId) ? selectedCellId : ranked[0]?.id || "";

  const trimmedAddress = addressInput.trim();
  const addressChanged = Boolean(trimmedAddress) && trimmedAddress.toLowerCase() !== initialAddress.toLowerCase();
  const firstName = guest.firstName?.trim() || "l’invité(e)";
  const contactLine = [guest.phone, guest.email].filter(Boolean).join(" · ");

  const handleSubmit = async () => {
    if (!effectiveSelectedCellId || !churchId) return;
    setSubmitting(true);
    setError("");
    const res = await referGuestToHouseCell(churchId, guest.id, effectiveSelectedCellId, note, {
      guestAddress: trimmedAddress || undefined,
      saveAddressToGuest: addressChanged && saveAddressToGuest,
    });
    setSubmitting(false);
    if (!res.success) {
      setError(res.error || "Impossible d’envoyer cette orientation.");
      return;
    }
    onReferred?.({
      guestId: guest.id,
      cellId: effectiveSelectedCellId,
      cellName: res.cellName,
      alreadyExists: res.alreadyExists,
      savedAddress: res.savedAddress,
    });
    onClose();
  };

  return (
    <div
      className={styles.backdrop}
      onClick={e => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="cdm-referral-title">
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.headerIcon} aria-hidden="true">
              <Home size={20} />
            </span>
            <div className={styles.headerTitleWrap}>
              <h2 id="cdm-referral-title">Orienter vers une cellule</h2>
              <p className={styles.guestSubtitle}>
                <strong>
                  {guest.firstName} {guest.lastName}
                </strong>
                {contactLine ? ` · ${contactLine}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Fermer"
            disabled={submitting}
          >
            <X size={20} />
          </button>
        </div>

        <div className={styles.body}>
          {/* Étape 1 — Adresse / Proximité */}
          <section className={styles.stepCard} aria-labelledby="cdm-step-1">
            <div className={styles.stepHeader}>
              <div className={styles.stepHeading}>
                <span className={styles.stepBadge} aria-hidden="true">1</span>
                <h3 id="cdm-step-1" className={styles.stepTitle}>Où habite {firstName} ?</h3>
              </div>
            </div>

            {!origin && !locating && (
              <p className={styles.helperText}>
                {initialAddress
                  ? "Ajustez la commune ou le code postal si besoin pour recalculer la cellule la plus proche."
                  : "Aucune adresse sur la fiche. Indiquez sa commune, son code postal ou sa rue pour trouver la cellule la plus proche."}
              </p>
            )}

            <form
              className={styles.addressForm}
              onSubmit={e => {
                e.preventDefault();
                void handleLocateAddress();
              }}
            >
              <div className={styles.addressSearchBox}>
                <MapPin size={18} aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Commune, code postal ou rue de l’invité"
                  value={addressInput}
                  onChange={e => {
                    setAddressInput(e.target.value);
                    if (geoError) setGeoError("");
                  }}
                  placeholder="Ex. 1050 Ixelles, Anderlecht, Rue Neuve 12…"
                  maxLength={240}
                />
                {addressInput && (
                  <button
                    type="button"
                    className={styles.clearInputBtn}
                    aria-label="Effacer l’adresse"
                    onClick={() => {
                      geocodeAbortRef.current?.abort();
                      setAddressInput("");
                      setOrigin(null);
                      setGeoError("");
                      setLocating(false);
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className={styles.locateBtn}
                disabled={locating || trimmedAddress.length < 3}
              >
                {locating ? <Loader2 size={16} className={styles.spin} /> : <Search size={16} />}
                {locating ? "Calcul…" : "Trouver"}
              </button>
            </form>

            {locating && (
              <div className={styles.geoSearching} role="status">
                <Loader2 size={15} className={styles.spin} />
                Recherche de la cellule la plus proche…
              </div>
            )}

            {origin && !locating && (
              <div className={styles.originStatus} role="status">
                <Check size={17} aria-hidden="true" />
                <span>
                  Cellules classées depuis <strong>{origin.label}</strong>
                </span>
              </div>
            )}

            {geoError && !locating && (
              <p className={styles.geoError} role="alert">
                {geoError}
              </p>
            )}

            {addressChanged && (
              <label className={styles.saveAddressCheck}>
                <input
                  type="checkbox"
                  checked={saveAddressToGuest}
                  onChange={e => setSaveAddressToGuest(e.target.checked)}
                />
                <span>
                  {initialAddress
                    ? `Mettre à jour l’adresse sur la fiche de ${firstName}`
                    : `Enregistrer cette adresse sur la fiche de ${firstName}`}
                </span>
              </label>
            )}
          </section>

          {/* Étape 2 — Choix de la cellule */}
          <section className={styles.stepSection} aria-labelledby="cdm-step-2">
            <div className={styles.stepHeader}>
              <div className={styles.stepHeading}>
                <span className={styles.stepBadge} aria-hidden="true">2</span>
                <h3 id="cdm-step-2" className={styles.stepTitle}>Choisir la cellule</h3>
              </div>
              {!loading && cells.length > 0 && (
                <span className={styles.countPill}>
                  {ranked.length} cellule{ranked.length > 1 ? "s" : ""}
                </span>
              )}
            </div>

            {loading ? (
              <div className={styles.loading}>
                <PoimenLoader size="sm" label="Chargement des cellules disponibles…" />
              </div>
            ) : cells.length === 0 ? (
              <div className={styles.empty}>
                Aucune cellule active avec pilote ou copilote n’est encore ouverte dans cette église.
              </div>
            ) : (
              <>
                {cells.length > 5 && (
                  <label className={styles.searchBox}>
                    <Search size={16} aria-hidden="true" />
                    <input
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Filtrer par nom, commune ou pilote…"
                    />
                  </label>
                )}

                <div className={styles.cellList} role="radiogroup" aria-label="Choisir une cellule de maison">
                  {ranked.map((cell, index) => {
                    const selected = effectiveSelectedCellId === cell.id;
                    const isClosest = Boolean(origin && index === 0 && cell.distance !== null && !search.trim());
                    const areaText = [cell.meeting_area, cell.city].filter(Boolean).join(", ");
                    const scheduleText = cell.meeting_day
                      ? `${cell.meeting_day}${cell.meeting_time ? ` · ${String(cell.meeting_time).slice(0, 5)}` : ""}`
                      : "";

                    return (
                      <button
                        key={cell.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`${styles.cellOption} ${selected ? styles.cellOptionSelected : ""}`}
                        onClick={() => setSelectedCellId(cell.id)}
                      >
                        <span className={styles.radioMark} aria-hidden="true">
                          {selected ? <Check size={14} strokeWidth={3} /> : null}
                        </span>
                        <div className={styles.cellBody}>
                          <div className={styles.cellTopRow}>
                            <div className={styles.cellTitleGroup}>
                              <span className={styles.cellName}>{cell.name}</span>
                            </div>
                            {cell.distance !== null ? (
                              <span className={isClosest ? styles.closestBadge : styles.distance}>
                                {isClosest && <Sparkles size={12} aria-hidden="true" />}
                                {isClosest ? "La plus proche · " : ""}
                                {cell.distance < 1
                                  ? "< 1 km"
                                  : `${cell.distance.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} km`}
                              </span>
                            ) : origin ? (
                              <span className={`${styles.distance} ${styles.distanceUnknown}`}>Distance non calculée</span>
                            ) : null}
                          </div>

                          <div className={styles.cellDetails}>
                            <span className={styles.cellDetailItem}>
                              <MapPin size={14} aria-hidden="true" />
                              {areaText || "Secteur à préciser"}
                            </span>
                            {scheduleText && (
                              <span className={styles.cellDetailItem}>
                                <Calendar size={14} aria-hidden="true" />
                                {scheduleText}
                              </span>
                            )}
                          </div>

                          {cell.pilotName && (
                            <span className={styles.cellPilot}>Pilote : {cell.pilotName}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                  {ranked.length === 0 && (
                    <div className={styles.empty}>Aucune cellule ne correspond à votre filtre.</div>
                  )}
                </div>

                {/* Message facultatif pour le pilote (progressive disclosure) */}
                <details className={styles.noteDetails}>
                  <summary className={styles.noteSummary}>
                    <span className={styles.noteSummaryLabel}>
                      <MessageSquarePlus size={16} aria-hidden="true" />
                      Ajouter un message pour le pilote (facultatif)
                    </span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </summary>
                  <div className={styles.noteFieldWrap}>
                    <textarea
                      rows={3}
                      aria-label="Message pour le pilote de la cellule"
                      value={note}
                      onChange={e => setNote(e.target.value)}
                      placeholder="Ex. Disponible dès ce jeudi, préfère être contacté(e) le soir après 18 h…"
                      maxLength={800}
                    />
                  </div>
                </details>
              </>
            )}
          </section>

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.cancelBtn}
            onClick={onClose}
            disabled={submitting}
          >
            Annuler
          </button>
          <button
            type="button"
            className={styles.submitBtn}
            onClick={() => void handleSubmit()}
            disabled={submitting || loading || !effectiveSelectedCellId || cells.length === 0}
          >
            {submitting ? <Loader2 size={16} className={styles.spin} /> : <Send size={16} />}
            {submitting ? "Envoi…" : "Envoyer au pilote"}
          </button>
        </div>
      </div>
    </div>
  );
}
