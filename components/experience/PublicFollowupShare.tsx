"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Church,
  CircleAlert,
  Eye,
  KeyRound,
  Lock,
  MessageCircle,
  Phone,
  RotateCcw,
  Search,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import CustomSelect from "@/components/ui/CustomSelect";
import PoimenLogo from "@/components/brand/PoimenLogo";
import PoimenLoader from "@/components/brand/PoimenLoader";
import GuestArrivalDetailsModal, { type GuestFullProfile } from "@/components/experience/GuestArrivalDetailsModal";
import { DEFAULT_DISCIPLE_FAMILIES } from "@/lib/default-disciple-families";
import {
  formatChosenLocalChurchQuestion,
  formatChosenLocalChurchShort,
  isGuestFidelized,
  loyaltyToday,
  loyaltyWindow,
} from "@/lib/guest-loyalty";
import styles from "./PublicFollowupShare.module.css";

interface PortalCounselor {
  id: string | null;
  name: string;
  assignedCount: number;
}

interface PortalGuest extends GuestFullProfile {
  choisiNotreEglise: boolean;
  statutAffectation?: string | null;
  motifRetrait?: string | null;
  appelAbouti: boolean;
  neDecrochePas: boolean;
  fauxNumero: boolean;
  souhaitSuivi: boolean;
  raisonEchec: string;
  groupeWhatsapp: boolean;
  prevuRevenir: boolean;
  estRevenuCulte: boolean;
  interetFormation: boolean;
  prierePartage: boolean;
  interetCDM: boolean;
  integreCDM: boolean;
  cdmHostFirstName: string;
  dansFamilleDisciple: boolean;
  familleDisciple: string;
  interetBapteme: boolean;
  rdvPastoral: boolean;
  visiteDomicile: boolean;
  cocktailBienvenue: boolean;
  pcnc: boolean;
  p101: boolean;
  p201: boolean;
  p301: boolean;
  terminePCNC: boolean;
  baptemeEau: boolean;
  veutServir: boolean;
  devenuStar: boolean;
  departementStar: string;
  piliers1: boolean;
  piliers2: boolean;
  piliers3: boolean;
  piliers4: boolean;
  termine12Piliers: boolean;
  commentaireSuivi: string;
  attendance: Record<string, boolean>;
}

interface PortalResponse {
  ok: boolean;
  requiresPin?: boolean;
  invalidPin?: boolean;
  error?: string;
  churchName?: string;
  counselors?: PortalCounselor[];
  families?: string[];
  guests?: PortalGuest[];
}

type StatusFilter = "all" | "pending" | "active" | "fidelized";
type LocalChurchFilter = "all" | "chosen" | "not_yet";

const RETIRE_MOTIFS = [
  { value: "ne_decroche_pas", label: "Ne décroche pas après plusieurs relances" },
  { value: "faux_numero", label: "Faux numéro / erroné" },
  { value: "pas_de_numero", label: "Pas de numéro joignable" },
  { value: "autre_eglise", label: "Rattaché à une autre église" },
  { value: "pas_interesse", label: "Ne souhaite pas de suivi" },
  { value: "demenagement", label: "Déménagement / de passage" },
  { value: "autre", label: "Autre motif" },
];

function counselorKey(c: PortalCounselor) {
  return c.id ? `id:${c.id}` : `name:${c.name.toLocaleLowerCase("fr")}`;
}

function normalizeText(value: string) {
  return value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");
}

function formatDateShort(value?: string | null) {
  if (!value) return "Date non précisée";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatWhatsAppPhone(phone?: string | null) {
  if (!phone) return "";
  const digits = phone.replace(/[^\d+]/g, "");
  if (!digits) return "";
  if (digits.startsWith("+")) return digits.slice(1);
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return `32${digits.slice(1)}`;
  return digits;
}

function cleanDisplayComment(raw?: string | null) {
  if (!raw) return "";
  return raw
    .replace(/\[STATUT:[^\]]+\]\s*/gi, "")
    .replace(/\[MOTIF_RETRAIT:[^\]]+\]\s*/gi, "")
    .replace(/\[RAISON_ECHEC:[^\]]+\]\s*/gi, "")
    .replace(/\[HOTE_CDM:[^\]]+\]\s*/gi, "")
    .replace(/\[DEPARTEMENT_STAR:[^\]]+\]\s*/gi, "")
    .replace(/\[CHOISI_NOTRE_EGLISE\]\s*/gi, "")
    .trim();
}

function ToggleRow({
  label,
  checked,
  onToggle,
  disabled,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={styles.toggleItem}
      data-checked={checked ? "true" : "false"}
      aria-pressed={checked}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className={styles.checkBox} aria-hidden="true">
        {checked && <Check size={13} strokeWidth={2.8} />}
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function PublicFollowupShare() {
  const [token, setToken] = useState("");
  const [storagePrefix, setStoragePrefix] = useState("");

  const [churchName, setChurchName] = useState("");
  const [requiresPin, setRequiresPin] = useState(true);
  const [pinDraft, setPinDraft] = useState("");
  const [verifiedPin, setVerifiedPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [unlocking, setUnlocking] = useState(false);

  const [counselors, setCounselors] = useState<PortalCounselor[]>([]);
  const [families, setFamilies] = useState<string[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [guests, setGuests] = useState<PortalGuest[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [fatalError, setFatalError] = useState("");

  // Search & 3 coherent filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [familyFilter, setFamilyFilter] = useState<string>("all");
  const [localChurchFilter, setLocalChurchFilter] = useState<LocalChurchFilter>("all");

  // Expanded guest state & inline prompts
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [arrivalModalGuest, setArrivalModalGuest] = useState<GuestFullProfile | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<Record<string, { state: "saving" | "saved" | "error"; message?: string }>>({});
  const [dirtyNotes, setDirtyNotes] = useState<Record<string, boolean>>({});

  // Inline CDM host prompt
  const [cdmPromptGuestId, setCdmPromptGuestId] = useState<string | null>(null);
  const [cdmHostDraft, setCdmHostDraft] = useState("");

  // Inline STAR department prompt
  const [starPromptGuestId, setStarPromptGuestId] = useState<string | null>(null);
  const [starDeptDraft, setStarDeptDraft] = useState("");

  // Inline retire disclosure
  const [retireGuestId, setRetireGuestId] = useState<string | null>(null);
  const [retireMotif, setRetireMotif] = useState("ne_decroche_pas");

  const requestSeq = useRef(0);
  const savedTimers = useRef<Record<string, number>>({});

  const selectedCounselor = useMemo(
    () => counselors.find(c => counselorKey(c) === selectedKey) || null,
    [counselors, selectedKey]
  );

  const today = loyaltyToday();
  const period = useMemo(() => loyaltyWindow(today), [today]);

  const guestStatus = useCallback((guest: PortalGuest) => {
    const closed = guest.motifRetrait === "suivi_termine";
    const pending = !closed && guest.statutAffectation !== "conserve" && !guest.appelAbouti;
    return { pending, active: !closed && !pending, fidelized: isGuestFidelized(guest, period) };
  }, [period]);

  const markSaveState = useCallback((guestId: string, state: "saving" | "saved" | "error", message?: string) => {
    setSaveFeedback(prev => ({ ...prev, [guestId]: { state, message } }));
    if (savedTimers.current[guestId]) {
      window.clearTimeout(savedTimers.current[guestId]);
    }
    if (state === "saved") {
      savedTimers.current[guestId] = window.setTimeout(() => {
        setSaveFeedback(prev => {
          const next = { ...prev };
          if (next[guestId]?.state === "saved") delete next[guestId];
          return next;
        });
      }, 2200);
    }
  }, []);

  const loadPortal = useCallback(async (params: {
    portalToken: string;
    pin: string | null;
    counselor: PortalCounselor | null;
    prefix: string;
  }) => {
    const seq = ++requestSeq.current;
    setIsLoading(true);
    setFatalError("");
    setPinError("");
    try {
      const response = await fetch("/api/followup-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "load",
          token: params.portalToken,
          pinCode: params.pin || null,
          counselorId: params.counselor?.id || null,
          counselorName: params.counselor?.name || null,
        }),
      });
      const result = (await response.json().catch(() => null)) as PortalResponse | null;
      if (seq !== requestSeq.current) return;
      if (!result) {
        setFatalError("Réponse invalide du serveur. Vérifiez votre connexion puis réessayez.");
        return;
      }
      if (result.churchName) setChurchName(result.churchName);

      if (result.requiresPin) {
        setRequiresPin(true);
        if (result.invalidPin) {
          setPinError(result.error || "Code PIN incorrect.");
          setVerifiedPin("");
          if (params.prefix) {
            try { localStorage.removeItem(`${params.prefix}:pin`); } catch {}
          }
        }
        return;
      }

      if (!result.ok) {
        setFatalError(result.error || "Ce lien de suivi n’est plus disponible.");
        return;
      }

      setRequiresPin(false);
      if (params.pin) {
        setVerifiedPin(params.pin);
        if (params.prefix) {
          try { localStorage.setItem(`${params.prefix}:pin`, params.pin); } catch {}
        }
      }

      const loadedCounselors = result.counselors || [];
      setCounselors(loadedCounselors);

      const mergedFamilies = Array.from(
        new Set([...DEFAULT_DISCIPLE_FAMILIES, ...(result.families || [])].map(f => f.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
      setFamilies(mergedFamilies);

      if (params.counselor) {
        const cleaned = (result.guests || []).map(g => ({
          ...g,
          commentaireSuivi: cleanDisplayComment(g.commentaireSuivi),
          familleDisciple: g.familleDisciple || "AUCUNE",
        }));
        setGuests(cleaned);
      } else if (params.prefix && loadedCounselors.length > 0) {
        // Auto-restore last counselor selected on this device
        let savedKey = "";
        try { savedKey = localStorage.getItem(`${params.prefix}:counselor`) || ""; } catch {}
        const matched = loadedCounselors.find(c => counselorKey(c) === savedKey) || null;
        if (matched) {
          setSelectedKey(savedKey);
          void loadPortal({
            portalToken: params.portalToken,
            pin: params.pin,
            counselor: matched,
            prefix: params.prefix,
          });
        }
      }
    } catch (err) {
      if (seq !== requestSeq.current) return;
      console.error("[PublicFollowupShare] loadPortal failed:", err);
      const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
      setFatalError(`Impossible de charger l’espace de suivi. Vérifiez votre connexion puis réessayez.${detail}`);
    } finally {
      if (seq === requestSeq.current) {
        setIsLoading(false);
        setUnlocking(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = () => {
      const hashToken = window.location.hash.slice(1).trim();
      if (!/^(?:[A-Za-z0-9_-]{22}|[0-9a-f]{64})$/.test(hashToken)) {
        setFatalError("Ce lien est incomplet ou invalide. Demandez au responsable d’intégration de vous le renvoyer.");
        setIsLoading(false);
        return;
      }
      const prefix = `poimen_followup_portal:${hashToken.slice(0, 14)}`;
      if (!active) return;
      setToken(hashToken);
      setStoragePrefix(prefix);

      let storedPin: string | null = null;
      try {
        const candidate = localStorage.getItem(`${prefix}:pin`);
        if (candidate && /^\d{4}$/.test(candidate)) storedPin = candidate;
      } catch {}

      void loadPortal({
        portalToken: hashToken,
        pin: storedPin,
        counselor: null,
        prefix,
      });
    };
    init();
    return () => {
      active = false;
      requestSeq.current += 1;
    };
  }, [loadPortal]);

  const submitPin = useCallback(async (pinValue: string) => {
    if (!token || !/^\d{4}$/.test(pinValue) || unlocking) return;
    setUnlocking(true);
    setPinError("");
    await loadPortal({
      portalToken: token,
      pin: pinValue,
      counselor: null,
      prefix: storagePrefix,
    });
  }, [loadPortal, token, storagePrefix, unlocking]);

  const handlePinChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 4);
    setPinDraft(digits);
    if (pinError) setPinError("");
    if (digits.length === 4) {
      void submitPin(digits);
    }
  };

  const handleLock = () => {
    if (storagePrefix) {
      try { localStorage.removeItem(`${storagePrefix}:pin`); } catch {}
    }
    setVerifiedPin("");
    setPinDraft("");
    setRequiresPin(true);
    setGuests([]);
    setSelectedKey("");
    setExpandedId(null);
  };

  const handleSelectCounselor = (key: string) => {
    setSelectedKey(key);
    setExpandedId(null);
    setSearch("");
    setStatusFilter("all");
    setFamilyFilter("all");
    setLocalChurchFilter("all");
    if (storagePrefix) {
      try { localStorage.setItem(`${storagePrefix}:counselor`, key); } catch {}
    }
    const found = counselors.find(c => counselorKey(c) === key) || null;
    if (found && token && verifiedPin) {
      void loadPortal({
        portalToken: token,
        pin: verifiedPin,
        counselor: found,
        prefix: storagePrefix,
      });
    }
  };

  const commitUpdate = useCallback(async (
    guestId: string,
    payload: Record<string, unknown>,
    optimisticPatch?: Partial<PortalGuest>,
    removeOnSuccess?: boolean
  ) => {
    if (!token || !verifiedPin || !selectedCounselor) return false;
    const previous = guests.find(g => g.id === guestId);
    if (!previous) return false;

    if (optimisticPatch) {
      setGuests(prev => prev.map(g => g.id === guestId ? { ...g, ...optimisticPatch } : g));
    }
    markSaveState(guestId, "saving");

    try {
      const response = await fetch("/api/followup-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "update",
          token,
          pinCode: verifiedPin,
          counselorId: selectedCounselor.id || null,
          counselorName: selectedCounselor.name,
          guestId,
          updates: payload,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        ok?: boolean;
        invalidPin?: boolean;
        error?: string;
        statutAffectation?: string | null;
        motifRetrait?: string | null;
        familleDisciple?: string;
        dansFamilleDisciple?: boolean;
      } | null;
      if (!result?.ok) {
        if (result?.invalidPin) {
          handleLock();
          setPinError("Le code PIN a été modifié par le responsable. Saisissez le nouveau code.");
          return false;
        }
        throw new Error(result?.error || "Échec de l’enregistrement.");
      }

      if (removeOnSuccess) {
        setGuests(prev => prev.filter(g => g.id !== guestId));
        setCounselors(prev => prev.map(c => counselorKey(c) === selectedKey
          ? { ...c, assignedCount: Math.max(0, c.assignedCount - 1) }
          : c
        ));
        setExpandedId(prev => prev === guestId ? null : prev);
      } else {
        setGuests(prev => prev.map(g => g.id === guestId ? {
          ...g,
          statutAffectation: result.statutAffectation !== undefined ? result.statutAffectation : g.statutAffectation,
          motifRetrait: result.motifRetrait !== undefined ? result.motifRetrait : g.motifRetrait,
          familleDisciple: result.familleDisciple ?? g.familleDisciple,
          dansFamilleDisciple: result.dansFamilleDisciple ?? g.dansFamilleDisciple,
        } : g));
        markSaveState(guestId, "saved");
      }
      return true;
    } catch (err) {
      // Revert optimistic patch cleanly
      setGuests(prev => prev.map(g => g.id === guestId ? previous : g));
      markSaveState(guestId, "error", (err as Error)?.message || "Impossible d’enregistrer.");
      return false;
    }
  }, [guests, markSaveState, token, selectedCounselor, selectedKey, verifiedPin]);

  const handleToggleBoolean = (guest: PortalGuest, prop: keyof PortalGuest, dbColumn: string) => {
    const nextValue = !Boolean(guest[prop]);

    // Special inline prompts for CDM host & STAR department
    if (prop === "integreCDM" && nextValue) {
      setCdmPromptGuestId(guest.id);
      setCdmHostDraft(guest.cdmHostFirstName || "");
      return;
    }
    if (prop === "devenuStar" && nextValue) {
      setStarPromptGuestId(guest.id);
      setStarDeptDraft(guest.departementStar || "");
      return;
    }

    const extraPatch: Partial<PortalGuest> = { [prop]: nextValue } as Partial<PortalGuest>;
    if (prop === "integreCDM" && !nextValue) {
      extraPatch.cdmHostFirstName = "";
      if (cdmPromptGuestId === guest.id) setCdmPromptGuestId(null);
    }
    if (prop === "devenuStar" && !nextValue) {
      extraPatch.departementStar = "";
      if (starPromptGuestId === guest.id) setStarPromptGuestId(null);
    }
    if (prop === "appelAbouti" && nextValue && guest.statutAffectation !== "conserve") {
      extraPatch.statutAffectation = "conserve";
    }

    void commitUpdate(guest.id, { [dbColumn]: nextValue }, extraPatch);
  };

  const handleSaveCdmHost = async (guest: PortalGuest) => {
    const trimmed = cdmHostDraft.trim();
    if (!trimmed) return;
    const ok = await commitUpdate(
      guest.id,
      { integre_cdm: true, prenom_hote_cdm: trimmed },
      { integreCDM: true, cdmHostFirstName: trimmed }
    );
    if (ok) {
      setCdmPromptGuestId(null);
      setCdmHostDraft("");
    }
  };

  const handleSaveStarDept = async (guest: PortalGuest) => {
    const trimmed = starDeptDraft.trim().toLocaleUpperCase("fr-BE");
    if (!trimmed) return;
    const ok = await commitUpdate(
      guest.id,
      { devenu_star: true, departement_star: trimmed },
      { devenuStar: true, departementStar: trimmed }
    );
    if (ok) {
      setStarPromptGuestId(null);
      setStarDeptDraft("");
    }
  };

  const handleFamilyChange = (guest: PortalGuest, nextFamily: string) => {
    const normalized = nextFamily || "AUCUNE";
    const inFamily = normalized.toUpperCase() !== "AUCUNE";
    void commitUpdate(
      guest.id,
      { famille_disciple: normalized, dans_famille_disciple: inFamily },
      { familleDisciple: normalized, dansFamilleDisciple: inFamily }
    );
  };

  const handleSaveComment = async (guest: PortalGuest, commentValue: string) => {
    const ok = await commitUpdate(
      guest.id,
      { commentaire_suivi: commentValue.trim() },
      { commentaireSuivi: commentValue.trim() }
    );
    if (ok) {
      setDirtyNotes(prev => ({ ...prev, [guest.id]: false }));
    }
  };

  // Counts & filtered list
  const statusCounts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let fidelized = 0;
    for (const g of guests) {
      const s = guestStatus(g);
      if (s.pending) pending++;
      if (s.active) active++;
      if (s.fidelized) fidelized++;
    }
    return { all: guests.length, pending, active, fidelized };
  }, [guests, guestStatus]);

  const filteredGuests = useMemo(() => {
    const q = normalizeText(search);
    return guests.filter(guest => {
      if (statusFilter !== "all" && !guestStatus(guest)[statusFilter]) return false;
      if (familyFilter === "AUCUNE") {
        if (guest.familleDisciple && guest.familleDisciple.toUpperCase() !== "AUCUNE") return false;
      } else if (familyFilter !== "all") {
        if (normalizeText(guest.familleDisciple || "") !== normalizeText(familyFilter)) return false;
      }
      if (localChurchFilter === "chosen" && !guest.choisiNotreEglise) return false;
      if (localChurchFilter === "not_yet" && guest.choisiNotreEglise) return false;
      if (q) {
        const hay = normalizeText(`${guest.firstName || ""} ${guest.lastName || ""} ${guest.phone || ""} ${guest.email || ""} ${guest.familleDisciple || ""}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [familyFilter, guestStatus, guests, localChurchFilter, search, statusFilter]);

  const hasActiveFilters = Boolean(search.trim()) || statusFilter !== "all" || familyFilter !== "all" || localChurchFilter !== "all";
  const chosenLocalChurchQuestion = formatChosenLocalChurchQuestion(churchName);
  const chosenLocalChurchShort = formatChosenLocalChurchShort(churchName);

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topBar}>
          <PoimenLogo size="navigation" />
          <div className={styles.topBarActions}>
            {churchName && (
              <span className={styles.churchPill}>
                <Church size={14} aria-hidden="true" />
                {churchName}
              </span>
            )}
            {!requiresPin && verifiedPin && (
              <button type="button" className={styles.lockBtn} onClick={handleLock} title="Verrouiller l’accès PIN" aria-label="Verrouiller l’accès PIN">
                <Lock size={14} aria-hidden="true" /> <span className={styles.lockBtnLabel}>Verrouiller</span>
              </button>
            )}
          </div>
        </header>

        {fatalError ? (
          <section className={styles.notice} role="alert">
            <CircleAlert size={20} aria-hidden="true" />
            <div>
              <strong>Lien indisponible</strong>
              <p>{fatalError}</p>
            </div>
          </section>
        ) : isLoading && requiresPin && !churchName ? (
          <PoimenLoader variant="page" label="Vérification du lien de suivi…" />
        ) : requiresPin ? (
          <section className={styles.pinCard} aria-labelledby="pin-gate-title">
            <div className={styles.pinIcon} aria-hidden="true">
              <KeyRound size={22} />
            </div>
            <div>
              <h1 id="pin-gate-title">Code d’accès équipe</h1>
              <p>
                Saisissez le code à 4 chiffres partagé par le responsable d’intégration
                {churchName ? ` de ${churchName}` : ""} pour accéder à vos fiches de suivi.
              </p>
            </div>
            <form
              className={styles.pinForm}
              onSubmit={e => {
                e.preventDefault();
                void submitPin(pinDraft);
              }}
            >
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={4}
                value={pinDraft}
                onChange={e => handlePinChange(e.target.value)}
                placeholder="••••"
                aria-label="Code PIN d’équipe à 4 chiffres"
                className={styles.pinInput}
                disabled={unlocking}
                autoFocus
              />
              {pinError && (
                <div className={styles.pinError} role="alert">
                  <CircleAlert size={16} aria-hidden="true" />
                  <span>{pinError}</span>
                </div>
              )}
              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={pinDraft.length !== 4 || unlocking}
              >
                {unlocking ? "Vérification…" : "Accéder à mes suivis"}
              </button>
              <span className={styles.pinHint}>
                Ce code est mémorisé sur votre appareil pour vos prochaines visites.
              </span>
            </form>
          </section>
        ) : (
          <>
            <section className={styles.hero}>
              <h1>Suivi des invités</h1>
              <p>
                Sélectionnez votre nom pour consulter toutes les personnes qui vous sont confiées et mettre à jour leur suivi en temps réel.
              </p>
            </section>

            <section className={styles.selectorPanel} aria-label="Sélection du conseiller">
              <div className={styles.selectorRow}>
                <span className={styles.selectorLabel}>Votre nom</span>
                {selectedCounselor && !isLoading && (
                  <div className={styles.summaryStrip} aria-live="polite">
                    <span><strong>{statusCounts.all}</strong> personne{statusCounts.all === 1 ? "" : "s"}</span>
                    <span className={styles.summaryDot} aria-hidden="true">·</span>
                    <span><strong>{statusCounts.pending}</strong> à contacter</span>
                    <span className={styles.summaryDot} aria-hidden="true">·</span>
                    <span><strong>{statusCounts.fidelized}</strong> fidélisée{statusCounts.fidelized === 1 ? "" : "s"}</span>
                  </div>
                )}
              </div>
              <CustomSelect
                value={selectedKey}
                onChange={handleSelectCounselor}
                options={counselors.map(c => ({
                  value: counselorKey(c),
                  label: `${c.name} (${c.assignedCount})`,
                }))}
                placeholder="Sélectionnez votre nom dans l’équipe"
                ariaLabel="Choisir votre nom parmi les conseillers"
                searchable={counselors.length >= 6}
                disabled={isLoading && counselors.length === 0}
                style={{ width: "100%" }}
              />
            </section>

            {isLoading ? (
              <PoimenLoader variant="section" label="Chargement de vos fiches de suivi…" />
            ) : !selectedCounselor ? (
              <section className={styles.empty}>
                <Users size={26} aria-hidden="true" />
                <h2>Choisissez votre nom pour commencer</h2>
                <p>Vous retrouverez ici l’ensemble des personnes qui vous sont affectées, avec recherche et mise à jour directe.</p>
              </section>
            ) : (
              <>
                <section className={styles.toolbar} aria-label="Recherche et filtres">
                  <div className={styles.searchRow}>
                    <div className={styles.searchBox}>
                      <Search size={17} className={styles.searchIcon} aria-hidden="true" />
                      <input
                        type="search"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Rechercher (nom, tél., famille…)"
                        aria-label="Rechercher un invité"
                        className={styles.searchInput}
                      />
                      {search && (
                        <button
                          type="button"
                          className={styles.searchClear}
                          onClick={() => setSearch("")}
                          aria-label="Effacer la recherche"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>

                    <div className={styles.filterSelects}>
                      <CustomSelect
                        value={familyFilter}
                        onChange={setFamilyFilter}
                        options={[
                          { value: "all", label: "Toutes les familles" },
                          { value: "AUCUNE", label: "Sans famille" },
                          ...families.map(f => ({ value: f, label: f })),
                        ]}
                        ariaLabel="Filtrer par famille de disciples"
                        searchable={families.length >= 8}
                        style={{ width: "100%" }}
                      />
                      <CustomSelect
                        value={localChurchFilter}
                        onChange={val => setLocalChurchFilter(val as LocalChurchFilter)}
                        options={[
                          { value: "all", label: "Église locale : Tous" },
                          { value: "chosen", label: `${chosenLocalChurchShort} : Oui` },
                          { value: "not_yet", label: `${chosenLocalChurchShort} : Pas encore` },
                        ]}
                        ariaLabel="Filtrer selon le choix de l’église locale"
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>

                  <div className={styles.statusRow}>
                    <div className={styles.statusTabs} role="tablist" aria-label="Filtrer par avancement du suivi">
                      {(
                        [
                          { id: "all", label: "Tous", count: statusCounts.all },
                          { id: "pending", label: "À contacter", count: statusCounts.pending },
                          { id: "active", label: "En suivi", count: statusCounts.active },
                          { id: "fidelized", label: "Fidélisés", count: statusCounts.fidelized },
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={statusFilter === tab.id}
                          className={`${styles.statusTab} ${statusFilter === tab.id ? styles.statusTabActive : ""}`}
                          onClick={() => setStatusFilter(tab.id)}
                        >
                          <span>{tab.label}</span>
                          <span className={styles.tabCount}>{tab.count}</span>
                        </button>
                      ))}
                    </div>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        className={styles.resetFiltersBtn}
                        onClick={() => {
                          setSearch("");
                          setStatusFilter("all");
                          setFamilyFilter("all");
                          setLocalChurchFilter("all");
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" /> Réinitialiser
                      </button>
                    )}
                  </div>
                </section>

                {filteredGuests.length === 0 ? (
                  <section className={styles.empty}>
                    <Users size={26} aria-hidden="true" />
                    <h2>
                      {hasActiveFilters
                        ? "Aucun invité ne correspond à ces filtres"
                        : "Aucune personne en charge pour le moment"}
                    </h2>
                    <p>
                      {hasActiveFilters
                        ? "Modifiez votre recherche ou réinitialisez les filtres pour afficher toute votre liste."
                        : `Aucune fiche active n’est actuellement affectée à ${selectedCounselor.name}.`}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => {
                          setSearch("");
                          setStatusFilter("all");
                          setFamilyFilter("all");
                          setLocalChurchFilter("all");
                        }}
                      >
                        <RotateCcw size={14} /> Afficher toute ma liste
                      </button>
                    )}
                  </section>
                ) : (
                  <section className={styles.list} aria-label="Liste de vos invités en suivi">
                    {filteredGuests.map(guest => {
                      const status = guestStatus(guest);
                      const isExpanded = expandedId === guest.id;
                      const fullName = [guest.firstName, guest.lastName].filter(Boolean).join(" ").trim() || "Invité sans nom";
                      const initials = `${guest.firstName?.[0] || ""}${guest.lastName?.[0] || ""}`.toUpperCase() || "?";
                      const waPhone = formatWhatsAppPhone(guest.phone);
                      const fb = saveFeedback[guest.id];
                      const hasFamily = Boolean(guest.familleDisciple && guest.familleDisciple.toUpperCase() !== "AUCUNE");
                      const isCompleted = guest.motifRetrait === "suivi_termine";

                      return (
                        <article
                          key={guest.id}
                          className={styles.entry}
                          data-expanded={isExpanded ? "true" : "false"}
                        >
                          <div className={styles.entryHeader}>
                            <button
                              type="button"
                              className={styles.entryMainBtn}
                              aria-expanded={isExpanded}
                              onClick={() => setExpandedId(isExpanded ? null : guest.id)}
                            >
                              <span className={styles.avatar} aria-hidden="true">{initials}</span>
                              <span className={styles.identity}>
                                <span className={styles.nameRow}>
                                  <h2>{fullName}</h2>
                                  {status.fidelized && (
                                    <span className={styles.badgeFidelized}>{isCompleted ? "Fidélisé · suivi terminé" : "Fidélisé"}</span>
                                  )}
                                  {status.pending && (
                                    <span className={styles.badgePending}>À contacter</span>
                                  )}
                                  {status.active && (
                                    <span className={styles.badgeActive}>En suivi</span>
                                  )}
                                  {guest.choisiNotreEglise && (
                                    <span className={styles.badgeLocalChurch}>
                                      <Church size={11} aria-hidden="true" /> Église locale
                                    </span>
                                  )}
                                  {hasFamily && (
                                    <span className={styles.badgeFamily}>{guest.familleDisciple}</span>
                                  )}
                                </span>
                                <span className={styles.metaText}>
                                  Arrivée le {formatDateShort(guest.arrivalDate)}
                                  {guest.phone ? ` · ${guest.phone}` : ""}
                                </span>
                              </span>
                            </button>

                            <div className={styles.rowActions}>
                              {guest.phone && (
                                <a href={`tel:${guest.phone}`} className={styles.actionChip} title="Appeler">
                                  <Phone size={14} aria-hidden="true" /> Appeler
                                </a>
                              )}
                              {waPhone && (
                                <a
                                  href={`https://wa.me/${waPhone}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={styles.actionChip}
                                  title="Écrire sur WhatsApp"
                                >
                                  <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                                </a>
                              )}
                              <button
                                type="button"
                                className={styles.actionChip}
                                onClick={() => setArrivalModalGuest(guest)}
                              >
                                <Eye size={14} aria-hidden="true" /> Fiche
                              </button>
                              <button
                                type="button"
                                className={styles.expandChip}
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedId(isExpanded ? null : guest.id)}
                              >
                                <span>{isExpanded ? "Fermer" : "Suivi"}</span>
                                <ChevronDown size={15} className={styles.chevron} aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className={styles.panel}>
                              {/* Anchor bar: Local Church choice + Disciple Family */}
                              <div className={styles.keyBlock}>
                                <button
                                  type="button"
                                  className={styles.localChurchToggle}
                                  data-checked={guest.choisiNotreEglise ? "true" : "false"}
                                  aria-pressed={guest.choisiNotreEglise}
                                  onClick={() => handleToggleBoolean(guest, "choisiNotreEglise", "choisi_notre_eglise")}
                                >
                                  <span className={styles.localChurchCopy}>
                                    <strong>{chosenLocalChurchQuestion}</strong>
                                    <small>Pris en compte automatiquement dans la fidélisation.</small>
                                  </span>
                                  <span className={styles.checkBox} aria-hidden="true">
                                    {guest.choisiNotreEglise && <Check size={13} strokeWidth={2.8} />}
                                  </span>
                                </button>

                                <div className={styles.familyField}>
                                  <span className={styles.familyFieldLabel}>Famille de disciples rattachée</span>
                                  <CustomSelect
                                    value={hasFamily ? guest.familleDisciple : "AUCUNE"}
                                    onChange={val => handleFamilyChange(guest, val)}
                                    options={[
                                      { value: "AUCUNE", label: "Aucune famille rattachée" },
                                      ...families.map(f => ({ value: f, label: f })),
                                    ]}
                                    ariaLabel={`Famille de disciples de ${fullName}`}
                                    searchable={families.length >= 8}
                                    style={{ width: "100%" }}
                                  />
                                </div>
                              </div>

                              {/* Drawer 1: Suivi et accompagnement */}
                              <details className={styles.drawer} open>
                                <summary>
                                  <span className={styles.drawerSummaryTitle}>
                                    <strong>Suivi et accompagnement</strong>
                                    <small>Premier contact, culte et intégration</small>
                                  </span>
                                  <ChevronDown size={17} className={styles.drawerChevron} aria-hidden="true" />
                                </summary>
                                <div className={styles.drawerBody}>
                                  <div className={styles.groupColumns}>
                                    <div className={styles.groupSection}>
                                      <h3 className={styles.groupHeading}>Premier contact</h3>
                                      <ToggleRow label="Appel abouti" checked={guest.appelAbouti} onToggle={() => handleToggleBoolean(guest, "appelAbouti", "appel_abouti")} />
                                      <ToggleRow label="Ne décroche pas suite à plusieurs relances" checked={guest.neDecrochePas} onToggle={() => handleToggleBoolean(guest, "neDecrochePas", "ne_decroche_pas")} />
                                      <ToggleRow label="Faux numéro / Erroné" checked={guest.fauxNumero} onToggle={() => handleToggleBoolean(guest, "fauxNumero", "faux_numero")} />
                                      <ToggleRow label="Souhait suivi" checked={guest.souhaitSuivi} onToggle={() => handleToggleBoolean(guest, "souhaitSuivi", "souhait_suivi")} />

                                      {!guest.appelAbouti && (
                                        <div className={styles.textField}>
                                          <label htmlFor={`echec-${guest.id}`}>Raison de l’échec d’appel</label>
                                          <textarea
                                            id={`echec-${guest.id}`}
                                            className={styles.textarea}
                                            style={{ minHeight: 62 }}
                                            placeholder="Ex. répondeur, numéro injoignable, rappel demandé…"
                                            value={guest.raisonEchec || ""}
                                            onChange={e => {
                                              const val = e.target.value;
                                              setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, raisonEchec: val } : g));
                                            }}
                                            onBlur={e => void commitUpdate(guest.id, { raison_echec: e.target.value.trim() })}
                                          />
                                        </div>
                                      )}

                                      <ToggleRow label="Groupe WhatsApp" checked={guest.groupeWhatsapp} onToggle={() => handleToggleBoolean(guest, "groupeWhatsapp", "groupe_whatsapp")} />
                                      <ToggleRow label="Prévu de revenir" checked={guest.prevuRevenir} onToggle={() => handleToggleBoolean(guest, "prevuRevenir", "prevu_revenir")} />
                                      <ToggleRow label="Revenu au culte" checked={guest.estRevenuCulte} onToggle={() => handleToggleBoolean(guest, "estRevenuCulte", "est_revenu_culte")} />
                                    </div>

                                    <div className={styles.groupSection}>
                                      <h3 className={styles.groupHeading}>Intégration & C.D.M</h3>
                                      <ToggleRow label="Intérêt PCNC" checked={guest.interetFormation} onToggle={() => handleToggleBoolean(guest, "interetFormation", "interet_formation")} />
                                      <ToggleRow label="Sujet Prière / Partage" checked={guest.prierePartage} onToggle={() => handleToggleBoolean(guest, "prierePartage", "priere_partage")} />
                                      <ToggleRow label="Intérêt C.D.M" checked={guest.interetCDM} onToggle={() => handleToggleBoolean(guest, "interetCDM", "interet_cdm")} />
                                      <ToggleRow label="A intégré C.D.M" checked={guest.integreCDM} onToggle={() => handleToggleBoolean(guest, "integreCDM", "integre_cdm")} />
                                      {guest.integreCDM && guest.cdmHostFirstName && (
                                        <span className={styles.inlineDetail}>
                                          Hôte : <strong>{guest.cdmHostFirstName}</strong>
                                        </span>
                                      )}
                                      {cdmPromptGuestId === guest.id && (
                                        <div className={styles.inlinePrompt}>
                                          <label htmlFor={`cdm-host-${guest.id}`}>Prénom de l’hôte de la cellule *</label>
                                          <input
                                            id={`cdm-host-${guest.id}`}
                                            type="text"
                                            value={cdmHostDraft}
                                            onChange={e => setCdmHostDraft(e.target.value)}
                                            onKeyDown={e => {
                                              if (e.key === "Enter" && cdmHostDraft.trim()) {
                                                e.preventDefault();
                                                void handleSaveCdmHost(guest);
                                              }
                                            }}
                                            placeholder="Prénom de l’hôte"
                                          />
                                          <div className={styles.inlinePromptActions}>
                                            <button type="button" className={styles.secondaryBtn} onClick={() => setCdmPromptGuestId(null)}>Annuler</button>
                                            <button type="button" className={styles.primaryBtn} style={{ minHeight: 38, padding: "6px 14px", fontSize: 13 }} disabled={!cdmHostDraft.trim()} onClick={() => void handleSaveCdmHost(guest)}>Confirmer l’intégration</button>
                                          </div>
                                        </div>
                                      )}
                                      {!guest.baptemeEau && (
                                        <ToggleRow label="Intérêt Baptême" checked={guest.interetBapteme} onToggle={() => handleToggleBoolean(guest, "interetBapteme", "interet_bapteme")} />
                                      )}
                                      <ToggleRow label="RDV pastoral" checked={guest.rdvPastoral} onToggle={() => handleToggleBoolean(guest, "rdvPastoral", "rdv_pastoral")} />
                                      <ToggleRow label="Visite à domicile" checked={guest.visiteDomicile} onToggle={() => handleToggleBoolean(guest, "visiteDomicile", "visite_domicile")} />
                                      <ToggleRow label="Cocktail de bienvenue" checked={guest.cocktailBienvenue} onToggle={() => handleToggleBoolean(guest, "cocktailBienvenue", "cocktail_bienvenue")} />
                                    </div>
                                  </div>
                                </div>
                              </details>

                              {/* Drawer 2: Parcours et commentaires */}
                              <details className={styles.drawer}>
                                <summary>
                                  <span className={styles.drawerSummaryTitle}>
                                    <strong>Parcours et commentaires</strong>
                                    <small>PCNC, 12 Piliers, service S.T.A.R et notes d’accompagnement</small>
                                  </span>
                                  <ChevronDown size={17} className={styles.drawerChevron} aria-hidden="true" />
                                </summary>
                                <div className={styles.drawerBody}>
                                  <div className={styles.groupSection} style={{ paddingTop: 12 }}>
                                    <h3 className={styles.groupHeading}>PCNC & engagement spirituel</h3>
                                    <div className={styles.toggleGrid}>
                                      <ToggleRow label="PCNC 001" checked={guest.pcnc} onToggle={() => handleToggleBoolean(guest, "pcnc", "pcnc")} />
                                      <ToggleRow label="PCNC 101" checked={guest.p101} onToggle={() => handleToggleBoolean(guest, "p101", "p101")} />
                                      <ToggleRow label="PCNC 201" checked={guest.p201} onToggle={() => handleToggleBoolean(guest, "p201", "p201")} />
                                      <ToggleRow label="PCNC 301" checked={guest.p301} onToggle={() => handleToggleBoolean(guest, "p301", "p301")} />
                                      <ToggleRow label="PCNC Terminé" checked={guest.terminePCNC} onToggle={() => handleToggleBoolean(guest, "terminePCNC", "termine_pcnc")} />
                                      <ToggleRow label="Baptême par immersion" checked={guest.baptemeEau} onToggle={() => handleToggleBoolean(guest, "baptemeEau", "bapteme_eau")} />
                                      <ToggleRow label="Veut servir" checked={guest.veutServir} onToggle={() => handleToggleBoolean(guest, "veutServir", "veut_servir")} />
                                      <ToggleRow label="Devenu S.T.A.R" checked={guest.devenuStar} onToggle={() => handleToggleBoolean(guest, "devenuStar", "devenu_star")} />
                                    </div>
                                    {guest.devenuStar && guest.departementStar && (
                                      <span className={styles.inlineDetail}>
                                        Département : <strong>{guest.departementStar}</strong>
                                      </span>
                                    )}
                                    {starPromptGuestId === guest.id && (
                                      <div className={styles.inlinePrompt}>
                                        <label htmlFor={`star-dept-${guest.id}`}>Département de service S.T.A.R *</label>
                                        <input
                                          id={`star-dept-${guest.id}`}
                                          type="text"
                                          value={starDeptDraft}
                                          onChange={e => setStarDeptDraft(e.target.value.toLocaleUpperCase("fr-BE"))}
                                          onKeyDown={e => {
                                            if (e.key === "Enter" && starDeptDraft.trim()) {
                                              e.preventDefault();
                                              void handleSaveStarDept(guest);
                                            }
                                          }}
                                          placeholder="Nom du département"
                                        />
                                        <div className={styles.inlinePromptActions}>
                                          <button type="button" className={styles.secondaryBtn} onClick={() => setStarPromptGuestId(null)}>Annuler</button>
                                          <button type="button" className={styles.primaryBtn} style={{ minHeight: 38, padding: "6px 14px", fontSize: 13 }} disabled={!starDeptDraft.trim()} onClick={() => void handleSaveStarDept(guest)}>Confirmer le département</button>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  <div className={styles.groupSection}>
                                    <h3 className={styles.groupHeading}>12 Piliers (4 séances)</h3>
                                    <div className={styles.toggleGrid}>
                                      <ToggleRow label="Séance 1" checked={guest.piliers1} onToggle={() => handleToggleBoolean(guest, "piliers1", "piliers_1")} />
                                      <ToggleRow label="Séance 2" checked={guest.piliers2} onToggle={() => handleToggleBoolean(guest, "piliers2", "piliers_2")} />
                                      <ToggleRow label="Séance 3" checked={guest.piliers3} onToggle={() => handleToggleBoolean(guest, "piliers3", "piliers_3")} />
                                      <ToggleRow label="Séance 4" checked={guest.piliers4} onToggle={() => handleToggleBoolean(guest, "piliers4", "piliers_4")} />
                                      <ToggleRow label="12 Piliers Terminé" checked={guest.termine12Piliers} onToggle={() => handleToggleBoolean(guest, "termine12Piliers", "termine_12_piliers")} />
                                    </div>
                                  </div>

                                  <div className={styles.textField}>
                                    <label htmlFor={`notes-${guest.id}`}>Commentaires de suivi / Notes d’accompagnement</label>
                                    <textarea
                                      id={`notes-${guest.id}`}
                                      className={styles.textarea}
                                      placeholder="Notes sur son parcours spirituel, ses défis, ses sujets de prière…"
                                      value={guest.commentaireSuivi || ""}
                                      onChange={e => {
                                        const val = e.target.value;
                                        setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, commentaireSuivi: val } : g));
                                        setDirtyNotes(prev => ({ ...prev, [guest.id]: true }));
                                      }}
                                      onBlur={e => {
                                        if (dirtyNotes[guest.id]) {
                                          void handleSaveComment(guest, e.target.value);
                                        }
                                      }}
                                    />
                                    {dirtyNotes[guest.id] && (
                                      <div className={styles.notesFooter}>
                                        <span className={styles.saveStatus}>Modifications non enregistrées</span>
                                        <button
                                          type="button"
                                          className={styles.secondaryBtn}
                                          onClick={() => void handleSaveComment(guest, guest.commentaireSuivi || "")}
                                        >
                                          <Check size={14} /> Enregistrer les notes
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </details>

                              {retireGuestId === guest.id && (
                                <div className={styles.retireBox}>
                                  <p>Classer {fullName} sans suite</p>
                                  <CustomSelect
                                    value={retireMotif}
                                    onChange={setRetireMotif}
                                    options={RETIRE_MOTIFS}
                                    ariaLabel="Motif de classement sans suite"
                                    style={{ width: "100%" }}
                                  />
                                  <div className={styles.inlinePromptActions}>
                                    <button type="button" className={styles.secondaryBtn} onClick={() => setRetireGuestId(null)}>Annuler</button>
                                    <button
                                      type="button"
                                      className={`${styles.secondaryBtn} ${styles.dangerBtn}`}
                                      onClick={async () => {
                                        const ok = await commitUpdate(
                                          guest.id,
                                          { action: "retire", motif_retrait: retireMotif },
                                          undefined,
                                          true
                                        );
                                        if (ok) setRetireGuestId(null);
                                      }}
                                    >
                                      <UserMinus size={14} /> Confirmer le classement
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className={styles.panelFooter}>
                                <span
                                  className={`${styles.saveStatus} ${fb?.state === "saved" ? styles.saveStatusOk : fb?.state === "error" ? styles.saveStatusErr : ""}`}
                                  aria-live="polite"
                                >
                                  {fb?.state === "saving" && "Enregistrement…"}
                                  {fb?.state === "saved" && <><Check size={14} aria-hidden="true" /> Synchronisé dans Poimén</>}
                                  {fb?.state === "error" && (fb.message || "Erreur d’enregistrement")}
                                </span>

                                <div className={styles.panelFooterActions}>
                                  {!isCompleted ? (
                                    <button
                                      type="button"
                                      className={`${styles.secondaryBtn} ${styles.completeBtn}`}
                                      onClick={() => void commitUpdate(
                                        guest.id,
                                        { action: "complete_followup" },
                                        { statutAffectation: "sans_suite", motifRetrait: "suivi_termine" }
                                      )}
                                    >
                                      <CheckCircle2 size={14} aria-hidden="true" /> Terminer le suivi
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={styles.secondaryBtn}
                                      onClick={() => void commitUpdate(
                                        guest.id,
                                        { action: "reopen_followup" },
                                        { statutAffectation: "conserve", motifRetrait: null }
                                      )}
                                    >
                                      <RotateCcw size={14} aria-hidden="true" /> Réouvrir le suivi
                                    </button>
                                  )}
                                  {retireGuestId !== guest.id && !isCompleted && (
                                    <button
                                      type="button"
                                      className={`${styles.secondaryBtn} ${styles.dangerBtn}`}
                                      onClick={() => {
                                        setRetireMotif("ne_decroche_pas");
                                        setRetireGuestId(guest.id);
                                      }}
                                    >
                                      <UserMinus size={14} aria-hidden="true" /> Sans suite
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </section>
                )}
              </>
            )}
          </>
        )}

        <footer className={styles.footer}>
          <span>Synchronisé en temps réel avec Poimén{churchName ? ` · ${churchName}` : ""}.</span>
        </footer>
      </div>

      <GuestArrivalDetailsModal
        isOpen={Boolean(arrivalModalGuest)}
        onClose={() => setArrivalModalGuest(null)}
        guest={arrivalModalGuest}
      />
    </main>
  );
}
