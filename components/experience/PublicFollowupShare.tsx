"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Church,
  CircleAlert,
  Eye,
  KeyRound,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PhoneOff,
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
import {
  addCalendarDays,
  defaultRetryDay,
  dueToday,
  followupQueue,
  formatFollowupMotif,
  formatRetryBadge,
  isFailedCallMotif,
  isFollowupClosed,
  SANS_SUITE_MOTIFS,
  type FollowupQueue,
} from "@/lib/followup-queue";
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
  toContactAgain?: boolean;
  retryOn?: string | null;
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

type StatusFilter = FollowupQueue | "fidelized";
type LocalChurchFilter = "all" | "chosen" | "not_yet";

const STATUS_TABS: ReadonlyArray<{ id: FollowupQueue; label: string; dot: "red" | "amber" | "celadon" | "green" }> = [
  { id: "pending", label: "À contacter", dot: "red" },
  { id: "retry", label: "À recontacter", dot: "amber" },
  { id: "active", label: "En suivi", dot: "celadon" },
  { id: "completed", label: "Terminés", dot: "green" },
];

const STAGE_LABEL: Record<FollowupQueue, string> = {
  pending: "À contacter",
  retry: "À recontacter",
  active: "En suivi",
  completed: "Terminés",
};

const DRAFT_BOOLEAN_MAP: ReadonlyArray<[keyof PortalGuest, string]> = [
  ["aps", "aps"],
  ["choisiNotreEglise", "choisi_notre_eglise"],
  ["appelAbouti", "appel_abouti"],
  ["neDecrochePas", "ne_decroche_pas"],
  ["fauxNumero", "faux_numero"],
  ["souhaitSuivi", "souhait_suivi"],
  ["groupeWhatsapp", "groupe_whatsapp"],
  ["prevuRevenir", "prevu_revenir"],
  ["estRevenuCulte", "est_revenu_culte"],
  ["interetFormation", "interet_formation"],
  ["prierePartage", "priere_partage"],
  ["interetCDM", "interet_cdm"],
  ["integreCDM", "integre_cdm"],
  ["dansFamilleDisciple", "dans_famille_disciple"],
  ["interetBapteme", "interet_bapteme"],
  ["rdvPastoral", "rdv_pastoral"],
  ["visiteDomicile", "visite_domicile"],
  ["cocktailBienvenue", "cocktail_bienvenue"],
  ["pcnc", "pcnc"],
  ["p101", "p101"],
  ["p201", "p201"],
  ["p301", "p301"],
  ["terminePCNC", "termine_pcnc"],
  ["baptemeEau", "bapteme_eau"],
  ["veutServir", "veut_servir"],
  ["devenuStar", "devenu_star"],
  ["piliers1", "piliers_1"],
  ["piliers2", "piliers_2"],
  ["piliers3", "piliers_3"],
  ["piliers4", "piliers_4"],
  ["termine12Piliers", "termine_12_piliers"],
];

const MOTIF_ICONS = {
  faux_numero: PhoneOff,
  numero_errone: AlertCircle,
  autre_eglise: Church,
  autre: MoreHorizontal,
} as const;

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
    .replace(/\[[A-Za-z0-9_]+:[^\]]*\]\s*/gi, "")
    .replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS|CHOISI_NOTRE_EGLISE|A_CONTACTER)\]\s*/gi, "")
    .trim();
}

function buildGuestDiffPayload(
  original: PortalGuest,
  draft: PortalGuest,
  draftAttempt: boolean,
  today: string
): { payload: Record<string, unknown>; optimistic: Partial<PortalGuest>; hasChanges: boolean } {
  const payload: Record<string, unknown> = {};
  const optimistic: Partial<PortalGuest> = {};

  for (const [prop, dbCol] of DRAFT_BOOLEAN_MAP) {
    const before = Boolean(original[prop]);
    const after = Boolean(draft[prop]);
    if (before !== after) {
      payload[dbCol] = after;
      (optimistic as Record<string, unknown>)[prop] = after;
    }
  }

  const origContactable = original.souhaiteEtreContacte !== false;
  const nextContactable = draft.souhaiteEtreContacte !== false;
  if (origContactable !== nextContactable) {
    payload.souhaite_etre_contacte = nextContactable;
    optimistic.souhaiteEtreContacte = nextContactable;
  }

  const origFam = (original.familleDisciple || "AUCUNE").trim();
  const nextFam = (draft.familleDisciple || "AUCUNE").trim();
  if (origFam !== nextFam) {
    payload.famille_disciple = nextFam;
    optimistic.familleDisciple = nextFam;
    optimistic.dansFamilleDisciple = nextFam.toUpperCase() !== "AUCUNE";
  }

  const origCdmHost = (original.cdmHostFirstName || "").trim();
  const nextCdmHost = draft.integreCDM ? (draft.cdmHostFirstName || "").trim() : "";
  if (origCdmHost !== nextCdmHost || (draft.integreCDM && !original.integreCDM)) {
    payload.prenom_hote_cdm = nextCdmHost;
    optimistic.cdmHostFirstName = nextCdmHost;
  }

  const origStarDept = (original.departementStar || "").trim().toLocaleUpperCase("fr-BE");
  const nextStarDept = draft.devenuStar ? (draft.departementStar || "").trim().toLocaleUpperCase("fr-BE") : "";
  if (origStarDept !== nextStarDept || (draft.devenuStar && !original.devenuStar)) {
    payload.departement_star = nextStarDept;
    optimistic.departementStar = nextStarDept;
  }

  const origReason = (original.raisonEchec || "").trim();
  const nextReason = (draft.raisonEchec || "").trim();
  if (!draft.appelAbouti && origReason !== nextReason) {
    payload.raison_echec = nextReason;
    optimistic.raisonEchec = nextReason;
  }

  const origNote = (original.commentaireSuivi || "").trim();
  const nextNote = (draft.commentaireSuivi || "").trim();
  if (origNote !== nextNote) {
    payload.commentaire_suivi = nextNote;
    optimistic.commentaireSuivi = nextNote;
  }

  const origRetry = original.retryOn || null;
  const nextRetry = draft.retryOn || null;
  if (draftAttempt) {
    const day = nextRetry || defaultRetryDay(today);
    payload.action = "attempt";
    payload.retryOn = day;
    optimistic.retryOn = day;
  } else if (origRetry !== nextRetry) {
    payload.action = "schedule";
    payload.retryOn = nextRetry;
    optimistic.retryOn = nextRetry;
  }

  if (draft.appelAbouti && !original.appelAbouti && original.statutAffectation !== "conserve") {
    optimistic.statutAffectation = "conserve";
  }

  return { payload, optimistic, hasChanges: Object.keys(payload).length > 0 };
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

  // Search, 4 MECE tabs + 1-click Fidélisés view + 2 orthogonal filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [familyFilter, setFamilyFilter] = useState<string>("all");
  const [localChurchFilter, setLocalChurchFilter] = useState<LocalChurchFilter>("all");

  // Batch-save modal state
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PortalGuest | null>(null);
  const [draftAttempt, setDraftAttempt] = useState(false);
  const [isSavingModal, setIsSavingModal] = useState(false);
  const [modalError, setModalError] = useState("");
  const [showRetireBox, setShowRetireBox] = useState(false);
  const [retireMotif, setRetireMotif] = useState("");

  // Arrival details modal & subtle confirmation toast
  const [arrivalModalGuest, setArrivalModalGuest] = useState<GuestFullProfile | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err" } | null>(null);

  const requestSeq = useRef(0);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: "ok" | "err" = "ok") => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const selectedCounselor = useMemo(
    () => counselors.find(c => counselorKey(c) === selectedKey) || null,
    [counselors, selectedKey]
  );

  const editingOriginal = useMemo(
    () => (editingGuestId ? guests.find(g => g.id === editingGuestId) || null : null),
    [editingGuestId, guests]
  );

  const today = loyaltyToday();
  const period = useMemo(() => loyaltyWindow(today), [today]);

  const guestStage = useCallback((guest: PortalGuest): FollowupQueue => {
    return followupQueue(guest, today);
  }, [today]);

  const pickDefaultTab = useCallback((list: PortalGuest[]): FollowupQueue => {
    const counts: Record<FollowupQueue, number> = { pending: 0, retry: 0, active: 0, completed: 0 };
    for (const g of list) counts[followupQueue(g, today)]++;
    if (counts.pending > 0) return "pending";
    if (counts.retry > 0) return "retry";
    if (counts.active > 0) return "active";
    return "completed";
  }, [today]);

  const openEditModal = useCallback((guest: PortalGuest, retire = false) => {
    setEditingGuestId(guest.id);
    setDraft({ ...guest });
    setDraftAttempt(false);
    setModalError("");
    setShowRetireBox(retire);
    setRetireMotif("");
  }, []);

  const closeEditModal = useCallback(() => {
    if (isSavingModal) return;
    setEditingGuestId(null);
    setDraft(null);
    setDraftAttempt(false);
    setModalError("");
    setShowRetireBox(false);
  }, [isSavingModal]);

  // Body scroll lock & Escape shortcut while modal is open
  useEffect(() => {
    if (!draft) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !arrivalModalGuest && !isSavingModal) {
        closeEditModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [arrivalModalGuest, closeEditModal, draft, isSavingModal]);

  const loadPortal = useCallback(async function loadPortalData(params: {
    portalToken: string;
    pin: string | null;
    counselor: PortalCounselor | null;
    prefix: string;
  }) {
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
        setStatusFilter(pickDefaultTab(cleaned));
      } else if (params.prefix && loadedCounselors.length > 0) {
        let savedKey = "";
        try { savedKey = localStorage.getItem(`${params.prefix}:counselor`) || ""; } catch {}
        const matched = loadedCounselors.find(c => counselorKey(c) === savedKey) || null;
        if (matched) {
          setSelectedKey(savedKey);
          void loadPortalData({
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
  }, [pickDefaultTab]);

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

  const handleLock = useCallback(() => {
    if (storagePrefix) {
      try { localStorage.removeItem(`${storagePrefix}:pin`); } catch {}
    }
    setVerifiedPin("");
    setPinDraft("");
    setRequiresPin(true);
    setGuests([]);
    setSelectedKey("");
    setEditingGuestId(null);
    setDraft(null);
  }, [storagePrefix]);

  const handleSelectCounselor = (key: string) => {
    setSelectedKey(key);
    setEditingGuestId(null);
    setDraft(null);
    setSearch("");
    setStatusFilter("pending");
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
    optimisticPatch?: Partial<PortalGuest>
  ): Promise<{ ok: boolean; guest?: PortalGuest; error?: string }> => {
    if (!token || !verifiedPin || !selectedCounselor) return { ok: false, error: "Session expirée." };
    const previous = guests.find(g => g.id === guestId);
    if (!previous) return { ok: false, error: "Fiche introuvable." };
    const wasClosed = isFollowupClosed(previous);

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
        toContactAgain?: boolean;
        retryOn?: string | null;
        appelAbouti?: boolean;
        neDecrochePas?: boolean;
        fauxNumero?: boolean;
        choisiNotreEglise?: boolean;
        souhaiteEtreContacte?: boolean;
        commentaireSuivi?: string;
        familleDisciple?: string;
        dansFamilleDisciple?: boolean;
      } | null;

      if (!result?.ok) {
        if (result?.invalidPin) {
          handleLock();
          setPinError("Le code PIN a été modifié par le responsable. Saisissez le nouveau code.");
          return { ok: false, error: "Code PIN expiré." };
        }
        return { ok: false, error: result?.error || "Échec de l’enregistrement." };
      }

      const nextGuest: PortalGuest = {
        ...previous,
        ...(optimisticPatch || {}),
        statutAffectation: result.statutAffectation !== undefined ? result.statutAffectation : (optimisticPatch?.statutAffectation ?? previous.statutAffectation),
        motifRetrait: result.motifRetrait !== undefined ? result.motifRetrait : (optimisticPatch?.motifRetrait ?? previous.motifRetrait),
        toContactAgain: result.toContactAgain !== undefined ? result.toContactAgain : (optimisticPatch?.toContactAgain ?? previous.toContactAgain),
        retryOn: result.retryOn !== undefined ? result.retryOn : (optimisticPatch?.retryOn ?? previous.retryOn),
        appelAbouti: result.appelAbouti !== undefined ? result.appelAbouti : (optimisticPatch?.appelAbouti ?? previous.appelAbouti),
        neDecrochePas: result.neDecrochePas !== undefined ? result.neDecrochePas : (optimisticPatch?.neDecrochePas ?? previous.neDecrochePas),
        fauxNumero: result.fauxNumero !== undefined ? result.fauxNumero : (optimisticPatch?.fauxNumero ?? previous.fauxNumero),
        choisiNotreEglise: result.choisiNotreEglise !== undefined ? result.choisiNotreEglise : (optimisticPatch?.choisiNotreEglise ?? previous.choisiNotreEglise),
        souhaiteEtreContacte: result.souhaiteEtreContacte !== undefined ? result.souhaiteEtreContacte : (optimisticPatch?.souhaiteEtreContacte ?? previous.souhaiteEtreContacte),
        commentaireSuivi: result.commentaireSuivi !== undefined ? result.commentaireSuivi : (optimisticPatch?.commentaireSuivi ?? previous.commentaireSuivi),
        familleDisciple: result.familleDisciple ?? (optimisticPatch?.familleDisciple ?? previous.familleDisciple),
        dansFamilleDisciple: result.dansFamilleDisciple ?? (optimisticPatch?.dansFamilleDisciple ?? previous.dansFamilleDisciple),
      };
      const isNowClosed = isFollowupClosed(nextGuest);

      setGuests(prev => prev.map(g => g.id === guestId ? nextGuest : g));
      if (wasClosed !== isNowClosed) {
        setCounselors(prev => prev.map(c => counselorKey(c) === selectedKey
          ? { ...c, assignedCount: Math.max(0, c.assignedCount + (isNowClosed ? -1 : 1)) }
          : c
        ));
      }
      return { ok: true, guest: nextGuest };
    } catch (err) {
      return { ok: false, error: (err as Error)?.message || "Impossible d’enregistrer." };
    }
  }, [guests, handleLock, token, selectedCounselor, selectedKey, verifiedPin]);

  // Draft mutators (purely local — zero network call until "Enregistrer")
  const toggleDraftBoolean = (prop: keyof PortalGuest) => {
    if (!draft || isSavingModal || isFollowupClosed(draft)) return;
    if (prop === "appelAbouti" && !draft.appelAbouti) setDraftAttempt(false);
    setModalError("");
    setDraft(prev => {
      if (!prev) return prev;
      const nextVal = !Boolean(prev[prop]);
      const next: PortalGuest = { ...prev, [prop]: nextVal } as PortalGuest;
      if (prop === "integreCDM" && !nextVal) next.cdmHostFirstName = "";
      if (prop === "devenuStar" && !nextVal) next.departementStar = "";
      if (prop === "appelAbouti" && nextVal && !prev.appelAbouti) {
        next.retryOn = null;
        next.fauxNumero = false;
        next.neDecrochePas = false;
      }
      return next;
    });
  };

  const modalDiff = useMemo(() => {
    if (!editingOriginal || !draft) return { payload: {}, optimistic: {}, hasChanges: false };
    return buildGuestDiffPayload(editingOriginal, draft, draftAttempt, today);
  }, [draft, draftAttempt, editingOriginal, today]);

  const handleSaveModal = async (action: "save" | "complete_followup" | "retire", next?: PortalGuest) => {
    if (!editingOriginal || !draft || isSavingModal) return;
    if (action === "retire" && !retireMotif) return;
    if (action === "save" && draft.integreCDM && !draft.cdmHostFirstName.trim()) {
      setModalError("Indiquez le nom du pilote de la cellule de maison avant d’enregistrer.");
      return;
    }
    if (action === "save" && draft.devenuStar && !draft.departementStar.trim()) {
      setModalError("Indiquez le département de service S.T.A.R avant d’enregistrer.");
      return;
    }
    const clearingToContact = action === "save" && Boolean(editingOriginal.toContactAgain);
    if (action === "save" && !modalDiff.hasChanges && !clearingToContact) {
      closeEditModal();
      return;
    }

    setIsSavingModal(true);
    setModalError("");
    // Save the current CR and its outcome together, including notes written before closing.
    const payload: Record<string, unknown> = { ...modalDiff.payload };
    const optimistic: Partial<PortalGuest> = { ...modalDiff.optimistic };
    if (clearingToContact) {
      payload.clear_to_contact = true;
      optimistic.toContactAgain = false;
    }
    if (action !== "save") {
      payload.action = action;
      delete payload.retryOn;
      optimistic.toContactAgain = false;
      if (action === "retire") payload.motif_retrait = retireMotif;
    }
    const res = await commitUpdate(editingOriginal.id, payload, optimistic);
    setIsSavingModal(false);
    if (!res.ok) {
      setModalError(res.error || "Impossible d’enregistrer les modifications.");
      return;
    }
    const name = editingOriginal.firstName || "cet invité";
    if (next) {
      setStatusFilter(guestStage(next));
      openEditModal(next);
    } else {
      closeEditModal();
    }
    const destination = res.guest ? STAGE_LABEL[guestStage(res.guest)] : "";
    showToast(`Suivi enregistré pour ${name} · ${destination}`);
  };

  const handleQueueToContact = async () => {
    if (!editingOriginal || !draft || isSavingModal) return;
    setIsSavingModal(true);
    setModalError("");
    const payload: Record<string, unknown> = { ...modalDiff.payload, action: "queue_to_contact" };
    delete payload.retryOn;
    const optimistic: Partial<PortalGuest> = {
      ...modalDiff.optimistic,
      toContactAgain: true,
      retryOn: null,
    };
    const res = await commitUpdate(editingOriginal.id, payload, optimistic);
    setIsSavingModal(false);
    if (!res.ok) {
      setModalError(res.error || "Impossible de placer cette fiche dans « À contacter ».");
      return;
    }
    const name = editingOriginal.firstName || "cet invité";
    closeEditModal();
    showToast(`${name} placé(e) dans « À contacter » pour mise à jour du suivi.`);
  };

  const handleQuickNoAnswerToRetry = async () => {
    if (!editingOriginal || !draft || isSavingModal) return;
    setIsSavingModal(true);
    setModalError("");
    const targetDay = defaultRetryDay(today);
    const payload: Record<string, unknown> = {
      ...modalDiff.payload,
      action: "schedule",
      retryOn: targetDay,
      clear_to_contact: true,
    };
    const optimistic: Partial<PortalGuest> = {
      ...modalDiff.optimistic,
      toContactAgain: false,
      retryOn: targetDay,
    };
    const res = await commitUpdate(editingOriginal.id, payload, optimistic);
    setIsSavingModal(false);
    if (!res.ok) {
      setModalError(res.error || "Impossible de programmer la relance.");
      return;
    }
    const name = editingOriginal.firstName || "cet invité";
    closeEditModal();
    showToast(`${name} placé(e) dans « À recontacter » (rappel le ${formatDateShort(targetDay)}).`);
  };

  const handleReopenGuest = async (guest: PortalGuest, keepModalOpen = false) => {
    if (isSavingModal) return;
    if (keepModalOpen) setIsSavingModal(true);
    setModalError("");
    const optimistic: Partial<PortalGuest> = {
      statutAffectation: guest.appelAbouti ? "conserve" : "en_attente_contact",
      motifRetrait: null,
      retryOn: null,
    };
    const res = await commitUpdate(guest.id, { action: "reopen_followup" }, optimistic);
    if (keepModalOpen) setIsSavingModal(false);
    if (!res.ok) {
      if (keepModalOpen) setModalError(res.error || "Réactivation impossible.");
      else showToast(res.error || "Réactivation impossible.", "err");
      return;
    }
    if (keepModalOpen && res.guest) {
      setDraft({ ...res.guest });
      setDraftAttempt(false);
    }
    showToast(`Suivi réactivé pour ${guest.firstName || "cet invité"}.`);
  };

  // Exact MECE counts + orthogonal Fidélisés total
  const statusCounts = useMemo(() => {
    const counts: Record<FollowupQueue, number> & { open: number; due: number; fidelized: number } = {
      pending: 0,
      retry: 0,
      active: 0,
      completed: 0,
      open: 0,
      due: 0,
      fidelized: 0,
    };
    for (const g of guests) {
      const stage = guestStage(g);
      counts[stage]++;
      if (dueToday(g, today)) counts.due++;
      if (stage !== "completed") counts.open++;
      if (isGuestFidelized(g, period)) counts.fidelized++;
    }
    return counts;
  }, [guests, guestStage, period, today]);

  const matchesSecondaryFilters = useCallback((guest: PortalGuest, q: string) => {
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
  }, [familyFilter, localChurchFilter]);

  const filteredGuests = useMemo(() => {
    const q = normalizeText(search);
    const list = guests.filter(guest => {
      if (statusFilter === "fidelized") {
        if (!isGuestFidelized(guest, period)) return false;
      } else {
        if (guestStage(guest) !== statusFilter) return false;
      }
      return matchesSecondaryFilters(guest, q);
    });
    if (statusFilter === "retry") {
      return [...list].sort((a, b) => {
        const ra = a.retryOn || today;
        const rb = b.retryOn || today;
        if (ra !== rb) return ra.localeCompare(rb);
        return (b.arrivalDate || "").localeCompare(a.arrivalDate || "");
      });
    }
    return list;
  }, [guests, guestStage, matchesSecondaryFilters, period, search, statusFilter, today]);

  const otherTabSearchMatches = useMemo(() => {
    const q = normalizeText(search);
    if (!q && familyFilter === "all" && localChurchFilter === "all") return [];
    const counts: Record<FollowupQueue, number> = { pending: 0, retry: 0, active: 0, completed: 0 };
    for (const g of guests) {
      const stage = guestStage(g);
      if (stage !== statusFilter && matchesSecondaryFilters(g, q)) {
        counts[stage]++;
      }
    }
    return STATUS_TABS.filter(t => counts[t.id] > 0).map(t => ({ ...t, count: counts[t.id] }));
  }, [familyFilter, guestStage, guests, localChurchFilter, matchesSecondaryFilters, search, statusFilter]);

  const hasActiveFilters = Boolean(search.trim()) || familyFilter !== "all" || localChurchFilter !== "all";
  const chosenLocalChurchQuestion = formatChosenLocalChurchQuestion(churchName);
  const chosenLocalChurchShort = formatChosenLocalChurchShort(churchName);

  // Modal preview calculations (computed strictly on local draft)
  const modalPreview = useMemo(() => {
    if (!editingOriginal || !draft) return null;
    const prevStage = guestStage(editingOriginal);
    const previewGuest: PortalGuest = {
      ...draft,
      toContactAgain: editingOriginal.toContactAgain ? false : draft.toContactAgain,
      statutAffectation: draft.appelAbouti && draft.statutAffectation !== "sans_suite" ? "conserve" : draft.statutAffectation,
    };
    const nextStage = followupQueue(previewGuest, today);
    const prevFid = isGuestFidelized(editingOriginal, period);
    const nextFid = isGuestFidelized(previewGuest, period);
    return {
      stageChanged: prevStage !== nextStage,
      resolved: dueToday(editingOriginal, today) && !dueToday(previewGuest, today),
      nextStageLabel: STAGE_LABEL[nextStage],
      becomesFidelized: !prevFid && nextFid,
    };
  }, [draft, editingOriginal, guestStage, period, today]);

  const nextTask = modalPreview?.resolved && (statusFilter === "pending" || statusFilter === "retry")
    ? filteredGuests.find(g => g.id !== editingGuestId && dueToday(g, today))
      ?? guests.find(g => g.id !== editingGuestId && dueToday(g, today) && matchesSecondaryFilters(g, normalizeText(search)))
    : undefined;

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

        {toast && (
          <div className={`${styles.toast} ${toast.tone === "err" ? styles.toastErr : styles.toastOk}`} role="status" aria-live="polite">
            {toast.tone === "err" ? <CircleAlert size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            <span>{toast.text}</span>
          </div>
        )}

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
                Sélectionnez votre nom, cliquez sur une personne pour renseigner son suivi, puis validez sur Enregistrer.
              </p>
            </section>

            <section className={styles.selectorPanel} aria-label="Sélection du conseiller">
              <div className={styles.selectorRow}>
                <span className={styles.selectorLabel}>Votre nom</span>
                {selectedCounselor && !isLoading && (
                  <div className={styles.summaryStrip} aria-live="polite">
                    <span><strong>{statusCounts.open}</strong> en cours</span>
                    <span className={styles.summaryDot} aria-hidden="true">·</span>
                    <span><strong>{statusCounts.due}</strong> à appeler aujourd’hui</span>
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
                <p>Vous retrouverez ici l’ensemble des personnes qui vous sont affectées, classées par étape d’action.</p>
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

                  {!hasActiveFilters && guests.length > 0 && statusCounts.due === 0 && (
                    <div className={styles.upToDate} role="status">
                      <CheckCircle2 size={16} aria-hidden="true" />
                      Bravo, {selectedCounselor.name} ! Aucun appel en attente aujourd’hui.
                    </div>
                  )}

                  <div className={styles.statusRow}>
                    <div className={styles.statusTabs} role="tablist" aria-label="Filtrer par étape du suivi">
                      {STATUS_TABS.map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={statusFilter === tab.id}
                          className={`${styles.statusTab} ${statusFilter === tab.id ? styles.statusTabActive : ""}`}
                          onClick={() => setStatusFilter(tab.id)}
                        >
                          <span className={styles.statusDot} data-tone={tab.dot} aria-hidden="true" />
                          <span>{tab.label}</span>
                          <span className={styles.tabCount}>{statusCounts[tab.id]}</span>
                        </button>
                      ))}

                      <span className={styles.tabDivider} aria-hidden="true" />

                      <button
                        type="button"
                        role="tab"
                        aria-selected={statusFilter === "fidelized"}
                        className={`${styles.fidelizedTab} ${statusFilter === "fidelized" ? styles.fidelizedTabActive : ""}`}
                        onClick={() => setStatusFilter("fidelized")}
                        title="Afficher toutes les personnes déjà fidélisées (en suivi et terminées)"
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>Fidélisés</span>
                        <span className={styles.tabCount}>{statusCounts.fidelized}</span>
                      </button>
                    </div>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        className={styles.resetFiltersBtn}
                        onClick={() => {
                          setSearch("");
                          setFamilyFilter("all");
                          setLocalChurchFilter("all");
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" /> Réinitialiser
                      </button>
                    )}
                  </div>

                  {otherTabSearchMatches.length > 0 && (
                    <div className={styles.crossTabHint} role="status">
                      <span>Aussi trouvé dans :</span>
                      {otherTabSearchMatches.map(match => (
                        <button
                          key={match.id}
                          type="button"
                          className={styles.crossTabBtn}
                          onClick={() => setStatusFilter(match.id)}
                        >
                          <span className={styles.statusDot} data-tone={match.dot} aria-hidden="true" />
                          {match.label} ({match.count})
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {filteredGuests.length === 0 ? (
                  <section className={styles.empty}>
                    <Users size={26} aria-hidden="true" />
                    <h2>
                      {hasActiveFilters
                        ? "Aucun invité ne correspond dans cet onglet"
                        : statusFilter === "pending"
                          ? "Personne à contacter pour le moment"
                          : statusFilter === "retry"
                            ? "Aucune personne à recontacter"
                            : statusFilter === "active"
                              ? "Aucun suivi en cours"
                              : statusFilter === "fidelized"
                                ? "Aucune personne fidélisée pour le moment"
                                : "Aucun accompagnement terminé"}
                    </h2>
                    <p>
                      {hasActiveFilters
                        ? "Modifiez votre recherche, changez d’onglet ou réinitialisez les filtres."
                        : statusFilter === "pending"
                          ? "Tous vos nouveaux invités ont déjà été contactés ou placés dans À recontacter."
                          : statusFilter === "retry"
                            ? "Les personnes marquées « À recontacter » et les rappels échus apparaissent automatiquement ici."
                            : statusFilter === "active"
                              ? "Les personnes contactées apparaissent ici dès que l’appel aboutit."
                              : statusFilter === "fidelized"
                                ? "Toutes les personnes fidélisées (en suivi ou terminées) s’affichent ici."
                                : "L’historique des suivis terminés et dossiers sans suite s’affiche ici."}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => {
                          setSearch("");
                          setFamilyFilter("all");
                          setLocalChurchFilter("all");
                        }}
                      >
                        <RotateCcw size={14} /> Effacer les filtres
                      </button>
                    )}
                  </section>
                ) : (
                  <section className={styles.list} aria-label="Liste de vos invités en suivi">
                    {filteredGuests.map(guest => {
                      const stage = guestStage(guest);
                      const closed = stage === "completed";
                      const fidelized = isGuestFidelized(guest, period);
                      const retryBadge = !closed ? formatRetryBadge(guest.retryOn, today) : null;
                      const fullName = [guest.firstName, guest.lastName].filter(Boolean).join(" ").trim() || "Invité sans nom";
                      const initials = `${guest.firstName?.[0] || ""}${guest.lastName?.[0] || ""}`.toUpperCase() || "?";
                      const waPhone = formatWhatsAppPhone(guest.phone);
                      const hasFamily = Boolean(guest.familleDisciple && guest.familleDisciple.toUpperCase() !== "AUCUNE");
                      const isCompletedSuccess = guest.motifRetrait === "suivi_termine";

                      return (
                        <article key={guest.id} className={styles.entry}>
                          <div className={styles.entryHeader}>
                            <button
                              type="button"
                              className={styles.entryMainBtn}
                              onClick={() => openEditModal(guest)}
                            >
                              <span className={styles.avatar} aria-hidden="true">{initials}</span>
                              <span className={styles.identity}>
                                <span className={styles.nameRow}>
                                  <h2>{fullName}</h2>
                                  {stage === "pending" && (
                                    <>
                                      <span className={styles.badgeToContact}>À contacter</span>
                                      {guest.toContactAgain && (
                                        <span className={styles.badgeActive}>Mise à jour suivi</span>
                                      )}
                                    </>
                                  )}
                                  {stage === "retry" && (
                                    <span className={retryBadge?.overdue ? styles.badgeOverdue : styles.badgePending}>
                                      <Bell size={11} aria-hidden="true" />
                                      {retryBadge ? retryBadge.label : "À recontacter"}
                                    </span>
                                  )}
                                  {stage === "active" && (
                                    <>
                                      <span className={styles.badgeActive}>En suivi</span>
                                      {retryBadge && (
                                        <span className={styles.badgeReminder}>
                                          <CalendarClock size={11} aria-hidden="true" /> {retryBadge.label}
                                        </span>
                                      )}
                                    </>
                                  )}
                                  {stage === "completed" && (
                                    <span className={isCompletedSuccess ? styles.badgeFidelized : styles.badgeClosedMotif}>
                                      {isCompletedSuccess ? "Suivi terminé" : `Sans suite · ${formatFollowupMotif(guest.motifRetrait)}`}
                                    </span>
                                  )}
                                  {fidelized && !isCompletedSuccess && (
                                    <span className={styles.badgeFidelized}>Fidélisé</span>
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
                              {!closed && guest.phone && (
                                <a href={`tel:${guest.phone}`} className={styles.actionChip} title="Appeler">
                                  <Phone size={14} aria-hidden="true" /> Appeler
                                </a>
                              )}
                              {!closed && waPhone && (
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
                              {closed && (
                                <button
                                  type="button"
                                  className={styles.actionChip}
                                  onClick={() => void handleReopenGuest(guest, false)}
                                >
                                  <RotateCcw size={14} aria-hidden="true" /> Réactiver
                                </button>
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
                                onClick={() => openEditModal(guest)}
                              >
                                <span>{closed ? "Détails" : guest.toContactAgain ? "Mettre à jour" : stage === "active" ? "Suivi" : "Faire le CR"}</span>
                                <ChevronRight size={15} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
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

      {/* Batch-save edit modal */}
      {typeof document !== "undefined" && draft && editingOriginal && createPortal(
        (() => {
          const closed = isFollowupClosed(draft);
          const isFirstContactCR = !closed && !editingOriginal.appelAbouti && editingOriginal.statutAffectation !== "conserve";
          const isRecontactSelected = !draft.appelAbouti && (
            draftAttempt ||
            Boolean(draft.retryOn) ||
            draft.neDecrochePas ||
            Boolean(draft.raisonEchec?.trim())
          );
          const isCompletedSuccess = draft.motifRetrait === "suivi_termine";
          const fullName = [draft.firstName, draft.lastName].filter(Boolean).join(" ").trim() || "Invité sans nom";
          const initials = `${draft.firstName?.[0] || ""}${draft.lastName?.[0] || ""}`.toUpperCase() || "?";
          const waPhone = formatWhatsAppPhone(draft.phone);
          const hasFamily = Boolean(draft.familleDisciple && draft.familleDisciple.toUpperCase() !== "AUCUNE");
          const draftRetryBadge = !closed ? formatRetryBadge(draft.retryOn, today) : null;

          return (
            <div
              className={styles.modalOverlay}
              onClick={e => {
                if (e.target === e.currentTarget) closeEditModal();
              }}
            >
              <div
                className={styles.modalDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="followup-modal-title"
              >
                <header className={styles.modalHeader}>
                  <div className={styles.modalIdentity}>
                    <span className={styles.avatar} aria-hidden="true">{initials}</span>
                    <div className={styles.modalIdentityText}>
                      <h2 id="followup-modal-title">{fullName}</h2>
                      <span>
                        Arrivée le {formatDateShort(draft.arrivalDate)}
                        {draft.phone ? ` · ${draft.phone}` : ""}
                      </span>
                    </div>
                  </div>
                  <div className={styles.modalHeaderActions}>
                    {!closed && draft.phone && (
                      <a href={`tel:${draft.phone}`} className={styles.modalIconBtn} title="Appeler" aria-label="Appeler">
                        <Phone size={15} />
                      </a>
                    )}
                    {!closed && waPhone && (
                      <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noopener noreferrer" className={styles.modalIconBtn} title="WhatsApp" aria-label="Écrire sur WhatsApp">
                        <MessageCircle size={15} />
                      </a>
                    )}
                    <button type="button" className={styles.modalIconBtn} onClick={() => setArrivalModalGuest(draft)} title="Fiche d’arrivée" aria-label="Voir la fiche d’arrivée">
                      <Eye size={15} />
                    </button>
                    <button type="button" className={styles.modalCloseBtn} onClick={closeEditModal} disabled={isSavingModal} aria-label="Fermer la fenêtre">
                      <X size={18} />
                    </button>
                  </div>
                </header>

                <div key={draft.id} className={styles.modalBody} inert={isSavingModal}>
                  {closed && (
                    <div className={styles.closedBanner}>
                      <span>
                        Dossier clôturé ({isCompletedSuccess ? "suivi terminé" : formatFollowupMotif(draft.motifRetrait)}). Réactivez-le pour modifier le suivi.
                      </span>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isSavingModal}
                        onClick={() => void handleReopenGuest(editingOriginal, true)}
                      >
                        <RotateCcw size={14} aria-hidden="true" /> Réactiver le suivi
                      </button>
                    </div>
                  )}

                  {!closed && !showRetireBox && Boolean(editingOriginal.toContactAgain) && (
                    <div className={styles.closedBanner}>
                      <span>
                        <strong>Mise à jour du suivi demandée</strong> — mettez la fiche à jour puis enregistrez pour retourner dans « En suivi ».
                      </span>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isSavingModal}
                        onClick={() => void handleQuickNoAnswerToRetry()}
                      >
                        <Bell size={14} aria-hidden="true" /> Pas de réponse → À recontacter
                      </button>
                    </div>
                  )}

                  {!closed && !showRetireBox && (
                    <div className={styles.outcomeRow}>
                      <ToggleRow label="Appel abouti" checked={draft.appelAbouti} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("appelAbouti")} />
                      {!isFirstContactCR && !editingOriginal.toContactAgain && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={isSavingModal}
                          onClick={() => void handleQueueToContact()}
                          title="Replacer cette personne dans la vue « À contacter » pour mettre à jour son suivi"
                        >
                          <Phone size={14} aria-hidden="true" /> Placer dans « À contacter »
                        </button>
                      )}
                      {isFirstContactCR && (
                        <ToggleRow
                          label="À recontacter"
                          checked={isRecontactSelected}
                          disabled={isSavingModal}
                          onToggle={() => {
                            setModalError("");
                            if (isRecontactSelected) {
                              setDraftAttempt(false);
                              setDraft(prev => prev ? { ...prev, retryOn: null, neDecrochePas: false, raisonEchec: "" } : prev);
                            } else {
                              setDraftAttempt(true);
                              setDraft(prev => prev ? {
                                ...prev,
                                appelAbouti: false,
                                fauxNumero: false,
                                retryOn: prev.retryOn || defaultRetryDay(today),
                              } : prev);
                            }
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className={`${styles.secondaryBtn} ${styles.dangerBtn}`}
                        disabled={isSavingModal}
                        onClick={() => {
                          setModalError("");
                          setRetireMotif("");
                          setShowRetireBox(true);
                        }}
                      >
                        <UserMinus size={14} aria-hidden="true" /> Sans suite
                      </button>
                    </div>
                  )}

                  {showRetireBox && (
                    <div className={styles.retireBox}>
                      <div className={styles.retireBoxHead}>
                        <span className={styles.retireBoxTitle}>Motif du classement sans suite *</span>
                        <p>La fiche de {fullName} passera dans « Terminés ». Vous pourrez la réactiver depuis cet onglet.</p>
                      </div>
                      <div className={styles.motifGrid} role="radiogroup" aria-label="Motif du classement sans suite">
                        {SANS_SUITE_MOTIFS
                          .filter(motif => !draft.appelAbouti || !isFailedCallMotif(motif.value))
                          .map(motif => {
                            const Icon = MOTIF_ICONS[motif.value];
                            const active = retireMotif === motif.value;
                            return (
                              <button
                                key={motif.value}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={isSavingModal}
                                className={`${styles.motifCard} ${active ? styles.motifCardActive : ""}`}
                                onClick={() => {
                                  setRetireMotif(motif.value);
                                  if (modalError) setModalError("");
                                }}
                              >
                                <span className={styles.motifIconWrap} aria-hidden="true">
                                  <Icon size={16} />
                                </span>
                                <span className={styles.motifCardLabel}>{motif.label}</span>
                                <span className={styles.motifRadio} aria-hidden="true">
                                  {active && <Check size={12} strokeWidth={3} />}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {!closed && !showRetireBox && isFirstContactCR && isRecontactSelected && (
                    <div className={styles.failedCallStrip}>
                      <ToggleRow label="Ne décroche pas suite à plusieurs relances" checked={draft.neDecrochePas} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("neDecrochePas")} />
                    </div>
                  )}

                  {!closed && !showRetireBox && (!isFirstContactCR || isRecontactSelected || draft.appelAbouti) && (
                    <div className={styles.retryBar}>
                      <div className={styles.retryBarInfo}>
                        <CalendarClock size={16} aria-hidden="true" />
                        <div>
                          <strong>{draft.appelAbouti ? "Prochain échange" : "Date pour recontacter"}</strong>
                          <small>
                            {draftRetryBadge
                              ? draftRetryBadge.dueNow || !draft.appelAbouti && draft.statutAffectation !== "conserve"
                                ? `${draftRetryBadge.label} · À recontacter`
                                : `${draftRetryBadge.label} · En suivi jusqu’au rappel`
                              : draft.appelAbouti
                                ? "Programmez un rappel si nécessaire."
                                : "Choisissez une date pour placer la fiche dans « À recontacter »."}
                          </small>
                        </div>
                      </div>
                      <div className={styles.retryBarActions}>
                        <button
                          type="button"
                          className={styles.quickDateBtn}
                          onClick={() => {
                            if (!draft.appelAbouti) setDraftAttempt(true);
                            setDraft(prev => prev ? { ...prev, retryOn: addCalendarDays(today, 1) } : prev);
                          }}
                        >
                          Demain
                        </button>
                        <button
                          type="button"
                          className={styles.quickDateBtn}
                          onClick={() => {
                            if (!draft.appelAbouti) setDraftAttempt(true);
                            setDraft(prev => prev ? { ...prev, retryOn: addCalendarDays(today, 3) } : prev);
                          }}
                        >
                          +3 j
                        </button>
                        <button
                          type="button"
                          className={styles.quickDateBtn}
                          onClick={() => {
                            if (!draft.appelAbouti) setDraftAttempt(true);
                            setDraft(prev => prev ? { ...prev, retryOn: addCalendarDays(today, 7) } : prev);
                          }}
                        >
                          +7 j
                        </button>
                        <input
                          type="date"
                          min={today}
                          value={draft.retryOn || ""}
                          aria-label={`Date pour recontacter ${fullName}`}
                          className={styles.retryDateInput}
                          onChange={e => {
                            const val = e.target.value || null;
                            if (!val) setDraftAttempt(false);
                            else if (!draft.appelAbouti) setDraftAttempt(true);
                            setDraft(prev => prev ? { ...prev, retryOn: val } : prev);
                          }}
                        />
                        {draft.retryOn && (
                          <button
                            type="button"
                            className={styles.quickDateClear}
                            onClick={() => {
                              setDraftAttempt(false);
                              setDraft(prev => prev ? { ...prev, retryOn: null } : prev);
                            }}
                          >
                            <Check size={13} aria-hidden="true" /> Rappel fait
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {!isFirstContactCR && (
                  <div className={styles.textField}>
                    <label htmlFor="modal-notes">Compte rendu et notes de suivi</label>
                    <textarea
                      id="modal-notes"
                      className={styles.textarea}
                      disabled={closed || isSavingModal}
                      placeholder="Résumé de l’échange, prochaine étape…"
                      value={draft.commentaireSuivi || ""}
                      onChange={e => {
                        const val = e.target.value;
                        setDraft(prev => prev ? { ...prev, commentaireSuivi: val } : prev);
                      }}
                    />
                  </div>
                  )}

                  {isFirstContactCR && showRetireBox && (
                    <div className={styles.textField}>
                      <label htmlFor="modal-retire-notes">Note (facultatif)</label>
                      <textarea
                        id="modal-retire-notes"
                        className={styles.textarea}
                        style={{ minHeight: 68 }}
                        disabled={isSavingModal}
                        placeholder="Précision éventuelle sur le motif…"
                        value={draft.commentaireSuivi || ""}
                        onChange={e => {
                          const val = e.target.value;
                          setDraft(prev => prev ? { ...prev, commentaireSuivi: val } : prev);
                        }}
                      />
                    </div>
                  )}

                  {isFirstContactCR && !showRetireBox ? (
                    <div className={styles.shortCrStack}>
                      {!draft.appelAbouti && !isRecontactSelected && (
                        <p className={styles.saveStatus}>
                          Sélectionnez le résultat de l’appel (<strong>Appel abouti</strong>, <strong>À recontacter</strong> ou <strong>Sans suite</strong>) pour afficher les champs correspondants.
                        </p>
                      )}

                      {isRecontactSelected && (
                        <div className={styles.textField}>
                          <label htmlFor="modal-short-echec">Raison de l’échec d’appel / Note</label>
                          <textarea
                            id="modal-short-echec"
                            className={styles.textarea}
                            style={{ minHeight: 68 }}
                            disabled={isSavingModal}
                            placeholder="Ex. répondeur, occupé, numéro injoignable, rappel demandé…"
                            value={draft.raisonEchec || ""}
                            onChange={e => {
                              const val = e.target.value;
                              setDraft(prev => prev ? { ...prev, raisonEchec: val } : prev);
                            }}
                          />
                        </div>
                      )}

                      {draft.appelAbouti && (
                        <>
                      <section className={styles.modalSection} aria-labelledby="short-sec-culte">
                        <div className={styles.modalSectionHeader}>
                          <h3 id="short-sec-culte">Culte &amp; Présence</h3>
                        </div>
                        <div className={styles.drawerBody}>
                          <div className={styles.toggleGrid}>
                            <ToggleRow label="Prévoit de revenir au culte" checked={draft.prevuRevenir} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("prevuRevenir")} />
                            <ToggleRow label="Est déjà revenu(e)" checked={draft.estRevenuCulte} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("estRevenuCulte")} />
                            <ToggleRow label="Groupe WhatsApp" checked={draft.groupeWhatsapp} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("groupeWhatsapp")} />
                            <ToggleRow label={chosenLocalChurchQuestion} checked={draft.choisiNotreEglise} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("choisiNotreEglise")} />
                          </div>
                        </div>
                      </section>

                      <section className={styles.modalSection} aria-labelledby="short-sec-parcours">
                        <div className={styles.modalSectionHeader}>
                          <h3 id="short-sec-parcours">Intégration &amp; Parcours</h3>
                        </div>
                        <div className={styles.drawerBody}>
                          <div className={styles.conditionalStack}>
                            <div className={styles.conditionalBlock}>
                              <ToggleRow
                                label="Intérêt pour le PCNC"
                                checked={draft.interetFormation}
                                disabled={isSavingModal}
                                onToggle={() => {
                                  setModalError("");
                                  setDraft(prev => {
                                    if (!prev) return prev;
                                    const nextVal = !prev.interetFormation;
                                    return { ...prev, interetFormation: nextVal, pcnc: nextVal ? prev.pcnc : false };
                                  });
                                }}
                              />
                              {(draft.interetFormation || draft.pcnc) && (
                                <div className={styles.conditionalChild}>
                                  <ToggleRow
                                    label="Enregistré pour la prochaine session"
                                    checked={draft.pcnc}
                                    disabled={isSavingModal}
                                    onToggle={() => toggleDraftBoolean("pcnc")}
                                  />
                                </div>
                              )}
                            </div>

                            <div className={styles.conditionalBlock}>
                              <ToggleRow
                                label="Intérêt Cellule (CDM)"
                                checked={draft.interetCDM}
                                disabled={isSavingModal}
                                onToggle={() => {
                                  setModalError("");
                                  setDraft(prev => {
                                    if (!prev) return prev;
                                    const nextVal = !prev.interetCDM;
                                    return {
                                      ...prev,
                                      interetCDM: nextVal,
                                      integreCDM: nextVal ? prev.integreCDM : false,
                                      cdmHostFirstName: nextVal ? prev.cdmHostFirstName : "",
                                    };
                                  });
                                }}
                              />
                              {(draft.interetCDM || draft.integreCDM) && (
                                <div className={styles.conditionalChild}>
                                  <ToggleRow
                                    label="A intégré une CDM"
                                    checked={draft.integreCDM}
                                    disabled={isSavingModal}
                                    onToggle={() => toggleDraftBoolean("integreCDM")}
                                  />
                                  {draft.integreCDM && (
                                    <div className={styles.inlinePrompt}>
                                      <label htmlFor="modal-short-cdm-host">Nom du pilote *</label>
                                      <input
                                        id="modal-short-cdm-host"
                                        type="text"
                                        disabled={isSavingModal}
                                        value={draft.cdmHostFirstName || ""}
                                        onChange={e => {
                                          const val = e.target.value;
                                          setModalError("");
                                          setDraft(prev => prev ? { ...prev, cdmHostFirstName: val } : prev);
                                        }}
                                        placeholder="Nom du pilote de la cellule"
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <ToggleRow label="Inscrit 12 Piliers" checked={draft.piliers1} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("piliers1")} />

                            <div className={styles.familyField}>
                              <span className={styles.familyFieldLabel}>Famille de disciples rattachée</span>
                              <CustomSelect
                                value={hasFamily ? draft.familleDisciple : "AUCUNE"}
                                onChange={val => {
                                  const normalized = val || "AUCUNE";
                                  setDraft(prev => prev ? {
                                    ...prev,
                                    familleDisciple: normalized,
                                    dansFamilleDisciple: normalized.toUpperCase() !== "AUCUNE",
                                  } : prev);
                                }}
                                disabled={isSavingModal}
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
                        </div>
                      </section>

                      <section className={styles.modalSection} aria-labelledby="short-sec-pastoral">
                        <div className={styles.modalSectionHeader}>
                          <h3 id="short-sec-pastoral">Accompagnement Pastoral</h3>
                        </div>
                        <div className={styles.drawerBody}>
                          <div className={styles.toggleGrid}>
                            <ToggleRow
                              label="Souhait de suivi"
                              checked={draft.souhaitSuivi}
                              disabled={isSavingModal}
                              onToggle={() => {
                                setDraft(prev => {
                                  if (!prev) return prev;
                                  const next = !prev.souhaitSuivi;
                                  return { ...prev, souhaitSuivi: next, ...(next ? { souhaiteEtreContacte: true } : {}) };
                                });
                              }}
                            />
                            <ToggleRow
                              label="Ne souhaite plus être contacté"
                              checked={draft.souhaiteEtreContacte === false}
                              disabled={isSavingModal}
                              onToggle={() => {
                                setDraft(prev => {
                                  if (!prev) return prev;
                                  const optOut = prev.souhaiteEtreContacte !== false;
                                  return { ...prev, souhaiteEtreContacte: !optOut, ...(optOut ? { souhaitSuivi: false } : {}) };
                                });
                              }}
                            />
                            <ToggleRow label="RDV Pastoral demandé" checked={draft.rdvPastoral} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("rdvPastoral")} />
                            <ToggleRow label="Visite à domicile" checked={draft.visiteDomicile} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("visiteDomicile")} />
                            <ToggleRow label="Fiche APS" checked={Boolean(draft.aps)} disabled={isSavingModal} onToggle={() => toggleDraftBoolean("aps")} />
                          </div>
                        </div>
                      </section>

                      <div className={styles.textField}>
                        <label htmlFor="modal-notes">Note de premier échange</label>
                        <textarea
                          id="modal-notes"
                          className={styles.textarea}
                          disabled={isSavingModal}
                          placeholder="Ex : Échange chaleureux, prochaine étape, sujet de prière…"
                          value={draft.commentaireSuivi || ""}
                          onChange={e => {
                            const val = e.target.value;
                            setDraft(prev => prev ? { ...prev, commentaireSuivi: val } : prev);
                          }}
                        />
                      </div>
                        </>
                      )}
                    </div>
                  ) : (
                  <div className={styles.moreDetails} hidden={showRetireBox}>
                  {/* Anchor block: Local Church choice + Disciple Family */}
                  <div className={styles.keyBlock} data-readonly={closed ? "true" : "false"}>
                    <button
                      type="button"
                      className={styles.localChurchToggle}
                      data-checked={draft.choisiNotreEglise ? "true" : "false"}
                      aria-pressed={draft.choisiNotreEglise}
                      disabled={closed}
                      onClick={() => toggleDraftBoolean("choisiNotreEglise")}
                    >
                      <span className={styles.localChurchCopy}>
                        <strong>{chosenLocalChurchQuestion}</strong>
                        <small>Pris en compte dans la fidélisation lors de l’enregistrement.</small>
                      </span>
                      <span className={styles.checkBox} aria-hidden="true">
                        {draft.choisiNotreEglise && <Check size={13} strokeWidth={2.8} />}
                      </span>
                    </button>

                    <div className={styles.familyField}>
                      <span className={styles.familyFieldLabel}>Famille de disciples rattachée</span>
                      <CustomSelect
                        value={hasFamily ? draft.familleDisciple : "AUCUNE"}
                        onChange={val => {
                          const normalized = val || "AUCUNE";
                          setDraft(prev => prev ? {
                            ...prev,
                            familleDisciple: normalized,
                            dansFamilleDisciple: normalized.toUpperCase() !== "AUCUNE",
                          } : prev);
                        }}
                        disabled={closed}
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

                  {/* Section 1: Suivi et accompagnement */}
                  <section className={styles.modalSection} data-readonly={closed ? "true" : "false"} aria-labelledby="modal-sec-suivi">
                    <div className={styles.modalSectionHeader}>
                      <h3 id="modal-sec-suivi">Suivi et accompagnement</h3>
                      <small>Premier contact, culte et intégration</small>
                    </div>
                    <div className={styles.drawerBody}>
                      <div className={styles.groupColumns}>
                        <div className={styles.groupSection}>
                          <h4 className={styles.groupHeading}>Premier contact</h4>
                          {closed && <ToggleRow label="Appel abouti" checked={draft.appelAbouti} disabled onToggle={() => {}} />}
                          {!draft.appelAbouti && (
                            <>
                              <ToggleRow label="Ne décroche pas suite à plusieurs relances" checked={draft.neDecrochePas} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("neDecrochePas")} />
                              <ToggleRow label="Faux numéro / Erroné" checked={draft.fauxNumero} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("fauxNumero")} />
                            </>
                          )}
                          <ToggleRow label="Souhait suivi" checked={draft.souhaitSuivi} disabled={closed || isSavingModal} onToggle={() => {
                            setDraft(prev => {
                              if (!prev) return prev;
                              const next = !prev.souhaitSuivi;
                              return { ...prev, souhaitSuivi: next, ...(next ? { souhaiteEtreContacte: true } : {}) };
                            });
                          }} />
                          {draft.appelAbouti && (
                            <ToggleRow
                              label="Ne souhaite plus être contacté"
                              checked={draft.souhaiteEtreContacte === false}
                              disabled={closed || isSavingModal}
                              onToggle={() => {
                                setDraft(prev => {
                                  if (!prev) return prev;
                                  const optOut = prev.souhaiteEtreContacte !== false;
                                  return { ...prev, souhaiteEtreContacte: !optOut, ...(optOut ? { souhaitSuivi: false } : {}) };
                                });
                              }}
                            />
                          )}

                          {!draft.appelAbouti && (
                            <div className={styles.textField}>
                              <label htmlFor="modal-raison-echec">Raison de l’échec d’appel</label>
                              <textarea
                                id="modal-raison-echec"
                                className={styles.textarea}
                                style={{ minHeight: 62 }}
                                disabled={closed || isSavingModal}
                                placeholder="Ex. répondeur, numéro injoignable, rappel demandé…"
                                value={draft.raisonEchec || ""}
                                onChange={e => {
                                  const val = e.target.value;
                                  setDraft(prev => prev ? { ...prev, raisonEchec: val } : prev);
                                }}
                              />
                            </div>
                          )}

                          <ToggleRow label="Groupe WhatsApp" checked={draft.groupeWhatsapp} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("groupeWhatsapp")} />
                          <ToggleRow label="Prévu de revenir" checked={draft.prevuRevenir} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("prevuRevenir")} />
                          <ToggleRow label="Revenu au culte" checked={draft.estRevenuCulte} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("estRevenuCulte")} />
                        </div>

                        <div className={styles.groupSection}>
                          <h4 className={styles.groupHeading}>Intégration & C.D.M</h4>
                          <ToggleRow label="Intérêt pour le PCNC" checked={draft.interetFormation} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("interetFormation")} />
                          {(draft.interetFormation || draft.pcnc) && (
                            <div className={styles.conditionalChild}>
                              <ToggleRow label="Enregistré pour la prochaine session" checked={draft.pcnc} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("pcnc")} />
                            </div>
                          )}
                          <ToggleRow label="Sujet Prière / Partage" checked={draft.prierePartage} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("prierePartage")} />
                          <ToggleRow label="Intérêt C.D.M" checked={draft.interetCDM} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("interetCDM")} />
                          {(draft.interetCDM || draft.integreCDM) && (
                            <div className={styles.conditionalChild}>
                              <ToggleRow label="A intégré une CDM" checked={draft.integreCDM} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("integreCDM")} />
                              {draft.integreCDM && (
                                <div className={styles.inlinePrompt}>
                                  <label htmlFor="modal-cdm-host">Nom du pilote *</label>
                                  <input
                                    id="modal-cdm-host"
                                    type="text"
                                    disabled={closed || isSavingModal}
                                    value={draft.cdmHostFirstName || ""}
                                    onChange={e => {
                                      const val = e.target.value;
                                      setModalError("");
                                      setDraft(prev => prev ? { ...prev, cdmHostFirstName: val } : prev);
                                    }}
                                    placeholder="Nom du pilote de la cellule"
                                  />
                                </div>
                              )}
                            </div>
                          )}
                          {!draft.baptemeEau && (
                            <ToggleRow label="Intérêt Baptême" checked={draft.interetBapteme} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("interetBapteme")} />
                          )}
                          <ToggleRow label="RDV pastoral" checked={draft.rdvPastoral} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("rdvPastoral")} />
                          <ToggleRow label="Visite à domicile" checked={draft.visiteDomicile} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("visiteDomicile")} />
                          <ToggleRow label="Cocktail de bienvenue" checked={draft.cocktailBienvenue} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("cocktailBienvenue")} />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Section 2: Parcours et commentaires */}
                  <section className={styles.modalSection} data-readonly={closed ? "true" : "false"} aria-labelledby="modal-sec-parcours">
                    <div className={styles.modalSectionHeader}>
                      <h3 id="modal-sec-parcours">Parcours et commentaires</h3>
                      <small>PCNC, 12 Piliers, service S.T.A.R et notes d’accompagnement</small>
                    </div>
                    <div className={styles.drawerBody}>
                      <div className={styles.groupSection} style={{ paddingTop: 12 }}>
                        <h4 className={styles.groupHeading}>PCNC & engagement spirituel</h4>
                        <div className={styles.toggleGrid}>
                          <ToggleRow label="PCNC 001" checked={draft.pcnc} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("pcnc")} />
                          <ToggleRow label="PCNC 101" checked={draft.p101} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("p101")} />
                          <ToggleRow label="PCNC 201" checked={draft.p201} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("p201")} />
                          <ToggleRow label="PCNC 301" checked={draft.p301} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("p301")} />
                          <ToggleRow label="PCNC Terminé" checked={draft.terminePCNC} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("terminePCNC")} />
                          <ToggleRow label="Baptême par immersion" checked={draft.baptemeEau} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("baptemeEau")} />
                          <ToggleRow label="Veut servir" checked={draft.veutServir} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("veutServir")} />
                          <ToggleRow label="Devenu S.T.A.R" checked={draft.devenuStar} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("devenuStar")} />
                        </div>
                        {draft.devenuStar && (
                          <div className={styles.inlinePrompt}>
                            <label htmlFor="modal-star-dept">Département de service S.T.A.R *</label>
                            <input
                              id="modal-star-dept"
                              type="text"
                              disabled={closed || isSavingModal}
                              value={draft.departementStar || ""}
                              onChange={e => {
                                const val = e.target.value.toLocaleUpperCase("fr-BE");
                                setModalError("");
                                setDraft(prev => prev ? { ...prev, departementStar: val } : prev);
                              }}
                              placeholder="Nom du département"
                            />
                          </div>
                        )}
                      </div>

                      <div className={styles.groupSection}>
                        <h4 className={styles.groupHeading}>12 Piliers (4 séances)</h4>
                        <div className={styles.toggleGrid}>
                          <ToggleRow label="Séance 1" checked={draft.piliers1} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("piliers1")} />
                          <ToggleRow label="Séance 2" checked={draft.piliers2} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("piliers2")} />
                          <ToggleRow label="Séance 3" checked={draft.piliers3} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("piliers3")} />
                          <ToggleRow label="Séance 4" checked={draft.piliers4} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("piliers4")} />
                          <ToggleRow label="12 Piliers Terminé" checked={draft.termine12Piliers} disabled={closed || isSavingModal} onToggle={() => toggleDraftBoolean("termine12Piliers")} />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Secondary closure block */}
                  {!closed && (
                    <div className={styles.closureBlock}>
                      <span className={styles.closureLabel}>Clôture du dossier</span>
                      <div className={styles.closureActions}>
                        <button
                          type="button"
                          className={`${styles.secondaryBtn} ${styles.completeBtn}`}
                          disabled={isSavingModal}
                          onClick={() => void handleSaveModal("complete_followup")}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" /> Terminer le suivi
                        </button>
                      </div>
                    </div>
                  )}
                  </div>
                  )}
                </div>

                <footer className={styles.modalFooter}>
                  <div className={styles.modalFooterInfo} aria-live="polite">
                    {modalError ? (
                      <span className={styles.saveStatusErr}>{modalError}</span>
                    ) : showRetireBox ? (
                      <span className={styles.saveStatus}>{retireMotif ? "Le compte rendu sera enregistré avec le motif." : "Choisissez un motif pour confirmer."}</span>
                    ) : !closed && (modalDiff.hasChanges || Boolean(editingOriginal.toContactAgain)) && modalPreview && (modalPreview.stageChanged || modalPreview.becomesFidelized) ? (
                      <span className={styles.modalPreviewHint}>
                        À l’enregistrement
                        {modalPreview.stageChanged ? ` → ${modalPreview.nextStageLabel}` : ""}
                        {modalPreview.becomesFidelized ? " · Fidélisé" : ""}
                      </span>
                    ) : !closed && modalDiff.hasChanges ? (
                      <span className={styles.saveStatus}>Modifications non enregistrées</span>
                    ) : (
                      <span className={styles.saveStatus}>Aucune modification en attente</span>
                    )}
                  </div>

                  <div className={styles.modalFooterActions}>
                    {showRetireBox ? (
                      <>
                        <button type="button" className={styles.secondaryBtn} disabled={isSavingModal} onClick={() => {
                          setShowRetireBox(false);
                          setModalError("");
                        }}>Annuler</button>
                        <button type="button" className={`${styles.secondaryBtn} ${styles.dangerBtn}`} disabled={isSavingModal || !retireMotif} onClick={() => void handleSaveModal("retire")}>
                          <UserMinus size={14} aria-hidden="true" /> Confirmer sans suite
                        </button>
                      </>
                    ) : (
                      <>
                        {nextTask ? (
                          <button type="button" className={styles.secondaryBtn} disabled={isSavingModal} onClick={() => void handleSaveModal("save")}>Enregistrer</button>
                        ) : (
                          <button type="button" className={styles.secondaryBtn} onClick={closeEditModal} disabled={isSavingModal}>
                            {closed ? "Fermer" : "Annuler"}
                          </button>
                        )}
                        {!closed && (
                          <button
                            type="button"
                            className={styles.modalSaveBtn}
                            disabled={isSavingModal || (!modalDiff.hasChanges && !editingOriginal.toContactAgain)}
                            onClick={() => void handleSaveModal("save", nextTask)}
                          >
                            <Check size={15} aria-hidden="true" />
                            {isSavingModal
                              ? "Enregistrement…"
                              : nextTask
                                ? "Enregistrer et suivant"
                                : editingOriginal.toContactAgain
                                  ? "Enregistrer → En suivi"
                                  : "Enregistrer"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </footer>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      <GuestArrivalDetailsModal
        isOpen={Boolean(arrivalModalGuest)}
        onClose={() => setArrivalModalGuest(null)}
        guest={arrivalModalGuest}
      />
    </main>
  );
}
