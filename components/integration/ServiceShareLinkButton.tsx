"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Share2,
  Unlock,
  X,
} from "lucide-react";
import { getFreshAccessToken } from "@/lib/supabase";
import { getActiveContext } from "@/lib/client-session";
import { useWorkspace } from "@/lib/use-workspace";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import {
  createServiceShareLinkAction,
  getServiceShareLinkStatusAction,
  setServiceShareLinkAccessAction,
  updateServiceSharePinAction,
} from "@/app/actions/auth";
import { shortServicePortalUrl } from "@/lib/short-links";
import styles from "./ServiceShareLinkButton.module.css";

interface Props {
  churchId?: string | null;
  churchName?: string | null;
  defaultTab?: "planning" | "positionnement" | "cr_culte";
  className?: string;
}

interface LinkStatusMeta {
  exists: boolean;
  active: boolean;
  hasPin: boolean;
  revokedAt?: string | null;
  lastUsedAt?: string | null;
}

function randomPin4() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function formatLastUsed(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `Dernier accès : ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

export default function ServiceShareLinkButton({
  churchId,
  churchName,
  defaultTab = "planning",
  className,
}: Props) {
  const workspace = useWorkspace();
  const { notify } = useFeedback();

  const role = workspace.role.toLowerCase().trim().replaceAll("_", " ");
  const activeMeta = typeof window !== "undefined" ? (getActiveContext()?.metadata as Record<string, any> | undefined) : undefined;
  const canManage =
    workspace.isSuperAdmin ||
    ["integration responsable", "integration second", "super admin", "admin"].includes(role) ||
    Boolean(activeMeta?.can_dispatch_all);

  const [isOpen, setIsOpen] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<LinkStatusMeta | null>(null);
  const [pinDraft, setPinDraft] = useState(() => randomPin4());
  const [savedToken, setSavedToken] = useState("");
  const [savedPin, setSavedPin] = useState("");
  const [copied, setCopied] = useState(false);

  const storageKey = churchId ? `poimen_service_share_v2_${churchId}` : "";

  const loadStatus = useCallback(async (localKnownToken?: string) => {
    if (!churchId || churchId === "default") return;
    setLoadingStatus(true);
    setError("");
    try {
      const accessToken = await getFreshAccessToken();
      const res = await getServiceShareLinkStatusAction(churchId, accessToken || undefined, localKnownToken || undefined);
      if (!res.success) {
        setError(res.error || "Impossible de lire le statut du lien.");
        return;
      }
      setStatus({
        exists: res.exists,
        active: res.active,
        hasPin: res.hasPin,
        revokedAt: res.revokedAt,
        lastUsedAt: res.lastUsedAt,
      });
      if (res.token) {
        setSavedToken(res.token);
        if (storageKey) {
          try {
            const prevRaw = localStorage.getItem(storageKey);
            const prev = prevRaw ? JSON.parse(prevRaw) : {};
            localStorage.setItem(storageKey, JSON.stringify({ ...prev, token: res.token }));
          } catch {
            // Ignore storage errors.
          }
        }
      }
    } catch {
      setError("Impossible de charger le statut du lien.");
    } finally {
      setLoadingStatus(false);
    }
  }, [churchId, storageKey]);

  useEffect(() => {
    if (!isOpen) return;
    let localToken = "";
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          localToken = typeof parsed?.token === "string" ? parsed.token : "";
          setSavedToken(localToken);
          setSavedPin(typeof parsed?.pin === "string" ? parsed.pin : "");
        } else {
          setSavedToken("");
          setSavedPin("");
        }
      } catch {
        setSavedToken("");
        setSavedPin("");
      }
    }
    void loadStatus(localToken);
  }, [isOpen, loadStatus, storageKey]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  if (!canManage || !churchId || churchId === "default") return null;

  const shareUrl = savedToken && typeof window !== "undefined"
    ? shortServicePortalUrl(savedToken, defaultTab, window.location.origin)
    : "";

  const handleSavePinOrInit = async (forceInitPermanent = false) => {
    if (!churchId || creating) return;
    const cleanPin = pinDraft.replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(cleanPin)) {
      setError("Saisissez un code PIN à 4 chiffres.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const accessToken = await getFreshAccessToken();
      const shouldCreate = forceInitPermanent || !status?.exists;
      const res = shouldCreate
        ? await createServiceShareLinkAction({
            churchId,
            pinCode: cleanPin,
            accessToken: accessToken || undefined,
          })
        : await updateServiceSharePinAction({
            churchId,
            pinCode: cleanPin,
            accessToken: accessToken || undefined,
            knownToken: savedToken || undefined,
          });
      if (!res.success) {
        setError(res.error || "Impossible d’enregistrer le code PIN.");
        return;
      }
      const nextToken = res.token || savedToken;
      if (nextToken) setSavedToken(nextToken);
      setSavedPin(res.pinCode);
      setPinDraft(randomPin4());
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ token: nextToken, pin: res.pinCode }));
        } catch {
          // Ignore storage errors.
        }
      }
      setStatus(prev => ({
        exists: true,
        active: res.active,
        hasPin: true,
        revokedAt: res.active ? null : (prev?.revokedAt ?? null),
        lastUsedAt: prev?.lastUsedAt ?? null,
      }));
      notify(
        res.updatedPinOnly
          ? `Code PIN mis à jour (${res.pinCode}). Le lien reste identique.`
          : `Lien permanent Service & Culte créé (PIN : ${res.pinCode}).`
      );
    } catch {
      setError("Erreur lors de la mise à jour du lien.");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAccess = async (enabled: boolean) => {
    if (!churchId || toggling) return;
    setToggling(true);
    setError("");
    try {
      const accessToken = await getFreshAccessToken();
      const res = await setServiceShareLinkAccessAction({
        churchId,
        enabled,
        accessToken: accessToken || undefined,
      });
      if (!res.success) {
        setError(res.error || "Impossible de modifier l’accès.");
        return;
      }
      setStatus({
        exists: res.exists,
        active: res.active,
        hasPin: res.hasPin,
        revokedAt: res.revokedAt,
        lastUsedAt: res.lastUsedAt,
      });
      notify(enabled ? "Lien Service & Culte réactivé." : "Accès au lien Service & Culte coupé.");
    } catch {
      setError("Impossible de modifier l’accès au lien.");
    } finally {
      setToggling(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      notify("Lien copié dans le presse-papier.");
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      notify("Copiez le lien manuellement dans le champ affiché.");
    }
  };

  const handleShareWhatsApp = () => {
    if (!shareUrl) return;
    const label = defaultTab === "positionnement"
      ? "le positionnement au culte, le planning et le CR du culte"
      : defaultTab === "cr_culte"
        ? "le CR du culte, le planning et le positionnement"
        : "le planning du mois, le positionnement et le CR du culte";
    const pinLine = savedPin ? `\nCode d’accès (PIN) : *${savedPin}*` : "";
    const text = `Bonjour l’équipe${churchName ? ` ${churchName}` : ""} ✨\nVoici le lien en ligne Poimén pour consulter, compléter et télécharger ${label} (synchronisé en direct) :\n${shareUrl}${pinLine}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <>
      <button
        type="button"
        className={`${styles.triggerBtn} ${className || ""}`}
        onClick={() => setIsOpen(true)}
        title="Partager le lien en ligne Service & Culte aux conseillers"
      >
        <Share2 size={14} aria-hidden="true" />
        <span>Lien en ligne</span>
      </button>

      {typeof document !== "undefined" && isOpen && createPortal(
        <div
          className={styles.overlay}
          onClick={e => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="service-share-modal-title">
            <header className={styles.header}>
              <div className={styles.headerTitle}>
                <span className={styles.headerIcon}><Link2 size={18} aria-hidden="true" /></span>
                <div>
                  <h2 id="service-share-modal-title">Lien en ligne · Service &amp; Culte</h2>
                  <small>Planning, Positionnement et CR Culte · code PIN</small>
                </div>
              </div>
              <button type="button" className={styles.closeBtn} onClick={() => setIsOpen(false)} aria-label="Fermer">
                <X size={17} />
              </button>
            </header>

            <div className={styles.body}>
              <p className={styles.description}>
                Lien permanent protégé par code PIN à 4 chiffres : l’adresse reste toujours la même, vous changez uniquement le code ou coupez l’accès quand vous voulez.
              </p>

              <div className={styles.statusRow}>
                {loadingStatus ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>
                    <Loader2 size={13} className="animate-spin" /> Vérification…
                  </span>
                ) : !status?.exists ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>Aucun lien activé</span>
                ) : status.active && status.hasPin ? (
                  <span className={`${styles.statusBadge} ${styles.statusActive}`}>
                    <Check size={13} aria-hidden="true" /> Accès actif · PIN requis
                  </span>
                ) : status.active && !status.hasPin ? (
                  <span className={`${styles.statusBadge} ${styles.statusPaused}`}>
                    <KeyRound size={13} aria-hidden="true" /> PIN à définir
                  </span>
                ) : (
                  <span className={`${styles.statusBadge} ${styles.statusPaused}`}>
                    <Lock size={13} aria-hidden="true" /> Accès coupé
                  </span>
                )}
                {status?.lastUsedAt && (
                  <span className={styles.statusMeta}>{formatLastUsed(status.lastUsedAt)}</span>
                )}
              </div>

              {error && <div className={styles.errorBox} role="alert">{error}</div>}

              {!loadingStatus && status?.exists && shareUrl && (
                <div className={styles.urlBox}>
                  <span className={styles.urlBoxLabel}>
                    Lien permanent · {defaultTab === "positionnement" ? "Positionnement" : defaultTab === "cr_culte" ? "CR Culte" : "Planning"}
                  </span>
                  <div className={styles.urlText}>{shareUrl}</div>
                  {savedPin && (
                    <div className={styles.pinPill}>
                      <KeyRound size={13} aria-hidden="true" />
                      <span>Code PIN :</span>
                      <strong>{savedPin}</strong>
                    </div>
                  )}
                  <div className={styles.actionsRow}>
                    <button type="button" className={styles.primaryBtn} onClick={() => void handleCopy()}>
                      {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      <span>{copied ? "Copié" : "Copier le lien"}</span>
                    </button>
                    <button type="button" className={styles.whatsappBtn} onClick={handleShareWhatsApp}>
                      <MessageCircle size={15} aria-hidden="true" />
                      <span>WhatsApp</span>
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.secondaryBtn}
                      style={{ textDecoration: "none", flex: "0 0 auto" }}
                      title="Ouvrir l’espace en ligne"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}

              {!loadingStatus && status?.exists && !shareUrl && (
                <div className={styles.actionsRow} style={{ flexDirection: "column", alignItems: "stretch" }}>
                  <p className={styles.noteHint}>
                    Ce lien a été créé avant la synchronisation permanente : initialisez-le une seule fois pour qu’il reste visible sur tous vos appareils.
                  </p>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={creating || toggling || !/^\d{4}$/.test(pinDraft)}
                    onClick={() => void handleSavePinOrInit(true)}
                  >
                    <Link2 size={14} aria-hidden="true" />
                    <span>Initialiser le lien permanent avec le PIN ci-dessous</span>
                  </button>
                </div>
              )}

              {!loadingStatus && (
                <div className={styles.pinField}>
                  <label htmlFor="service-share-pin">
                    {status?.exists ? "Changer le code PIN" : "Code PIN à 4 chiffres"}
                  </label>
                  <div className={styles.pinInputRow}>
                    <input
                      id="service-share-pin"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinDraft}
                      onChange={e => {
                        setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 4));
                        if (error) setError("");
                      }}
                      className={styles.pinInput}
                      placeholder="4829"
                    />
                    <button
                      type="button"
                      className={status?.exists ? styles.secondaryBtn : styles.primaryBtn}
                      disabled={creating || toggling || !/^\d{4}$/.test(pinDraft)}
                      onClick={() => void handleSavePinOrInit(false)}
                    >
                      {creating ? <Loader2 size={14} className="animate-spin" /> : status?.exists ? <KeyRound size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                      <span>{creating ? "En cours…" : status?.exists ? "Changer le code PIN" : "Activer le lien"}</span>
                    </button>
                  </div>
                </div>
              )}

              {!loadingStatus && status?.exists && (
                <div className={styles.actionsRow}>
                  {status.active ? (
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      disabled={toggling || creating}
                      onClick={() => void handleToggleAccess(false)}
                    >
                      {toggling ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} aria-hidden="true" />}
                      <span>Couper l’accès</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={toggling || creating}
                      onClick={() => void handleToggleAccess(true)}
                    >
                      {toggling ? <Loader2 size={14} className="animate-spin" /> : <Unlock size={14} aria-hidden="true" />}
                      <span>Rétablir l’accès</span>
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <span className={styles.noteHint}>Besoin de partager plusieurs liens ?</span>
                <Link
                  href="/dashboard/liens"
                  onClick={() => setIsOpen(false)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 700, color: "var(--accent)", textDecoration: "none", whiteSpace: "nowrap" }}
                >
                  <span>Liens utiles</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
