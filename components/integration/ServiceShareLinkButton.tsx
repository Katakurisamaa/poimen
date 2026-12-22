"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  RotateCcw,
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

  const loadStatus = useCallback(async () => {
    if (!churchId || churchId === "default") return;
    setLoadingStatus(true);
    setError("");
    try {
      const accessToken = await getFreshAccessToken();
      const res = await getServiceShareLinkStatusAction(churchId, accessToken || undefined);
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
    } catch {
      setError("Impossible de charger le statut du lien.");
    } finally {
      setLoadingStatus(false);
    }
  }, [churchId]);

  useEffect(() => {
    if (!isOpen) return;
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          setSavedToken(typeof parsed?.token === "string" ? parsed.token : "");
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
    void loadStatus();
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

  const handleCreateOrRotate = async () => {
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
      const res = await createServiceShareLinkAction({
        churchId,
        pinCode: cleanPin,
        accessToken: accessToken || undefined,
      });
      if (!res.success) {
        setError(res.error || "Impossible de créer le lien.");
        return;
      }
      setSavedToken(res.token);
      setSavedPin(res.pinCode);
      setPinDraft(randomPin4());
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ token: res.token, pin: res.pinCode }));
        } catch {
          // Ignore storage errors.
        }
      }
      setStatus({ exists: true, active: true, hasPin: true, revokedAt: null, lastUsedAt: null });
      notify("Lien Service & Culte créé avec code PIN.");
    } catch {
      setError("Erreur lors de la création du lien.");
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
                Un seul lien protégé par code PIN à 4 chiffres : l’équipe peut consulter, remplir et télécharger le planning du mois, le positionnement au culte et le CR du culte.
              </p>

              <div className={styles.statusRow}>
                {loadingStatus ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>
                    <Loader2 size={13} className="animate-spin" /> Vérification…
                  </span>
                ) : !status?.exists ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>Aucun lien créé</span>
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

              {!loadingStatus && status?.exists && status.hasPin && shareUrl && (
                <div className={styles.urlBox}>
                  <span className={styles.urlBoxLabel}>
                    Lien actif · {defaultTab === "positionnement" ? "Positionnement" : defaultTab === "cr_culte" ? "CR Culte" : "Planning"}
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

              {!loadingStatus && status?.exists && (!shareUrl || !status.hasPin) && (
                <p className={styles.noteHint}>
                  {!status.hasPin
                    ? "L’ancien lien n’avait pas encore de code PIN. Choisissez un PIN à 4 chiffres ci-dessous puis régénérez le lien."
                    : "Un lien est déjà actif sur un autre appareil. Pour sécurité, le lien et son code PIN ne sont pas réaffichés ici : choisissez un nouveau code PIN ci-dessous pour régénérer."}
                </p>
              )}

              {!loadingStatus && (
                <div className={styles.pinField}>
                  <label htmlFor="service-share-pin">
                    {status?.exists ? "Nouveau code PIN (pour régénérer)" : "Code PIN à 4 chiffres"}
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
                      onClick={() => void handleCreateOrRotate()}
                    >
                      {creating ? <Loader2 size={14} className="animate-spin" /> : status?.exists ? <RotateCcw size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                      <span>{creating ? "En cours…" : status?.exists ? "Régénérer lien + PIN" : "Créer le lien"}</span>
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

              <p className={styles.noteHint}>
                Couper l’accès bloque immédiatement la consultation et l’édition tout en conservant le même lien et le même PIN si vous rétablissez ensuite.
              </p>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
