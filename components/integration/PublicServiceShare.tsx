"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Church,
  ClipboardCheck,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { toPng } from "html-to-image";
import jsPDF from "jspdf";
import PoimenLogo from "@/components/brand/PoimenLogo";
import PoimenLoader from "@/components/brand/PoimenLoader";
import CustomSelect from "@/components/ui/CustomSelect";
import PlanningDocument from "@/components/integration/PlanningDocument";
import PositionnementDocument from "@/components/integration/PositionnementDocument";
import {
  emptyCrCulte,
  extractCounselorPlanningSlots,
  extractCounselorPositionnementSlots,
  formatCrCulteWhatsApp,
  formatMonthLabel,
  formatSundayLabel,
  memberMatchesText,
  pickDefaultPlanningMonth,
  pickDefaultPositionnementDate,
  type CrCulteRecord,
} from "@/lib/service-portal";
import { getMonthWeeks, getNextWeekPeriod, parseWeekEndDate } from "@/lib/planning-dates";
import {
  COMMON_ROLES,
  DEFAULT_SEAT_ROLES,
  getSeatLocation,
  type PositionnementPlanData,
  type SeatAssignment,
} from "@/types/positionnement-integration";
import type { PlanningIntegrationData, WeekSchedule } from "@/types/planning-integration";
import styles from "./PublicServiceShare.module.css";

interface ServicePortalPayload {
  ok: boolean;
  requiresPin?: boolean;
  invalidPin?: boolean;
  error?: string;
  churchName?: string;
  logoUrl?: string;
  plannings?: PlanningIntegrationData[];
  positionnements?: PositionnementPlanData[];
  crCultes?: CrCulteRecord[];
  teamNames?: string[];
}

type ServiceTab = "planning" | "positionnement" | "cr_culte";

function todayIsoLocal(): string {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function getNextSundayIso(): string {
  const d = new Date();
  const day = d.getDay();
  const daysUntil = day === 0 ? 0 : 7 - day;
  d.setDate(d.getDate() + daysUntil);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatUpdatedShort(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `Mis à jour le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

function isCurrentWeek(week: WeekSchedule, todayIso: string, monthKey: string): boolean {
  if (todayIso.slice(0, 7) !== monthKey) return false;
  const end = parseWeekEndDate(week.periode);
  if (!end) return false;
  const [y, m, d] = todayIso.split("-").map(Number);
  const todayDate = new Date(y, m - 1, d);
  const startDate = new Date(end);
  startDate.setDate(end.getDate() - 6);
  return todayDate >= startDate && todayDate <= end;
}

function buildFreshPlanning(monthKey: string, churchName: string): PlanningIntegrationData {
  const periods = getMonthWeeks(monthKey);
  return {
    church_id: "",
    church_name: churchName || "ICC",
    month_key: monthKey,
    globalObservationMembers: [],
    weeks: periods.map((periode, idx) => ({
      id: `week-${idx + 1}`,
      periode,
      jeuneEtPriere: { lead: "", adjoint: "/" },
      priereSamedi: { lead: "", adjoint: "/" },
      priereMinisteres: { participants: "Tous", conducteur: "En Attente du PD", sousReserve: "" },
      serviceDimanche: {
        coordination: "",
        fanionStatsAccueil: "",
        salonLoungeRestauration: "",
        conseillerMobile: "",
        accueil: "",
      },
    })),
    key_dates: {
      formationDate: "",
      formationDetails: "",
      reunionMensuelleDate: "",
      reunionMensuelleDetails: "APRÈS LA PRIÈRE DE CLÔTURE (AVEC PRÉSENCE OBLIGATOIRE)",
    },
    guidelines: {
      backupNotice: "LE BACKUP DOIT IMPÉRATIVEMENT OUVRIR SON MICRO PENDANT LA PRIÈRE ET NE PAS COUVRIR LA VOIX DU LEAD / LE BACKUP ENVOIE LE CR",
      cleaningNotice: "TOUS LES CONSEILLERS EN SERVICE DOIVENT ASSURER LE NETTOYAGE APRÈS LE SERVICE",
    },
  };
}

function buildFreshPositionnement(dateCulte: string, churchName: string): PositionnementPlanData {
  return {
    church_id: "",
    church_name: churchName || "ICC",
    date_culte: dateCulte,
    coordination_generale: "",
    cleaning_notice: "ATTENTION : TOUS LES CONSEILLERS EN SERVICE DOIVENT ASSURER LE NETTOYAGE APRÈS LE SERVICE",
    seats: DEFAULT_SEAT_ROLES.map(s => ({
      seatId: s.seatId,
      role: s.defaultRole,
      member: "",
      isObservation: false,
    })),
  };
}

function toggleMultiMemberValue(currentVal: string, memberName: string): string {
  const upper = memberName.trim().toUpperCase();
  const cleanCurrent = (currentVal || "").trim();
  if (!cleanCurrent || cleanCurrent === "/") return upper;
  if (memberMatchesText(cleanCurrent, upper)) {
    const remaining = cleanCurrent
      .split(/\s*\+\s*/)
      .filter(part => !memberMatchesText(part, upper));
    return remaining.join(" + ").trim();
  }
  return `${cleanCurrent} + ${upper}`;
}

function toggleSingleMemberValue(currentVal: string, memberName: string): string {
  const upper = memberName.trim().toUpperCase();
  if (memberMatchesText(currentVal, upper)) return "";
  return upper;
}

export default function PublicServiceShare() {
  const [token, setToken] = useState("");
  const [verifiedPin, setVerifiedPin] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [requiresPin, setRequiresPin] = useState(false);
  const [pinError, setPinError] = useState("");

  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState("");
  const [churchName, setChurchName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined);
  const [plannings, setPlannings] = useState<PlanningIntegrationData[]>([]);
  const [positionnements, setPositionnements] = useState<PositionnementPlanData[]>([]);
  const [crCultes, setCrCultes] = useState<CrCulteRecord[]>([]);
  const [teamNames, setTeamNames] = useState<string[]>([]);

  const [activeTab, setActiveTab] = useState<ServiceTab>("planning");
  const [crSubTab, setCrSubTab] = useState<"form" | "history">("form");
  const [crDraft, setCrDraft] = useState<CrCulteRecord>(() => emptyCrCulte(todayIsoLocal()));
  const [crSaving, setCrSaving] = useState(false);
  const [crDeletingId, setCrDeletingId] = useState<string | null>(null);
  const [crError, setCrError] = useState("");
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedName, setSelectedName] = useState<string>("ALL");
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [showOfficialDoc, setShowOfficialDoc] = useState(false);
  const [exportingMode, setExportingMode] = useState<"pdf" | "png" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Editable drafts
  const [planningDraft, setPlanningDraft] = useState<PlanningIntegrationData | null>(null);
  const [planningDirty, setPlanningDirty] = useState(false);
  const [positionDraft, setPositionDraft] = useState<PositionnementPlanData | null>(null);
  const [positionDirty, setPositionDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  // Editor UX state
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<string>>(new Set());
  const [newObsName, setNewObsName] = useState("");
  const [highlightedSeatId, setHighlightedSeatId] = useState<string | null>(null);

  const storagePrefixRef = useRef<string>("default");
  const requestedTabRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const exportPlanningRef = useRef<HTMLDivElement>(null);
  const exportPositionRef = useRef<HTMLDivElement>(null);

  const today = useMemo(() => todayIsoLocal(), []);
  const currentMonthIso = today.slice(0, 7);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadPortal = useCallback(async (portalToken: string, pin: string | null) => {
    setLoading(true);
    setFatalError("");
    setPinError("");
    try {
      const res = await fetch("/api/service-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ mode: "load", token: portalToken, pin }),
      });
      const data: ServicePortalPayload = await res.json().catch(() => ({ ok: false, error: "Réponse invalide." }));

      if (data.churchName) setChurchName(data.churchName);

      if (data.requiresPin) {
        setRequiresPin(true);
        setVerifiedPin(null);
        if (data.invalidPin || data.error) {
          setPinError(data.error || "Code PIN incorrect.");
          try {
            sessionStorage.removeItem(`poimen_service_pin_${storagePrefixRef.current}`);
          } catch {
            // ignore
          }
        }
        return;
      }

      if (!res.ok || !data.ok) {
        setFatalError(data.error || "Impossible d’ouvrir cet espace Service & Culte.");
        return;
      }

      if (pin) {
        setVerifiedPin(pin);
        try {
          sessionStorage.setItem(`poimen_service_pin_${storagePrefixRef.current}`, pin);
        } catch {
          // ignore
        }
      }
      setRequiresPin(false);
      setLogoUrl(data.logoUrl);

      const loadedPlannings = Array.isArray(data.plannings) ? data.plannings : [];
      const loadedPositions = Array.isArray(data.positionnements) ? data.positionnements : [];
      const loadedCrCultes = Array.isArray(data.crCultes) ? data.crCultes : [];
      setPlannings(loadedPlannings);
      setPositionnements(loadedPositions);
      setCrCultes(loadedCrCultes);
      setTeamNames(Array.isArray(data.teamNames) ? data.teamNames : []);

      const defaultMonth = pickDefaultPlanningMonth(loadedPlannings, today) || currentMonthIso;
      const defaultSunday = pickDefaultPositionnementDate(loadedPositions, today) || getNextSundayIso();
      setSelectedMonth(defaultMonth);
      setSelectedDate(defaultSunday);

      const reqTab = requestedTabRef.current;
      if (reqTab === "cr-culte" || reqTab === "cr_culte" || reqTab === "cr") {
        setActiveTab("cr_culte");
      } else if (reqTab === "positionnement" || reqTab === "positions") {
        setActiveTab("positionnement");
      } else if (reqTab === "planning") {
        setActiveTab("planning");
      } else if (loadedPlannings.length === 0 && loadedPositions.length > 0) {
        setActiveTab("positionnement");
      }
    } catch {
      setFatalError("Impossible de charger l’espace Service & Culte. Vérifiez votre connexion puis réessayez.");
    } finally {
      setLoading(false);
    }
  }, [currentMonthIso, today]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const hashToken = window.location.hash.replace(/^#/, "").trim();
    const queryToken = url.searchParams.get("t")?.trim() || "";
    const resolvedToken = hashToken || queryToken;
    requestedTabRef.current =
      url.searchParams.get("tab") ||
      (url.searchParams.has("cr") ? "cr" : url.searchParams.has("pos") ? "pos" : null);

    if (queryToken && !hashToken) {
      url.searchParams.delete("t");
      window.history.replaceState(null, "", `${url.pathname}${url.search}#${queryToken}`);
    }

    if (!resolvedToken) {
      setFatalError("Lien incomplet : demandez le lien Service & Culte au responsable d’intégration.");
      setLoading(false);
      return;
    }

    setToken(resolvedToken);
    const prefix = resolvedToken.slice(0, 10);
    storagePrefixRef.current = prefix;

    let cachedPin: string | null = null;
    try {
      const savedName = localStorage.getItem(`poimen_service_name_${prefix}`);
      if (savedName) setSelectedName(savedName);
      cachedPin = sessionStorage.getItem(`poimen_service_pin_${prefix}`);
    } catch {
      // ignore
    }

    void loadPortal(resolvedToken, cachedPin);
  }, [loadPortal]);

  // Keep planning draft synchronized with selectedMonth when not dirty
  useEffect(() => {
    if (!selectedMonth) return;
    const saved = plannings.find(p => p.month_key === selectedMonth);
    if (saved) {
      setPlanningDraft(structuredClone(saved));
    } else if (isEditMode) {
      setPlanningDraft(buildFreshPlanning(selectedMonth, churchName));
    } else {
      setPlanningDraft(null);
    }
    setPlanningDirty(false);
    setSaveError("");
  }, [selectedMonth, plannings, isEditMode, churchName]);

  // Keep positionnement draft synchronized with selectedDate when not dirty
  useEffect(() => {
    if (!selectedDate) return;
    const saved = positionnements.find(p => p.date_culte === selectedDate);
    if (saved) {
      setPositionDraft(structuredClone(saved));
    } else if (isEditMode) {
      setPositionDraft(buildFreshPositionnement(selectedDate, churchName));
    } else {
      setPositionDraft(null);
    }
    setPositionDirty(false);
    setSaveError("");
  }, [selectedDate, positionnements, isEditMode, churchName]);

  const handlePinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = pinInput.replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(clean)) {
      setPinError("Saisissez les 4 chiffres du code PIN.");
      return;
    }
    void loadPortal(token, clean);
  };

  const handleLock = () => {
    setVerifiedPin(null);
    setPinInput("");
    setRequiresPin(true);
    setIsEditMode(false);
    try {
      sessionStorage.removeItem(`poimen_service_pin_${storagePrefixRef.current}`);
    } catch {
      // ignore
    }
  };

  const handleSelectName = (val: string) => {
    const next = val || "ALL";
    setSelectedName(next);
    try {
      const key = `poimen_service_name_${storagePrefixRef.current}`;
      if (next === "ALL") localStorage.removeItem(key);
      else localStorage.setItem(key, next);
    } catch {
      // ignore
    }
  };

  const activePlanning = useMemo(() => {
    if (isEditMode && planningDraft) return planningDraft;
    return plannings.find(p => p.month_key === selectedMonth) || plannings[0] || null;
  }, [isEditMode, planningDraft, plannings, selectedMonth]);

  const activePositionnement = useMemo(() => {
    if (isEditMode && positionDraft) return positionDraft;
    return positionnements.find(p => p.date_culte === selectedDate) || positionnements[0] || null;
  }, [isEditMode, positionDraft, positionnements, selectedDate]);

  const activeFilterName = selectedName === "ALL" ? "" : selectedName;

  const myPlanningSlots = useMemo(
    () => extractCounselorPlanningSlots(activePlanning, activeFilterName),
    [activePlanning, activeFilterName]
  );

  const myPositionSlots = useMemo(
    () => extractCounselorPositionnementSlots(activePositionnement, activeFilterName),
    [activePositionnement, activeFilterName]
  );

  // Planning editor mutators
  const updatePlanningDraft = (updater: (prev: PlanningIntegrationData) => PlanningIntegrationData) => {
    setPlanningDraft(prev => {
      const base = prev || buildFreshPlanning(selectedMonth || currentMonthIso, churchName);
      return updater(base);
    });
    setPlanningDirty(true);
    setSaveError("");
  };

  const updateWeek = (idx: number, updater: (w: WeekSchedule) => WeekSchedule) => {
    updatePlanningDraft(prev => {
      const nextWeeks = [...prev.weeks];
      nextWeeks[idx] = updater(nextWeeks[idx]);
      return { ...prev, weeks: nextWeeks };
    });
  };

  const handleAddWeek = () => {
    updatePlanningDraft(prev => {
      const last = prev.weeks[prev.weeks.length - 1];
      const nextPeriod = last ? getNextWeekPeriod(last.periode) : "DU ... AU ...";
      return {
        ...prev,
        weeks: [
          ...prev.weeks,
          {
            id: `week-${Date.now()}`,
            periode: nextPeriod,
            jeuneEtPriere: { lead: "", adjoint: "/" },
            priereSamedi: { lead: "", adjoint: "/" },
            priereMinisteres: { participants: "Tous", conducteur: "En Attente du PD", sousReserve: "" },
            serviceDimanche: {
              coordination: "",
              fanionStatsAccueil: "",
              salonLoungeRestauration: "",
              conseillerMobile: "",
              accueil: "",
            },
          },
        ],
      };
    });
  };

  const handleRemoveWeek = (idx: number) => {
    updatePlanningDraft(prev => {
      if (prev.weeks.length <= 1) return prev;
      return { ...prev, weeks: prev.weeks.filter((_, i) => i !== idx) };
    });
  };

  const toggleObservationMember = (name: string) => {
    const upper = name.trim().toUpperCase();
    if (!upper) return;
    updatePlanningDraft(prev => {
      const list = prev.globalObservationMembers || [];
      const exists = list.some(m => m.toUpperCase() === upper);
      return {
        ...prev,
        globalObservationMembers: exists
          ? list.filter(m => m.toUpperCase() !== upper)
          : [...list, upper],
      };
    });
  };

  const handleSavePlanning = async () => {
    if (!planningDraft || !token || !verifiedPin || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const res = await fetch("/api/service-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "save_planning",
          token,
          pin: verifiedPin,
          planning: planningDraft,
        }),
      });
      const data = await res.json().catch(() => ({ ok: false, error: "Réponse invalide." }));
      if (!res.ok || !data.ok || !data.planning) {
        if (data.invalidPin) handleLock();
        setSaveError(data.error || "Impossible d’enregistrer le planning.");
        return;
      }

      const saved: PlanningIntegrationData = data.planning;
      setPlannings(prev => {
        const filtered = prev.filter(p => p.month_key !== saved.month_key);
        return [saved, ...filtered].sort((a, b) => b.month_key.localeCompare(a.month_key));
      });
      setPlanningDraft(structuredClone(saved));
      setPlanningDirty(false);
      showToast(`Planning ${formatMonthLabel(saved.month_key)} enregistré.`);
    } catch {
      setSaveError("Erreur réseau lors de l’enregistrement du planning.");
    } finally {
      setSaving(false);
    }
  };

  // Positionnement editor mutators
  const updatePositionDraft = (updater: (prev: PositionnementPlanData) => PositionnementPlanData) => {
    setPositionDraft(prev => {
      const base = prev || buildFreshPositionnement(selectedDate || getNextSundayIso(), churchName);
      return updater(base);
    });
    setPositionDirty(true);
    setSaveError("");
  };

  const updateSeat = (seatId: string, updater: (s: SeatAssignment) => SeatAssignment) => {
    updatePositionDraft(prev => ({
      ...prev,
      seats: prev.seats.map(s => (s.seatId === seatId ? updater(s) : s)),
    }));
  };

  const handleAddObservationPair = (baseSeatId: string) => {
    const pairId = `${baseSeatId}'`;
    updatePositionDraft(prev => {
      if (prev.seats.some(s => s.seatId === pairId)) return prev;
      const baseSeat = prev.seats.find(s => s.seatId === baseSeatId);
      const nextSeat: SeatAssignment = {
        seatId: pairId,
        role: baseSeat?.role || "Accueil",
        member: "",
        isObservation: true,
        mentorName: baseSeat?.member || "",
      };
      const idx = prev.seats.findIndex(s => s.seatId === baseSeatId);
      const nextSeats = [...prev.seats];
      nextSeats.splice(idx >= 0 ? idx + 1 : nextSeats.length, 0, nextSeat);
      return { ...prev, seats: nextSeats };
    });
  };

  const handleRemoveSeat = (seatId: string) => {
    updatePositionDraft(prev => ({
      ...prev,
      seats: prev.seats.filter(s => s.seatId !== seatId),
    }));
  };

  const handleSavePositionnement = async () => {
    if (!positionDraft || !token || !verifiedPin || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const res = await fetch("/api/service-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "save_positionnement",
          token,
          pin: verifiedPin,
          positionnement: positionDraft,
        }),
      });
      const data = await res.json().catch(() => ({ ok: false, error: "Réponse invalide." }));
      if (!res.ok || !data.ok || !data.positionnement) {
        if (data.invalidPin) handleLock();
        setSaveError(data.error || "Impossible d’enregistrer le positionnement.");
        return;
      }

      const saved: PositionnementPlanData = data.positionnement;
      setPositionnements(prev => {
        const filtered = prev.filter(p => p.date_culte !== saved.date_culte);
        return [saved, ...filtered].sort((a, b) => b.date_culte.localeCompare(a.date_culte));
      });
      setPositionDraft(structuredClone(saved));
      setPositionDirty(false);
      showToast(`Positionnement du ${formatSundayLabel(saved.date_culte)} enregistré.`);
    } catch {
      setSaveError("Erreur réseau lors de l’enregistrement du positionnement.");
    } finally {
      setSaving(false);
    }
  };

  // CR Culte handlers
  const handleSaveCrCulte = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !verifiedPin || crSaving) return;
    setCrSaving(true);
    setCrError("");
    try {
      const res = await fetch("/api/service-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "save_cr_culte",
          token,
          pin: verifiedPin,
          crCulte: crDraft,
        }),
      });
      const data = await res.json().catch(() => ({ ok: false, error: "Réponse invalide." }));
      if (!res.ok || !data.ok || !data.crCulte) {
        if (data.invalidPin) handleLock();
        setCrError(data.error || "Impossible d’enregistrer le CR du culte.");
        return;
      }

      const saved: CrCulteRecord = data.crCulte;
      setCrCultes(prev => {
        const filtered = prev.filter(item => item.id !== saved.id);
        return [saved, ...filtered].sort((a, b) => b.date_culte.localeCompare(a.date_culte));
      });
      const wasEditing = Boolean(crDraft.id);
      setCrDraft(emptyCrCulte(today));
      setCrSubTab("history");
      showToast(wasEditing ? "CR du culte mis à jour." : "CR du culte enregistré.");
    } catch {
      setCrError("Erreur réseau lors de l’enregistrement du CR.");
    } finally {
      setCrSaving(false);
    }
  };

  const handleDeleteCrCulte = async (cr: CrCulteRecord) => {
    if (!cr.id || !token || !verifiedPin || crDeletingId) return;
    if (!window.confirm(`Supprimer le CR du ${formatSundayLabel(cr.date_culte)} ?`)) return;
    setCrDeletingId(cr.id);
    try {
      const res = await fetch("/api/service-portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "delete_cr_culte",
          token,
          pin: verifiedPin,
          crId: cr.id,
        }),
      });
      const data = await res.json().catch(() => ({ ok: false }));
      if (!res.ok || !data.ok) {
        if (data.invalidPin) handleLock();
        showToast(data.error || "Impossible de supprimer ce CR.");
        return;
      }
      setCrCultes(prev => prev.filter(item => item.id !== cr.id));
      if (crDraft.id === cr.id) setCrDraft(emptyCrCulte(today));
      showToast("CR supprimé.");
    } catch {
      showToast("Erreur réseau lors de la suppression.");
    } finally {
      setCrDeletingId(null);
    }
  };

  const handleCopyCrWhatsApp = async (cr: CrCulteRecord) => {
    try {
      await navigator.clipboard.writeText(formatCrCulteWhatsApp(cr));
      showToast("Rapport WhatsApp copié.");
    } catch {
      showToast("Copie impossible sur cet appareil.");
    }
  };

  const handleShareCrWhatsApp = (cr: CrCulteRecord) => {
    const text = formatCrCulteWhatsApp(cr);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const handleExport = async (format: "pdf" | "png") => {
    const isPlanning = activeTab === "planning";
    const targetEl = isPlanning ? exportPlanningRef.current : exportPositionRef.current;
    if (!targetEl) {
      showToast("Aucun document disponible à télécharger.");
      return;
    }

    setExportingMode(format);
    try {
      if (typeof document !== "undefined" && (document as any).fonts?.ready) {
        await (document as any).fonts.ready;
      }

      const dataUrl = await toPng(targetEl, {
        pixelRatio: format === "pdf" ? 3 : 2.5,
        backgroundColor: "#ffffff",
        cacheBust: true,
        skipFonts: true,
        fontEmbedCSS: "",
        style: { opacity: "1", visibility: "visible", transform: "none" },
      });

      const baseFilename = isPlanning
        ? `Planning_Integration_${(activePlanning?.month_key || "mois").replace("-", "_")}`
        : `Positionnement_Culte_${(activePositionnement?.date_culte || "culte").replace(/-/g, "_")}`;

      if (format === "png") {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = `${baseFilename}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast("Image PNG téléchargée.");
        return;
      }

      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pdfW = 297;
      const pdfH = 210;
      const margin = 6;
      const availW = pdfW - margin * 2;
      const availH = pdfH - margin * 2;

      const img = new Image();
      img.src = dataUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
      });

      let printW = availW;
      let printH = (img.height * printW) / img.width;
      if (printH > availH) {
        printH = availH;
        printW = (img.width * printH) / img.height;
      }
      const leftOffset = margin + (availW - printW) / 2;
      const topOffset = margin + (availH - printH) / 2;

      pdf.addImage(dataUrl, "PNG", leftOffset, topOffset, printW, printH, undefined, "FAST");
      pdf.save(`${baseFilename}.pdf`);
      showToast("Document PDF téléchargé.");
    } catch (err) {
      console.error("[service-portal] export error:", err);
      showToast("Erreur lors du téléchargement. Réessayez.");
    } finally {
      setExportingMode(null);
    }
  };

  const renderNameQuickChips = (
    fieldKey: string,
    currentVal: string,
    mode: "single" | "multi",
    onPick: (nextVal: string) => void
  ) => {
    if (focusedFieldKey !== fieldKey || teamNames.length === 0) return null;
    return (
      <div className={styles.quickChips}>
        {teamNames.map(name => {
          const active = memberMatchesText(currentVal, name);
          return (
            <button
              key={name}
              type="button"
              className={`${styles.quickChip} ${active ? styles.quickChipActive : ""}`}
              onMouseDown={e => e.preventDefault()}
              onClick={() => onPick(mode === "multi" ? toggleMultiMemberValue(currentVal, name) : toggleSingleMemberValue(currentVal, name))}
            >
              {active && <Check size={11} aria-hidden="true" />}
              {name.toUpperCase()}
            </button>
          );
        })}
      </div>
    );
  };

  const renderSeatChip = (seatId: string, seatMap: Map<string, SeatAssignment>, interactive = false) => {
    const seat = seatMap.get(seatId);
    const binome = seatMap.get(`${seatId}'`);
    const member = seat?.member?.trim() || "";
    const binomeMember = binome?.member?.trim() || "";
    const isObs = Boolean(seat?.isObservation);
    const isMine = !interactive && Boolean(activeFilterName) && (
      memberMatchesText(member, activeFilterName) ||
      memberMatchesText(binomeMember, activeFilterName)
    );
    const isSelected = interactive && highlightedSeatId === seatId;

    const className = `${styles.seatChip} ${interactive ? styles.seatClickable : ""} ${!member && !binomeMember ? styles.seatChipVacant : ""} ${isObs ? styles.seatChipObs : ""} ${isMine || isSelected ? styles.seatChipMine : ""}`;

    const content = (
      <>
        <span className={styles.seatChipCode}>{seatId}</span>
        <span className={styles.seatChipName}>{member || "Libre"}</span>
        {seat?.role && <span className={styles.seatChipRole}>{seat.role}</span>}
        {binomeMember && (
          <span className={styles.seatChipObsBinome}>+ {binomeMember} (obs)</span>
        )}
      </>
    );

    if (interactive) {
      return (
        <button
          key={seatId}
          type="button"
          className={className}
          onClick={() => {
            setHighlightedSeatId(seatId);
            document.getElementById(`edit-seat-${seatId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
        >
          {content}
        </button>
      );
    }

    return <div key={seatId} className={className}>{content}</div>;
  };

  if (loading) {
    return (
      <main className={styles.page}>
        <div className={styles.shell}>
          <PoimenLoader variant="page" label="Chargement de l’espace Service & Culte…" />
        </div>
      </main>
    );
  }

  const hasCurrentDoc = activeTab === "planning" ? Boolean(activePlanning) : Boolean(activePositionnement);
  const currentUpdatedAt = activeTab === "planning" ? activePlanning?.updated_at : activePositionnement?.updated_at;

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topBar}>
          <div className={styles.brandCluster}>
            <PoimenLogo size="sm" />
            {churchName && (
              <span className={styles.churchPill} title={churchName}>
                <Church size={13} aria-hidden="true" />
                {churchName}
              </span>
            )}
          </div>
          {!fatalError && !requiresPin && verifiedPin && (
            <button type="button" className={styles.lockBtn} onClick={handleLock} title="Verrouiller l’accès">
              <Lock size={14} aria-hidden="true" />
              <span>Verrouiller</span>
            </button>
          )}
        </header>

        {fatalError ? (
          <section className={styles.stateCard} role="alert">
            <span className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <AlertCircle size={22} aria-hidden="true" />
            </span>
            <h2>Lien indisponible</h2>
            <p>{fatalError}</p>
          </section>
        ) : requiresPin ? (
          <section className={styles.pinCard} aria-labelledby="service-pin-title">
            <span className={styles.pinIconWrap}><KeyRound size={22} aria-hidden="true" /></span>
            <div>
              <h1 id="service-pin-title">Espace Service &amp; Culte</h1>
              <p>
                {churchName ? `${churchName} — ` : ""}Saisissez le code PIN à 4 chiffres partagé par le responsable pour consulter, éditer et télécharger le planning et le positionnement.
              </p>
            </div>
            <form className={styles.pinForm} onSubmit={handlePinSubmit}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                value={pinInput}
                onChange={e => {
                  setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4));
                  if (pinError) setPinError("");
                }}
                placeholder="••••"
                aria-label="Code PIN à 4 chiffres"
                className={styles.pinInput}
                autoFocus
              />
              {pinError && <p className={styles.pinError} role="alert">{pinError}</p>}
              <button
                type="submit"
                className={styles.primaryActionBtn}
                disabled={!/^\d{4}$/.test(pinInput)}
                style={{ minHeight: 44 }}
              >
                Accéder à l’espace Service
              </button>
            </form>
          </section>
        ) : (
          <>
            <section className={styles.hero}>
              <div className={styles.heroTitleRow}>
                <h1>Service &amp; Culte</h1>
                {activeTab !== "cr_culte" && (
                  <div className={styles.modeSegment} role="group" aria-label="Mode d’affichage">
                    <button
                      type="button"
                      aria-pressed={!isEditMode}
                      className={`${styles.modeBtn} ${!isEditMode ? styles.modeBtnActive : ""}`}
                      onClick={() => {
                        setIsEditMode(false);
                        setShowOfficialDoc(false);
                        setFocusedFieldKey(null);
                      }}
                    >
                      <Eye size={14} aria-hidden="true" />
                      <span>Consulter</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={isEditMode}
                      className={`${styles.modeBtn} ${isEditMode ? styles.modeBtnActive : ""}`}
                      onClick={() => {
                        setIsEditMode(true);
                        setShowOfficialDoc(false);
                      }}
                    >
                      <Edit3 size={14} aria-hidden="true" />
                      <span>Modifier</span>
                    </button>
                  </div>
                )}
              </div>

              <div className={styles.tabBar} role="tablist" aria-label="Sections Service et Culte">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "planning"}
                  className={`${styles.tabBtn} ${activeTab === "planning" ? styles.tabBtnActive : ""}`}
                  onClick={() => {
                    setActiveTab("planning");
                    setShowOfficialDoc(false);
                    setFocusedFieldKey(null);
                  }}
                >
                  <Calendar size={15} aria-hidden="true" />
                  <span>Planning</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "positionnement"}
                  className={`${styles.tabBtn} ${activeTab === "positionnement" ? styles.tabBtnActive : ""}`}
                  onClick={() => {
                    setActiveTab("positionnement");
                    setShowOfficialDoc(false);
                    setFocusedFieldKey(null);
                  }}
                >
                  <MapPin size={15} aria-hidden="true" />
                  <span>Positions</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "cr_culte"}
                  className={`${styles.tabBtn} ${activeTab === "cr_culte" ? styles.tabBtnActive : ""}`}
                  onClick={() => {
                    setActiveTab("cr_culte");
                    setShowOfficialDoc(false);
                    setFocusedFieldKey(null);
                  }}
                >
                  <ClipboardCheck size={15} aria-hidden="true" />
                  <span>CR Culte</span>
                </button>
              </div>
            </section>

            {/* Filter / Period + Export Bar (Planning & Positionnement only) */}
            {activeTab !== "cr_culte" && (
            <section className={styles.toolbar} aria-label="Sélection et téléchargement">
              <div className={styles.toolbarSelectors}>
                {!isEditMode ? (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>
                      <User size={13} aria-hidden="true" /> Mon prénom
                    </span>
                    <CustomSelect
                      value={selectedName}
                      onChange={handleSelectName}
                      ariaLabel="Filtrer sur mon prénom"
                      searchable={teamNames.length >= 8}
                      options={[
                        { value: "ALL", label: "Tous les conseillers" },
                        ...teamNames.map(n => ({ value: n, label: n })),
                      ]}
                      style={{ width: "100%" }}
                    />
                  </div>
                ) : activeTab === "planning" ? (
                  <div className={styles.field}>
                    <label htmlFor="edit-planning-month" className={styles.fieldLabel}>
                      <Calendar size={13} aria-hidden="true" /> Choisir ou créer un mois
                    </label>
                    <input
                      id="edit-planning-month"
                      type="month"
                      value={selectedMonth || currentMonthIso}
                      onChange={e => {
                        if (e.target.value) setSelectedMonth(e.target.value);
                      }}
                      className={styles.nativePickerInput}
                    />
                  </div>
                ) : (
                  <div className={styles.field}>
                    <label htmlFor="edit-position-date" className={styles.fieldLabel}>
                      <MapPin size={13} aria-hidden="true" /> Choisir ou créer une date de culte
                    </label>
                    <input
                      id="edit-position-date"
                      type="date"
                      value={selectedDate || getNextSundayIso()}
                      onChange={e => {
                        if (e.target.value) setSelectedDate(e.target.value);
                      }}
                      className={styles.nativePickerInput}
                    />
                  </div>
                )}

                {activeTab === "planning" ? (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>
                      <Calendar size={13} aria-hidden="true" /> {isEditMode ? "Mois enregistrés" : "Mois"}
                    </span>
                    <CustomSelect
                      value={plannings.some(p => p.month_key === selectedMonth) ? selectedMonth : ""}
                      onChange={val => { if (val) setSelectedMonth(val); }}
                      ariaLabel="Choisir un mois enregistré"
                      disabled={plannings.length === 0}
                      placeholder={plannings.length > 0 ? "Nouveau mois en cours…" : "Aucun planning enregistré"}
                      options={
                        plannings.length > 0
                          ? plannings.map(p => ({ value: p.month_key, label: formatMonthLabel(p.month_key) }))
                          : [{ value: "", label: "Aucun planning enregistré" }]
                      }
                      style={{ width: "100%" }}
                    />
                  </div>
                ) : (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>
                      <MapPin size={13} aria-hidden="true" /> {isEditMode ? "Cultes enregistrés" : "Date du culte"}
                    </span>
                    <CustomSelect
                      value={positionnements.some(p => p.date_culte === selectedDate) ? selectedDate : ""}
                      onChange={val => { if (val) setSelectedDate(val); }}
                      ariaLabel="Choisir un culte enregistré"
                      disabled={positionnements.length === 0}
                      placeholder={positionnements.length > 0 ? "Nouvelle date en cours…" : "Aucun positionnement enregistré"}
                      options={
                        positionnements.length > 0
                          ? positionnements.map(p => ({ value: p.date_culte, label: formatSundayLabel(p.date_culte) }))
                          : [{ value: "", label: "Aucun positionnement enregistré" }]
                      }
                      style={{ width: "100%" }}
                    />
                  </div>
                )}
              </div>

              {hasCurrentDoc && (
                <div className={styles.toolbarActions}>
                  <span className={styles.updatedHint}>
                    {formatUpdatedShort(currentUpdatedAt) || (isEditMode ? "Brouillon non encore enregistré" : "Synchronisé avec Poimén")}
                  </span>
                  <div className={styles.downloadGroup}>
                    {!isEditMode && (
                      <button
                        type="button"
                        className={`${styles.actionBtn} ${showOfficialDoc ? styles.actionBtnActive : ""}`}
                        onClick={() => setShowOfficialDoc(v => !v)}
                      >
                        {showOfficialDoc ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                        <span>{showOfficialDoc ? "Vue mobile" : "Feuille A4"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.actionBtn}
                      disabled={exportingMode !== null}
                      onClick={() => void handleExport("png")}
                    >
                      {exportingMode === "png" ? <Loader2 size={15} className="animate-spin" /> : <ImageIcon size={15} aria-hidden="true" />}
                      <span>Image</span>
                    </button>
                    <button
                      type="button"
                      className={styles.primaryActionBtn}
                      disabled={exportingMode !== null}
                      onClick={() => void handleExport("pdf")}
                    >
                      {exportingMode === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} aria-hidden="true" />}
                      <span>PDF</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
            )}

            {/* ══════════ TAB 1 : PLANNING DU MOIS ══════════ */}
            {activeTab === "planning" && (
              isEditMode && planningDraft ? (
                <>
                  {/* Conseillers en observation */}
                  <section className={styles.editorCard}>
                    <div className={styles.editorCardHeader}>
                      <h2>Conseillers en observation (Dimanche)</h2>
                    </div>
                    <p className={styles.editorSubtle}>
                      Cliquez sur un prénom pour le surligner en jaune sur le document officiel du dimanche.
                    </p>
                    <div className={styles.quickChips}>
                      {Array.from(new Set([...teamNames.map(n => n.toUpperCase()), ...(planningDraft.globalObservationMembers || [])])).map(name => {
                        const active = (planningDraft.globalObservationMembers || []).some(m => m.toUpperCase() === name.toUpperCase());
                        return (
                          <button
                            key={name}
                            type="button"
                            className={`${styles.quickChip} ${active ? styles.quickChipObsActive : ""}`}
                            onClick={() => toggleObservationMember(name)}
                          >
                            {active && <Check size={11} aria-hidden="true" />}
                            {name}
                          </button>
                        );
                      })}
                    </div>
                    <div className={styles.obsCustomRow}>
                      <input
                        type="text"
                        className={styles.editorInput}
                        style={{ maxWidth: 220, paddingRight: 11 }}
                        placeholder="Ajouter un prénom…"
                        value={newObsName}
                        onChange={e => setNewObsName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === "Enter" && newObsName.trim()) {
                            e.preventDefault();
                            toggleObservationMember(newObsName);
                            setNewObsName("");
                          }
                        }}
                      />
                      <button
                        type="button"
                        className={styles.actionBtn}
                        disabled={!newObsName.trim()}
                        onClick={() => {
                          toggleObservationMember(newObsName);
                          setNewObsName("");
                        }}
                      >
                        <Plus size={14} aria-hidden="true" /> Ajouter
                      </button>
                    </div>
                  </section>

                  {/* Semaines éditables */}
                  <section className={styles.weeksStack} aria-label="Édition des semaines">
                    {planningDraft.weeks.map((week, idx) => {
                      const collapsed = collapsedWeeks.has(week.id);
                      const toggleCollapse = () => {
                        setCollapsedWeeks(prev => {
                          const next = new Set(prev);
                          if (next.has(week.id)) next.delete(week.id);
                          else next.add(week.id);
                          return next;
                        });
                      };

                      const field = (
                        key: string,
                        label: string,
                        value: string,
                        onChange: (val: string) => void,
                        chipMode: "single" | "multi" | "none" = "single",
                        placeholder = ""
                      ) => (
                        <div className={styles.inputGroup}>
                          <label>{label}</label>
                          <div className={styles.inputWrap}>
                            <input
                              type="text"
                              className={styles.editorInput}
                              value={value}
                              placeholder={placeholder}
                              onFocus={() => setFocusedFieldKey(key)}
                              onChange={e => onChange(e.target.value)}
                            />
                            {value && value.trim() !== "" && value.trim() !== "/" && (
                              <button
                                type="button"
                                className={styles.clearInputBtn}
                                onClick={() => onChange("")}
                                aria-label={`Effacer ${label}`}
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                          {chipMode !== "none" && renderNameQuickChips(key, value, chipMode, onChange)}
                        </div>
                      );

                      return (
                        <article key={week.id || idx} className={styles.weekEditAccordion}>
                          <button type="button" className={styles.weekEditHead} onClick={toggleCollapse}>
                            <span className={styles.weekPeriod}>
                              <span className={styles.weekNumber}>S{idx + 1}</span>
                              <span>{week.periode || `Semaine ${idx + 1}`}</span>
                            </span>
                            {collapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
                          </button>

                          {!collapsed && (
                            <div className={styles.weekEditBody}>
                              <div className={styles.editorCardHeader}>
                                <div className={styles.inputGroup} style={{ flex: "1 1 240px" }}>
                                  <label>Période</label>
                                  <input
                                    type="text"
                                    className={styles.editorInput}
                                    style={{ paddingRight: 11 }}
                                    value={week.periode}
                                    onChange={e => updateWeek(idx, w => ({ ...w, periode: e.target.value }))}
                                  />
                                </div>
                                {planningDraft.weeks.length > 1 && (
                                  <button
                                    type="button"
                                    className={styles.dangerInlineBtn}
                                    onClick={() => handleRemoveWeek(idx)}
                                  >
                                    <Trash2 size={13} aria-hidden="true" /> Retirer
                                  </button>
                                )}
                              </div>

                              <div className={styles.editorGrid2}>
                                <div className={styles.weekSubSection}>
                                  <h4>Jeûne &amp; Prière</h4>
                                  {field(`w${idx}-jp-lead`, "Lead", week.jeuneEtPriere.lead, val => updateWeek(idx, w => ({ ...w, jeuneEtPriere: { ...w.jeuneEtPriere, lead: val } })), "single", "Prénom du lead")}
                                  {field(`w${idx}-jp-adj`, "Backup", week.jeuneEtPriere.adjoint, val => updateWeek(idx, w => ({ ...w, jeuneEtPriere: { ...w.jeuneEtPriere, adjoint: val } })), "single", "Prénom du backup")}
                                </div>

                                <div className={styles.weekSubSection}>
                                  <h4>Prière du Samedi</h4>
                                  {field(`w${idx}-ps-lead`, "Lead", week.priereSamedi.lead, val => updateWeek(idx, w => ({ ...w, priereSamedi: { ...w.priereSamedi, lead: val } })), "single", "Prénom du lead")}
                                  {field(`w${idx}-ps-adj`, "Backup", week.priereSamedi.adjoint, val => updateWeek(idx, w => ({ ...w, priereSamedi: { ...w.priereSamedi, adjoint: val } })), "single", "Prénom du backup")}
                                </div>
                              </div>

                              <div className={styles.weekSubSection}>
                                <h4>Prière des Ministères</h4>
                                <div className={styles.editorGrid2}>
                                  {field(`w${idx}-pm-part`, "Participants", week.priereMinisteres.participants, val => updateWeek(idx, w => ({ ...w, priereMinisteres: { ...w.priereMinisteres, participants: val } })), "none", "Tous")}
                                  {field(`w${idx}-pm-cond`, "Conducteur", week.priereMinisteres.conducteur, val => updateWeek(idx, w => ({ ...w, priereMinisteres: { ...w.priereMinisteres, conducteur: val } })), "single", "Conducteur")}
                                  {field(`w${idx}-pm-res`, "Sous réserve", week.priereMinisteres.sousReserve, val => updateWeek(idx, w => ({ ...w, priereMinisteres: { ...w.priereMinisteres, sousReserve: val } })), "single", "Optionnel")}
                                </div>
                              </div>

                              <div className={styles.weekSubSection}>
                                <h4>Service du Dimanche</h4>
                                <div className={styles.editorGrid2}>
                                  {field(`w${idx}-sd-coord`, "Coordination", week.serviceDimanche.coordination, val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, coordination: val } })), "single", "Coordination")}
                                  {field(`w${idx}-sd-fanion`, "Fanion / Stats / Accueil", week.serviceDimanche.fanionStatsAccueil, val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, fanionStatsAccueil: val } })), "multi", "Prénom(s)")}
                                  {field(`w${idx}-sd-salon`, "Salon Lounge / Restauration", week.serviceDimanche.salonLoungeRestauration, val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, salonLoungeRestauration: val } })), "multi", "Prénom(s)")}
                                  {field(`w${idx}-sd-mobile`, "Conseiller mobile", week.serviceDimanche.conseillerMobile, val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, conseillerMobile: val } })), "multi", "Prénom(s)")}
                                  {field(`w${idx}-sd-accueil`, "Accueil", week.serviceDimanche.accueil, val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, accueil: val } })), "multi", "Prénom(s)")}
                                  {field(`w${idx}-sd-event`, "Évènement spécial (facultatif)", week.serviceDimanche.specialEvent || "", val => updateWeek(idx, w => ({ ...w, serviceDimanche: { ...w.serviceDimanche, specialEvent: val } })), "none", "Ex. Cocktail de bienvenue")}
                                </div>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}

                    <button type="button" className={styles.actionBtn} onClick={handleAddWeek}>
                      <Plus size={15} aria-hidden="true" /> Ajouter une semaine
                    </button>
                  </section>

                  {/* Dates clés & consignes */}
                  <section className={styles.editorCard}>
                    <div className={styles.editorCardHeader}>
                      <h2>Dates clés &amp; consignes</h2>
                    </div>
                    <div className={styles.editorGrid2}>
                      <div className={styles.inputGroup}>
                        <label>Date de la formation</label>
                        <input
                          type="text"
                          className={styles.editorInput}
                          style={{ paddingRight: 11 }}
                          placeholder="Ex. 30/12/26"
                          value={planningDraft.key_dates.formationDate}
                          onChange={e => updatePlanningDraft(p => ({ ...p, key_dates: { ...p.key_dates, formationDate: e.target.value } }))}
                        />
                      </div>
                      <div className={styles.inputGroup}>
                        <label>Détails formation</label>
                        <input
                          type="text"
                          className={styles.editorInput}
                          style={{ paddingRight: 11 }}
                          placeholder="Optionnel"
                          value={planningDraft.key_dates.formationDetails || ""}
                          onChange={e => updatePlanningDraft(p => ({ ...p, key_dates: { ...p.key_dates, formationDetails: e.target.value } }))}
                        />
                      </div>
                      <div className={styles.inputGroup}>
                        <label>Date réunion mensuelle</label>
                        <input
                          type="text"
                          className={styles.editorInput}
                          style={{ paddingRight: 11 }}
                          placeholder="Ex. 03/01/27"
                          value={planningDraft.key_dates.reunionMensuelleDate}
                          onChange={e => updatePlanningDraft(p => ({ ...p, key_dates: { ...p.key_dates, reunionMensuelleDate: e.target.value } }))}
                        />
                      </div>
                      <div className={styles.inputGroup}>
                        <label>Détails réunion mensuelle</label>
                        <input
                          type="text"
                          className={styles.editorInput}
                          style={{ paddingRight: 11 }}
                          value={planningDraft.key_dates.reunionMensuelleDetails}
                          onChange={e => updatePlanningDraft(p => ({ ...p, key_dates: { ...p.key_dates, reunionMensuelleDetails: e.target.value } }))}
                        />
                      </div>
                    </div>
                    <div className={styles.editorGrid2}>
                      <div className={styles.inputGroup}>
                        <label>Consigne Backup</label>
                        <textarea
                          className={styles.editorTextarea}
                          value={planningDraft.guidelines.backupNotice}
                          onChange={e => updatePlanningDraft(p => ({ ...p, guidelines: { ...p.guidelines, backupNotice: e.target.value } }))}
                        />
                      </div>
                      <div className={styles.inputGroup}>
                        <label>Consigne Nettoyage</label>
                        <textarea
                          className={styles.editorTextarea}
                          value={planningDraft.guidelines.cleaningNotice}
                          onChange={e => updatePlanningDraft(p => ({ ...p, guidelines: { ...p.guidelines, cleaningNotice: e.target.value } }))}
                        />
                      </div>
                    </div>
                  </section>

                  {saveError && <p className={styles.pinError} role="alert">{saveError}</p>}

                  <div className={styles.stickySaveBar}>
                    <div className={styles.stickySaveText}>
                      <strong>Planning · {formatMonthLabel(planningDraft.month_key)}</strong>
                      <span>{planningDirty ? "Modifications non enregistrées" : "Synchronisé avec Poimén"}</span>
                    </div>
                    <div className={styles.stickySaveActions}>
                      {planningDirty && (
                        <button
                          type="button"
                          className={styles.actionBtn}
                          disabled={saving}
                          onClick={() => {
                            const saved = plannings.find(p => p.month_key === selectedMonth);
                            setPlanningDraft(saved ? structuredClone(saved) : buildFreshPlanning(selectedMonth, churchName));
                            setPlanningDirty(false);
                          }}
                        >
                          Annuler
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.primaryActionBtn}
                        disabled={saving}
                        onClick={() => void handleSavePlanning()}
                      >
                        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} aria-hidden="true" />}
                        <span>{saving ? "Enregistrement…" : "Enregistrer le planning"}</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : !activePlanning ? (
                <section className={styles.stateCard}>
                  <span className={styles.stateIcon}><Calendar size={22} aria-hidden="true" /></span>
                  <h2>Aucun planning enregistré</h2>
                  <p>Vous pouvez créer et remplir le planning du mois directement depuis cet espace.</p>
                  <button
                    type="button"
                    className={styles.primaryActionBtn}
                    onClick={() => {
                      setSelectedMonth(currentMonthIso);
                      setIsEditMode(true);
                    }}
                  >
                    <Plus size={15} aria-hidden="true" /> Créer le planning de {formatMonthLabel(currentMonthIso)}
                  </button>
                </section>
              ) : (
                <>
                  {activeFilterName && (
                    <section className={styles.personalCard} aria-label="Mes services du mois">
                      <div className={styles.personalHead}>
                        <span className={styles.personalTitle}>
                          <Sparkles size={16} aria-hidden="true" />
                          Mes services — {formatMonthLabel(activePlanning.month_key)} ({activeFilterName})
                        </span>
                        <button type="button" className={styles.clearNameBtn} onClick={() => handleSelectName("ALL")}>
                          Tout afficher
                        </button>
                      </div>
                      {myPlanningSlots.length === 0 ? (
                        <p className={styles.personalEmpty}>
                          Aucun service programmé au nom de <strong>{activeFilterName}</strong> sur ce mois.
                        </p>
                      ) : (
                        <div className={styles.personalList}>
                          {myPlanningSlots.map(match => (
                            <div key={match.weekId} className={styles.personalItem}>
                              <div className={styles.personalItemMain}>
                                <strong>Semaine {match.weekIndex + 1} · {match.periode}</strong>
                                <span>{match.roles.map(r => r.label).join(" · ")}</span>
                              </div>
                              <div className={styles.personalBadges}>
                                {match.roles.map((r, i) => (
                                  <span key={i} className={r.isObservation ? styles.obsPill : styles.rolePill}>
                                    {r.label}{r.isObservation ? " (Obs)" : ""}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {showOfficialDoc ? (
                    <section className={styles.docPreviewCard}>
                      <p className={styles.docPreviewHint}>Faites glisser horizontalement pour parcourir la feuille A4 officielle, ou téléchargez en PDF / Image.</p>
                      <div className={styles.docScrollBox}>
                        <PlanningDocument data={activePlanning} logoUrl={logoUrl} id="public-planning-preview" />
                      </div>
                    </section>
                  ) : (
                    <>
                      <section className={styles.weeksStack} aria-label="Semaines du planning">
                        {(activePlanning.weeks || []).map((week, idx) => {
                          const current = isCurrentWeek(week, today, activePlanning.month_key);
                          const match = (v?: string) => Boolean(activeFilterName) && memberMatchesText(v, activeFilterName);
                          const formatVal = (v?: string) => (v && v.trim() && v.trim() !== "/" ? v.trim() : "—");

                          return (
                            <article key={week.id || idx} className={`${styles.weekCard} ${current ? styles.weekCardCurrent : ""}`}>
                              <div className={styles.weekHeader}>
                                <div className={styles.weekPeriod}>
                                  <span className={styles.weekNumber}>S{idx + 1}</span>
                                  <span>{week.periode}</span>
                                </div>
                                <div className={styles.weekBadges}>
                                  {current && <span className={styles.currentBadge}>Cette semaine</span>}
                                  {week.serviceDimanche?.specialEvent && (
                                    <span className={styles.specialEventBadge}>{week.serviceDimanche.specialEvent}</span>
                                  )}
                                </div>
                              </div>

                              <div className={styles.weekGrid}>
                                <div className={styles.slotBlock}>
                                  <h3 className={styles.slotHeading}>Jeûne &amp; Prière</h3>
                                  <div className={`${styles.slotLine} ${match(week.jeuneEtPriere?.lead) ? styles.slotLineMatch : ""}`}>
                                    <span className={styles.slotKey}>Lead</span>
                                    <span className={week.jeuneEtPriere?.lead?.trim() ? styles.slotVal : styles.slotValMuted}>
                                      {formatVal(week.jeuneEtPriere?.lead)}
                                    </span>
                                  </div>
                                  <div className={`${styles.slotLine} ${match(week.jeuneEtPriere?.adjoint) ? styles.slotLineMatch : ""}`}>
                                    <span className={styles.slotKey}>Backup</span>
                                    <span className={week.jeuneEtPriere?.adjoint?.trim() && week.jeuneEtPriere.adjoint.trim() !== "/" ? styles.slotVal : styles.slotValMuted}>
                                      {formatVal(week.jeuneEtPriere?.adjoint)}
                                    </span>
                                  </div>
                                </div>

                                <div className={styles.slotBlock}>
                                  <h3 className={styles.slotHeading}>Prière du Samedi</h3>
                                  <div className={`${styles.slotLine} ${match(week.priereSamedi?.lead) ? styles.slotLineMatch : ""}`}>
                                    <span className={styles.slotKey}>Lead</span>
                                    <span className={week.priereSamedi?.lead?.trim() ? styles.slotVal : styles.slotValMuted}>
                                      {formatVal(week.priereSamedi?.lead)}
                                    </span>
                                  </div>
                                  <div className={`${styles.slotLine} ${match(week.priereSamedi?.adjoint) ? styles.slotLineMatch : ""}`}>
                                    <span className={styles.slotKey}>Backup</span>
                                    <span className={week.priereSamedi?.adjoint?.trim() && week.priereSamedi.adjoint.trim() !== "/" ? styles.slotVal : styles.slotValMuted}>
                                      {formatVal(week.priereSamedi?.adjoint)}
                                    </span>
                                  </div>
                                </div>

                                <div className={styles.slotBlock}>
                                  <h3 className={styles.slotHeading}>Prière Ministères</h3>
                                  <div className={styles.slotLine}>
                                    <span className={styles.slotKey}>Participants</span>
                                    <span className={styles.slotVal}>{formatVal(week.priereMinisteres?.participants)}</span>
                                  </div>
                                  <div className={`${styles.slotLine} ${(match(week.priereMinisteres?.conducteur) || match(week.priereMinisteres?.sousReserve)) ? styles.slotLineMatch : ""}`}>
                                    <span className={styles.slotKey}>Conducteur</span>
                                    <span className={styles.slotVal}>
                                      {[week.priereMinisteres?.conducteur, week.priereMinisteres?.sousReserve].filter(s => s && s.trim() && s.trim() !== "/").join(" · ") || "—"}
                                    </span>
                                  </div>
                                </div>

                                <div className={`${styles.slotBlock} ${styles.slotBlockWide}`}>
                                  <h3 className={styles.slotHeading}>Service du Dimanche</h3>
                                  <div className={styles.sundayRolesGrid}>
                                    <div className={`${styles.slotLine} ${match(week.serviceDimanche?.coordination) ? styles.slotLineMatch : ""}`}>
                                      <span className={styles.slotKey}>Coordination</span>
                                      <span className={styles.slotVal}>{formatVal(week.serviceDimanche?.coordination)}</span>
                                    </div>
                                    <div className={`${styles.slotLine} ${match(week.serviceDimanche?.fanionStatsAccueil) ? styles.slotLineMatch : ""}`}>
                                      <span className={styles.slotKey}>Fanion / Stats</span>
                                      <span className={styles.slotVal}>{formatVal(week.serviceDimanche?.fanionStatsAccueil)}</span>
                                    </div>
                                    <div className={`${styles.slotLine} ${match(week.serviceDimanche?.salonLoungeRestauration) ? styles.slotLineMatch : ""}`}>
                                      <span className={styles.slotKey}>Salon Lounge</span>
                                      <span className={styles.slotVal}>{formatVal(week.serviceDimanche?.salonLoungeRestauration)}</span>
                                    </div>
                                    <div className={`${styles.slotLine} ${match(week.serviceDimanche?.conseillerMobile) ? styles.slotLineMatch : ""}`}>
                                      <span className={styles.slotKey}>Mobile</span>
                                      <span className={styles.slotVal}>{formatVal(week.serviceDimanche?.conseillerMobile)}</span>
                                    </div>
                                    <div className={`${styles.slotLine} ${match(week.serviceDimanche?.accueil) ? styles.slotLineMatch : ""}`}>
                                      <span className={styles.slotKey}>Accueil</span>
                                      <span className={styles.slotVal}>{formatVal(week.serviceDimanche?.accueil)}</span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </section>

                      {(activePlanning.key_dates?.formationDate || activePlanning.key_dates?.reunionMensuelleDate || activePlanning.guidelines?.backupNotice || activePlanning.guidelines?.cleaningNotice) && (
                        <section className={styles.infoCard} aria-label="Dates clés et consignes">
                          <h2>Dates clés &amp; consignes</h2>
                          <div className={styles.infoGrid}>
                            {activePlanning.key_dates?.formationDate && (
                              <div className={styles.infoBox}>
                                <strong>Formation · {activePlanning.key_dates.formationDate}</strong>
                                <span>{activePlanning.key_dates.formationDetails || "Présence recommandée"}</span>
                              </div>
                            )}
                            {activePlanning.key_dates?.reunionMensuelleDate && (
                              <div className={styles.infoBox}>
                                <strong>Réunion mensuelle · {activePlanning.key_dates.reunionMensuelleDate}</strong>
                                <span>{activePlanning.key_dates.reunionMensuelleDetails || "Présence obligatoire"}</span>
                              </div>
                            )}
                            {activePlanning.guidelines?.backupNotice && (
                              <div className={styles.infoBox}>
                                <strong>Consigne Backup</strong>
                                <span>{activePlanning.guidelines.backupNotice}</span>
                              </div>
                            )}
                            {activePlanning.guidelines?.cleaningNotice && (
                              <div className={`${styles.infoBox} ${styles.noticeWarn}`}>
                                <strong>Nettoyage après service</strong>
                                <span>{activePlanning.guidelines.cleaningNotice}</span>
                              </div>
                            )}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </>
              )
            )}

            {/* ══════════ TAB 2 : POSITIONNEMENT AU CULTE ══════════ */}
            {activeTab === "positionnement" && (
              isEditMode && positionDraft ? (() => {
                const draftSeatMap = new Map<string, SeatAssignment>();
                for (const s of positionDraft.seats) draftSeatMap.set(s.seatId, s);

                return (
                  <>
                    {/* Organisation & Consignes */}
                    <section className={styles.editorCard}>
                      <div className={styles.editorCardHeader}>
                        <h2>Organisation · {formatSundayLabel(positionDraft.date_culte)}</h2>
                      </div>
                      <div className={styles.editorGrid2}>
                        <div className={styles.inputGroup}>
                          <label>Coordination générale</label>
                          <div className={styles.inputWrap}>
                            <input
                              type="text"
                              className={styles.editorInput}
                              placeholder="Prénom du coordinateur"
                              value={positionDraft.coordination_generale}
                              onFocus={() => setFocusedFieldKey("pos-coord")}
                              onChange={e => updatePositionDraft(p => ({ ...p, coordination_generale: e.target.value }))}
                            />
                            {positionDraft.coordination_generale && (
                              <button
                                type="button"
                                className={styles.clearInputBtn}
                                onClick={() => updatePositionDraft(p => ({ ...p, coordination_generale: "" }))}
                                aria-label="Effacer la coordination"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                          {renderNameQuickChips("pos-coord", positionDraft.coordination_generale, "single", val =>
                            updatePositionDraft(p => ({ ...p, coordination_generale: val }))
                          )}
                        </div>

                        <div className={styles.inputGroup}>
                          <label>Consigne de fin de culte</label>
                          <input
                            type="text"
                            className={styles.editorInput}
                            style={{ paddingRight: 11 }}
                            value={positionDraft.cleaning_notice}
                            onChange={e => updatePositionDraft(p => ({ ...p, cleaning_notice: e.target.value }))}
                          />
                        </div>
                      </div>
                    </section>

                    {/* Plan cliquable de la salle */}
                    <section className={styles.sanctuaryCard} aria-label="Plan cliquable de la salle">
                      <div className={styles.sanctuaryHeader}>
                        <h2>Plan de la salle (cliquez sur un siège pour l’éditer)</h2>
                      </div>
                      <div className={styles.stageBar}>Estrade / Autel</div>
                      <div className={styles.sanctuaryGrid}>
                        <div className={styles.zoneColumn}>
                          <span className={styles.zoneLabel}>Rangée A (Gauche)</span>
                          <div className={styles.seatGridSingle}>
                            {renderSeatChip("C1", draftSeatMap, true)}
                            {renderSeatChip("C2", draftSeatMap, true)}
                          </div>
                        </div>
                        <div className={styles.zoneColumn}>
                          <span className={styles.zoneLabel}>Rangée B (Centre)</span>
                          <div className={styles.seatGridSingle}>
                            {renderSeatChip("C3", draftSeatMap, true)}
                            {renderSeatChip("C4", draftSeatMap, true)}
                          </div>
                        </div>
                        <div className={styles.zoneColumn}>
                          <span className={styles.zoneLabel}>Rangée C (Droite)</span>
                          <div className={styles.seatGridDouble}>
                            {renderSeatChip("C5", draftSeatMap, true)}
                            {renderSeatChip("C7", draftSeatMap, true)}
                            {renderSeatChip("C6", draftSeatMap, true)}
                            {renderSeatChip("C8", draftSeatMap, true)}
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className={styles.zoneLabel} style={{ marginBottom: 8 }}>Fond de salle (Mobiles)</div>
                        <div className={styles.backRowGrid}>
                          {renderSeatChip("C9", draftSeatMap, true)}
                          {renderSeatChip("C10", draftSeatMap, true)}
                          {renderSeatChip("C11", draftSeatMap, true)}
                        </div>
                      </div>
                    </section>

                    {/* Cartes d’édition des sièges */}
                    <section className={styles.weeksStack} aria-label="Affectation des sièges">
                      {positionDraft.seats.map(seat => {
                        const loc = getSeatLocation(seat.seatId);
                        const isBinome = seat.seatId.endsWith("'");
                        const hasBinome = !isBinome && positionDraft.seats.some(s => s.seatId === `${seat.seatId}'`);
                        const memberKey = `seat-m-${seat.seatId}`;
                        const roleKey = `seat-r-${seat.seatId}`;

                        return (
                          <article
                            key={seat.seatId}
                            id={`edit-seat-${seat.seatId}`}
                            className={`${styles.seatEditCard} ${highlightedSeatId === seat.seatId ? styles.seatEditCardActive : ""}`}
                          >
                            <div className={styles.seatEditHead}>
                              <div className={styles.seatEditMeta}>
                                <span className={styles.seatRowCode}>{seat.seatId}</span>
                                <span className={styles.seatEditLoc}>{loc.label}</span>
                              </div>
                              {isBinome ? (
                                <button type="button" className={styles.dangerInlineBtn} onClick={() => handleRemoveSeat(seat.seatId)}>
                                  <Trash2 size={13} aria-hidden="true" /> Retirer
                                </button>
                              ) : !hasBinome && (
                                <button type="button" className={styles.quickChip} onClick={() => handleAddObservationPair(seat.seatId)}>
                                  <Plus size={12} aria-hidden="true" /> Binôme obs
                                </button>
                              )}
                            </div>

                            <div className={styles.editorGrid2}>
                              <div className={styles.inputGroup}>
                                <label>Conseiller affecté</label>
                                <div className={styles.inputWrap}>
                                  <input
                                    type="text"
                                    className={styles.editorInput}
                                    placeholder="Prénom"
                                    value={seat.member}
                                    onFocus={() => setFocusedFieldKey(memberKey)}
                                    onChange={e => updateSeat(seat.seatId, s => ({ ...s, member: e.target.value }))}
                                  />
                                  {seat.member && (
                                    <button
                                      type="button"
                                      className={styles.clearInputBtn}
                                      onClick={() => updateSeat(seat.seatId, s => ({ ...s, member: "" }))}
                                      aria-label={`Effacer ${seat.seatId}`}
                                    >
                                      <X size={13} />
                                    </button>
                                  )}
                                </div>
                                {renderNameQuickChips(memberKey, seat.member, "single", val =>
                                  updateSeat(seat.seatId, s => ({ ...s, member: val }))
                                )}
                              </div>

                              <div className={styles.inputGroup}>
                                <label>Rôle / Mission</label>
                                <div className={styles.inputWrap}>
                                  <input
                                    type="text"
                                    className={styles.editorInput}
                                    placeholder="Ex. Accueil"
                                    value={seat.role}
                                    onFocus={() => setFocusedFieldKey(roleKey)}
                                    onChange={e => updateSeat(seat.seatId, s => ({ ...s, role: e.target.value }))}
                                  />
                                  {seat.role && (
                                    <button
                                      type="button"
                                      className={styles.clearInputBtn}
                                      onClick={() => updateSeat(seat.seatId, s => ({ ...s, role: "" }))}
                                      aria-label="Effacer le rôle"
                                    >
                                      <X size={13} />
                                    </button>
                                  )}
                                </div>
                                {focusedFieldKey === roleKey && (
                                  <div className={styles.quickChips}>
                                    {COMMON_ROLES.map(r => (
                                      <button
                                        key={r}
                                        type="button"
                                        className={`${styles.quickChip} ${seat.role === r ? styles.quickChipActive : ""}`}
                                        onMouseDown={e => e.preventDefault()}
                                        onClick={() => updateSeat(seat.seatId, s => ({ ...s, role: r }))}
                                      >
                                        {r}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className={styles.seatEditFooter}>
                              <button
                                type="button"
                                className={`${styles.obsToggleBtn} ${seat.isObservation ? styles.obsToggleBtnActive : ""}`}
                                onClick={() => updateSeat(seat.seatId, s => ({ ...s, isObservation: !s.isObservation }))}
                              >
                                {seat.isObservation && <Check size={13} aria-hidden="true" />}
                                En observation
                              </button>
                              {seat.isObservation && (
                                <input
                                  type="text"
                                  className={styles.editorInput}
                                  style={{ maxWidth: 230, minHeight: 34, paddingRight: 11, fontSize: 13 }}
                                  placeholder="Mentor (ex. Christiane)"
                                  value={seat.mentorName || ""}
                                  onChange={e => updateSeat(seat.seatId, s => ({ ...s, mentorName: e.target.value }))}
                                />
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </section>

                    {saveError && <p className={styles.pinError} role="alert">{saveError}</p>}

                    <div className={styles.stickySaveBar}>
                      <div className={styles.stickySaveText}>
                        <strong>Positionnement · {formatSundayLabel(positionDraft.date_culte)}</strong>
                        <span>{positionDirty ? "Modifications non enregistrées" : "Synchronisé avec Poimén"}</span>
                      </div>
                      <div className={styles.stickySaveActions}>
                        {positionDirty && (
                          <button
                            type="button"
                            className={styles.actionBtn}
                            disabled={saving}
                            onClick={() => {
                              const saved = positionnements.find(p => p.date_culte === selectedDate);
                              setPositionDraft(saved ? structuredClone(saved) : buildFreshPositionnement(selectedDate, churchName));
                              setPositionDirty(false);
                            }}
                          >
                            Annuler
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.primaryActionBtn}
                          disabled={saving}
                          onClick={() => void handleSavePositionnement()}
                        >
                          {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} aria-hidden="true" />}
                          <span>{saving ? "Enregistrement…" : "Enregistrer le positionnement"}</span>
                        </button>
                      </div>
                    </div>
                  </>
                );
              })() : !activePositionnement ? (
                <section className={styles.stateCard}>
                  <span className={styles.stateIcon}><MapPin size={22} aria-hidden="true" /></span>
                  <h2>Aucun positionnement enregistré</h2>
                  <p>Vous pouvez créer et attribuer les postes du culte directement depuis cet espace.</p>
                  <button
                    type="button"
                    className={styles.primaryActionBtn}
                    onClick={() => {
                      setSelectedDate(getNextSundayIso());
                      setIsEditMode(true);
                    }}
                  >
                    <Plus size={15} aria-hidden="true" /> Créer le positionnement du dimanche
                  </button>
                </section>
              ) : (() => {
                const seatMap = new Map<string, SeatAssignment>();
                for (const s of activePositionnement.seats || []) seatMap.set(s.seatId, s);
                const assignedSeats = (activePositionnement.seats || []).filter(s => s.member && s.member.trim() !== "");

                return (
                  <>
                    {activeFilterName && (
                      <section className={styles.personalCard} aria-label="Ma position au culte">
                        <div className={styles.personalHead}>
                          <span className={styles.personalTitle}>
                            <Sparkles size={16} aria-hidden="true" />
                            Ma position — {formatSundayLabel(activePositionnement.date_culte)} ({activeFilterName})
                          </span>
                          <button type="button" className={styles.clearNameBtn} onClick={() => handleSelectName("ALL")}>
                            Tout afficher
                          </button>
                        </div>

                        {!myPositionSlots.isCoordinator && myPositionSlots.seats.length === 0 ? (
                          <p className={styles.personalEmpty}>
                            Aucun poste attribué au nom de <strong>{activeFilterName}</strong> pour ce culte.
                          </p>
                        ) : (
                          <div className={styles.personalList}>
                            {myPositionSlots.isCoordinator && (
                              <div className={styles.personalItem}>
                                <div className={styles.personalItemMain}>
                                  <strong>Coordination générale du culte</strong>
                                  <span>{activePositionnement.coordination_generale}</span>
                                </div>
                                <span className={styles.coordPill}>Coordination</span>
                              </div>
                            )}
                            {myPositionSlots.seats.map(seat => (
                              <div key={seat.seatId} className={styles.personalItem}>
                                <div className={styles.personalItemMain}>
                                  <strong>{seat.role || "Poste"}</strong>
                                  <span>
                                    {seat.location.label}
                                    {seat.isObservation ? (seat.mentorName ? ` · En observation avec ${seat.mentorName}` : " · En observation") : ""}
                                  </span>
                                </div>
                                <div className={styles.personalBadges}>
                                  <span className={styles.seatCodePill}>Siège {seat.seatId}</span>
                                  {seat.isObservation && <span className={styles.obsPill}>Observation</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    )}

                    {showOfficialDoc ? (
                      <section className={styles.docPreviewCard}>
                        <p className={styles.docPreviewHint}>Faites glisser horizontalement pour voir le plan A4 officiel, ou téléchargez en PDF / Image.</p>
                        <div className={styles.docScrollBox}>
                          <PositionnementDocument data={activePositionnement} logoUrl={logoUrl} id="public-position-preview" />
                        </div>
                      </section>
                    ) : (
                      <>
                        {activePositionnement.coordination_generale && (
                          <div className={styles.coordBanner}>
                            <span className={styles.coordBannerLabel}>Coordination générale</span>
                            <span className={styles.coordBannerName}>{activePositionnement.coordination_generale}</span>
                          </div>
                        )}

                        <section className={styles.sanctuaryCard} aria-label="Plan de la salle">
                          <div className={styles.sanctuaryHeader}>
                            <h2>Plan de la salle · {formatSundayLabel(activePositionnement.date_culte)}</h2>
                            <div className={styles.legendRow}>
                              {activeFilterName && (
                                <span className={styles.legendItem}>
                                  <span className={styles.legendSwatch} style={{ background: "var(--accent)" }} /> Ma place
                                </span>
                              )}
                              <span className={styles.legendItem}>
                                <span className={styles.legendSwatch} style={{ background: "var(--orange)" }} /> Observation
                              </span>
                            </div>
                          </div>

                          <div className={styles.stageBar}>Estrade / Autel</div>

                          <div className={styles.sanctuaryGrid}>
                            <div className={styles.zoneColumn}>
                              <span className={styles.zoneLabel}>Rangée A (Gauche)</span>
                              <div className={styles.seatGridSingle}>
                                {renderSeatChip("C1", seatMap)}
                                {renderSeatChip("C2", seatMap)}
                              </div>
                            </div>

                            <div className={styles.zoneColumn}>
                              <span className={styles.zoneLabel}>Rangée B (Centre)</span>
                              <div className={styles.seatGridSingle}>
                                {renderSeatChip("C3", seatMap)}
                                {renderSeatChip("C4", seatMap)}
                              </div>
                            </div>

                            <div className={styles.zoneColumn}>
                              <span className={styles.zoneLabel}>Rangée C (Droite)</span>
                              <div className={styles.seatGridDouble}>
                                {renderSeatChip("C5", seatMap)}
                                {renderSeatChip("C7", seatMap)}
                                {renderSeatChip("C6", seatMap)}
                                {renderSeatChip("C8", seatMap)}
                              </div>
                            </div>
                          </div>

                          <div>
                            <div className={styles.zoneLabel} style={{ marginBottom: 8 }}>Fond de salle (Conseillers mobiles)</div>
                            <div className={styles.backRowGrid}>
                              {renderSeatChip("C9", seatMap)}
                              {renderSeatChip("C10", seatMap)}
                              {renderSeatChip("C11", seatMap)}
                            </div>
                          </div>
                        </section>

                        {assignedSeats.length > 0 && (
                          <section className={styles.seatsListCard} aria-label="Liste complète des postes">
                            <h2>Postes attribués ({assignedSeats.length})</h2>
                            <div className={styles.seatsListGrid}>
                              {assignedSeats.map(seat => {
                                const loc = getSeatLocation(seat.seatId);
                                const mine = Boolean(activeFilterName) && memberMatchesText(seat.member, activeFilterName);
                                return (
                                  <div key={seat.seatId} className={`${styles.seatRow} ${mine ? styles.seatRowMine : ""}`}>
                                    <span className={styles.seatRowCode}>{seat.seatId}</span>
                                    <div className={styles.seatRowBody}>
                                      <strong>
                                        {seat.member}
                                        {seat.isObservation ? (seat.mentorName ? ` (Obs · ${seat.mentorName})` : " (Obs)") : ""}
                                      </strong>
                                      <span>{seat.role || loc.shortDesc} · {loc.shortDesc}</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        )}

                        {activePositionnement.cleaning_notice && (
                          <div className={`${styles.infoBox} ${styles.noticeWarn}`}>
                            <strong>Consigne de fin de culte</strong>
                            <span>{activePositionnement.cleaning_notice}</span>
                          </div>
                        )}
                      </>
                    )}
                  </>
                );
              })()
            )}

            {/* ══════════ TAB 3 : CR DU CULTE ══════════ */}
            {activeTab === "cr_culte" && (() => {
              const demoSum = crDraft.adultes_hommes + crDraft.adultes_femmes + crDraft.ados + crDraft.enfants;
              const sumMismatch = crDraft.effectif_global > 0 && demoSum !== crDraft.effectif_global;

              const stepper = (label: string, field: keyof CrCulteRecord) => {
                const value = Number(crDraft[field]) || 0;
                const setVal = (next: number) => setCrDraft(prev => ({ ...prev, [field]: Math.max(0, next) }));
                return (
                  <div className={styles.crStepperBox} key={String(field)}>
                    <label>{label}</label>
                    <div className={styles.crStepperControls}>
                      <button
                        type="button"
                        className={styles.crStepBtn}
                        disabled={value <= 0}
                        aria-label={`Diminuer ${label}`}
                        onClick={() => setVal(value - 1)}
                      >
                        <Minus size={14} aria-hidden="true" />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        className={styles.crStepInput}
                        value={value === 0 ? "" : value}
                        placeholder="0"
                        onChange={e => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          setVal(Number.isNaN(parsed) ? 0 : parsed);
                        }}
                      />
                      <button
                        type="button"
                        className={styles.crStepBtn}
                        aria-label={`Augmenter ${label}`}
                        onClick={() => setVal(value + 1)}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              };

              return (
                <>
                  <div className={styles.crSubBar}>
                    <div className={styles.crSubTabs} role="group" aria-label="Vue CR Culte">
                      <button
                        type="button"
                        aria-pressed={crSubTab === "form"}
                        className={`${styles.modeBtn} ${crSubTab === "form" ? styles.modeBtnActive : ""}`}
                        onClick={() => setCrSubTab("form")}
                      >
                        <Edit3 size={13} aria-hidden="true" />
                        <span>{crDraft.id ? "Modifier le CR" : "Saisir un CR"}</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={crSubTab === "history"}
                        className={`${styles.modeBtn} ${crSubTab === "history" ? styles.modeBtnActive : ""}`}
                        onClick={() => setCrSubTab("history")}
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        <span>Historique ({crCultes.length})</span>
                      </button>
                    </div>

                    {crSubTab === "form" && (
                      <div className={styles.downloadGroup}>
                        <button type="button" className={styles.actionBtn} onClick={() => void handleCopyCrWhatsApp(crDraft)}>
                          <Copy size={14} aria-hidden="true" /> Copier WhatsApp
                        </button>
                        <button type="button" className={styles.whatsappActionBtn} onClick={() => handleShareCrWhatsApp(crDraft)}>
                          <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                        </button>
                      </div>
                    )}
                  </div>

                  {crSubTab === "form" ? (
                    <form onSubmit={handleSaveCrCulte} className={styles.weeksStack}>
                      {crDraft.id && (
                        <div className={styles.crWarningBanner} style={{ justifyContent: "space-between", alignItems: "center" }}>
                          <span>Modification du CR du {formatSundayLabel(crDraft.date_culte)}</span>
                          <button
                            type="button"
                            className={styles.actionBtn}
                            style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                            onClick={() => setCrDraft(emptyCrCulte(today))}
                          >
                            Nouveau CR
                          </button>
                        </div>
                      )}

                      <section className={styles.editorCard}>
                        <div className={styles.editorCardHeader}>
                          <h2>1. Informations générales</h2>
                        </div>
                        <div className={styles.editorGrid2}>
                          <div className={styles.inputGroup}>
                            <label htmlFor="portal-cr-date">Date du culte *</label>
                            <input
                              id="portal-cr-date"
                              type="date"
                              required
                              className={styles.nativePickerInput}
                              value={crDraft.date_culte}
                              onChange={e => setCrDraft(prev => ({ ...prev, date_culte: e.target.value }))}
                            />
                          </div>
                          <div className={styles.inputGroup}>
                            <label htmlFor="portal-cr-salle">Salle de réception</label>
                            <input
                              id="portal-cr-salle"
                              type="text"
                              className={styles.editorInput}
                              style={{ paddingRight: 11 }}
                              placeholder="Ex. Salle principale / Salon Lounge"
                              value={crDraft.salle_reception}
                              onChange={e => setCrDraft(prev => ({ ...prev, salle_reception: e.target.value }))}
                            />
                          </div>
                        </div>
                      </section>

                      <section className={styles.editorCard}>
                        <div className={styles.editorCardHeader}>
                          <h2>2. Effectifs &amp; démographie</h2>
                        </div>
                        <div className={styles.crStepperGrid}>
                          {stepper("Effectif global invités", "effectif_global")}
                          {stepper("Avec coordonnées", "avec_coordonnees")}
                          {stepper("Adultes Hommes", "adultes_hommes")}
                          {stepper("Adultes Femmes", "adultes_femmes")}
                          {stepper("Ados", "ados")}
                          {stepper("Enfants", "enfants")}
                          {stepper("APS", "aps")}
                          <div className={styles.crStepperBox}>
                            <label htmlFor="portal-cr-piliers">Inscrits 12 Piliers</label>
                            <input
                              id="portal-cr-piliers"
                              type="text"
                              className={styles.crStepInput}
                              value={crDraft.piliers_12}
                              placeholder="0"
                              onChange={e => setCrDraft(prev => ({ ...prev, piliers_12: e.target.value }))}
                            />
                          </div>
                        </div>
                        {sumMismatch && (
                          <div className={styles.crWarningBanner} role="status">
                            <AlertTriangle size={16} style={{ flex: "none", marginTop: 1 }} aria-hidden="true" />
                            <span>
                              Hommes + Femmes + Ados + Enfants = <strong>{demoSum}</strong>, différent de l’effectif global (<strong>{crDraft.effectif_global}</strong>).
                            </span>
                          </div>
                        )}
                      </section>

                      <section className={styles.editorCard}>
                        <div className={styles.editorCardHeader}>
                          <h2>3. Église locale &amp; accueil</h2>
                        </div>
                        <div className={styles.crStepperGrid}>
                          {stepper("Sans église locale", "sans_eglise_locale")}
                          {stepper("Avec église locale", "avec_eglise_locale")}
                          <div className={styles.crStepperBox}>
                            <label htmlFor="portal-cr-autre-icc">Autre église ICC</label>
                            <input
                              id="portal-cr-autre-icc"
                              type="text"
                              className={styles.crStepInput}
                              value={crDraft.autre_eglise_icc}
                              placeholder="0"
                              onChange={e => setCrDraft(prev => ({ ...prev, autre_eglise_icc: e.target.value }))}
                            />
                          </div>
                          {stepper("Cadeaux offerts", "cadeaux_offerts")}
                        </div>
                      </section>

                      <section className={styles.editorCard}>
                        <div className={styles.editorCardHeader}>
                          <h2>4. Salon Lounge &amp; souhaits</h2>
                        </div>
                        <div className={styles.crStepperGrid}>
                          {stepper("Effectif Salon Lounge", "salon_lounge_effectif")}
                          {stepper("Bibles distribuées", "bibles_distribuees")}
                          {stepper("Cadeaux reçus (Lounge)", "cadeaux_recus")}
                          {stepper("Souhait PCNC", "souhait_pcnc")}
                          {stepper("Souhait suivi", "souhait_suivi")}
                          {stepper("Désir de servir", "desir_servir")}
                          {stepper("RDV Pastoral", "rdv_pastoral")}
                          {stepper("Souhait CDM", "cdm_souhait")}
                        </div>
                      </section>

                      {crError && <p className={styles.pinError} role="alert">{crError}</p>}

                      <div className={styles.stickySaveBar}>
                        <div className={styles.stickySaveText}>
                          <strong>CR Culte · {formatSundayLabel(crDraft.date_culte)}</strong>
                          <span>Effectif : {crDraft.effectif_global} · Coordonnées : {crDraft.avec_coordonnees}</span>
                        </div>
                        <div className={styles.stickySaveActions}>
                          <button type="button" className={styles.actionBtn} onClick={() => void handleCopyCrWhatsApp(crDraft)}>
                            <Copy size={14} aria-hidden="true" /> WhatsApp
                          </button>
                          <button type="submit" className={styles.primaryActionBtn} disabled={crSaving}>
                            {crSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} aria-hidden="true" />}
                            <span>{crSaving ? "Enregistrement…" : crDraft.id ? "Mettre à jour" : "Enregistrer le CR"}</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : crCultes.length === 0 ? (
                    <section className={styles.stateCard}>
                      <span className={styles.stateIcon}><ClipboardCheck size={22} aria-hidden="true" /></span>
                      <h2>Aucun CR de culte enregistré</h2>
                      <p>Saisissez le premier compte rendu de culte directement depuis l’onglet ci-dessus.</p>
                      <button type="button" className={styles.primaryActionBtn} onClick={() => setCrSubTab("form")}>
                        <Plus size={15} aria-hidden="true" /> Saisir un CR
                      </button>
                    </section>
                  ) : (
                    <section className={styles.weeksStack} aria-label="Historique des comptes rendus de culte">
                      {crCultes.map(cr => (
                        <article key={cr.id || cr.date_culte} className={styles.crHistoryCard}>
                          <div className={styles.crHistoryHead}>
                            <div>
                              <h3>{formatSundayLabel(cr.date_culte)}</h3>
                              <small>{cr.salle_reception ? `Salle : ${cr.salle_reception}` : "Salle non précisée"}</small>
                            </div>
                          </div>

                          <div className={styles.crMetricsRow}>
                            <span className={styles.crMetricChip}>Effectif <strong>{cr.effectif_global}</strong></span>
                            <span className={styles.crMetricChip}>Coordonnées <strong>{cr.avec_coordonnees}</strong></span>
                            <span className={styles.crMetricChip}>Sans église <strong>{cr.sans_eglise_locale}</strong></span>
                            <span className={styles.crMetricChip}>Lounge <strong>{cr.salon_lounge_effectif}</strong></span>
                            <span className={styles.crMetricChip}>Suivi <strong>{cr.souhait_suivi}</strong></span>
                            <span className={styles.crMetricChip}>PCNC <strong>{cr.souhait_pcnc}</strong></span>
                            <span className={styles.crMetricChip}>CDM <strong>{cr.cdm_souhait}</strong></span>
                          </div>

                          <div className={styles.crHistoryActions}>
                            <button type="button" className={styles.whatsappActionBtn} onClick={() => handleShareCrWhatsApp(cr)}>
                              <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                            </button>
                            <button type="button" className={styles.actionBtn} onClick={() => void handleCopyCrWhatsApp(cr)}>
                              <Copy size={14} aria-hidden="true" /> Copier
                            </button>
                            <button
                              type="button"
                              className={styles.actionBtn}
                              onClick={() => {
                                setCrDraft({ ...cr });
                                setCrSubTab("form");
                              }}
                            >
                              <Edit3 size={14} aria-hidden="true" /> Modifier
                            </button>
                            {cr.id && (
                              <button
                                type="button"
                                className={styles.dangerInlineBtn}
                                disabled={crDeletingId === cr.id}
                                onClick={() => void handleDeleteCrCulte(cr)}
                              >
                                {crDeletingId === cr.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} aria-hidden="true" />}
                                Supprimer
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </section>
                  )}
                </>
              );
            })()}
          </>
        )}

        <footer className={styles.footer}>
          Synchronisé en direct avec Poimén{churchName ? ` · ${churchName}` : ""}.
        </footer>
      </div>

      {/* Off-screen canonical 1120px A4 documents for lossless light-paper PDF/PNG exports */}
      {activePlanning && (
        <div className={styles.hiddenExportHost} aria-hidden="true">
          <PlanningDocument data={activePlanning} containerRef={exportPlanningRef} logoUrl={logoUrl} id="public-planning-export-host" />
        </div>
      )}
      {activePositionnement && (
        <div className={styles.hiddenExportHost} aria-hidden="true">
          <PositionnementDocument data={activePositionnement} containerRef={exportPositionRef} logoUrl={logoUrl} id="public-position-export-host" />
        </div>
      )}

      {toast && (
        <div className={styles.toast} role="status" aria-live="polite">
          <Check size={15} aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </main>
  );
}
