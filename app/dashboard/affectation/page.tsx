"use client";

import { Suspense, useRef, useState, useMemo, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { 
  Search, Plus, CheckCircle2, XCircle, X,
  Calendar, CalendarDays, CalendarClock, Check, MapPin, Mail, Phone, User as UserIcon,
  ChevronDown, Loader2, Pencil,
  Eye,
  ShieldCheck, UserCheck, UserMinus, Users, MessageSquare, MessageCircle, Bell, Share2, Copy,
  Home, RefreshCw, KeyRound, Lock, RotateCcw, ArrowRight
} from "lucide-react";
import { supabase, getFreshAccessToken } from "@/lib/supabase";
import { 
  autoAddLeaderToMembers, listIntegrationTeam, getIntegrationInvites, 
  conserveGuestAction, retireGuestAction, completeGuestFollowupAction,
  updateGuestRecordAction,
  createCounselorFollowupLinkAction,
  getCounselorFollowupLinkStatusAction,
  setCounselorFollowupLinkAccessAction,
  updateCounselorFollowupPinAction,
  type ConserveGuestPayload 
} from "@/app/actions/auth";
import { shortFollowupPortalUrl } from "@/lib/short-links";
import { getActiveContext, getActiveUserInfo } from "@/lib/client-session";
import { filterElapsedDateKeys } from "@/lib/date-utils";
import { getAssignmentPeriod, isAssignmentDate, type AssignmentShareDateBasis } from "@/lib/assignment-history";
import { assignedCounselorId, resolveAssignedCounselor } from "@/lib/counselor-assignment";
import { saveCounselorAssignment } from "@/lib/save-counselor-assignment";
import PoimenLoader from "@/components/brand/PoimenLoader";
import { DEFAULT_DISCIPLE_FAMILIES } from "@/lib/default-disciple-families";
import { FAMILY_SERVICE_FAMILIES } from "@/lib/family-service-families";
import {
  CHOSEN_LOCAL_CHURCH_TAG,
  formatChosenLocalChurchQuestion,
  formatChosenLocalChurchShort,
  hasChosenLocalChurch,
  hasReturnedToChurch,
  isGuestFidelized,
  loyaltyToday,
  loyaltyWindow,
  stripChosenLocalChurchMarker,
} from "@/lib/guest-loyalty";
import {
  addCalendarDays,
  clearClosedMetadataTags,
  defaultRetryDay,
  followupQueue,
  formatRetryBadge,
  hasToContactMarker,
  dismissRetry,
  readRetryDay,
  replaceFollowupNote,
  setRetryDay,
  setToContactMarker,
} from "@/lib/followup-queue";
import { PersonButton } from "@/components/experience/PersonPanel";
import { usePeopleView } from "@/lib/use-people-view";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import PeopleStatistics from "@/components/experience/PeopleStatistics";
import FamilyAssignment from "@/components/experience/FamilyAssignment";
import PeopleListToolbar from "@/components/experience/PeopleListToolbar";
import styles from "./Affectation.module.css";
import soulStyles from "./SoulsWorkspace.module.css";
import { FollowupDrawerNav, FollowupHeading, SoulListEmpty, SoulListRow, type DrawerTabItem } from "./SoulsWorkspace";
import shareStyles from "./AssignmentSharing.module.css";
import AssignmentPreview from "./AssignmentPreview";
import AssignmentHistory from "./AssignmentHistory";
import CustomDatePicker from "@/components/ui/CustomDatePicker";
import GuestRegistrationFields, { emptyGuestRegistration } from "@/components/invites/GuestRegistrationFields";
import formStyles from "@/components/invites/GuestRegistrationFields.module.css";
import CustomSelect from "@/components/ui/CustomSelect";
import CountryPickerModal from "@/components/ui/CountryPickerModal";
import CrCallCenterModal from "@/components/experience/CrCallCenterModal";
import ArrivalDateFilterModal from "@/components/experience/ArrivalDateFilterModal";
import GuestArrivalDetailsModal from "@/components/experience/GuestArrivalDetailsModal";
import QualifyGuestModal, { type RecontactGuestPayload } from "@/components/experience/QualifyGuestModal";
import RetireGuestModal, { type RetirePayload } from "@/components/experience/RetireGuestModal";
import TriageListView from "@/components/experience/TriageListView";
import CounselorCrWhatsAppModal from "@/components/experience/CounselorCrWhatsAppModal";
import CounselorNotificationWhatsAppModal from "@/components/experience/CounselorNotificationWhatsAppModal";
import GuestCellReferralModal from "@/components/cellules/GuestCellReferralModal";
import GuestCellReferralCard from "@/components/cellules/GuestCellReferralCard";
import { listGuestHouseCellReferrals } from "@/app/actions/cellules";
import {
  formatReminderTimestamp,
  getReminderEligibility,
  reminderHistoryKey,
  toGuestNotificationTarget,
  type GuestNotificationTarget
} from "@/lib/counselor-whatsapp-notifications";
import { useCounselorWhatsAppReminderLog } from "@/lib/use-counselor-whatsapp-reminder-log";

const formatWhatsAppPhone = (phone?: string): string | null => {
  if (!phone) return null;
  let cleaned = phone.replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) cleaned = cleaned.slice(1);
  else if (cleaned.startsWith("00")) cleaned = cleaned.slice(2);
  else if (cleaned.startsWith("0") && cleaned.length >= 9 && cleaned.length <= 10) {
    cleaned = `32${cleaned.slice(1)}`;
  }
  return cleaned.length >= 8 ? cleaned : null;
};

const formatDisplayDate = (d?: string) => {
  if (!d) return "—";
  try {
    const parts = d.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
    }
    return d;
  } catch {
    return d;
  }
};

const formatMessageDate = (d?: string) => {
  if (!d) return "date non précisée";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!match) return d;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const formatted = date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return date.getDate() === 1 ? formatted.replace(/^1 /, "1er ") : formatted;
};

const getLocalDateKey = (date: Date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0")
].join("-");

const getDefaultServiceSundayDate = () => {
  const sunday = new Date();
  sunday.setDate(sunday.getDate() - sunday.getDay());
  return getLocalDateKey(sunday);
};

const getDefaultAssignmentShareStartDate = () => {
  const today = new Date();
  const year = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  return `${year}-04-01`;
};

type AssignmentShareDates = { day: string; start: string; end: string };

const formatCounselorNames = (names: string[]) => {
  if (names.length <= 1) return names[0] || "aucun conseiller";
  return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
};

const getPcncStage = (g: Guest) => {
  if (g.terminePCNC) return { label: "Terminé", color: "var(--green)" };
  if (g.p301) return { label: "301", color: "var(--green)" };
  if (g.p201) return { label: "201", color: "var(--orange)" };
  if (g.p101) return { label: "101", color: "var(--sky)" };
  if (g.pcnc) return { label: "001", color: "var(--violet)" };
  if (g.interetFormation) return { label: "Intérêt", color: "var(--gold)" };
  return { label: "Non débuté", color: "var(--muted)" };
};



const initialsForGuest = ({ firstName, lastName }: { firstName?: string | null; lastName?: string | null }) =>
  `${firstName?.trim().charAt(0) ?? ""}${lastName?.trim().charAt(0) ?? ""}`.toLocaleUpperCase("fr-BE");

interface Guest {
  id: string;
  civility: string;
  lastName: string;
  firstName: string;
  age: string;
  phone: string;
  email: string;
  address: string;
  arrivalDate: string; 
  event: string;
  aps: boolean;
  localChurch: boolean;
  choisiNotreEglise?: boolean;
  autreEglise?: string;
  responsible: string;
  isInBergerie: boolean;
  status?: string; 
  attendance: Record<string, boolean>; 
  // Suivi Fields
  appelAbouti: boolean;
  groupeWhatsapp: boolean;
  prevuRevenir: boolean;
  estRevenuCulte: boolean;
  rencontreEffectuee: boolean;
  visiteDomicile: boolean;
  cocktailBienvenue: boolean;
  pcnc: boolean;
  p101: boolean;
  p201: boolean;
  p301: boolean;
  terminePCNC: boolean;
  baptemeEau: boolean;
  baptemeEsprit: boolean;
  veutServir: boolean;
  devenuStar: boolean;
  departementStar?: string;
  smsBienvenue: boolean;
  priere: boolean;
  interetEvenement: boolean;
  interetFormation: boolean;
  aEteInvite: boolean;
  origineInvitation?: string;
  parQui: string;
  interetCDM: boolean;
  integreCDM: boolean;
  cdmHostFirstName?: string;
  prierePartage: boolean;
  dansFamilleDisciple: boolean;
  interetBapteme: boolean;
  commentaire: string;
  commentaireSuivi: string;
  archived?: boolean;
  assigned_to?: string | null;
  assignedAt?: string;
  rawCommentaireSuivi?: string;
  lastCallAttemptAt?: string;
  church_id?: string | null;
  bergerie_id?: string | null;
  famille_disciple?: string;
  etatCivil?: string;
  souhaiteEtreContacte?: boolean;
  created_by?: string | null;
  piliers1?: boolean;
  piliers2?: boolean;
  piliers3?: boolean;
  piliers4?: boolean;
  termine12Piliers?: boolean;
  pays?: string;
  souhaitSuivi?: boolean;
  rdvPastoral?: boolean;
  neDecrochePas?: boolean;
  fauxNumero?: boolean;
  raisonEchec?: string;
  statutAffectation?: 'a_affecter' | 'en_attente_contact' | 'conserve' | 'sans_suite';
  motifRetrait?: string;
  retirePar?: string;
  retireAt?: string;
  suiviTermine?: boolean;
  toContactAgain?: boolean;
  retryOn?: string | null;
}

const MOCK_RESPONSIBLES = ["Non assigné"];
const STATUS_OPTIONS = ["Brebi", "Faiseur de Disciple", "Responsable", "Second", "Berger"];
function mapDbGuestToGuest(g: any): Guest {
  const isAssigned = Boolean(g.assigned_to || (g.responsible && g.responsible !== "Non assigné" && g.responsible.trim() !== ""));
  const rawStatut = (g.statut_affectation as any) || g.commentaire_suivi?.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const motifRetrait = g.motif_retrait || g.commentaire_suivi?.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim() || g.raison_echec || "";
  const hadPastFollowup = rawStatut === 'sans_suite' || rawStatut === 'conserve' || Boolean(g.appel_abouti) || Boolean(g.statut_affectation && g.statut_affectation !== 'a_affecter');
  const isFreshUnassigned = !isAssigned && !hadPastFollowup;
  const normalizedStatut = (() => {
    if (rawStatut === 'sans_suite') return 'sans_suite';
    if (rawStatut === 'conserve' || (isAssigned && !isFreshUnassigned && Boolean(g.appel_abouti))) return 'conserve';
    if (isAssigned) return 'en_attente_contact';
    return 'a_affecter';
  })() as 'a_affecter' | 'en_attente_contact' | 'conserve' | 'sans_suite';
  const rawCommentStr = typeof g.commentaire_suivi === "string" ? g.commentaire_suivi : "";

  return {
    id: g.id,
    civility: g.civility,
    firstName: g.first_name,
    lastName: g.last_name,
    age: g.age,
    phone: g.phone,
    email: g.email,
    address: g.address,
    arrivalDate: g.arrival_date,
    event: g.event,
    aps: g.aps,
    localChurch: g.local_church,
    choisiNotreEglise: hasChosenLocalChurch(g),
    autreEglise: g.autre_eglise 
      || (g.commentaire_suivi?.match(/\[(?:Autre église|Église d'origine|AUTRE_EGLISE)\s*:\s*([^\]]+)\]/i)?.[1]?.trim())
      || (g.commentaire?.match(/\[(?:Autre église|Église d'origine|AUTRE_EGLISE)\s*:\s*([^\]]+)\]/i)?.[1]?.trim() || ""),
    responsible: g.responsible,
    isInBergerie: g.is_in_bergerie,
    status: g.status,
    attendance: g.attendance || {},
    appelAbouti: isFreshUnassigned ? false : Boolean(g.appel_abouti),
    groupeWhatsapp: isFreshUnassigned ? false : Boolean(g.groupe_whatsapp),
    prevuRevenir: isFreshUnassigned ? false : Boolean(g.prevu_revenir),
    estRevenuCulte: Boolean(g.est_revenu_culte),
    rencontreEffectuee: isFreshUnassigned ? false : Boolean(g.rencontre_effectuee),
    visiteDomicile: isFreshUnassigned ? false : Boolean(g.visite_domicile),
    cocktailBienvenue: isFreshUnassigned ? false : Boolean(g.cocktail_bienvenue),
    pcnc: isFreshUnassigned ? false : Boolean(g.pcnc),
    p101: isFreshUnassigned ? false : Boolean(g.p101),
    p201: isFreshUnassigned ? false : Boolean(g.p201),
    p301: isFreshUnassigned ? false : Boolean(g.p301),
    terminePCNC: isFreshUnassigned ? false : Boolean(g.termine_pcnc),
    baptemeEau: isFreshUnassigned ? false : Boolean(g.bapteme_eau),
    baptemeEsprit: isFreshUnassigned ? false : Boolean(g.bapteme_esprit),
    veutServir: isFreshUnassigned ? false : Boolean(g.veut_servir),
    devenuStar: isFreshUnassigned ? false : Boolean(g.devenu_star),
    departementStar: isFreshUnassigned ? "" : (g.departement_star || ""),
    smsBienvenue: g.sms_bienvenue || false,
    priere: g.priere || false,
    interetEvenement: g.interet_evenement || false,
    interetFormation: g.interet_formation || false,
    aEteInvite: g.a_ete_invite || false,
    origineInvitation: g.origine_invitation || g.commentaire?.match(/\[Origine invitation:\s*([^\]]+)\]/i)?.[1]?.trim() || "",
    parQui: g.par_qui || "",
    interetCDM: isFreshUnassigned ? false : Boolean(g.interet_cdm),
    integreCDM: isFreshUnassigned ? false : Boolean(g.integre_cdm),
    cdmHostFirstName: g.prenom_hote_cdm || (g.commentaire_suivi?.match(/\[HOTE_CDM:\s*([^\]]+)\]/i)?.[1]?.trim() || ""),
    prierePartage: isFreshUnassigned ? false : Boolean(g.priere_partage),
    dansFamilleDisciple: isFreshUnassigned ? false : Boolean(g.dans_famille_disciple),
    interetBapteme: g.interet_bapteme || false,
    commentaire: g.commentaire || "",
    commentaireSuivi: isFreshUnassigned ? "" : stripChosenLocalChurchMarker((g.commentaire_suivi || "")
      .replace(/\[[A-Za-z0-9_]+:[^\]]*\]\s*/gi, "")
      .replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS|A_CONTACTER)\]\s*/gi, "")
      .replace(/Retir[ée] directement depuis l'onglet Mes [âa]mes\s*/gi, "")
      .trim()),
    raisonEchec: isFreshUnassigned ? "" : (g.raison_echec || (g.commentaire_suivi?.match(/\[RAISON_ECHEC:\s*([^\]]+)\]/i)?.[1]?.trim() || "")),
    piliers1: isFreshUnassigned ? false : (g.piliers_1 ?? false),
    piliers2: isFreshUnassigned ? false : (g.piliers_2 ?? false),
    piliers3: isFreshUnassigned ? false : (g.piliers_3 ?? false),
    piliers4: isFreshUnassigned ? false : (g.piliers_4 ?? false),
    termine12Piliers: isFreshUnassigned ? false : (g.termine_12_piliers ?? false),
    pays: g.pays || (g.commentaire?.match(/\[(?:Pays de résidence|Pays)\s*:\s*([^\]]+)\]/i)?.[1]?.trim() || ""),
    souhaitSuivi: isFreshUnassigned ? false : (g.souhait_suivi ?? false),
    rdvPastoral: isFreshUnassigned ? false : (g.rdv_pastoral ?? false),
    neDecrochePas: isFreshUnassigned ? false : Boolean(g.ne_decroche_pas || /\[NE_DECROCHE_PAS\]/i.test(g.commentaire_suivi || "")),
    fauxNumero: isFreshUnassigned ? false : Boolean(g.faux_numero || /\[FAUX_NUMERO\]/i.test(g.commentaire_suivi || "")),
    assigned_to: g.assigned_to,
    assignedAt: g.assigned_at || undefined,
    rawCommentaireSuivi: g.commentaire_suivi || "",
    lastCallAttemptAt: g.commentaire_suivi?.match(/\[TENTATIVE:([^\]]+)\]/g)?.at(-1)?.slice(11, -1),
    church_id: g.church_id,
    bergerie_id: g.bergerie_id,
    famille_disciple: g.famille_disciple || "AUCUNE",
    etatCivil: g.etat_civil,
    souhaiteEtreContacte: g.souhaite_etre_contacte,
    archived: g.archived || false,
    created_by: g.created_by,
    statutAffectation: normalizedStatut,
    motifRetrait,
    retirePar: g.retire_par || (g.commentaire_suivi?.match(/\[RETIRE_PAR:\s*([^\]]+)\]/i)?.[1]?.trim() || ""),
    retireAt: g.retire_at || (g.commentaire_suivi?.match(/\[RETIRE_AT:\s*([^\]]+)\]/i)?.[1]?.trim() || ""),
    suiviTermine: motifRetrait === "suivi_termine",
    toContactAgain: normalizedStatut !== "sans_suite" && !isFreshUnassigned && hasToContactMarker(rawCommentStr),
    retryOn: normalizedStatut === "sans_suite" || isFreshUnassigned
      ? null
      : readRetryDay(rawCommentStr, normalizedStatut === "conserve")
  };
}

export type ViewTab = 'unassigned' | 'my_assignments' | 'my_retries' | 'my_souls' | 'my_closed' | 'my_fidelized' | 'all_souls' | 'assignments' | 'reminders' | 'completed' | 'retired' | 'stats';

function AffectationPage() {
  const { notify, confirm } = useFeedback();
  const saveLock = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [completedSearch, setCompletedSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  useEffect(() => { if (isAddModalOpen) setFormError(""); }, [isAddModalOpen]);
  const [isCountryModalOpen, setIsCountryModalOpen] = useState(false);
  const [isCrModalOpen, setIsCrModalOpen] = useState(false);
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const searchParams = useSearchParams();
  const [currentView, setCurrentView] = useState<ViewTab>('my_souls');
  const [assignmentSection, setAssignmentSection] = useState<"history" | "share">("share");

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (!tab) return;
    if (tab === "history") {
      setCurrentView("assignments");
      setAssignmentSection("history");
    } else if (tab === "share") {
      setCurrentView("assignments");
      setAssignmentSection("share");
    } else if (["unassigned", "my_assignments", "my_souls", "all_souls", "assignments", "reminders", "completed", "retired"].includes(tab)) {
      setCurrentView(tab as ViewTab);
    }
  }, [searchParams]);
  const [assignmentShareMode, setAssignmentShareMode] = useState<"date" | "range">("date");
  const [shareAudience, setShareAudience] = useState<"counselors" | "followup" | "family">("counselors");
  const [followupPinCode, setFollowupPinCode] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));
  const [followupShareUrl, setFollowupShareUrl] = useState("");
  const [followupSharePin, setFollowupSharePin] = useState("");
  const [followupShareError, setFollowupShareError] = useState("");
  const [isCreatingFollowupShare, setIsCreatingFollowupShare] = useState(false);
  const [isTogglingFollowupAccess, setIsTogglingFollowupAccess] = useState(false);
  const [activeFollowupLinkMeta, setActiveFollowupLinkMeta] = useState<{
    exists: boolean;
    active: boolean;
    revokedAt?: string | null;
    lastUsedAt?: string | null;
  } | null>(null);
  const [assignmentDateBasis, setAssignmentDateBasis] = useState<AssignmentShareDateBasis>("arrival");
  const [shareMyAssignments, setShareMyAssignments] = useState(false);
  const [assignmentShareDates, setAssignmentShareDates] = useState<Record<AssignmentShareDateBasis, AssignmentShareDates>>(() => ({
    arrival: { day: "", start: getDefaultAssignmentShareStartDate(), end: getLocalDateKey(new Date()) },
    assignment: { day: "", start: "", end: "" },
  }));
  const [assignmentLink, setAssignmentLink] = useState<{ key: string; url?: string; expiresAt?: string; error?: string } | null>(null);
  const activeAssignmentShare = useRef("");
  const [assignmentPreview, setAssignmentPreview] = useState<{ key: string; guests?: Guest[]; error?: string } | null>(null);
  const [assignmentPreviewRevision, setAssignmentPreviewRevision] = useState(0);
  const [isCreatingAssignmentShare, setIsCreatingAssignmentShare] = useState(false);
  const [familyServiceShareDate, setFamilyServiceShareDate] = useState(getDefaultServiceSundayDate);
  const [familyServiceShareFamilyName, setFamilyServiceShareFamilyName] = useState("");
  const [familyServiceShareUrl, setFamilyServiceShareUrl] = useState("");
  const [familyServiceShareExpiresAt, setFamilyServiceShareExpiresAt] = useState("");
  const [familyServiceShareError, setFamilyServiceShareError] = useState("");
  const [isCreatingFamilyServiceShare, setIsCreatingFamilyServiceShare] = useState(false);
  const [familyServiceHiddenGuestIds, setFamilyServiceHiddenGuestIds] = useState<string[]>([]);
  const dates = assignmentShareDates[assignmentDateBasis];
  const assignmentShareFromDate = assignmentShareMode === "date" ? dates.day : dates.start;
  const assignmentShareThroughDate = assignmentShareMode === "date" ? dates.day : dates.end;
  const assignmentDateLabel = assignmentDateBasis === "assignment" ? "Date d’affectation" : "Date d’arrivée";
  const assignmentDateSubject = assignmentDateBasis === "assignment" ? "d’affectation" : "d’arrivée";
  const assignmentShareOnlyMine = assignmentDateBasis === "assignment" && shareMyAssignments;
  const isMySouls = currentView === "my_souls";

  const viewTitle: Record<ViewTab, string> = {
    unassigned: "À affecter",
    my_assignments: "À contacter",
    my_retries: "À recontacter",
    my_souls: "En suivi",
    my_closed: "Terminés",
    my_fidelized: "Mes fidélisés",
    all_souls: "Suivi de l’équipe",
    assignments: assignmentSection === "history" ? "Historique des affectations" : "Partager les affectations",
    reminders: "Relances WhatsApp",
    completed: "Fidélisés",
    retired: "Sans suite",
    stats: "Statistiques",
  };
  const [selectedArrivalGuest, setSelectedArrivalGuest] = useState<Guest | null>(null);
  const [qualifyingGuest, setQualifyingGuest] = useState<Guest | null>(null);
  const [retiringGuest, setRetiringGuest] = useState<Guest | null>(null);
  const [cdmHostPromptGuestId, setCdmHostPromptGuestId] = useState<string | null>(null);
  const [cdmHostFirstNameDraft, setCdmHostFirstNameDraft] = useState("");
  const [cdmHostError, setCdmHostError] = useState("");
  const [isSavingCdmHost, setIsSavingCdmHost] = useState(false);
  const [cellReferralGuest, setCellReferralGuest] = useState<Guest | null>(null);
  const [cellReferrals, setCellReferrals] = useState<Record<string, { cellId: string; cellName: string; status: string }>>({});
  const [starDepartmentPromptGuestId, setStarDepartmentPromptGuestId] = useState<string | null>(null);
  const [starDepartmentDraft, setStarDepartmentDraft] = useState("");
  const [starDepartmentError, setStarDepartmentError] = useState("");
  const [isSavingStarDepartment, setIsSavingStarDepartment] = useState(false);
  // Table mode removed per user request
  const [showTableDetails, setShowTableDetails] = useState(false);
  const [arrivalDatesFilter, setArrivalDatesFilter] = useState<string[]>([]);
  const [isArrivalDateModalOpen, setIsArrivalDateModalOpen] = useState(false);
  const [arrivalMonth, setArrivalMonth] = useState<string>("all");
  const [arrivalYear, setArrivalYear] = useState<string>("all");
  const [crWhatsAppGuest, setCrWhatsAppGuest] = useState<Guest | null>(null);
  const [isCrWhatsAppOpen, setIsCrWhatsAppOpen] = useState(false);

  const handleOpenCrWhatsApp = (guest?: Guest | null) => {
    setCrWhatsAppGuest(guest || null);
    setIsCrWhatsAppOpen(true);
  };
  const [localChurchFilter, setLocalChurchFilter] = useState<string>("all");
  const [familyFilter, setFamilyFilter] = useState<string>("all");
  const [selectedCounselorFilter, setSelectedCounselorFilter] = useState<string>("all");
  const [userRole, setUserRole] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const info = getActiveUserInfo();
    if (info?.role) return info.role;
    try {
      const s = localStorage.getItem("poimen_user_info");
      return s ? JSON.parse(s)?.role || null : null;
    } catch { return null; }
  });
  const userRoleClean = useMemo(() => (userRole || "").toLowerCase().trim(), [userRole]);
  const [userName, setUserName] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const info = getActiveUserInfo();
    if (info?.firstName || info?.lastName) {
      return [info.firstName, info.lastName].filter(Boolean).join(" ");
    }
    try {
      const s = localStorage.getItem("poimen_user_info");
      if (s) {
        const parsed = JSON.parse(s);
        return [parsed.firstName, parsed.lastName].filter(Boolean).join(" ") || null;
      }
      return null;
    } catch { return null; }
  });
  const [userId, setUserId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const info = getActiveUserInfo();
    if (info?.id) return info.id;
    try {
      const s = localStorage.getItem("poimen_user_info");
      return s ? JSON.parse(s)?.id || null : null;
    } catch { return null; }
  });
  const [churchId, setChurchId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const info = getActiveUserInfo();
    if (info?.church_id) return info.church_id;
    const ctx = getActiveContext();
    if (ctx?.church_id) return ctx.church_id;
    try {
      const s = localStorage.getItem("selected_church");
      return s ? JSON.parse(s)?.id || null : null;
    } catch { return null; }
  });
  const [churchName, setChurchName] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      const s = localStorage.getItem("selected_church");
      return s ? JSON.parse(s)?.name || "" : "";
    } catch { return ""; }
  });

  useEffect(() => {
    if (!churchId || churchName) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.from("churches").select("name").eq("id", churchId).maybeSingle();
        if (!cancelled && data?.name) setChurchName(data.name);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [churchId, churchName]);
  const chosenLocalChurchQuestion = useMemo(() => formatChosenLocalChurchQuestion(churchName), [churchName]);
  const chosenLocalChurchShort = useMemo(() => formatChosenLocalChurchShort(churchName), [churchName]);

  useEffect(() => {
    if (!churchId || currentView !== "assignments" || assignmentSection !== "share" || shareAudience !== "followup") return;
    let cancelled = false;
    const storageKey = `poimen_followup_share_v2_${churchId}`;
    let localToken = "";
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.token === "string" && parsed.token.trim()) {
          localToken = parsed.token.trim();
          setFollowupShareUrl(shortFollowupPortalUrl(localToken, window.location.origin));
        }
        if (typeof parsed?.pin === "string" && parsed.pin.trim()) {
          setFollowupSharePin(parsed.pin.trim());
        }
      }
    } catch {
      // Ignore storage errors.
    }

    (async () => {
      try {
        const token = await getFreshAccessToken();
        let res = await getCounselorFollowupLinkStatusAction(churchId, token, localToken || undefined);
        if (!res.success && /non authentifi/i.test(res.error || "")) {
          const refreshed = await getFreshAccessToken(true);
          if (refreshed) res = await getCounselorFollowupLinkStatusAction(churchId, refreshed, localToken || undefined);
        }
        if (!cancelled && res.success) {
          setActiveFollowupLinkMeta({
            exists: res.exists,
            active: res.active,
            revokedAt: res.revokedAt,
            lastUsedAt: res.lastUsedAt,
          });
          if (res.token) {
            setFollowupShareUrl(shortFollowupPortalUrl(res.token, window.location.origin));
            try {
              const prevRaw = localStorage.getItem(storageKey);
              const prev = prevRaw ? JSON.parse(prevRaw) : {};
              localStorage.setItem(storageKey, JSON.stringify({ ...prev, token: res.token }));
            } catch {
              // Ignore storage errors.
            }
          } else if (!res.exists) {
            setFollowupShareUrl("");
            setFollowupSharePin("");
          }
        }
      } catch {
        if (!cancelled) setActiveFollowupLinkMeta(null);
      }
    })();
    return () => { cancelled = true; };
  }, [churchId, currentView, assignmentSection, shareAudience]);
  const reminderLog = useCounselorWhatsAppReminderLog(churchId);
  const [cellSyncedAttendance, setCellSyncedAttendance] = useState<Record<string, string[]>>({});
  const cellSyncedAttendanceRef = useRef<Record<string, string[]>>({});

  const mergeSyncedAttendance = (list: Guest[], syncedMap: Record<string, string[]>) => {
    if (!Object.keys(syncedMap).length) return list;
    return list.map(g => {
      const dates = syncedMap[g.id];
      if (!dates?.length) return g;
      const missing = dates.filter(d => !g.attendance?.[d]);
      if (!missing.length) return g;
      const nextAtt = { ...(g.attendance || {}) };
      for (const d of missing) nextAtt[d] = true;
      return { ...g, attendance: nextAtt };
    });
  };

  const [familyId, setFamilyId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const ctx = getActiveContext();
    if (ctx?.context_type === "integration") return null;
    try {
      const s = localStorage.getItem("selected_family");
      return s ? JSON.parse(s)?.id || null : null;
    } catch { return null; }
  });
  const [loading, setLoading] = useState(true);
  const [guests, setGuests] = useState<Guest[]>([]);

  const hasAssignmentShareDates = isAssignmentDate(assignmentShareFromDate) && isAssignmentDate(assignmentShareThroughDate) && assignmentShareFromDate <= assignmentShareThroughDate;
  const assignmentShareKey = `${churchId}/${userId}/${assignmentDateBasis}/${assignmentShareFromDate}/${assignmentShareThroughDate}/${assignmentShareOnlyMine}`;
  const previewKey = `${assignmentShareKey}/${assignmentPreviewRevision}`;
  const sharingAssignments = currentView === "assignments" && assignmentSection === "share" && shareAudience === "counselors";
  const currentPreview = assignmentPreview?.key === previewKey ? assignmentPreview : null;
  const currentLink = assignmentLink?.key === assignmentShareKey ? assignmentLink : null;
  const assignmentShareUrl = currentLink?.url ?? "";
  const assignmentShareExpiresAt = currentLink?.expiresAt ?? "";
  const assignmentShareError = currentLink?.error ?? "";
  const assignmentPreviewLoading = hasAssignmentShareDates && (!currentPreview || (!currentPreview.guests && !currentPreview.error && loading));

  useEffect(() => {
    const refresh = () => setAssignmentPreviewRevision(value => value + 1);
    window.addEventListener("poimen:soul-updated", refresh);
    return () => window.removeEventListener("poimen:soul-updated", refresh);
  }, []);

  useEffect(() => {
    activeAssignmentShare.current = sharingAssignments ? assignmentShareKey : "";
    return () => { activeAssignmentShare.current = ""; };
  }, [assignmentShareKey, sharingAssignments]);

  useEffect(() => {
    if (!churchId || !sharingAssignments || !hasAssignmentShareDates) return;
    let active = true;

    async function loadPreview() {
      const results: Guest[] = [];
      const pageSize = 500;
      let afterId: string | undefined;
      while (active) {
        const query = supabase.rpc("preview_assignment_share", {
          p_church_id: churchId,
          p_start_date: assignmentShareFromDate,
          p_end_date: assignmentShareThroughDate,
          p_date_basis: assignmentDateBasis,
          p_only_mine: assignmentShareOnlyMine,
        }).order("id").limit(pageSize);
        const { data, error } = await (afterId ? query.gt("id", afterId) : query);
        if (!active) return;
        if (error) {
          if (error.code === "PGRST202" && assignmentDateBasis === "arrival") {
            setAssignmentPreview({ key: previewKey });
            return;
          }
          if (error.code === "PGRST202") {
            setAssignmentPreview({ key: previewKey, error: "Le partage par date d’affectation sera disponible après la mise à jour de la base de données." });
            return;
          }
          throw error;
        }
        const page = data || [];
        results.push(...page.map(mapDbGuestToGuest));
        if (page.length < pageSize) {
          setAssignmentPreview({ key: previewKey, guests: results });
          return;
        }
        afterId = page[page.length - 1].id;
      }
    }

    void loadPreview().catch(() => {
      if (active) setAssignmentPreview({ key: previewKey, error: "Impossible de charger l’aperçu des affectations." });
    });
    return () => { active = false; };
  }, [assignmentDateBasis, assignmentShareOnlyMine, assignmentShareFromDate, assignmentShareThroughDate, churchId, hasAssignmentShareDates, previewKey, sharingAssignments]);

  useEffect(() => {
    if (!churchId) return;
    let cancelled = false;
    const refreshCellSync = () => {
      void listGuestHouseCellReferrals(churchId).then(res => {
        if (cancelled || !res.success) return;
        setCellReferrals(res.referrals || {});
        const synced = res.syncedAttendance || {};
        cellSyncedAttendanceRef.current = synced;
        setCellSyncedAttendance(synced);
        if (Object.keys(synced).length > 0) {
          setGuests(prev => mergeSyncedAttendance(prev, synced));
        }
      }).catch(() => {});
    };
    refreshCellSync();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshCellSync();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [churchId]);
  const personView = usePeopleView(guests);
  const { createRequested, acknowledgeCreate } = personView;
  const handledCreateParamRef = useRef(false);
  useEffect(() => {
    if (!createRequested) {
      handledCreateParamRef.current = false;
      return;
    }
    if (loading || handledCreateParamRef.current) return;
    handledCreateParamRef.current = true;
    setNewGuest({ ...emptyGuestRegistration(), responsible: "Non assigné" });
    setEditingGuestId(null);
    setIsAddModalOpen(true);
    acknowledgeCreate();
  }, [createRequested, loading, acknowledgeCreate]);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving && !isCountryModalOpen) {
        setIsAddModalOpen(false);
        setEditingGuestId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAddModalOpen, isSaving, isCountryModalOpen]);
  const [responsibles, setResponsibles] = useState<string[]>(["Non assigné"]);
  const [isConseiller, setIsConseiller] = useState(() => {
    if (typeof window === "undefined") return false;
    const info = getActiveUserInfo();
    const rLower = (info?.role || "").toLowerCase().trim();
    return info?.isConseiller === true || rLower === "integration_conseiller" || rLower === "conseiller";
  });
  const [canDispatchAll, setCanDispatchAll] = useState(() => {
    if (typeof window === "undefined") return false;
    const info = getActiveUserInfo();
    return Boolean(info?.canDispatchAll || (info as any)?.metadata?.can_dispatch_all);
  });
  const [counselors, setCounselors] = useState<{ id: string; display_name: string; email: string; phone?: string }[]>([]);
  const selectedCounselorObj = useMemo(() => {
    if (selectedCounselorFilter === "all") return null;
    return counselors.find(c => c.id === selectedCounselorFilter) || null;
  }, [counselors, selectedCounselorFilter]);
  const selectedCounselorGuests = useMemo(() => (
    selectedCounselorObj ? guests.filter(guest => assignedCounselorId(guest, counselors) === selectedCounselorObj.id) : []
  ), [guests, counselors, selectedCounselorObj]);
  const selectedCounselorReminderCount = useMemo(() => {
    if (!selectedCounselorObj || reminderLog.loading) return 0;
    return selectedCounselorGuests.filter(guest =>
      getReminderEligibility(toGuestNotificationTarget({
        ...guest,
        lastReminderSentAt: reminderLog.latestByGuestAndCounselor[reminderHistoryKey(guest.id, selectedCounselorObj.id)]
      })).eligible
    ).length;
  }, [selectedCounselorGuests, selectedCounselorObj, reminderLog.latestByGuestAndCounselor, reminderLog.loading]);
  const selectedCounselorAssignmentCount = useMemo(() => {
    return selectedCounselorGuests.filter(guest =>
      !guest.suiviTermine && !guest.appelAbouti && guest.statutAffectation !== "conserve" && guest.statutAffectation !== "sans_suite").length;
  }, [selectedCounselorGuests]);

  // WhatsApp message modal state. Its type is fixed by the action that opened it.
  const [counselorWhatsAppState, setCounselorWhatsAppState] = useState<{
    isOpen: boolean;
    counselor: { id?: string; name: string; phone?: string; email?: string } | null;
    guests: GuestNotificationTarget[];
    initialType: "assignment" | "reminder";
  }>({
    isOpen: false,
    counselor: null,
    guests: [],
    initialType: "assignment"
  });

  const handleOpenCounselorWhatsApp = (
    guest: any,
    counselor: { id: string; display_name: string; email: string; phone?: string },
    type: "assignment" | "reminder"
  ) => {
    const target = toGuestNotificationTarget({
      ...guest,
      lastReminderSentAt: reminderLog.latestByGuestAndCounselor[reminderHistoryKey(guest.id, counselor.id)],
      lastReminderSentBy: reminderLog.latestActorByGuestAndCounselor[reminderHistoryKey(guest.id, counselor.id)]
    });
    if (type === "reminder") {
      if (!counselor.id) {
        notify("Aucun profil conseiller associé à cette affectation : le rappel ne peut pas être suivi.");
        return;
      }
      const readiness = getReminderEligibility(target);
      if (!readiness.eligible) {
        notify(readiness.reason || "Ce rappel n'est pas encore disponible.");
        return;
      }
    }
    setCounselorWhatsAppState({
      isOpen: true,
      counselor: {
        id: counselor.id,
        name: counselor.display_name || counselor.email,
        phone: counselor.phone || "",
        email: counselor.email
      },
      guests: [target],
      initialType: type
    });
  };

  const handleOpenBulkCounselorWhatsApp = (
    counselor: { id: string; display_name: string; email: string; phone?: string },
    type: "assignment" | "reminder" = "reminder"
  ) => {
    const assignedGuests = guests.filter(guest => assignedCounselorId(guest, counselors) === counselor.id);
    const counselorGuests = type === "assignment"
      ? assignedGuests.filter(g => !g.suiviTermine && !g.appelAbouti && g.statutAffectation !== "conserve" && g.statutAffectation !== "sans_suite")
      : assignedGuests;

    setCounselorWhatsAppState({
      isOpen: true,
      counselor: {
        id: counselor.id,
        name: counselor.display_name || counselor.email,
        phone: counselor.phone || "",
        email: counselor.email
      },
      guests: counselorGuests.map(g => toGuestNotificationTarget({
        ...g,
        lastReminderSentAt: reminderLog.latestByGuestAndCounselor[reminderHistoryKey(g.id, counselor.id)],
        lastReminderSentBy: reminderLog.latestActorByGuestAndCounselor[reminderHistoryKey(g.id, counselor.id)]
      })),
      initialType: type
    });
  };

  const handleRecordWhatsAppReminderSent = async (guestIds: string[], counselorId: string) => {
    const result = await reminderLog.recordSent({ guestIds, counselorId, actorId: userId || "", actorName: userName || undefined });
    if (!result.success) notify(`Le rappel n'a pas pu être inscrit dans l'historique : ${result.error}`);
    return result;
  };

  const chooseAssignmentDateBasis = (basis: AssignmentShareDateBasis) => {
    setAssignmentDateBasis(basis);
    if (basis === "assignment") {
      const { fromDate: today } = getAssignmentPeriod("today");
      setAssignmentShareDates(previous => {
        const { day, start, end } = previous.assignment;
        return { ...previous, assignment: { day: day || today, start: start || today, end: end || today } };
      });
    }
  };

  const updateAssignmentShareDates = (updates: Partial<AssignmentShareDates>) => {
    setAssignmentShareDates(previous => ({ ...previous, [assignmentDateBasis]: { ...previous[assignmentDateBasis], ...updates } }));
  };

  const handleCreateFollowupShare = async (forceInitPermanent = false) => {
    if (!churchId || isCreatingFollowupShare) return;
    const cleanPin = followupPinCode.replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(cleanPin)) {
      setFollowupShareError("Saisissez un code PIN à 4 chiffres (ex. 4829).");
      return;
    }
    setIsCreatingFollowupShare(true);
    setFollowupShareError("");
    const storageKey = `poimen_followup_share_v2_${churchId}`;
    const existingToken = followupShareUrl.includes("#") ? followupShareUrl.split("#")[1] : "";
    try {
      const accessToken = await getFreshAccessToken();
      const shouldCreate = forceInitPermanent || !activeFollowupLinkMeta?.exists;
      const runCall = (tok?: string) =>
        shouldCreate
          ? createCounselorFollowupLinkAction({ churchId, pinCode: cleanPin, accessToken: tok })
          : updateCounselorFollowupPinAction({ churchId, pinCode: cleanPin, accessToken: tok, knownToken: existingToken || undefined });

      let res = await runCall(accessToken);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) res = await runCall(refreshed);
      }
      if (!res.success) {
        setFollowupShareError(res.error || "Impossible de mettre à jour le lien de suivi.");
        notify(res.error || "Impossible de mettre à jour le lien de suivi.");
        return;
      }
      const nextToken = res.token || existingToken;
      const shareUrl = nextToken ? shortFollowupPortalUrl(nextToken, window.location.origin) : "";
      if (shareUrl) setFollowupShareUrl(shareUrl);
      setFollowupSharePin(cleanPin);
      try {
        localStorage.setItem(storageKey, JSON.stringify({ token: nextToken, pin: cleanPin }));
      } catch {
        // Ignore storage errors.
      }
      setActiveFollowupLinkMeta(prev => ({
        exists: true,
        active: res.active,
        revokedAt: res.active ? null : (prev?.revokedAt ?? null),
        lastUsedAt: prev?.lastUsedAt ?? null,
      }));
      if (res.updatedPinOnly) {
        notify(`Code PIN mis à jour (${cleanPin}). Le lien reste identique.`);
      } else if (shareUrl) {
        try {
          await navigator.clipboard.writeText(shareUrl);
          notify(`Lien de suivi activé et copié (PIN : ${cleanPin}).`);
        } catch {
          notify(`Lien de suivi activé (PIN : ${cleanPin}).`);
        }
      }
    } catch (error) {
      console.error("[FollowupShare] update failed:", error);
      const message = error instanceof Error && error.message ? error.message : "Erreur inattendue.";
      const friendlyMessage = `Impossible de mettre à jour le lien de suivi (${message}).`;
      setFollowupShareError(friendlyMessage);
      notify(friendlyMessage);
    } finally {
      setIsCreatingFollowupShare(false);
    }
  };

  const handleToggleFollowupAccess = async (enable: boolean) => {
    if (!churchId || isTogglingFollowupAccess) return;
    if (!enable) {
      const ok = await confirm(
        "Couper l’accès au lien de suivi ? Les conseillers ne pourront plus l’ouvrir tant que vous ne redonnerez pas l’accès.",
        { title: "Couper l’accès au lien", confirmLabel: "Couper l’accès", tone: "danger" }
      );
      if (!ok) return;
    }
    setIsTogglingFollowupAccess(true);
    try {
      const accessToken = await getFreshAccessToken();
      let res = await setCounselorFollowupLinkAccessAction({ churchId, enabled: enable, accessToken });
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) {
          res = await setCounselorFollowupLinkAccessAction({ churchId, enabled: enable, accessToken: refreshed });
        }
      }
      if (!res.success) {
        notify(res.error || (enable ? "Impossible de rétablir l’accès." : "Impossible de couper l’accès."));
        return;
      }
      setActiveFollowupLinkMeta({
        exists: res.exists,
        active: res.active,
        revokedAt: res.revokedAt,
        lastUsedAt: res.lastUsedAt,
      });
      notify(enable ? "L’accès au lien de suivi est rétabli." : "L’accès au lien de suivi est coupé.");
    } catch {
      notify(enable ? "Impossible de rétablir l’accès. Réessayez." : "Impossible de couper l’accès. Réessayez.");
    } finally {
      setIsTogglingFollowupAccess(false);
    }
  };

  const handleCreateAssignmentShare = async () => {
    if (!churchId || !hasAssignmentShareDates || assignmentPreviewLoading || currentPreview?.error || isCreatingAssignmentShare) return;
    const key = assignmentShareKey;
    setIsCreatingAssignmentShare(true);
    setAssignmentLink(null);
    try {
      const randomBytes = crypto.getRandomValues(new Uint8Array(16));
      const binaryToken = Array.from(randomBytes, byte => String.fromCharCode(byte)).join("");
      const token = btoa(binaryToken).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const hashHex = async (value: string) => {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      };
      // The database RPC expects a 64-character token; derive it from the compact link token.
      const rpcToken = await hashHex(token);
      const tokenHash = await hashHex(rpcToken);
      const { data, error } = await supabase.rpc("create_assignment_share_link", {
        p_church_id: churchId,
        p_start_date: assignmentShareFromDate,
        p_end_date: assignmentShareThroughDate,
        p_token_hash: tokenHash,
        ...(assignmentDateBasis === "assignment" ? { p_date_basis: assignmentDateBasis, p_only_mine: assignmentShareOnlyMine } : {}),
      });
      if (error) throw error;

      const result = (Array.isArray(data) ? data[0] : data) as { expires_at?: string } | null;
      const shareUrl = `${new URL("/a", window.location.origin).toString()}#${token}`;
      if (activeAssignmentShare.current !== key) return;
      setAssignmentLink({ key, url: shareUrl, expiresAt: result?.expires_at });
      try {
        await navigator.clipboard.writeText(shareUrl);
        notify("Lien créé et copié. Il reste valable 30 jours.");
      } catch {
        notify("Lien créé. Copiez-le depuis le champ affiché ; il reste valable 30 jours.");
      }
    } catch (error) {
      if (activeAssignmentShare.current !== key) return;
      const info = error as { message?: string; code?: string } | null;
      const message = info?.message || "Erreur inconnue";
      const isMissingMigration = info?.code === "PGRST202" || /schema cache|create_assignment_share_link.*(not found|does not exist)/i.test(message);
      const isUnauthorized = /not allowed|permission denied|authentication required/i.test(message);
      const friendlyMessage = isMissingMigration
        ? "Ce mode de partage sera disponible après la mise à jour de la base de données."
        : isUnauthorized
          ? "Votre compte n’a pas les droits nécessaires pour partager les affectations de cette église."
          : "Impossible de créer le lien. Réessayez.";
      setAssignmentLink({ key, error: friendlyMessage });
      notify(friendlyMessage);
    } finally {
      setIsCreatingAssignmentShare(false);
    }
  };

  const handleCreateFamilyServiceShare = async () => {
    if (!churchId || !familyServiceShareFamilyName || !familyServiceShareDate || isCreatingFamilyServiceShare) return;
    setIsCreatingFamilyServiceShare(true);
    setFamilyServiceShareUrl("");
    setFamilyServiceShareExpiresAt("");
    setFamilyServiceShareError("");
    try {
      const randomBytes = crypto.getRandomValues(new Uint8Array(16));
      const binaryToken = Array.from(randomBytes, byte => String.fromCharCode(byte)).join("");
      const token = btoa(binaryToken).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const hashHex = async (value: string) => {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      };
      const rpcToken = await hashHex(token);
      const tokenHash = await hashHex(rpcToken);
      const { data, error } = await supabase.rpc("create_family_service_share_link", {
        p_church_id: churchId,
        p_family_name: familyServiceShareFamilyName,
        p_arrival_date: familyServiceShareDate,
        p_hidden_guest_ids: familyServiceHiddenGuestIds,
        p_token_hash: tokenHash
      });
      if (error) throw error;

      const result = (Array.isArray(data) ? data[0] : data) as { expires_at?: string } | null;
      const shareUrl = `${new URL("/f", window.location.origin).toString()}#${token}`;
      setFamilyServiceShareUrl(shareUrl);
      setFamilyServiceShareExpiresAt(result?.expires_at || "");
      try {
        await navigator.clipboard.writeText(shareUrl);
        notify("Lien créé et copié. Il reste valable 30 jours.");
      } catch {
        notify("Lien créé. Copiez-le depuis le champ affiché ; il reste valable 30 jours.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || "Erreur inconnue");
      const isMissingMigration = /PGRST202|schema cache|create_family_service_share_link.*(not found|does not exist)|function.*not exist/i.test(message);
      const isUnauthorized = /not allowed|permission denied|authentication required/i.test(message);
      const friendlyMessage = isMissingMigration
        ? "Le partage des familles de service n’est pas encore installé sur Supabase. Appliquez les migrations 202611030005 et 202611030006 dans l’ordre, puis rechargez la page."
        : isUnauthorized
          ? "Votre compte n’a pas les droits nécessaires pour partager les fiches de cette église."
          : `Impossible de créer le lien : ${message}`;
      setFamilyServiceShareError(friendlyMessage);
      notify(friendlyMessage);
    } finally {
      setIsCreatingFamilyServiceShare(false);
    }
  };

  const [activeBergeries, setActiveBergeries] = useState<{ id: string; name: string }[]>([]);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferringGuest, setTransferringGuest] = useState<Guest | null>(null);
  const [selectedBergerieId, setSelectedBergerieId] = useState<string>("");
  const [isTransferring, setIsTransferring] = useState(false);

  const canOpenEnSuiviModal = isMySouls || currentView === "my_assignments" || currentView === "my_retries";
  const activeEnSuiviGuest = useMemo(
    () => (canOpenEnSuiviModal && expandedId ? guests.find(g => g.id === expandedId) || null : null),
    [canOpenEnSuiviModal, expandedId, guests]
  );
  const pendingFollowupNoteRef = useRef<{ guestId: string; note: string; rawComment: string } | null>(null);

  const persistFollowupNote = useCallback(async (guestId: string, rawBase: string, value: string) => {
    const trimmed = value.trim();
    const fullComment = replaceFollowupNote(rawBase || "", trimmed);
    if (pendingFollowupNoteRef.current?.guestId === guestId) {
      pendingFollowupNoteRef.current = null;
    }
    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, commentaireSuivi: trimmed, rawCommentaireSuivi: fullComment } : g));
    const actionRes = await updateGuestRecordAction({
      guestId,
      churchId: churchId || undefined,
      updates: { commentaire_suivi: fullComment }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ commentaire_suivi: fullComment }).eq("id", guestId);
    }
  }, [churchId]);

  const closeEnSuiviModal = useCallback(() => {
    const pending = pendingFollowupNoteRef.current;
    if (pending) {
      void persistFollowupNote(pending.guestId, pending.rawComment, pending.note);
    }
    setCdmHostPromptGuestId(null);
    setCdmHostFirstNameDraft("");
    setCdmHostError("");
    setStarDepartmentPromptGuestId(null);
    setStarDepartmentDraft("");
    setStarDepartmentError("");
    setExpandedId(null);
  }, [persistFollowupNote]);

  useEffect(() => {
    if (!activeEnSuiviGuest) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        selectedArrivalGuest ||
        cellReferralGuest ||
        isCrWhatsAppOpen ||
        isAddModalOpen ||
        counselorWhatsAppState.isOpen ||
        isTransferModalOpen ||
        qualifyingGuest ||
        retiringGuest
      ) {
        return;
      }
      closeEnSuiviModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    activeEnSuiviGuest,
    selectedArrivalGuest,
    cellReferralGuest,
    isCrWhatsAppOpen,
    isAddModalOpen,
    counselorWhatsAppState.isOpen,
    isTransferModalOpen,
    qualifyingGuest,
    retiringGuest,
    closeEnSuiviModal,
  ]);

  const availableFamilies = useMemo(() => {
    const list: string[] = [...DEFAULT_DISCIPLE_FAMILIES];
    activeBergeries.forEach(b => {
      const trimmed = (b.name || "").trim();
      if (trimmed && !list.some(f => f.toLowerCase() === trimmed.toLowerCase())) {
        list.push(trimmed);
      }
    });
    return list;
  }, [activeBergeries]);

  const isAuthorizedLeader = useMemo(() => {
    const role = userRoleClean;
    return (
      role === "berger" ||
      role.includes("second") ||
      role.includes("responsable") ||
      role.includes("coordonnateur") ||
      role === "admin" ||
      role === "super_admin"
    );
  }, [userRoleClean]);

  const isIntegrationLeader = useMemo(() => {
    const role = userRoleClean;
    return (
      role === "integration_responsable" ||
      role === "integration_second" ||
      role === "admin" ||
      role === "super_admin"
    );
  }, [userRoleClean]);

  const canViewCr = useMemo(() => {
    return isIntegrationLeader || canDispatchAll;
  }, [isIntegrationLeader, canDispatchAll]);

  const canCreateOrDeleteInvites = useMemo(() => {
    return isIntegrationLeader;
  }, [isIntegrationLeader]);

  const isIntegrationOrCounselor = useMemo(() => {
    return (
      userRoleClean.startsWith("integration_") ||
      userRoleClean === "conseiller" ||
      isConseiller ||
      userRoleClean === "admin" ||
      userRoleClean === "super_admin"
    );
  }, [userRoleClean, isConseiller]);

  useEffect(() => {
    const activeContext = getActiveContext();
    const activeUserInfo = getActiveUserInfo();
    const userInfo = activeUserInfo ? JSON.stringify(activeUserInfo) : localStorage.getItem("poimen_user_info");
    if (userInfo) {
      try {
        const parsed = JSON.parse(userInfo);
        setUserRole(parsed.role);
        setUserId(parsed.id);
        
        let cId = parsed.church_id;
        if (!cId) {
          try {
            const savedChurch = localStorage.getItem("selected_church");
            if (savedChurch) {
              cId = JSON.parse(savedChurch).id;
            }
          } catch {}
        }
        if (!cId) {
          supabase.from("churches").select("id").limit(1).maybeSingle().then(({ data }) => {
            if (data?.id) setChurchId(data.id);
          });
        }
        setChurchId(cId);

        const rLower = (parsed.role || "").toLowerCase().trim();
        setIsConseiller(parsed.isConseiller === true || rLower === "integration_conseiller" || rLower === "conseiller");
        setCanDispatchAll(Boolean(parsed.canDispatchAll || parsed.metadata?.can_dispatch_all));
        
        const firstName = (parsed.firstName || "").trim();
        const lastName = (parsed.lastName || "").trim();
        const name = [firstName, lastName].filter(Boolean).join(" ");
        if (name) {
          setUserName(name);
        }
      } catch (e) {
        console.error("Error parsing user info in affectation page", e);
      }
    }
    const fam = activeContext?.context_type === "integration" ? null : localStorage.getItem("selected_family");
    if (fam) {
      try {
        const parsedFam = JSON.parse(fam);
        setFamilyId(parsedFam.id);
      } catch (e) {
        console.error("Error parsing family info", e);
      }
    }
  }, []);

  useEffect(() => {
    if (familyId || (isIntegrationOrCounselor && churchId)) {
      fetchGuests();
      fetchResponsibles();
    }
  }, [familyId, isIntegrationOrCounselor, churchId, userName, userId]);

  const fetchResponsibles = async () => {
    if (isIntegrationOrCounselor) {
      if (!churchId) return;
      const accessToken = await getFreshAccessToken();
      let res = await listIntegrationTeam(churchId, accessToken);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) res = await listIntegrationTeam(churchId, refreshed);
      }
      if (res.success && res.team) {
        setCounselors(res.team.map((t: any) => ({
          id: t.id,
          display_name: t.name,
          email: t.email,
          phone: t.phone || ""
        })));
        const myEntry = res.team.find((t: any) => t.id === userId);
        if (myEntry && myEntry.canDispatchAll !== undefined) {
          setCanDispatchAll(Boolean(myEntry.canDispatchAll));
        }
      }
      
      const { data: bData, error: bError } = await supabase
        .from("bergeries")
        .select("id, name")
        .eq("church_id", churchId)
        .eq("archived", false)
        .order("name", { ascending: true });
        
      if (!bError && bData) {
        setActiveBergeries(bData);
      }
      return;
    }

    if (!familyId) return;
    const { data, error } = await supabase
      .from("members")
      .select("first_name, last_name, status, email, archived")
      .eq("bergerie_id", familyId);
    
    if (!error && data) {
      const userInfo = getActiveUserInfo() || JSON.parse(localStorage.getItem("poimen_user_info") || "{}");
      const userEmail = userInfo.email?.toLowerCase();
      const userRoleVal = (userInfo.role || "").toLowerCase();
      const isLeader = userRoleVal.includes("berger") || userRoleVal.includes("second") || userRoleVal.includes("responsable");
      
      const me = data.find(m => !m.archived && m.email?.toLowerCase() === userEmail);
      if (!me && isLeader && userEmail) {
        const res = await autoAddLeaderToMembers({
          bergerie_id: familyId,
          first_name: userInfo.firstName || "Leader",
          last_name: userInfo.lastName || "User",
          email: userEmail,
          status: userInfo.role,
          civility: "M."
        });
        if (!res.success) {
          console.error("Error adding me to members via Server Action:", res.error);
        }
        fetchResponsibles();
        return;
      }

      const leaders = data.filter(m => {
        if (m.archived || m.status === "Externe") return false;
        const s = (m.status || "").toLowerCase();
        return s.includes("berger") || s.includes("second") || s.includes("responsable");
      });
      const names = leaders.map(m => `${m.first_name} ${m.last_name}`);
      setResponsibles(["Non assigné", ...names]);
    }
  };

  const isFetchingRef = useRef(false);
  const fetchGuests = async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setLoading(true);
    try {
      let query = supabase.from("invites").select("*");
      
      if (isIntegrationOrCounselor) {
        if (churchId) {
          const accessToken = await getFreshAccessToken();
          let res = await getIntegrationInvites(churchId, accessToken);
          if (!res.success && /non authentifi/i.test(res.error || "")) {
            const refreshed = await getFreshAccessToken(true);
            if (refreshed) res = await getIntegrationInvites(churchId, refreshed);
          }
          if (res.success && res.invites) {
            setGuests(mergeSyncedAttendance(res.invites.map(mapDbGuestToGuest), cellSyncedAttendanceRef.current));
            if (res.canDispatchAll !== undefined) {
              setCanDispatchAll(Boolean(res.canDispatchAll));
            }
            return;
          }
          query = query.eq("church_id", churchId);
          if (userId && !canDispatchAll && !isIntegrationLeader) {
            query = query.eq("assigned_to", userId);
          }
        } else {
          setGuests([]);
          return;
        }
      } else {
        if (familyId && userName) {
          query = query.eq("bergerie_id", familyId).eq("responsible", userName);
        } else {
          setGuests([]);
          return;
        }
      }

      const { data: dbGuests, error } = await query
        .order("arrival_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching guests:", error?.message || error?.details || error);
      } else {
        setGuests(mergeSyncedAttendance((dbGuests || []).map(mapDbGuestToGuest), cellSyncedAttendanceRef.current));
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  };

  const handleUpdateAssignment = async (guestId: string, newResponsible: string) => {
    const { error } = await supabase
      .from("invites")
      .update({ responsible: newResponsible })
      .eq("id", guestId);
    
    if (error) {
      notify("Erreur lors de l'affectation : " + error.message);
    } else {
      fetchGuests();
    }
  };

  const handleUpdateFamily = async (guestId: string, newFamily: string) => {
    const isNone = !newFamily || newFamily === "AUCUNE";
    const matchedBergerie = !isNone ? activeBergeries.find(b => b.name.trim().toLowerCase() === newFamily.trim().toLowerCase()) : null;
    
    const updatePayload: Record<string, any> = {
      famille_disciple: newFamily,
      dans_famille_disciple: !isNone,
    };
    if (matchedBergerie) {
      updatePayload.bergerie_id = matchedBergerie.id;
    } else if (isNone) {
      updatePayload.bergerie_id = null;
    }

    setGuests(prev => prev.map(g => g.id === guestId ? {
      ...g,
      famille_disciple: newFamily,
      dansFamilleDisciple: !isNone,
      ...(matchedBergerie ? { bergerie_id: matchedBergerie.id } : (isNone ? { bergerie_id: null } : {}))
    } : g));

    const actionRes = await updateGuestRecordAction({
      guestId,
      churchId: churchId || undefined,
      updates: updatePayload
    });

    if (!actionRes.success) {
      const { error } = await supabase.from("invites").update(updatePayload).eq("id", guestId);
      if (error) {
        notify("Erreur lors de l'affectation à la famille : " + error.message);
      } else {
        notify(isNone ? "L'âme n'est plus affectée à aucune famille." : `L'âme a été affectée à ${newFamily}`);
      }
    } else {
      notify(isNone ? "L'âme n'est plus affectée à aucune famille." : `L'âme a été affectée à ${newFamily}`);
    }
  };

  const handleSelfAssign = async (guestId: string) => {
    if (isIntegrationOrCounselor || counselors.length > 0) {
      if (userId) {
        const counselorObj = counselors.find(c => c.id === userId);
        const myName = counselorObj?.display_name || userName || "";
        const result = await saveCounselorAssignment(guestId, userId, churchId, myName);
        if (!result.success) {
          notify(result.error || "Erreur lors de l'affectation.");
          return;
        }
        const { responsible = myName, assignedAt } = result;
        setGuests(prev => prev.map(g => g.id === guestId ? {
          ...g,
          assigned_to: userId,
          responsible,
          statutAffectation: "en_attente_contact",
          assignedAt: assignedAt || g.assignedAt,
        } : g));
        notify("Âme affectée à vous-même avec succès !");
        window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
      }
    } else {
      if (userName) {
        const { error } = await supabase
          .from("invites")
          .update({ responsible: userName })
          .eq("id", guestId);
        if (error) {
          notify("Erreur lors de l'affectation : " + error.message);
        } else {
          setGuests(prev => prev.map(g => g.id === guestId ? { ...g, responsible: userName } : g));
          notify("Âme affectée à vous-même avec succès !");
          window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
        }
      }
    }
  };

  const handleAssignCounselor = async (guestId: string, counselorId: string | null) => {
    const counselorObj = counselors.find(c => c.id === counselorId);
    const respName = counselorObj ? counselorObj.display_name : (counselorId ? "" : "Non assigné");
    const result = await saveCounselorAssignment(guestId, counselorId, churchId, respName);
    if (!result.success) {
      notify(result.error || "L’affectation n’a pas été enregistrée.");
      return;
    }

    const { responsible = respName, assignedAt } = result;
    setGuests(prev => prev.map(guest => guest.id === guestId ? {
      ...guest,
      assigned_to: counselorId,
      responsible,
      statutAffectation: counselorId ? "en_attente_contact" : "a_affecter",
      assignedAt: assignedAt || (counselorId && guest.assigned_to === counselorId ? guest.assignedAt : undefined),
    } : guest));
    notify(counselorId ? `Âme affectée${responsible ? ` à ${responsible}` : ""}` : "Affectation réinitialisée");
    window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
  };

  const [newGuest, setNewGuest] = useState<Partial<Guest>>({
    civility: "M.",
    firstName: "",
    lastName: "",
    age: "26-30",
    phone: "",
    email: "",
    pays: "Belgique",
    address: "",
    arrivalDate: new Date().toISOString().split('T')[0],
    event: "Culte",
    aps: undefined,
    localChurch: undefined,
    autreEglise: "",
    responsible: "",
    aEteInvite: undefined,
    parQui: "",
    baptemeEau: undefined,
    piliers1: false,
    piliers2: false,
    piliers3: false,
    piliers4: false,
    termine12Piliers: false,
    souhaitSuivi: false,
    rdvPastoral: false,
    neDecrochePas: false,
    fauxNumero: false,
    interetFormation: undefined,
    interetCDM: undefined,
    integreCDM: false,
    prierePartage: false,
    dansFamilleDisciple: false,
    interetBapteme: undefined,
    commentaire: "",
    commentaireSuivi: "",
    raisonEchec: "",
    famille_disciple: "AUCUNE",
    etatCivil: "Célibataire",
    souhaiteEtreContacte: undefined,
  });

  const toggleAttendance = async (guestId: string, day: string) => {
    const guest = guests.find(g => g.id === guestId);
    if (!guest) return;

    const newAttendance = { ...guest.attendance, [day]: !guest.attendance[day] };
    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, attendance: newAttendance } : g));

    const actionRes = await updateGuestRecordAction({
      guestId,
      churchId: churchId || undefined,
      updates: { attendance: newAttendance }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ attendance: newAttendance }).eq("id", guestId);
    }
  };

  const executeGuestRetirement = async (guest: Guest, payload: RetirePayload) => {
    if (!churchId) {
      notify("Impossible de classer cet invité sans église active.");
      return false;
    }
    const finalAppelAbouti = typeof payload.appelAbouti === "boolean"
      ? payload.appelAbouti
      : !["ne_decroche_pas", "faux_numero", "numero_errone", "pas_de_numero"].includes(payload.motif) && ["autre_eglise", "pas_interesse", "demenagement"].includes(payload.motif);

    const result = await retireGuestAction({
      churchId,
      guestId: guest.id,
      motif: payload.motif,
      autreEglise: payload.autreEglise,
      commentaire: payload.commentaire,
      appelAbouti: finalAppelAbouti,
    });
    if (!result.success) {
      notify("Erreur lors du retrait : " + result.error);
      return false;
    }

    notify(`${guest.firstName} a été retiré(e) et placé(e) dans « Sans suite » (${finalAppelAbouti ? "appel abouti" : "appel non abouti"}).`);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId: guest.id } }));
      window.dispatchEvent(new CustomEvent("poimen-session-change"));
    }
    setGuests(prev => prev.map(current => current.id === guest.id ? {
      ...current,
      statutAffectation: "sans_suite",
      motifRetrait: payload.motif,
      retryOn: null,
      retirePar: userId || undefined,
      retireAt: new Date().toISOString(),
      commentaireSuivi: payload.commentaire || current.commentaireSuivi,
      appelAbouti: finalAppelAbouti,
      fauxNumero: payload.motif === "faux_numero" || payload.motif === "numero_errone",
      neDecrochePas: payload.motif === "ne_decroche_pas",
      localChurch: payload.motif === "autre_eglise" ? true : current.localChurch,
      autreEglise: payload.autreEglise || current.autreEglise,
    } : current));
    setExpandedId(prev => prev === guest.id ? null : prev);
    return true;
  };

  const saveCdmHostName = async (guestId: string) => {
    const guest = guests.find(g => g.id === guestId);
    const firstName = cdmHostFirstNameDraft.trim();
    if (!guest) return;
    if (!firstName) {
      setCdmHostError("Saisissez le prénom de l’hôte pour confirmer l’intégration.");
      return;
    }

    setIsSavingCdmHost(true);
    setCdmHostError("");
    try {
      let savedWithColumn = false;
      const actionRes = await updateGuestRecordAction({
        guestId,
        churchId: churchId || undefined,
        updates: { integre_cdm: true, prenom_hote_cdm: firstName }
      });
      if (actionRes.success) {
        savedWithColumn = true;
      } else {
        const { data, error } = await supabase
          .from("invites")
          .update({ integre_cdm: true, prenom_hote_cdm: firstName })
          .eq("id", guestId)
          .select("id")
          .maybeSingle();
        if (!error && data) {
          savedWithColumn = true;
        }
      }

      // Si la colonne prenom_hote_cdm n'est pas encore appliquée dans Supabase, repli transparent
      if (!savedWithColumn) {
        const prevComment = guest.commentaireSuivi || "";
        const cleanedComment = prevComment.replace(/\[HOTE_CDM:[^\]]*\]\s*/gi, "").trim();
        const updatedComment = `[HOTE_CDM: ${firstName}] ${cleanedComment}`.trim();

        const fallbackRes = await updateGuestRecordAction({
          guestId,
          churchId: churchId || undefined,
          updates: { integre_cdm: true, commentaire_suivi: updatedComment }
        });
        if (!fallbackRes.success) {
          const { data, error } = await supabase
            .from("invites")
            .update({ integre_cdm: true, commentaire_suivi: updatedComment })
            .eq("id", guestId)
            .select("id")
            .maybeSingle();
          if (error) throw error;
        }
      }

      setGuests(prev => prev.map(current => current.id === guestId
        ? { ...current, integreCDM: true, cdmHostFirstName: firstName }
        : current));
      setCdmHostPromptGuestId(null);
      setCdmHostFirstNameDraft("");
      notify(`${guest.firstName} est marqué(e) comme intégré(e) en C.D.M.`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
        window.dispatchEvent(new CustomEvent("poimen-session-change"));
      }
    } catch (error) {
      const message = (error as { message?: string })?.message || "Erreur inconnue";
      setCdmHostError(`Impossible d’enregistrer l’intégration C.D.M : ${message}`);
      notify(`Impossible d’enregistrer l’intégration C.D.M : ${message}`);
    } finally {
      setIsSavingCdmHost(false);
    }
  };

  const saveStarDepartment = async (guestId: string) => {
    const guest = guests.find(g => g.id === guestId);
    const department = starDepartmentDraft.trim().toLocaleUpperCase("fr-BE");
    if (!guest) return;
    if (!department) {
      setStarDepartmentError("Saisissez le nom du département pour confirmer le statut S.T.A.R.");
      return;
    }

    setIsSavingStarDepartment(true);
    setStarDepartmentError("");
    try {
      const actionRes = await updateGuestRecordAction({
        guestId,
        churchId: churchId || undefined,
        updates: { devenu_star: true, departement_star: department }
      });
      if (!actionRes.success) {
        const { data, error } = await supabase
          .from("invites")
          .update({ devenu_star: true, departement_star: department })
          .eq("id", guestId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("La fiche n’a pas confirmé l’enregistrement.");
      }

      setGuests(prev => prev.map(current => current.id === guestId
        ? { ...current, devenuStar: true, departementStar: department }
        : current));
      setStarDepartmentPromptGuestId(null);
      setStarDepartmentDraft("");
      notify(`${guest.firstName} sert dans le département « ${department} » et est marqué(e) S.T.A.R.`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
        window.dispatchEvent(new CustomEvent("poimen-session-change"));
      }
    } catch (error) {
      const message = (error as { message?: string })?.message || "Erreur inconnue";
      const notice = /departement_star|column/i.test(message)
        ? "La colonne du département S.T.A.R manque dans Supabase. Appliquez le patch SQL fourni, puis réessayez."
        : `Impossible d’enregistrer le département S.T.A.R : ${message}`;
      setStarDepartmentError(notice);
      notify(notice);
    } finally {
      setIsSavingStarDepartment(false);
    }
  };

  const toggleSuivi = async (guestId: string, field: keyof Guest) => {
    const guest = guests.find(g => g.id === guestId);
    if (!guest) return;

    const newValue = field === "souhaiteEtreContacte"
      ? guest.souhaiteEtreContacte === false
      : !guest[field];
    if (field === "integreCDM" && newValue) {
      setCdmHostPromptGuestId(guestId);
      setCdmHostFirstNameDraft(guest.cdmHostFirstName || "");
      setCdmHostError("");
      return;
    }
    if (field === "devenuStar" && newValue) {
      setStarDepartmentPromptGuestId(guestId);
      setStarDepartmentDraft((guest.departementStar || "").toLocaleUpperCase("fr-BE"));
      setStarDepartmentError("");
      return;
    }
    if (newValue && (field === "neDecrochePas" || field === "fauxNumero")) {
      const motif = field === "fauxNumero" ? "faux_numero" : "ne_decroche_pas";
      const confirmed = await confirm(
        `${guest.firstName} ${guest.lastName} ne fera plus partie des âmes que vous suivez. Son dossier sera transféré dans « Sans suite » avec le motif correspondant.`,
        { title: "Confirmer la fin du suivi ?", confirmLabel: "Confirmer et classer", tone: "danger" }
      );
      if (confirmed) await executeGuestRetirement(guest, { motif, commentaire: "", appelAbouti: false });
      return;
    }

    const extraUpdates: Partial<Guest> = {};
    const dbExtraUpdates: Record<string, any> = {};

    if (field === "souhaiteEtreContacte" && !newValue) {
      extraUpdates.souhaitSuivi = false;
      dbExtraUpdates.souhait_suivi = false;
    }
    if (field === "souhaitSuivi" && newValue) {
      extraUpdates.souhaiteEtreContacte = true;
      dbExtraUpdates.souhaite_etre_contacte = true;
    }
    if (field === "choisiNotreEglise") {
      const curRaw = stripChosenLocalChurchMarker(guest.rawCommentaireSuivi || guest.commentaireSuivi || "");
      const nextRaw = newValue ? `${CHOSEN_LOCAL_CHURCH_TAG} ${curRaw}`.trim() : curRaw;
      extraUpdates.rawCommentaireSuivi = nextRaw;
      dbExtraUpdates.commentaire_suivi = nextRaw;
    }
    if (field === "fauxNumero") {
      extraUpdates.appelAbouti = false;
      dbExtraUpdates.appel_abouti = false;
      const tag = "[FAUX_NUMERO]";
      const cur = guest.commentaireSuivi || "";
      const updatedComment = newValue
        ? (cur.includes(tag) ? cur : `${tag} ${cur}`.trim())
        : cur.replace(new RegExp(`\\s*\\${tag}\\s*`, "g"), " ").trim();
      extraUpdates.commentaireSuivi = updatedComment;
      dbExtraUpdates.commentaire_suivi = updatedComment;
    }
    if (field === "neDecrochePas") {
      const tag = "[NE_DECROCHE_PAS]";
      const cur = guest.commentaireSuivi || "";
      const updatedComment = newValue
        ? (cur.includes(tag) ? cur : `${tag} ${cur}`.trim())
        : cur.replace(new RegExp(`\\s*\\${tag}\\s*`, "g"), " ").trim();
      extraUpdates.commentaireSuivi = updatedComment;
      dbExtraUpdates.commentaire_suivi = updatedComment;
    }
    if (field === "appelAbouti" && newValue) {
      extraUpdates.fauxNumero = false;
      extraUpdates.neDecrochePas = false;
      extraUpdates.retryOn = null;
      dbExtraUpdates.faux_numero = false;
      dbExtraUpdates.ne_decroche_pas = false;
      if (guest.statutAffectation !== "conserve") {
        extraUpdates.statutAffectation = "conserve";
        dbExtraUpdates.statut_affectation = "conserve";
      }
      const curRaw = guest.rawCommentaireSuivi || guest.commentaireSuivi || "";
      const cleanedRaw = setRetryDay(curRaw.replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS)\]/gi, "").trim(), null);
      extraUpdates.rawCommentaireSuivi = cleanedRaw;
      dbExtraUpdates.commentaire_suivi = cleanedRaw;
    }

    setGuests(prev => prev.map(g => g.id === guestId ? {
      ...g,
      [field]: newValue,
      ...extraUpdates,
      ...(field === "dansFamilleDisciple" && !newValue ? { famille_disciple: "AUCUNE", bergerie_id: null } : {})
    } : g));
    
    const dbFieldMap: Record<string, string> = {
      appelAbouti: "appel_abouti",
      groupeWhatsapp: "groupe_whatsapp",
      prevuRevenir: "prevu_revenir",
      estRevenuCulte: "est_revenu_culte",
      choisiNotreEglise: "choisi_notre_eglise",
      rencontreEffectuee: "rencontre_effectuee",
      visiteDomicile: "visite_domicile",
      cocktailBienvenue: "cocktail_bienvenue",
      pcnc: "pcnc",
      p101: "p101",
      p201: "p201",
      p301: "p301",
      terminePCNC: "termine_pcnc",
      piliers1: "piliers_1",
      piliers2: "piliers_2",
      piliers3: "piliers_3",
      piliers4: "piliers_4",
      termine12Piliers: "termine_12_piliers",
      souhaitSuivi: "souhait_suivi",
      souhaiteEtreContacte: "souhaite_etre_contacte",
      rdvPastoral: "rdv_pastoral",
      neDecrochePas: "ne_decroche_pas",
      fauxNumero: "faux_numero",
      interetCDM: "interet_cdm",
      integreCDM: "integre_cdm",
      prierePartage: "priere_partage",
      dansFamilleDisciple: "dans_famille_disciple",
      interetBapteme: "interet_bapteme",
      baptemeEau: "bapteme_eau",
      baptemeEsprit: "bapteme_esprit",
      veutServir: "veut_servir",
      devenuStar: "devenu_star",
      smsBienvenue: "sms_bienvenue",
      priere: "priere",
      interetEvenement: "interet_evenement",
      interetFormation: "interet_formation",
      aEteInvite: "a_ete_invite"
    };
    const dbField = dbFieldMap[field as string] || field;
    const updateObj: Record<string, any> = { [dbField]: newValue, ...dbExtraUpdates };
    if (field === "dansFamilleDisciple" && !newValue) {
      updateObj.famille_disciple = "AUCUNE";
      updateObj.bergerie_id = null;
    }
    try {
      const actionRes = await updateGuestRecordAction({
        guestId,
        churchId: churchId || undefined,
        updates: updateObj
      });
      if (!actionRes.success) {
        const { error } = await supabase.from("invites").update(updateObj).eq("id", guestId);
        if (error) {
          console.warn("Champs Supabase non encore disponible ou erreur:", error.message);
          // Fallback résilient : si la colonne dédiée n'existe pas encore dans la table SQL,
          // enregistrer dans commentaire_suivi pour garantir la persistance immédiate
          if (dbExtraUpdates.commentaire_suivi) {
            const fallbackObj: Record<string, any> = { commentaire_suivi: dbExtraUpdates.commentaire_suivi };
            if (dbExtraUpdates.appel_abouti !== undefined) fallbackObj.appel_abouti = dbExtraUpdates.appel_abouti;
            await supabase.from("invites").update(fallbackObj).eq("id", guestId);
          }
        }
      }
    } catch (err) {
      console.warn("Erreur mise à jour suivi:", err);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
      window.dispatchEvent(new CustomEvent("poimen-session-change"));
    }
  };

  const handleSaveGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    const unanswered = (["aEteInvite", "aps", "localChurch", "baptemeEau", "interetFormation", "interetCDM", "souhaiteEtreContacte", ...(newGuest.baptemeEau === false ? ["interetBapteme" as const] : [])] as const).some(field => typeof newGuest[field] !== "boolean");
    if (unanswered) { setFormError("Complétez les réponses obligatoires du formulaire."); return; }
    if (newGuest.origineInvitation === "Connaissance" && !newGuest.parQui?.trim()) { setFormError("Indiquez le nom de la connaissance qui a invité cette personne."); return; }
    if (saveLock.current) return;
    saveLock.current = true;
    setIsSaving(true);
    setFormError("");
    try {
    if (!familyId && !churchId) return;

    const existingGuest = editingGuestId ? guests.find(g => g.id === editingGuestId) : null;
    const isUnassigned = Boolean(existingGuest && !existingGuest.assigned_to);

    const payload: any = {
      civility: newGuest.civility,
      first_name: newGuest.firstName,
      last_name: newGuest.lastName,
      age: newGuest.age,
      phone: newGuest.phone,
      email: newGuest.email,
      pays: newGuest.pays || "Belgique",
      address: newGuest.address,
      arrival_date: newGuest.arrivalDate,
      event: newGuest.event,
      aps: newGuest.aps,
      local_church: newGuest.localChurch,
      autre_eglise: newGuest.localChurch ? (newGuest.autreEglise?.trim() || null) : null,
      responsible: newGuest.responsible,
      origine_invitation: newGuest.origineInvitation || null,
      a_ete_invite: newGuest.origineInvitation ? newGuest.origineInvitation === "Connaissance" : newGuest.aEteInvite,
      par_qui: newGuest.origineInvitation === "Connaissance" || (!newGuest.origineInvitation && newGuest.aEteInvite) ? newGuest.parQui : null,
      commentaire: newGuest.commentaire,
      famille_disciple: !editingGuestId ? "AUCUNE" : (existingGuest ? (existingGuest.famille_disciple || "AUCUNE") : "AUCUNE"),
      etat_civil: newGuest.etatCivil || "Célibataire",
      souhaite_etre_contacte: newGuest.souhaiteEtreContacte === true
    };

    // Pour les invités déjà assignés ou en cours d'assignation, inclure les informations de suivi
    if (!isUnassigned || newGuest.assigned_to) {
      payload.bapteme_eau = newGuest.baptemeEau;
      payload.piliers_1 = newGuest.piliers1 || false;
      payload.piliers_2 = newGuest.piliers2 || false;
      payload.piliers_3 = newGuest.piliers3 || false;
      payload.piliers_4 = newGuest.piliers4 || false;
      payload.termine_12_piliers = newGuest.termine12Piliers || false;
      payload.souhait_suivi = newGuest.souhaitSuivi || false;
      payload.rdv_pastoral = newGuest.rdvPastoral || false;
      payload.ne_decroche_pas = newGuest.neDecrochePas || false;
      payload.faux_numero = newGuest.fauxNumero || false;
      payload.interet_formation = newGuest.interetFormation;
      payload.interet_cdm = newGuest.interetCDM;
      payload.integre_cdm = newGuest.integreCDM;
      payload.priere_partage = newGuest.prierePartage;
      payload.dans_famille_disciple = !editingGuestId ? false : (existingGuest ? existingGuest.dansFamilleDisciple : false);
      payload.interet_bapteme = newGuest.baptemeEau === false && newGuest.interetBapteme === true;
      payload.commentaire_suivi = newGuest.commentaireSuivi || "";
    }

    if (isIntegrationOrCounselor) {
      payload.church_id = churchId;
      if (!editingGuestId) {
        payload.bergerie_id = null;
        payload.assigned_to = userId; // Auto-assign to current counselor on creation
      } else {
        payload.bergerie_id = existingGuest?.bergerie_id || null;
      }
    } else {
      payload.bergerie_id = existingGuest?.bergerie_id || familyId;
    }

    if (editingGuestId) {
      const actionRes = await updateGuestRecordAction({
        guestId: editingGuestId,
        churchId: churchId || undefined,
        updates: payload
      });

      if (actionRes.success) {
        fetchGuests();
        notify("La fiche a bien été enregistrée.");
        setIsAddModalOpen(false);
        setEditingGuestId(null);
      } else {
        let { error } = await supabase
          .from("invites")
          .update(payload)
          .eq("id", editingGuestId);

        if (error && (error.message.includes("autre_eglise") || error.message.includes("pays") || error.message.includes("piliers") || error.code === "42703" || error.code === "PGRST204")) {
          const fallbackPayload = { ...payload };
          delete fallbackPayload.autre_eglise;
          delete fallbackPayload.pays;
          delete fallbackPayload.piliers_1;
          delete fallbackPayload.piliers_2;
          delete fallbackPayload.piliers_3;
          delete fallbackPayload.piliers_4;
          delete fallbackPayload.termine_12_piliers;
          const res = await supabase.from("invites").update(fallbackPayload).eq("id", editingGuestId);
          error = res.error;
        }

        if (error) {
          setFormError("Erreur lors de la modification : " + (actionRes.error || error.message));
          return;
        } else {
          fetchGuests();
          notify("La fiche a bien été enregistrée.");
          setIsAddModalOpen(false);
          setEditingGuestId(null);
        }
      }
    } else {
      payload.commentaire_suivi = "";
      let { data: inserted, error } = await supabase
        .from("invites")
        .insert(payload)
        .select()
        .single();

      if (error && (error.message.includes("autre_eglise") || error.message.includes("pays") || error.message.includes("piliers") || error.code === "42703" || error.code === "PGRST204")) {
        const fallbackPayload = { ...payload };
        delete fallbackPayload.autre_eglise;
        delete fallbackPayload.pays;
        delete fallbackPayload.piliers_1;
        delete fallbackPayload.piliers_2;
        delete fallbackPayload.piliers_3;
        delete fallbackPayload.piliers_4;
        delete fallbackPayload.termine_12_piliers;
        const res = await supabase.from("invites").insert(fallbackPayload).select().single();
        inserted = res.data;
        error = res.error;
      }

      if (error) {
        setFormError("Erreur lors de l'ajout : " + error.message);
        return;
      } else if (inserted) {
        fetchGuests();
        notify("La fiche a bien été enregistrée.");
        setIsAddModalOpen(false);
      }
    }
    setNewGuest({
      civility: "M.",
      firstName: "",
      lastName: "",
      age: "26-30",
      phone: "",
      email: "",
      pays: "Belgique",
      address: "",
      arrivalDate: new Date().toISOString().split('T')[0],
      event: "Culte",
      aps: undefined,
      localChurch: undefined,
      autreEglise: "",
      responsible: "Non assigné",
      aEteInvite: undefined,
      origineInvitation: "",
      parQui: "",
      baptemeEau: undefined,
      piliers1: false,
      piliers2: false,
      piliers3: false,
      piliers4: false,
      termine12Piliers: false,
      souhaitSuivi: false,
      rdvPastoral: false,
      neDecrochePas: false,
      fauxNumero: false,
      baptemeEsprit: false,
      interetFormation: undefined,
      interetCDM: undefined,
      interetEvenement: false,
      commentaire: "",
      famille_disciple: "AUCUNE",
    });
    } catch {
      setFormError("L’enregistrement a échoué. Votre saisie est conservée ; vérifiez votre connexion et réessayez.");
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const handleCompleteFollowup = async (guestId: string) => {
    const guest = guests.find(g => g.id === guestId);
    if (!guest || !churchId) return;

    if (!await confirm(`Marquer ${guest.firstName} ${guest.lastName} comme fidélisé(e) et terminer votre suivi ? Cette personne apparaîtra dans la vue "Fidélisés" et comptera dans la fidélisation.`)) {
      return;
    }

    const res = await completeGuestFollowupAction({
      churchId,
      guestId
    });

    if (res.success) {
      notify(`${guest.firstName} est marqué(e) comme fidélisé(e). Son suivi actif est terminé.`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
      }
      setGuests(prev => prev.map(g => {
        if (g.id !== guestId) return g;
        return {
          ...g,
          statutAffectation: 'sans_suite',
          motifRetrait: 'suivi_termine',
          suiviTermine: true,
          toContactAgain: false,
          retryOn: null,
          retirePar: userId || undefined,
          retireAt: new Date().toISOString()
        };
      }));
      setExpandedId(prev => prev === guestId ? null : prev);
    } else {
      notify("Erreur lors du retrait : " + res.error);
    }
  };

  const handleLogFailedAttempt = async (guest: Guest, customRetryDay?: string) => {
    const targetDay = customRetryDay || defaultRetryDay(loyaltyToday());
    const nextRaw = setRetryDay(guest.rawCommentaireSuivi || guest.commentaireSuivi || "", targetDay, new Date());
    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      retryOn: targetDay,
      rawCommentaireSuivi: nextRaw,
      lastCallAttemptAt: new Date().toISOString(),
    } : g));
    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId: churchId || undefined,
      updates: { commentaire_suivi: nextRaw }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ commentaire_suivi: nextRaw }).eq("id", guest.id);
    }
    notify(`${guest.firstName} placé(e) dans « À recontacter » (rappel le ${formatDisplayDate(targetDay)}).`);
  };

  const handleScheduleRetry = async (guest: Guest, retryDay: string | null) => {
    const raw = guest.rawCommentaireSuivi || guest.commentaireSuivi || "";
    const nextRaw = setToContactMarker(retryDay ? setRetryDay(raw, retryDay) : dismissRetry(raw), false);
    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      toContactAgain: false,
      retryOn: retryDay,
      rawCommentaireSuivi: nextRaw,
    } : g));
    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId: churchId || undefined,
      updates: { commentaire_suivi: nextRaw }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ commentaire_suivi: nextRaw }).eq("id", guest.id);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId: guest.id } }));
    }
    notify(retryDay ? `Rappel programmé le ${formatDisplayDate(retryDay)}.` : `Rappel marqué comme fait pour ${guest.firstName}.`);
  };

  const handleQueueToContact = async (guest: Guest) => {
    const raw = guest.rawCommentaireSuivi || guest.commentaireSuivi || "";
    const nextRaw = setToContactMarker(setRetryDay(raw, null), true);
    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      toContactAgain: true,
      retryOn: null,
      rawCommentaireSuivi: nextRaw,
    } : g));
    setExpandedId(prev => prev === guest.id ? null : prev);
    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId: churchId || undefined,
      updates: { commentaire_suivi: nextRaw }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ commentaire_suivi: nextRaw }).eq("id", guest.id);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId: guest.id } }));
    }
    notify(`${guest.firstName} placé(e) dans « À contacter » pour mise à jour du suivi.`);
  };

  const handleClearToContact = async (guest: Guest) => {
    const pending = pendingFollowupNoteRef.current;
    let baseRaw = guest.rawCommentaireSuivi || guest.commentaireSuivi || "";
    if (pending && pending.guestId === guest.id) {
      baseRaw = replaceFollowupNote(baseRaw, pending.note.trim());
      pendingFollowupNoteRef.current = null;
    }
    const nextRaw = setToContactMarker(setRetryDay(baseRaw, null), false);
    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      toContactAgain: false,
      retryOn: null,
      rawCommentaireSuivi: nextRaw,
    } : g));
    setExpandedId(prev => prev === guest.id ? null : prev);
    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId: churchId || undefined,
      updates: { commentaire_suivi: nextRaw }
    });
    if (!actionRes.success) {
      await supabase.from("invites").update({ commentaire_suivi: nextRaw }).eq("id", guest.id);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId: guest.id } }));
    }
    notify(`Suivi de ${guest.firstName} mis à jour · retourné(e) dans « En suivi ».`);
  };

  const handleReopenGuest = async (guest: Guest) => {
    const nextStatut: Guest["statutAffectation"] = guest.appelAbouti ? "conserve" : "en_attente_contact";
    const cleanedRaw = clearClosedMetadataTags(setRetryDay(guest.rawCommentaireSuivi || guest.commentaireSuivi || "", null));
    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      statutAffectation: nextStatut,
      motifRetrait: "",
      suiviTermine: false,
      retryOn: null,
      retirePar: "",
      retireAt: "",
      rawCommentaireSuivi: cleanedRaw,
    } : g));
    const payload: Record<string, any> = {
      statut_affectation: nextStatut,
      motif_retrait: null,
      retire_at: null,
      commentaire_suivi: cleanedRaw,
    };
    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId: churchId || undefined,
      updates: payload,
    });
    if (!actionRes.success) {
      const { error } = await supabase.from("invites").update(payload).eq("id", guest.id);
      if (error) {
        await supabase.from("invites").update({ statut_affectation: nextStatut, commentaire_suivi: cleanedRaw }).eq("id", guest.id);
      }
    }
    notify(`Suivi de ${guest.firstName} réactivé.`);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId: guest.id } }));
    }
  };

  const handleDeleteGuest = async (guestId: string) => {
    const guest = guests.find(g => g.id === guestId);
    if (guest && (guest.statutAffectation === 'conserve' || currentView === 'my_souls')) {
      notify("Une personne suivie dans 'Mes âmes' ne peut pas être supprimée définitivement. Utilisez l'option 'Retirer' pour la déplacer dans 'Sans suite'.");
      return;
    }
    const isFamilyRole = !isIntegrationOrCounselor && userRoleClean !== "super_admin";
    
    if (isFamilyRole && guest && guest.church_id) {
      if (!await confirm("Voulez-vous vraiment retirer cet invité de votre Famille ? Il restera disponible pour l'Intégration.")) return;
      
      const { error } = await supabase
        .from("invites")
        .update({
          bergerie_id: null,
          dans_famille_disciple: false,
          responsible: "Non assigné"
        })
        .eq("id", guestId);
        
      if (error) {
        notify("Erreur lors du retrait : " + error.message);
      } else {
        fetchGuests();
      }
    } else {
      if (!await confirm("Voulez-vous vraiment supprimer définitivement cet invité ? Cette action est irréversible.")) return;
      
      const { error } = await supabase
        .from("invites")
        .delete()
        .eq("id", guestId);
        
      if (error) {
        notify("Erreur lors de la suppression : " + error.message);
      } else {
        fetchGuests();
      }
    }
  };

  const handleTransferGuest = async () => {
    if (!transferringGuest || !selectedBergerieId) return;
    setIsTransferring(true);
    try {
      const { error } = await supabase
        .from("invites")
        .update({ 
          bergerie_id: selectedBergerieId,
          responsible: "Non assigné"
        })
        .eq("id", transferringGuest.id);

      if (error) throw error;

      notify(`L'invité ${transferringGuest.firstName} ${transferringGuest.lastName} a été confié avec succès !`);
      setIsTransferModalOpen(false);
      setTransferringGuest(null);
      setSelectedBergerieId("");
      fetchGuests();
    } catch (err: any) {
      console.error("Error transferring guest:", err);
      notify("Erreur lors de l'opération : " + err.message);
    } finally {
      setIsTransferring(false);
    }
  };

  const promoteToMember = async (guest: Guest) => {
    if (!guest.bergerie_id) return;
    
    if (!await confirm(`Voulez-vous vraiment transformer ${guest.firstName} ${guest.lastName} en membre de la Bergerie ?`)) return;

    setLoading(true);
    try {
      // 1. Insert into members
      const { error: insertError } = await supabase.from("members").insert({
        bergerie_id: guest.bergerie_id,
        civility: guest.civility,
        first_name: guest.firstName,
        last_name: guest.lastName,
        age: guest.age,
        phone: guest.phone,
        email: guest.email,
        status: "Brebi",
        attendance: {},
        responsible: guest.responsible === "Non assigné" ? null : guest.responsible
      });

      if (insertError) throw insertError;

      // 2. Mark as in bergerie in invites (DO NOT DELETE as per user request)
      const { error: updateError } = await supabase.from("invites").update({ is_in_bergerie: true, status: "Brebi", dans_famille_disciple: true }).eq("id", guest.id);
      if (updateError) throw updateError;

      // 3. Refresh list
      await fetchGuests();
      notify(`${guest.firstName} a été ajouté à la Bergerie avec succès !`);
    } catch (err: any) {
      console.error("Promotion error:", err);
      notify("Erreur lors de l'ajout à la bergerie : " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const removeFromMember = async (guest: Guest) => {
    if (!guest.bergerie_id) return;
    
    if (!await confirm(`Voulez-vous vraiment retirer ${guest.firstName} ${guest.lastName} de la Bergerie ?`)) return;

    setLoading(true);
    try {
      // 1. Delete from members
      const { error: deleteError } = await supabase.from("members")
        .delete()
        .eq("bergerie_id", guest.bergerie_id)
        .eq("first_name", guest.firstName)
        .eq("last_name", guest.lastName)
        .or(`phone.eq."${guest.phone}",email.eq."${guest.email}"`);

      if (deleteError) throw deleteError;

      // 2. Mark as NOT in bergerie in invites
      const { error: updateError } = await supabase.from("invites").update({ is_in_bergerie: false, dans_famille_disciple: false }).eq("id", guest.id);
      if (updateError) throw updateError;

      // 3. Refresh list
      await fetchGuests();
      notify(`${guest.firstName} a été retiré de la Bergerie.`);
    } catch (err: any) {
      console.error("Removal error:", err);
      notify("Erreur lors du retrait : " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const openEditModal = (guest: Guest) => {
    setEditingGuestId(guest.id);
    setNewGuest({
      civility: guest.civility,
      firstName: guest.firstName,
      lastName: guest.lastName,
      age: guest.age,
      phone: guest.phone,
      email: guest.email,
      pays: guest.pays || "Belgique",
      address: guest.address,
      arrivalDate: guest.arrivalDate,
      event: guest.event || "Culte",
      aps: guest.aps,
      localChurch: guest.localChurch,
      autreEglise: guest.autreEglise || "",
      responsible: guest.responsible || responsibles[0],
      aEteInvite: guest.aEteInvite,
      origineInvitation: guest.origineInvitation || (guest.aEteInvite ? "Connaissance" : ""),
      parQui: guest.parQui,
      baptemeEau: guest.baptemeEau,
      piliers1: guest.piliers1 ?? false,
      piliers2: guest.piliers2 ?? false,
      piliers3: guest.piliers3 ?? false,
      piliers4: guest.piliers4 ?? false,
      termine12Piliers: guest.termine12Piliers ?? false,
      souhaitSuivi: guest.souhaitSuivi ?? false,
      rdvPastoral: guest.rdvPastoral ?? false,
      neDecrochePas: guest.neDecrochePas ?? false,
      fauxNumero: guest.fauxNumero ?? false,
      interetFormation: guest.interetFormation,
      interetCDM: guest.interetCDM,
      integreCDM: guest.integreCDM,
      prierePartage: guest.prierePartage,
      dansFamilleDisciple: guest.dansFamilleDisciple,
      commentaire: guest.commentaire || "",
      commentaireSuivi: guest.commentaireSuivi || "",
      famille_disciple: guest.famille_disciple || "AUCUNE",
      etatCivil: guest.etatCivil || "Célibataire",
      souhaiteEtreContacte: guest.souhaiteEtreContacte
    });
    setIsAddModalOpen(true);
  };

  const getDaysOfMonth = (year: number, month: number, dayOfWeek: number) => {
    const dates = [];
    if (month === -1) {
      for (let m = 0; m < 12; m++) {
        let d = new Date(year, m, 1);
        while (d.getMonth() === m) {
          if (d.getDay() === dayOfWeek) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            dates.push(`${yyyy}-${mm}-${dd}`);
          }
          d.setDate(d.getDate() + 1);
        }
      }
    } else {
      let d = new Date(year, month, 1);
      while (d.getMonth() === month) {
        if (d.getDay() === dayOfWeek) {
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          dates.push(`${yyyy}-${mm}-${dd}`);
        }
        d.setDate(d.getDate() + 1);
      }
    }
    return dates;
  };

  const thursdays = useMemo(() => getDaysOfMonth(selectedYear, selectedMonth, 4), [selectedMonth, selectedYear]);
  const sundays = useMemo(() => getDaysOfMonth(selectedYear, selectedMonth, 0), [selectedMonth, selectedYear]);

  const availableYears = useMemo(() => {
    const years = guests
      .map(g => g.arrivalDate ? g.arrivalDate.split('-')[0] : null)
      .filter((y): y is string => !!y);
    const unique = Array.from(new Set(years)).sort().reverse();
    return unique.length > 0 ? unique : [new Date().getFullYear().toString()];
  }, [guests]);

  useEffect(() => {
    if (availableYears.length > 0) {
      const yearStrings = availableYears.map(y => y.toString());
      if (!yearStrings.includes(selectedYear.toString())) {
        setSelectedYear(parseInt(availableYears[0], 10));
      }
      if (arrivalYear !== "all" && !availableYears.includes(arrivalYear)) {
        setArrivalYear("all");
      }
    }
  }, [availableYears, selectedYear, arrivalYear]);

  const calculateRate = (guest: Guest, dates: string[]) => {
    const eligibleDates = guest.arrivalDate 
      ? filterElapsedDateKeys(dates).filter(d => d >= guest.arrivalDate)
      : filterElapsedDateKeys(dates);
    if (eligibleDates.length === 0) return 0;
    const presents = eligibleDates.filter(d => guest.attendance[d]).length;
    return Math.round((presents / eligibleDates.length) * 100);
  };

  const today = loyaltyToday();
  const period = useMemo(() => loyaltyWindow(today), [today]);
  const isFidelise = useCallback((guest: Guest) => isGuestFidelized(guest, period), [period]);

  const compareGuestsByArrivalDesc = (
    a: { arrivalDate?: string; lastName?: string; firstName?: string },
    b: { arrivalDate?: string; lastName?: string; firstName?: string }
  ) => {
    const dateA = a.arrivalDate || "";
    const dateB = b.arrivalDate || "";
    if (dateA && !dateB) return -1;
    if (!dateA && dateB) return 1;
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    const lastComp = (a.lastName || "").localeCompare(b.lastName || "", "fr");
    if (lastComp !== 0) return lastComp;
    return (a.firstName || "").localeCompare(b.firstName || "", "fr");
  };

  // 1. Unassigned guests (À affecter) - sorted most recent first (descending arrival date)
  const unassignedGuests = useMemo(() => {
    return guests
      .filter(g => {
        if (g.archived) return false;
        if (g.statutAffectation === 'sans_suite') return false;
        if (g.statutAffectation === 'conserve') return false;
        const isAssigned = Boolean(g.assigned_to || (g.responsible && g.responsible !== "Non assigné" && g.responsible.trim() !== ""));
        return !isAssigned;
      })
      .sort(compareGuestsByArrivalDesc);
  }, [guests]);

  // 2. Counselor's 4 strictly disjoint (MECE) queues — identical to /s portal
  const isAssignedToMe = useCallback((g: Guest) => {
    return g.assigned_to === userId || (!g.assigned_to && Boolean(userName) && g.responsible === userName);
  }, [userId, userName]);

  const toQueueInput = (g: Guest) => ({
    statutAffectation: g.statutAffectation,
    motifRetrait: g.motifRetrait,
    suiviTermine: g.suiviTermine,
    appelAbouti: Boolean(g.appelAbouti),
    toContactAgain: Boolean(g.toContactAgain),
    retryOn: g.retryOn ?? null,
    neDecrochePas: Boolean(g.neDecrochePas),
    fauxNumero: Boolean(g.fauxNumero),
    raisonEchec: g.raisonEchec || "",
  });

  const myPendingGuests = useMemo(() => {
    return guests
      .filter(g => !g.archived && isAssignedToMe(g) && followupQueue(toQueueInput(g), today) === "pending")
      .sort(compareGuestsByArrivalDesc);
  }, [guests, isAssignedToMe, today]);

  const myRetryGuests = useMemo(() => {
    return guests
      .filter(g => !g.archived && isAssignedToMe(g) && followupQueue(toQueueInput(g), today) === "retry")
      .sort((a, b) => {
        const ra = a.retryOn || "9999-99-99";
        const rb = b.retryOn || "9999-99-99";
        if (ra !== rb) return ra.localeCompare(rb);
        return compareGuestsByArrivalDesc(a, b);
      });
  }, [guests, isAssignedToMe, today]);

  const myClosedGuests = useMemo(() => {
    return guests
      .filter(g => !g.archived && isAssignedToMe(g) && followupQueue(toQueueInput(g), today) === "completed")
      .sort(compareGuestsByArrivalDesc);
  }, [guests, isAssignedToMe, today]);

  const myFidelizedGuests = useMemo(() => {
    return guests
      .filter(g => !g.archived && isFidelise(g) && (isAssignedToMe(g) || (g.suiviTermine && g.retirePar === userId)))
      .sort(compareGuestsByArrivalDesc);
  }, [guests, isAssignedToMe, isFidelise, userId]);

  // 3. Retired guests (Sans suite) - sorted most recent first (descending arrival date)
  const retiredGuests = useMemo(() => {
    return guests
      .filter(g => {
        if (g.archived) return false;
        if (g.statutAffectation !== 'sans_suite' || g.suiviTermine) return false;
        if (isIntegrationLeader || canDispatchAll) return true;
        return g.retirePar === userId || g.assigned_to === userId;
      })
      .sort(compareGuestsByArrivalDesc);
  }, [guests, isIntegrationLeader, canDispatchAll, userId]);

  const completedGuests = useMemo(() => {
    return guests
      .filter(g => {
        if (g.archived) return false;
        if (!isFidelise(g)) return false;
        if (isIntegrationLeader || canDispatchAll) return true;
        if (!userId) return false;
        return g.assigned_to === userId || (g.suiviTermine && g.retirePar === userId)
          || (!g.assigned_to && Boolean(userName) && g.responsible === userName);
      })
      .sort(compareGuestsByArrivalDesc);
  }, [guests, isIntegrationLeader, canDispatchAll, userId, userName, isFidelise]);

  // Actions for Triage Workflow
  const handleConfirmConserve = async (payload: ConserveGuestPayload) => {
    if (!qualifyingGuest || !churchId) return;
    const guestId = qualifyingGuest.id;
    const res = await conserveGuestAction({
      churchId,
      guestId,
      payload
    });
    if (res.success) {
          notify(`${qualifyingGuest.firstName} a été ajouté(e) avec succès à votre suivi "Mes âmes" !`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("poimen:soul-updated", { detail: { guestId } }));
      }
      setGuests(prev => prev.map(g => {
        if (g.id !== guestId) return g;
        return {
          ...g,
          statutAffectation: 'conserve',
          appelAbouti: true,
          retryOn: null,
          prevuRevenir: Boolean(payload.prevuRevenir),
          estRevenuCulte: Boolean(payload.estRevenuCulte),
          choisiNotreEglise: Boolean(payload.choisiNotreEglise),
          groupeWhatsapp: Boolean(payload.groupeWhatsapp),
          interetFormation: Boolean(payload.interetFormation),
          pcnc: Boolean(payload.interetFormation && payload.pcnc),
          interetCDM: Boolean(payload.interetCDM),
          integreCDM: Boolean(payload.interetCDM && payload.integreCDM),
          cdmHostFirstName: payload.interetCDM && payload.integreCDM ? (payload.cdmHostFirstName || "").trim() : "",
          piliers1: Boolean(payload.piliers1),
          souhaitSuivi: payload.neSouhaitePlusEtreContacte ? false : Boolean(payload.souhaitSuivi),
          souhaiteEtreContacte: !payload.neSouhaitePlusEtreContacte,
          rdvPastoral: Boolean(payload.rdvPastoral),
          visiteDomicile: Boolean(payload.visiteDomicile),
          aps: Boolean(payload.aps),
          commentaireSuivi: payload.commentaireSuivi || g.commentaireSuivi
        };
      }));
    } else {
      notify("Erreur lors de la qualification : " + res.error);
    }
  };

  const handleConfirmRetire = async (payload: RetirePayload) => {
    if (!retiringGuest || !churchId) return;
    await executeGuestRetirement(retiringGuest, payload);
  };

  const handleConfirmRecontact = async (payload: RecontactGuestPayload) => {
    if (!qualifyingGuest || !churchId) return;
    const guest = qualifyingGuest;
    const baseRaw = replaceFollowupNote(guest.rawCommentaireSuivi || guest.commentaireSuivi || "", payload.commentaireSuivi);
    let nextRaw = setRetryDay(baseRaw, payload.retryOn, payload.markAttempt ? new Date() : undefined);
    nextRaw = nextRaw.replace(/\[RAISON_ECHEC:[^\]]*\]\s*/gi, "").trim();
    if (payload.raisonEchec) nextRaw = `[RAISON_ECHEC: ${payload.raisonEchec}] ${nextRaw}`.trim();

    const dbUpdates: Record<string, any> = {
      ne_decroche_pas: Boolean(payload.neDecrochePas),
      faux_numero: Boolean(payload.fauxNumero),
      raison_echec: payload.raisonEchec,
      commentaire_suivi: nextRaw,
    };

    setGuests(prev => prev.map(g => g.id === guest.id ? {
      ...g,
      retryOn: payload.retryOn,
      neDecrochePas: Boolean(payload.neDecrochePas),
      fauxNumero: Boolean(payload.fauxNumero),
      raisonEchec: payload.raisonEchec,
      commentaireSuivi: payload.commentaireSuivi,
      rawCommentaireSuivi: nextRaw,
      lastCallAttemptAt: payload.markAttempt ? new Date().toISOString() : g.lastCallAttemptAt,
    } : g));

    const actionRes = await updateGuestRecordAction({
      guestId: guest.id,
      churchId,
      updates: dbUpdates,
    });
    if (!actionRes.success) {
      const { error } = await supabase.from("invites").update(dbUpdates).eq("id", guest.id);
      if (error) {
        await supabase.from("invites").update({ commentaire_suivi: nextRaw }).eq("id", guest.id);
      }
    }
    notify(`${guest.firstName} placé(e) dans « À recontacter »${payload.retryOn ? ` (${formatDisplayDate(payload.retryOn)})` : ""}.`);
  };

  const handleConfirmRetireFromCr = async (payload: RetirePayload) => {
    if (!qualifyingGuest || !churchId) return;
    await executeGuestRetirement(qualifyingGuest, payload);
  };

  const mySoulsCount = useMemo(() => {
    return guests.filter(g => !g.archived && isAssignedToMe(g) && followupQueue(toQueueInput(g), today) === "active").length;
  }, [guests, isAssignedToMe, today]);

  const allSoulsCount = useMemo(() => {
    return guests.filter(g => {
      if (g.archived) return false;
      if (g.statutAffectation === 'sans_suite') return false;
      if (g.statutAffectation === 'a_affecter' && !g.assigned_to) return false;
      return true;
    }).length;
  }, [guests]);

  const filtered = useMemo(() => {
    const sourceGuests = currentView === "completed" ? completedGuests : guests;
    return sourceGuests.filter(g => {
      if (g.archived) return false;
      // Exclude retired guests from active souls
      if (g.statutAffectation === 'sans_suite' && !((currentView === 'stats' || currentView === 'completed') && g.suiviTermine)) return false;

      if (currentView === 'reminders') {
        const hasCounselor = Boolean(g.assigned_to || (g.responsible && g.responsible !== "Non assigné" && g.responsible.trim() !== ""));
        if (!hasCounselor || g.suiviTermine || g.appelAbouti || g.statutAffectation === 'conserve') return false;
        if (!isIntegrationLeader && !canDispatchAll) {
          const isAssignedToMe = g.assigned_to === userId || (!g.assigned_to && userName && g.responsible === userName);
          if (!isAssignedToMe) return false;
        }
      // In "En suivi" view (strictly the user's active followed souls, excluding due retries):
      } else if (currentView === 'my_souls') {
        if (!isAssignedToMe(g)) return false;
        if (followupQueue(toQueueInput(g), today) !== "active") return false;
      } else if (currentView === 'all_souls') {
        // For leader in "Toutes les âmes": exclude unassigned unless filtered, only show active/conserved or assigned
        if (g.statutAffectation === 'a_affecter' && !g.assigned_to) return false;
      } else if (currentView !== 'completed') {
        // The completed view is already scoped to the counselor's visible guests.
        if (!isIntegrationLeader && !canDispatchAll) {
          const isAssignedToMe = g.assigned_to === userId || (!g.assigned_to && userName && g.responsible === userName);
          const isMyCompletedFollowup = g.suiviTermine && (g.retirePar === userId || isAssignedToMe);
          if (!isAssignedToMe && !isMyCompletedFollowup) return false;
          if (!isFidelise(g) && g.statutAffectation !== 'conserve' && !g.appelAbouti) return false;
        }
      }

      if (currentView !== "completed" && currentView !== "reminders" && personView.filter === "contact" && (g.appelAbouti || g.fauxNumero || g.neDecrochePas || g.souhaiteEtreContacte === false)) return false;
      if (currentView !== "completed" && currentView !== "reminders" && personView.filter === "unassigned" && (userRole?.startsWith("integration_") ? !!g.assigned_to : !!g.responsible && g.responsible !== "Non assigné")) return false;

      const matchesSearch = currentView === "reminders" || `${g.firstName} ${g.lastName}`.toLowerCase().includes(search.toLowerCase());
      const matchesArrivalDates = currentView === "reminders" || arrivalDatesFilter.length === 0 || (Boolean(g.arrivalDate) && arrivalDatesFilter.includes(g.arrivalDate));
      const guestDate = new Date(g.arrivalDate);
      const guestMonth = guestDate.getMonth().toString();
      const guestYear = guestDate.getFullYear().toString();
      const matchesMonth = currentView === "reminders" || arrivalMonth === "all" || guestMonth === arrivalMonth;
      const matchesYear = currentView === "reminders" || arrivalYear === "all" || guestYear === arrivalYear;
      
      const matchesLocalChurch = currentView === "reminders" || localChurchFilter === "all" || 
        (localChurchFilter === "yes" && g.localChurch) || 
        (localChurchFilter === "no" && !g.localChurch) ||
        (localChurchFilter === "chosen" && Boolean(g.choisiNotreEglise)) ||
        (localChurchFilter === "fidelized" && isFidelise(g));

      const guestFamily = (g.famille_disciple || "AUCUNE").trim();
      const matchesFamily = currentView === "reminders" || familyFilter === "all" ||
        (familyFilter === "AUCUNE" ? (guestFamily === "AUCUNE" || !g.famille_disciple) : (guestFamily.toLowerCase() === familyFilter.toLowerCase()));

      const matchesCounselor = currentView === "my_souls" || selectedCounselorFilter === "all" ||
        assignedCounselorId(g, counselors) === selectedCounselorFilter;

      return matchesSearch && matchesArrivalDates && matchesMonth && matchesYear && matchesLocalChurch && matchesFamily && matchesCounselor;
    }).sort((a, b) => {
      if (currentView === "reminders") {
        const lastReminderDate = (guest: Guest) => {
          const counselor = resolveAssignedCounselor(guest, counselors);
          return counselor?.id
            ? reminderLog.latestByGuestAndCounselor[reminderHistoryKey(guest.id, counselor.id)] || ""
            : "";
        };
        return lastReminderDate(a).localeCompare(lastReminderDate(b)) || compareGuestsByArrivalDesc(a, b);
      }
      return compareGuestsByArrivalDesc(a, b);
    });
  }, [guests, completedGuests, currentView, isIntegrationLeader, canDispatchAll, userId, userName, personView.filter, userRole, search, arrivalDatesFilter, arrivalMonth, arrivalYear, localChurchFilter, familyFilter, selectedCounselorFilter, counselors, reminderLog.latestByGuestAndCounselor, isFidelise]);

  const assignmentShareGuests = useMemo(() => {
    if (!currentPreview || currentPreview.error) return [];
    // Older databases still support the existing arrival-date links.
    const selected = currentPreview.guests?.slice() ?? guests.filter(guest => {
      const legacyCounselorName = guest.responsible?.trim() || "";
      const hasCounselor = Boolean(guest.assigned_to || (legacyCounselorName && legacyCounselorName.toLocaleLowerCase("fr") !== "non assigné"));
      return hasCounselor && !guest.archived && guest.arrivalDate >= assignmentShareFromDate && guest.arrivalDate <= assignmentShareThroughDate;
    });
    return selected.sort((a, b) => {
      const counselorA = resolveAssignedCounselor(a, counselors)?.display_name || a.responsible || "";
      const counselorB = resolveAssignedCounselor(b, counselors)?.display_name || b.responsible || "";
      return counselorA.localeCompare(counselorB, "fr")
        || (a.lastName || "").localeCompare(b.lastName || "", "fr")
        || (a.firstName || "").localeCompare(b.firstName || "", "fr");
    });
  }, [currentPreview, guests, assignmentShareFromDate, assignmentShareThroughDate, counselors]);

  const assignmentShareCounselorCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const guest of assignmentShareGuests) {
      const counselor = resolveAssignedCounselor(guest, counselors);
      const name = counselor?.display_name || guest.responsible || "Conseiller";
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()].sort(([nameA], [nameB]) => nameA.localeCompare(nameB, "fr"));
  }, [assignmentShareGuests, counselors]);

  const assignmentShareMessage = useMemo(() => {
    if (!assignmentShareUrl || assignmentPreviewLoading || currentPreview?.error) return "";
    const counselorNames = assignmentShareCounselorCounts.map(([name]) => name);
    const count = assignmentShareGuests.length.toLocaleString("fr-FR");
    const countLabel = assignmentShareGuests.length > 1 ? "personnes" : "personne";
    const peopleSentence = assignmentShareGuests.length === 0
      ? "Aucune personne n’est à contacter pour cette sélection."
      : `Au total, ${count} ${countLabel} ${assignmentShareGuests.length > 1 ? "sont" : "est"} à contacter.`;
    const counselorSentence = counselorNames.length === 0
      ? "Aucun conseiller n’a d’affectation pour cette sélection."
      : `${counselorNames.length === 1 ? "Le conseiller concerné est :" : "Les conseillers concernés sont :"} ${formatCounselorNames(counselorNames)}.`;
    const action = assignmentDateBasis === "assignment" ? "affectées" : "accueillies";
    const periodSentence = assignmentShareFromDate === assignmentShareThroughDate
      ? `La liste regroupe les personnes ${action} le ${formatMessageDate(assignmentShareFromDate)}.`
      : `La liste regroupe les personnes ${action} du ${formatMessageDate(assignmentShareFromDate)} au ${formatMessageDate(assignmentShareThroughDate)}.`;
    return [
      "Chère famille,",
      "",
      "Voici le lien pour consulter les affectations des personnes à contacter :",
      assignmentShareUrl,
      "",
      `${periodSentence} ${peopleSentence}`,
      "",
      counselorSentence,
      "",
      "Chacun peut sélectionner son nom sur la page pour consulter les personnes qui lui ont été confiées. Merci de prendre contact avec elles et d’assurer leur suivi.",
      "",
      "Ministère de l’Intégration"
    ].join("\n");
  }, [assignmentDateBasis, assignmentPreviewLoading, currentPreview?.error, assignmentShareUrl, assignmentShareFromDate, assignmentShareThroughDate, assignmentShareGuests.length, assignmentShareCounselorCounts]);

  const familyServiceDateGuests = useMemo(
    () => guests
      .filter(guest => !guest.archived && guest.arrivalDate === familyServiceShareDate)
      .sort((a, b) => (a.lastName || "").localeCompare(b.lastName || "", "fr") || (a.firstName || "").localeCompare(b.firstName || "", "fr")),
    [guests, familyServiceShareDate]
  );
  const familyServiceVisibleGuests = useMemo(
    () => familyServiceDateGuests.filter(guest => !familyServiceHiddenGuestIds.includes(guest.id)),
    [familyServiceDateGuests, familyServiceHiddenGuestIds]
  );
  const selectedServiceFamily = familyServiceShareFamilyName;
  const familyServiceShareMessage = useMemo(() => {
    if (!familyServiceShareUrl || !selectedServiceFamily) return "";
    const count = familyServiceVisibleGuests.length.toLocaleString("fr-FR");
    const countLabel = familyServiceVisibleGuests.length > 1 ? "personnes" : "personne";
    const expirySentence = familyServiceShareExpiresAt
      ? `Le lien est valable jusqu’au ${new Date(familyServiceShareExpiresAt).toLocaleDateString("fr-BE")}.`
      : "Le lien reste valable 30 jours.";
    return [
      "Bonjour à toute la famille,",
      "",
      `Famille de service : ${selectedServiceFamily}.`,
      `Voici le lien des invités accueillis le dimanche ${formatMessageDate(familyServiceShareDate)}, pendant votre service.`,
      `${count} ${countLabel} ${familyServiceVisibleGuests.length > 1 ? "ont été reçues" : "a été reçue"}.`,
      "",
      "Vous pourrez consulter les informations renseignées sur leurs fiches, puis préparer le compte rendu du call center et le télécharger en PDF depuis la page.",
      familyServiceShareUrl,
      "",
      expirySentence,
      "",
      "Ministère de l’Intégration"
    ].join("\n");
  }, [familyServiceShareUrl, selectedServiceFamily, familyServiceVisibleGuests.length, familyServiceShareDate, familyServiceShareExpiresAt]);

  const reminderBulkCounselor = selectedCounselorObj || (!isIntegrationLeader && !canDispatchAll
    ? counselors.find(counselor => counselor.id === userId) || null
    : null);
  const reminderBulkCount = reminderBulkCounselor
    ? filtered.filter(guest => {
        const counselor = resolveAssignedCounselor(guest, counselors);
        if (counselor?.id !== reminderBulkCounselor.id) return false;
        const historyKey = reminderHistoryKey(guest.id, reminderBulkCounselor.id);
        return getReminderEligibility(toGuestNotificationTarget({
          ...guest,
          lastReminderSentAt: reminderLog.latestByGuestAndCounselor[historyKey]
        })).eligible;
      }).length
    : 0;

  const isAnyFilterActive = useMemo(() => {
    return search.trim() !== "" || arrivalDatesFilter.length > 0 || arrivalMonth !== "all" || arrivalYear !== "all" || localChurchFilter !== "all" || familyFilter !== "all" || (!isMySouls && selectedCounselorFilter !== "all");
  }, [search, arrivalDatesFilter, arrivalMonth, arrivalYear, localChurchFilter, familyFilter, selectedCounselorFilter, isMySouls]);

  const resetAllFilters = () => {
    setSearch("");
    setArrivalDatesFilter([]);
    setArrivalMonth("all");
    setArrivalYear("all");
    setLocalChurchFilter("all");
    setFamilyFilter("all");
    setSelectedCounselorFilter("all");
  };

  const openNewGuest = () => {
    setNewGuest({ ...emptyGuestRegistration(), responsible: userName || "" });
    setEditingGuestId(null);
    setIsAddModalOpen(true);
  };

  const brebisCount = filtered.filter(g => g.status === "Brebi").length;
  const callsSuccess = filtered.filter(g => g.appelAbouti).length;
  const noChurch = filtered.filter(g => !g.localChurch).length;
  const apsCount = filtered.filter(g => g.aps).length;
  const phoneCount = filtered.filter(g => g.phone && g.phone.trim() !== "").length;
  const groupeWhatsappCount = filtered.filter(g => g.groupeWhatsapp).length;
  const cocktailBienvenueCount = filtered.filter(g => g.cocktailBienvenue).length;
  const returnedCount = filtered.filter(g => hasReturnedToChurch(g, period)).length;
  const interetPCNC = filtered.filter(g => g.interetFormation).length;
  const pcnc001 = filtered.filter(g => g.pcnc).length;
  const pcnc101 = filtered.filter(g => g.p101).length;
  const pcnc201 = filtered.filter(g => g.p201).length;
  const pcnc301 = filtered.filter(g => g.p301).length;
  const totalPCNC = filtered.filter(g => g.pcnc || g.p101 || g.p201 || g.p301).length;
  const fidelisees = filtered.filter(isFidelise).length;
  const dansFamilleDiscipleCount = filtered.filter(g => g.dansFamilleDisciple).length;
  const integreCDMCount = filtered.filter(g => g.integreCDM).length;
  const veutServirCount = filtered.filter(g => g.veutServir).length;
  const devenuStarCount = filtered.filter(g => g.devenuStar).length;
  const baptemeEauCount = filtered.filter(g => g.baptemeEau).length;
  
  const avgParticipationCDM = Math.round(filtered.reduce((acc, g) => acc + calculateRate(g, thursdays), 0) / (filtered.length || 1));
  const avgParticipationCulte = Math.round(filtered.reduce((acc, g) => acc + calculateRate(g, sundays), 0) / (filtered.length || 1));

  if (loading && guests.length === 0) {
    return <PoimenLoader variant="page" label="Chargement de vos affectations…" />;
  }


  const listFilterCount =
    Number(arrivalDatesFilter.length > 0 || arrivalMonth !== "all" || arrivalYear !== "all") +
    Number(localChurchFilter !== "all") +
    Number(familyFilter !== "all") +
    Number(!isMySouls && selectedCounselorFilter !== "all");
  const presencePeriod = selectedMonth === -1
    ? "toute l’année"
    : new Date(selectedYear, selectedMonth).toLocaleDateString("fr-BE", { month: "long" });
  const peopleToolbar = (
    <PeopleListToolbar
      key={currentView}
      compact
      search={search}
      onSearch={setSearch}
      countLabel={isAnyFilterActive || personView.filter ? `${filtered.length} résultat${filtered.length === 1 ? "" : "s"}` : ""}
      activeCount={listFilterCount}
      onReset={resetAllFilters}
      period={`Présences : ${presencePeriod} ${selectedYear}`}
    >
      <div className={styles.filterChip} role="group" aria-label="Date d’arrivée">
        <span className={styles.filterLabel}><Calendar size={12} /> Arrivée</span>
        <button
          type="button"
          onClick={() => setIsArrivalDateModalOpen(true)}
          className={`${styles.arrivalFilterBtn} ${arrivalDatesFilter.length > 0 ? styles.arrivalFilterBtnActive : ""}`}
          aria-label={arrivalDatesFilter.length > 0 ? `Dates d’arrivée sélectionnées : ${arrivalDatesFilter.length}` : "Choisir les dates d’arrivée"}
        >
          <CalendarDays size={13} style={{ color: "var(--gold)" }} />
          <span>
            {arrivalDatesFilter.length === 0
              ? "Toutes dates"
              : arrivalDatesFilter.length === 1
              ? formatDisplayDate(arrivalDatesFilter[0])
              : `${arrivalDatesFilter.length} dates`}
          </span>
        </button>
        {arrivalDatesFilter.length > 0 && (
          <button
            type="button"
            className={styles.clearArrivalDates}
            onClick={() => setArrivalDatesFilter([])}
            aria-label="Effacer les dates d’arrivée"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
        <CustomSelect
          size="sm"
          ariaLabel="Mois d’arrivée"
          style={{ minWidth: 120 }} value={arrivalMonth}
          onChange={setArrivalMonth}
          searchable={false}
          options={[
            { value: "all", label: "Tous mois" },
            ...["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"].map((m, i) => ({
              value: i.toString(),
              label: m
            }))
          ]}
        />
        <CustomSelect
          size="sm"
          ariaLabel="Année d’arrivée"
          style={{ minWidth: 125 }} value={arrivalYear}
          onChange={setArrivalYear}
          searchable={false}
          options={[
            { value: "all", label: "Toutes années" },
            ...availableYears.map(y => ({ value: y, label: y }))
          ]}
        />
      </div>

      <div className={styles.filterChip} role="group" aria-label="Période des présences">
        <span className={styles.filterLabel}>Présences</span>
        <CustomSelect
          size="sm"
          ariaLabel="Mois des présences"
          style={{ minWidth: 120 }} value={selectedMonth.toString()}
          onChange={val => setSelectedMonth(parseInt(val, 10))}
          searchable={false}
          options={[
            { value: "-1", label: "Tous mois" },
            ...["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"].map((m, i) => ({
              value: i.toString(),
              label: m
            }))
          ]}
        />
        <CustomSelect
          size="sm"
          ariaLabel="Année des présences"
          style={{ minWidth: 95 }} value={selectedYear.toString()}
          onChange={val => setSelectedYear(parseInt(val, 10))}
          searchable={false}
          options={availableYears.map(y => ({ value: y, label: y }))}
        />
      </div>

      <div className={styles.filterChip} role="group" aria-label="Église locale">
        <span className={styles.filterLabel}>Église locale</span>
        <CustomSelect
          size="sm"
          ariaLabel="Filtrer par église locale"
          style={{ minWidth: 145 }} value={localChurchFilter}
          onChange={setLocalChurchFilter}
          searchable={false}
          options={[
            { value: "all", label: "Tous (avec/sans)" },
            { value: "fidelized", label: "Fidélisés" },
            { value: "chosen", label: chosenLocalChurchShort },
            { value: "no", label: "Sans église à l’arrivée" },
            { value: "yes", label: "Avec église à l’arrivée" }
          ]}
        />
      </div>

      <div className={styles.filterChip} role="group" aria-label="Famille de disciples">
        <span className={styles.filterLabel}>Famille de disciples</span>
        <CustomSelect
          size="sm"
          ariaLabel="Filtrer par famille de disciples"
          style={{ minWidth: 155 }} value={familyFilter}
          onChange={setFamilyFilter}
          searchable={availableFamilies.length >= 8}
          options={[
            { value: "all", label: "Toutes familles" },
            { value: "AUCUNE", label: "AUCUNE (Non affectée)" },
            ...availableFamilies.map(fam => ({ value: fam, label: fam }))
          ]}
        />
      </div>
      {canViewCr && !isMySouls && (
        <div className={styles.filterChip} role="group" aria-label="Conseiller">
          <span className={styles.filterLabel}>Conseiller</span>
          <CustomSelect
            size="sm"
            ariaLabel="Filtrer par conseiller"
            style={{ minWidth: 175 }}
            value={selectedCounselorFilter}
            onChange={setSelectedCounselorFilter}
            searchable={counselors.length >= 6}
            options={[
              { value: "all", label: "Tous les conseillers" },
              ...counselors.map(counselor => ({ value: counselor.id, label: counselor.display_name }))
            ]}
          />
        </div>
      )}
    </PeopleListToolbar>
  );

  const completedQuery = completedSearch.trim().toLocaleLowerCase("fr-BE");
  const fidelizedListSource = currentView === "my_fidelized" ? myFidelizedGuests : completedGuests;
  const visibleCompleted = fidelizedListSource.filter(guest =>
    `${guest.firstName} ${guest.lastName}`.toLocaleLowerCase("fr-BE").includes(completedQuery)
  );
  const personCount = (count: number) => `${count} personne${count === 1 ? "" : "s"}`;
  const viewCounts: Partial<Record<ViewTab, string>> = {
    my_souls: personCount(mySoulsCount),
    my_assignments: personCount(myPendingGuests.length),
    my_retries: personCount(myRetryGuests.length),
    my_closed: `${myClosedGuests.length} dossier${myClosedGuests.length === 1 ? "" : "s"}`,
    my_fidelized: personCount(myFidelizedGuests.length),
    unassigned: personCount(unassignedGuests.length),
    all_souls: selectedCounselorObj
      ? `${personCount(filtered.length)} · ${selectedCounselorObj.display_name}`
      : personCount(allSoulsCount),
    reminders: personCount(filtered.length),
    completed: personCount(completedGuests.length),
    retired: `${retiredGuests.length} dossier${retiredGuests.length === 1 ? "" : "s"}`,
  };
  const selectView = (view: ViewTab, section?: "share" | "history") => {
    setExpandedId(null);
    setCurrentView(view);
    if (section) setAssignmentSection(section);
  };

  const activeDrawer =
    currentView === "unassigned" || currentView === "assignments"
      ? "dispatch"
      : currentView === "all_souls"
        ? "directory"
        : currentView === "reminders" || currentView === "completed" || currentView === "retired"
          ? "archive"
          : "mine";

  const myActionableCount = myPendingGuests.length + myRetryGuests.length;
  const drawerTabs: DrawerTabItem[] = [
    {
      id: "mine",
      label: "Mon suivi",
      count: myActionableCount,
      active: activeDrawer === "mine",
      onSelect: () => selectView(myPendingGuests.length > 0 ? "my_assignments" : myRetryGuests.length > 0 ? "my_retries" : "my_souls"),
    },
    ...(canViewCr
      ? [
          {
            id: "dispatch",
            label: "Affectations",
            count: unassignedGuests.length,
            active: activeDrawer === "dispatch",
            onSelect: () => selectView("unassigned"),
          },
          {
            id: "directory",
            label: "Annuaire",
            active: activeDrawer === "directory",
            onSelect: () => selectView("all_souls"),
          },
        ]
      : []),
    {
      id: "archive",
      label: "Clôture",
      active: activeDrawer === "archive",
      onSelect: () => selectView("reminders"),
    },
  ];

  const subTabs: DrawerTabItem[] =
    activeDrawer === "mine"
      ? [
          { id: "my_assignments", label: "À contacter", dot: "red", count: myPendingGuests.length, showZero: true, active: currentView === "my_assignments", onSelect: () => selectView("my_assignments") },
          { id: "my_retries", label: "À recontacter", dot: "amber", count: myRetryGuests.length, showZero: true, active: currentView === "my_retries", onSelect: () => selectView("my_retries") },
          { id: "my_souls", label: "En suivi", dot: "celadon", count: mySoulsCount, showZero: true, active: currentView === "my_souls", onSelect: () => selectView("my_souls") },
          { id: "my_closed", label: "Terminés", dot: "green", count: myClosedGuests.length, showZero: true, active: currentView === "my_closed", onSelect: () => selectView("my_closed") },
          { id: "my_fidelized", label: "Fidélisés", accent: "fidelized", dividerBefore: true, count: myFidelizedGuests.length, showZero: true, active: currentView === "my_fidelized", onSelect: () => selectView("my_fidelized") },
        ]
      : activeDrawer === "dispatch"
        ? [
            { id: "unassigned", label: "À affecter", count: unassignedGuests.length, active: currentView === "unassigned", onSelect: () => selectView("unassigned") },
            { id: "share", label: "Partager", active: currentView === "assignments" && assignmentSection === "share", onSelect: () => selectView("assignments", "share") },
            { id: "history", label: "Historique", active: currentView === "assignments" && assignmentSection === "history", onSelect: () => selectView("assignments", "history") },
          ]
        : activeDrawer === "directory"
          ? [
              { id: "all_souls", label: "Suivi de l’équipe", count: allSoulsCount, active: currentView === "all_souls", onSelect: () => selectView("all_souls") },
              { id: "all_invites", label: "Tous les invités", active: false, href: "/dashboard/invites" },
              { id: "families", label: "Par famille", active: false, href: "/dashboard/invites?view=families" },
            ]
          : [
              { id: "reminders", label: "Relances", active: currentView === "reminders", onSelect: () => selectView("reminders") },
              { id: "completed", label: "Fidélisés", count: completedGuests.length, active: currentView === "completed", onSelect: () => selectView("completed") },
              { id: "retired", label: "Sans suite", count: retiredGuests.length, active: currentView === "retired", onSelect: () => selectView("retired") },
            ];

  return (
    <div className={`people-screen integration-people-screen ${soulStyles.workspace}`}>
      
      {personView.requestedId && !personView.selected && !loading && <div className="ux-list-context"><span>Cette fiche n’est pas disponible dans la liste actuelle.</span><button type="button" onClick={personView.closePerson}>Fermer</button></div>}
      {personView.selected && <GuestArrivalDetailsModal isOpen guest={personView.selected} onClose={personView.closePerson} />}
      {personView.filter && <div className="ux-list-context"><span>{personView.filter === "contact" ? "Premiers contacts à établir" : "Invités sans responsable"}</span><button type="button" onClick={personView.clearFilter}>Afficher tout</button></div>}
      <FollowupDrawerNav drawers={drawerTabs} subItems={subTabs} />

      <FollowupHeading
        title={viewTitle[currentView]}
        count={viewCounts[currentView]}
        onAdd={isIntegrationOrCounselor ? openNewGuest : undefined}
      />

          {typeof window !== "undefined" && isAddModalOpen && createPortal(
            <div
              className="modal-overlay"
              onClick={event => {
                if (event.target === event.currentTarget && !isSaving) {
                  setIsAddModalOpen(false);
                  setEditingGuestId(null);
                }
              }}
            >
              <div className={`custom-modal fade-in ${formStyles.modal}`}>
              <header className={formStyles.header}>
                <span className={formStyles.eyebrow}>ACCUEIL · FORMULAIRE INVITÉ</span>
                <h2>{editingGuestId ? "Modifier les informations" : "Accueillir une nouvelle personne"}</h2>
                <p>Une fiche claire pour faire connaissance et préparer son accompagnement.</p>
                <button type="button" className={formStyles.close} aria-label="Fermer le formulaire" onClick={() => { setIsAddModalOpen(false); setEditingGuestId(null); }}><X size={20} /></button>
              </header>
              <form onSubmit={handleSaveGuest} className={formStyles.form}>
              {formError && <p className="ux-form-error" role="alert">{formError}</p>}
              <p className={formStyles.note}>Les champs marqués d’un * et les choix Oui / Non sont obligatoires.</p>
              <fieldset disabled={isSaving} style={{ display: "contents", border: 0 }}>
                <GuestRegistrationFields value={newGuest} onChange={patch => setNewGuest(previous => ({...previous, ...patch}))} onChooseCountry={() => setIsCountryModalOpen(true)} />
                <div className={formStyles.actions}>
                  <button type="button" className="btn btn-subtle" onClick={() => { setIsAddModalOpen(false); setEditingGuestId(null); }}>Annuler</button>
                  <button type="submit" className="btn btn-primary" disabled={isSaving}>{isSaving ? "Enregistrement…" : "Enregistrer la fiche"}</button>
                </div>
              </fieldset>
</form>
              </div>
            </div>,
            document.body
          )}

          <CountryPickerModal
            isOpen={isCountryModalOpen}
            onClose={() => setIsCountryModalOpen(false)}
            value={newGuest.pays || "Belgique"}
            onChange={val => setNewGuest({...newGuest, pays: val})}
          />

          <CrCallCenterModal
            isOpen={isCrModalOpen}
            onClose={() => setIsCrModalOpen(false)}
            guests={guests}
            churchName="CHARLEROI"
          />

          <ArrivalDateFilterModal
            isOpen={isArrivalDateModalOpen}
            onClose={() => setIsArrivalDateModalOpen(false)}
            selectedDates={arrivalDatesFilter}
            guests={guests}
            onApply={setArrivalDatesFilter}
          />



      {currentView === 'assignments' ? (
        <section className={shareStyles.workspace} aria-label="Gestion des affectations">
          {assignmentSection === "history" ? (
            churchId && <AssignmentHistory key={churchId} churchId={churchId} canViewTeam={canViewCr} guests={guests} onOpenGuest={setSelectedArrivalGuest} />
          ) : <>
          <div className={shareStyles.audiencePicker} role="group" aria-label="Destinataires du partage">
            <button type="button" aria-pressed={shareAudience === "counselors"} onClick={() => setShareAudience("counselors")} className={`${shareStyles.audienceOption} ${shareAudience === "counselors" ? shareStyles.selectedAudience : ""}`}>
              <UserCheck size={17} aria-hidden="true" /> Conseillers
            </button>
            <button type="button" aria-pressed={shareAudience === "followup"} onClick={() => setShareAudience("followup")} className={`${shareStyles.audienceOption} ${shareAudience === "followup" ? shareStyles.selectedAudience : ""}`}>
              <KeyRound size={17} aria-hidden="true" /> Suivi terrain
            </button>
            {canViewCr && <button type="button" aria-pressed={shareAudience === "family"} onClick={() => setShareAudience("family")} className={`${shareStyles.audienceOption} ${shareAudience === "family" ? shareStyles.selectedAudience : ""}`}>
              <Users size={17} aria-hidden="true" /> Famille de service
            </button>}
          </div>
          {shareAudience === "followup" && (
            <div className={shareStyles.shareCard} aria-label="Lien de suivi terrain protégé par code PIN">
              <header className={shareStyles.cardHeader}>
                <div>
                  <h2>Lien de suivi conseillers</h2>
                  <p>
                    Lien permanent protégé par code PIN à 4 chiffres : l’adresse ne change plus, vous modifiez uniquement le code ou coupez l’accès quand vous voulez.
                  </p>
                </div>
              </header>

              {activeFollowupLinkMeta?.exists && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 14px", borderRadius: 12, border: `1px solid ${activeFollowupLinkMeta.active ? "color-mix(in srgb, var(--green) 32%, var(--border))" : "color-mix(in srgb, var(--orange) 36%, var(--border))"}`, background: activeFollowupLinkMeta.active ? "color-mix(in srgb, var(--green-bg) 55%, var(--surface-solid))" : "color-mix(in srgb, var(--orange-bg) 55%, var(--surface-solid))" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--cream)" }}>
                    <Lock size={15} style={{ color: activeFollowupLinkMeta.active ? "var(--green)" : "var(--orange)", flexShrink: 0 }} aria-hidden="true" />
                    <span>
                      {activeFollowupLinkMeta.active ? (
                        <>
                          <strong>Accès ouvert</strong>
                          {activeFollowupLinkMeta.lastUsedAt ? ` · dernière utilisation le ${new Date(activeFollowupLinkMeta.lastUsedAt).toLocaleDateString("fr-BE")}` : " · lien permanent actif"}.
                        </>
                      ) : (
                        <>
                          <strong>Accès coupé</strong> — le même lien reste conservé et peut être réactivé à tout moment.
                        </>
                      )}
                    </span>
                  </div>
                  {activeFollowupLinkMeta.active ? (
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      disabled={isTogglingFollowupAccess}
                      onClick={() => void handleToggleFollowupAccess(false)}
                      style={{ color: "var(--red)", borderColor: "color-mix(in srgb, var(--red) 32%, var(--border))" }}
                    >
                      {isTogglingFollowupAccess ? "Mise à jour…" : "Couper l’accès"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isTogglingFollowupAccess}
                      onClick={() => void handleToggleFollowupAccess(true)}
                    >
                      {isTogglingFollowupAccess ? "Mise à jour…" : "Redonner l’accès"}
                    </button>
                  )}
                </div>
              )}

              {followupShareUrl && (
                <div className={shareStyles.linkResult}>
                  <strong style={{ color: "var(--cream)", fontSize: 13.5 }}>
                    Lien permanent{followupSharePin ? <> · Code PIN : <span style={{ color: "var(--accent)", letterSpacing: "0.14em" }}>{followupSharePin}</span></> : ""}
                  </strong>
                  <div style={{ display: "grid", gap: 8 }}>
                    <div className={shareStyles.copyRow}>
                      <input
                        id="followup-share-url"
                        value={followupShareUrl}
                        readOnly
                        onFocus={event => event.currentTarget.select()}
                        style={{ flex: "1 1 340px", minWidth: 0, minHeight: 40, padding: "8px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", fontSize: 12 }}
                      />
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={async () => {
                          try { await navigator.clipboard.writeText(followupShareUrl); notify("Lien copié."); }
                          catch { notify("Sélectionnez le lien pour le copier."); }
                        }}
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
                        <Copy size={14} /> Copier le lien
                      </button>
                    </div>
                    <details className={shareStyles.disclosure}>
                      <summary>Partager sur WhatsApp</summary>
                      <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                        {(() => {
                          const waMessage = [
                            `Bonjour l’équipe d’intégration${churchName ? ` ${churchName}` : ""},`,
                            "",
                            "Voici le lien pour consulter toutes les personnes dont vous avez la charge et mettre à jour leur suivi en direct :",
                            followupShareUrl,
                            ...(followupSharePin ? ["", `Code PIN d’accès : *${followupSharePin}*`] : []),
                          ].join("\n");
                          return (
                            <>
                              <textarea
                                aria-label="Message WhatsApp de suivi terrain"
                                value={waMessage}
                                readOnly
                                rows={6}
                                onFocus={event => event.currentTarget.select()}
                                style={{ width: "100%", resize: "vertical", padding: "10px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", font: "inherit", fontSize: 12, lineHeight: 1.55 }}
                              />
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  onClick={async () => {
                                    try { await navigator.clipboard.writeText(waMessage); notify("Message WhatsApp copié."); }
                                    catch { notify("Sélectionnez le message pour le copier."); }
                                  }}
                                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                                >
                                  <Copy size={14} /> Copier le message
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(waMessage)}`, "_blank", "noopener,noreferrer")}
                                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                                >
                                  <Share2 size={14} /> Préparer dans WhatsApp
                                </button>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    </details>
                  </div>
                </div>
              )}

              {activeFollowupLinkMeta?.exists && !followupShareUrl && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "11px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)" }}>
                  <span style={{ fontSize: 12.5, color: "var(--cream-dim)" }}>
                    Lien créé avant le mode permanent : initialisez-le une fois pour le retrouver sur tous vos appareils.
                  </span>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    disabled={!churchId || followupPinCode.length !== 4 || isCreatingFollowupShare}
                    onClick={() => void handleCreateFollowupShare(true)}
                  >
                    Initialiser lien permanent
                  </button>
                </div>
              )}

              <div className={shareStyles.controls}>
                <div className={shareStyles.field}>
                  <span>{activeFollowupLinkMeta?.exists ? "Changer le code PIN" : "Code PIN à 4 chiffres"}</span>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={followupPinCode}
                      onChange={e => {
                        setFollowupPinCode(e.target.value.replace(/\D/g, "").slice(0, 4));
                        if (followupShareError) setFollowupShareError("");
                      }}
                      placeholder="4829"
                      aria-label="Code PIN d’équipe à 4 chiffres"
                      disabled={isCreatingFollowupShare}
                      style={{ width: 112, minHeight: 40, padding: "8px 12px", borderRadius: 10, border: "1px solid var(--control-border)", background: "var(--surface)", color: "var(--cream)", fontSize: 16, fontWeight: 700, letterSpacing: "0.22em", textAlign: "center", fontVariantNumeric: "tabular-nums" }}
                    />
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      disabled={isCreatingFollowupShare}
                      onClick={() => setFollowupPinCode(String(Math.floor(1000 + Math.random() * 9000)))}
                    >
                      Aléatoire
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className={activeFollowupLinkMeta?.exists ? "btn btn-subtle" : "btn btn-primary"}
                  disabled={!churchId || followupPinCode.length !== 4 || isCreatingFollowupShare}
                  onClick={() => void handleCreateFollowupShare(false)}
                >
                  {isCreatingFollowupShare ? <Loader2 size={16} className="animate-spin" /> : activeFollowupLinkMeta?.exists ? <KeyRound size={16} /> : <Share2 size={16} />}
                  {isCreatingFollowupShare ? "Enregistrement…" : activeFollowupLinkMeta?.exists ? "Changer le code PIN" : "Activer le lien"}
                </button>
              </div>

              {followupShareError && (
                <div role="alert" style={{ padding: "11px 13px", border: "1px solid rgba(239, 107, 107, 0.35)", borderRadius: 10, background: "rgba(239, 107, 107, 0.08)", color: "var(--cream)", fontSize: 12.5, lineHeight: 1.55 }}>
                  {followupShareError}
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Tous vos liens courts et votre message WhatsApp au même endroit :</span>
                <Link
                  href="/dashboard/liens"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 700, color: "var(--accent)", textDecoration: "none", whiteSpace: "nowrap" }}
                >
                  <span>Ouvrir Liens utiles</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
          {shareAudience === "counselors" && <div className={shareStyles.shareCard}>
            <header className={shareStyles.cardHeader}>
              <div><h2>Choisir les dates</h2>
              <p>Chaque conseiller retrouvera ses fiches depuis le lien de partage.</p></div>
            </header>

            <div className={shareStyles.controls}>
              <div className={`${shareStyles.field} ${shareStyles.dateBasis}`} role="group" aria-label="Date à utiliser pour le partage">
                <span>Filtrer par</span>
                <div className={shareStyles.dateModes}>
                  <button type="button" className={`btn btn-sm ${assignmentDateBasis === "arrival" ? "btn-primary" : "btn-subtle"}`} aria-pressed={assignmentDateBasis === "arrival"} disabled={isCreatingAssignmentShare} onClick={() => chooseAssignmentDateBasis("arrival")}>Date d’arrivée</button>
                  <button type="button" className={`btn btn-sm ${assignmentDateBasis === "assignment" ? "btn-primary" : "btn-subtle"}`} aria-pressed={assignmentDateBasis === "assignment"} disabled={isCreatingAssignmentShare} onClick={() => chooseAssignmentDateBasis("assignment")}>Date d’affectation</button>
                </div>
              </div>
              {assignmentDateBasis === "assignment" && (
                <label className={shareStyles.actorScope}>
                  <input type="checkbox" checked={shareMyAssignments} onChange={event => setShareMyAssignments(event.target.checked)} disabled={isCreatingAssignmentShare} />
                  Mes affectations uniquement
                </label>
              )}
            </div>

            <div className={shareStyles.controls}>
              <div role="group" aria-label="Type de filtre" className={shareStyles.field}>
                <span>Dates à inclure</span>
                <div className={shareStyles.dateModes}>
                  <button type="button" className={assignmentShareMode === "date" ? "btn btn-primary btn-sm" : "btn btn-subtle btn-sm"} aria-pressed={assignmentShareMode === "date"} disabled={isCreatingAssignmentShare} onClick={() => setAssignmentShareMode("date")}>Une date</button>
                  <button type="button" className={assignmentShareMode === "range" ? "btn btn-primary btn-sm" : "btn btn-subtle btn-sm"} aria-pressed={assignmentShareMode === "range"} disabled={isCreatingAssignmentShare} onClick={() => setAssignmentShareMode("range")}>Période</button>
                </div>
              </div>
              {assignmentShareMode === "date" ? (
                <div className={shareStyles.field}>
                  <span>{assignmentDateLabel}</span>
                  <CustomDatePicker
                    value={dates.day}
                    onChange={day => updateAssignmentShareDates({ day })}
                    placeholder="Choisir une date"
                    ariaLabel={`${assignmentDateLabel} à partager`}
                    disabled={isCreatingAssignmentShare}
                    style={{ width: "100%" }}
                  />
                </div>
              ) : (
                <>
                  <div role="group" aria-label="Début de la période à partager" className={shareStyles.field}>
                    <span>Du</span>
                    <CustomDatePicker
                      value={dates.start}
                      onChange={start => updateAssignmentShareDates({ start })}
                      placeholder="Date de début"
                      ariaLabel={`Début de la période ${assignmentDateSubject} à partager`}
                      disabled={isCreatingAssignmentShare}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div role="group" aria-label="Fin de la période à partager" className={shareStyles.field}>
                    <span>Au</span>
                    <CustomDatePicker
                      value={dates.end}
                      onChange={end => updateAssignmentShareDates({ end })}
                      placeholder="Date de fin"
                      ariaLabel={`Fin de la période ${assignmentDateSubject} à partager`}
                      disabled={isCreatingAssignmentShare}
                      style={{ width: "100%" }}
                    />
                  </div>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleCreateAssignmentShare}
                disabled={!churchId || !hasAssignmentShareDates || assignmentPreviewLoading || Boolean(currentPreview?.error) || isCreatingAssignmentShare}
                data-share-action="create"
              >
                {isCreatingAssignmentShare || assignmentPreviewLoading ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
                {isCreatingAssignmentShare ? "Création du lien…" : assignmentPreviewLoading ? "Chargement des affectations…" : "Créer et copier le lien"}
              </button>
            </div>

            {assignmentShareError && (
              <div role="alert" style={{ padding: "11px 13px", border: "1px solid rgba(239, 107, 107, 0.35)", borderRadius: 10, background: "rgba(239, 107, 107, 0.08)", color: "var(--cream)", fontSize: 12, lineHeight: 1.55 }}>
                {assignmentShareError}
              </div>
            )}

            {assignmentShareUrl && (
              <div className={shareStyles.linkResult}>
                <strong style={{ color: "var(--cream)", fontSize: 13 }}>
                  {assignmentPreviewLoading ? "Chargement des affectations…" : currentPreview?.error ? "Lien de partage" : `${assignmentShareGuests.length} personne${assignmentShareGuests.length === 1 ? "" : "s"} à contacter`}
                </strong>
                <div style={{ display: "grid", gap: 8 }}>
                  <div className={shareStyles.copyRow}>
                    <input id="assignment-share-url" value={assignmentShareUrl} readOnly onFocus={event => event.currentTarget.select()} style={{ flex: "1 1 340px", minWidth: 0, minHeight: 40, padding: "8px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", fontSize: 12 }} />
                    <button type="button" className="btn btn-subtle btn-sm" onClick={async () => {
                      try { await navigator.clipboard.writeText(assignmentShareUrl); notify("Lien copié."); }
                      catch { notify("Sélectionnez le lien pour le copier."); }
                    }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Copy size={14} /> Copier
                    </button>
                  </div>
                  <span style={{ color: "var(--cream-dim)", fontSize: 10 }}>
                    Expire le {assignmentShareExpiresAt ? new Date(assignmentShareExpiresAt).toLocaleDateString("fr-BE") : "dans 30 jours"}.
                  </span>
                  {assignmentShareMessage && <details className={shareStyles.disclosure}>
                    <summary>Partager sur WhatsApp</summary>
                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      <textarea id="assignment-share-whatsapp-message" aria-label="Message WhatsApp à partager" value={assignmentShareMessage} readOnly rows={8} onFocus={event => event.currentTarget.select()} style={{ width: "100%", resize: "vertical", padding: "10px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", font: "inherit", fontSize: 12, lineHeight: 1.55 }} />
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button type="button" className="btn btn-subtle btn-sm" onClick={async () => {
                          try { await navigator.clipboard.writeText(assignmentShareMessage); notify("Message WhatsApp copié."); }
                          catch { notify("Sélectionnez le message pour le copier."); }
                        }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <Copy size={14} /> Copier le message
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => {
                          window.open(`https://wa.me/?text=${encodeURIComponent(assignmentShareMessage)}`, "_blank", "noopener,noreferrer");
                        }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <Share2 size={14} /> Préparer dans WhatsApp
                        </button>
                      </div>
                    </div>
                  </details>}
                </div>
              </div>
            )}
          </div>}
          {canViewCr && shareAudience === "family" && (
            <div className={shareStyles.shareCard} aria-label="Partager les invités avec la famille de service">
              <header className={shareStyles.cardHeader}>
                <div><h2>Préparer le service du dimanche</h2>
                <p>Le lien donne accès aux fiches sélectionnées et au compte rendu.</p></div>
              </header>

              <div className={shareStyles.controls}>
                <div className={shareStyles.field}>
                  <span>Dimanche d’arrivée</span>
                  <CustomDatePicker
                    value={familyServiceShareDate}
                    disabled={isCreatingFamilyServiceShare}
                    onChange={date => {
                      setFamilyServiceShareDate(date);
                      setFamilyServiceHiddenGuestIds([]);
                      setFamilyServiceShareUrl("");
                      setFamilyServiceShareExpiresAt("");
                      setFamilyServiceShareError("");
                    }}
                    placeholder="Choisir un dimanche"
                    ariaLabel="Date d’arrivée des invités de la famille de service"
                    style={{ width: "100%" }}
                  />
                </div>
                <div className={shareStyles.field}>
                  <span>Famille de service</span>
                  <CustomSelect
                    value={familyServiceShareFamilyName}
                    disabled={isCreatingFamilyServiceShare}
                    onChange={familyName => {
                      setFamilyServiceShareFamilyName(familyName);
                      setFamilyServiceHiddenGuestIds([]);
                      setFamilyServiceShareUrl("");
                      setFamilyServiceShareExpiresAt("");
                      setFamilyServiceShareError("");
                    }}
                    placeholder="Choisir une famille"
                    ariaLabel="Choisir la famille de disciples de service"
                    searchable={FAMILY_SERVICE_FAMILIES.length >= 6}
                    options={FAMILY_SERVICE_FAMILIES.map(family => ({ value: family, label: family }))}
                    style={{ width: "100%" }}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCreateFamilyServiceShare}
                  disabled={!churchId || !familyServiceShareDate || !familyServiceShareFamilyName || loading || isCreatingFamilyServiceShare}
                  data-share-action="create"
                >
                  {isCreatingFamilyServiceShare ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
                  {isCreatingFamilyServiceShare ? "Création du lien…" : "Créer et copier le lien"}
                </button>
              </div>

              <span style={{ color: "var(--cream-dim)", fontSize: 11 }}>
                {loading ? "Chargement des invités…" : `${familyServiceVisibleGuests.length} invité${familyServiceVisibleGuests.length === 1 ? "" : "s"} visible${familyServiceVisibleGuests.length === 1 ? "" : "s"}${familyServiceHiddenGuestIds.length ? ` · ${familyServiceHiddenGuestIds.length} masqué${familyServiceHiddenGuestIds.length === 1 ? "" : "s"} à la famille` : ""} à cette date.`}
              </span>

              <details className={shareStyles.disclosure}>
                <summary >
                  Masquer des invités à la famille
                </summary>
                {familyServiceDateGuests.length === 0 ? (
                  <p style={{ color: "var(--muted)", fontSize: 11, margin: "10px 0 0" }}>Aucune fiche n’est enregistrée pour cette date.</p>
                ) : (
                  <div className={shareStyles.guestChoices}>
                    {familyServiceDateGuests.map(guest => {
                      const isHiddenFromFamily = familyServiceHiddenGuestIds.includes(guest.id);
                      return (
                        <label key={guest.id} className={shareStyles.guestChoice}>
                          <input
                            type="checkbox"
                            checked={isHiddenFromFamily}
                            disabled={isCreatingFamilyServiceShare || Boolean(familyServiceShareUrl)}
                            onChange={event => {
                              setFamilyServiceShareUrl("");
                              setFamilyServiceShareExpiresAt("");
                              setFamilyServiceHiddenGuestIds(current => event.target.checked
                                ? [...current, guest.id]
                                : current.filter(id => id !== guest.id));
                            }}
                          />
                          <span>{guest.firstName} {guest.lastName}</span>
                          {isHiddenFromFamily && <span style={{ color: "var(--muted)", fontSize: 10 }}>masqué</span>}
                        </label>
                      );
                    })}
                  </div>
                )}
                <p style={{ color: "var(--muted)", fontSize: 10, lineHeight: 1.45, margin: "8px 0 0" }}>
                  Les invités cochés restent visibles dans Poimén et pour l’équipe d’intégration, mais sont retirés de ce lien familial.
                </p>
              </details>

              {familyServiceShareError && (
                <div role="alert" style={{ padding: "11px 13px", border: "1px solid rgba(239, 107, 107, 0.35)", borderRadius: 10, background: "rgba(239, 107, 107, 0.08)", color: "var(--cream)", fontSize: 12, lineHeight: 1.55 }}>
                  {familyServiceShareError}
                </div>
              )}

              {familyServiceShareUrl && (
                <div className={shareStyles.linkResult}>
                  <strong style={{ color: "var(--cream)", fontSize: 13 }}>
                    Lien pour {selectedServiceFamily || "la famille"} · {formatMessageDate(familyServiceShareDate)}
                  </strong>
                  <div className={shareStyles.copyRow}>
                    <input id="family-service-share-url" value={familyServiceShareUrl} readOnly onFocus={event => event.currentTarget.select()} style={{ flex: "1 1 340px", minWidth: 0, minHeight: 40, padding: "8px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", fontSize: 12 }} />
                    <button type="button" className="btn btn-subtle btn-sm" onClick={async () => {
                      try { await navigator.clipboard.writeText(familyServiceShareUrl); notify("Lien copié."); }
                      catch { notify("Sélectionnez le lien pour le copier."); }
                    }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Copy size={14} /> Copier
                    </button>
                  </div>
                  <span style={{ color: "var(--cream-dim)", fontSize: 10 }}>
                    Expire le {familyServiceShareExpiresAt ? new Date(familyServiceShareExpiresAt).toLocaleDateString("fr-BE") : "dans 30 jours"}.
                  </span>
                  <details className={shareStyles.disclosure}>
                    <summary>Partager sur WhatsApp</summary>
                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      <textarea id="family-service-share-whatsapp-message" aria-label="Message WhatsApp pour la famille de service" value={familyServiceShareMessage} readOnly rows={8} onFocus={event => event.currentTarget.select()} style={{ width: "100%", resize: "vertical", padding: "10px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--cream)", font: "inherit", fontSize: 12, lineHeight: 1.55 }} />
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button type="button" className="btn btn-subtle btn-sm" onClick={async () => {
                          try { await navigator.clipboard.writeText(familyServiceShareMessage); notify("Message WhatsApp copié."); }
                          catch { notify("Sélectionnez le message pour le copier."); }
                        }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <Copy size={14} /> Copier le message
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => {
                          window.open(`https://wa.me/?text=${encodeURIComponent(familyServiceShareMessage)}`, "_blank", "noopener,noreferrer");
                        }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <Share2 size={14} /> Préparer dans WhatsApp
                        </button>
                      </div>
                    </div>
                  </details>
                </div>
              )}
            </div>
          )}

          {shareAudience === "counselors" && (
            <AssignmentPreview
              key={`${churchId}/${assignmentDateBasis}`}
              fromDate={assignmentShareFromDate}
              throughDate={assignmentShareThroughDate}
              dateBasis={assignmentDateBasis}
              loading={assignmentPreviewLoading}
              error={currentPreview?.error}
              onRetry={() => setAssignmentPreviewRevision(value => value + 1)}
              guests={assignmentShareGuests}
              counselors={counselors}
              onOpenGuest={setSelectedArrivalGuest}
              onAssign={canViewCr ? handleAssignCounselor : undefined}
              isLeader={canViewCr}
            />
          )}
          </>}
        </section>
      ) : currentView === 'reminders' ? (
        <section className={soulStyles.sectionStack} aria-label="Relances WhatsApp">
          {(canViewCr || reminderBulkCounselor) && <div className={soulStyles.contextBar}>
            {(isIntegrationLeader || canDispatchAll) && (
              <div className={soulStyles.contextField}>
                <span>Conseiller</span>
                <CustomSelect
                  size="sm"
                  ariaLabel="Filtrer les relances par conseiller"
                  value={selectedCounselorFilter}
                  onChange={setSelectedCounselorFilter}
                  searchable={counselors.length >= 6}
                  options={[
                    { value: "all", label: "Tous les conseillers" },
                    ...counselors.map(counselor => ({ value: counselor.id, label: counselor.display_name }))
                  ]}
                />
              </div>
            )}
            {reminderBulkCounselor && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={reminderLog.loading || !reminderLog.available || reminderBulkCount === 0}
                onClick={() => handleOpenBulkCounselorWhatsApp(reminderBulkCounselor)}
                title="Préparer les relances pour ce conseiller"
              >
                <MessageSquare size={14} /> Préparer {reminderBulkCount} relance{reminderBulkCount > 1 ? "s" : ""}
              </button>
            )}
          </div>}
          {!reminderLog.available && (
            <div role="status" className={soulStyles.contextBar}>
              L’historique des relances est indisponible pour le moment.
            </div>
          )}
          <TriageListView
          followup
            key="reminders"
            mode="reminders"
            guests={filtered}
            counselors={counselors}
            onOpenVoirPlus={setSelectedArrivalGuest}
            onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
            latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
            latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
            reminderHistoryLoading={reminderLog.loading}
            reminderHistoryAvailable={reminderLog.available}
          />
        </section>
      ) : currentView === 'stats' ? (
        <section className={soulStyles.sectionStack} aria-label="Indicateurs du suivi">
          {peopleToolbar}
          <PeopleStatistics compact
            total={filtered.length}
            totalLabel={selectedCounselorObj ? `Âmes suivies par ${selectedCounselorObj.display_name}` : "Âmes confiées"}
            brebis={brebisCount}
            calls={callsSuccess}
            loyal={fidelisees}
            pcnc={[pcnc001,pcnc101,pcnc201,pcnc301]}
            pcncTotal={totalPCNC}
            followup={[{label:"Sans église",value:noChurch},{label:"Avec téléphone",value:phoneCount},{label:"Fiches APS",value:apsCount},{label:"Revenus au culte",value:returnedCount},{label:"Groupe WhatsApp",value:groupeWhatsappCount},{label:"Cocktail de bienvenue",value:cocktailBienvenueCount}]}
            engagement={[{label:"Intérêt PCNC",value:interetPCNC},{label:"Baptême par immersion",value:baptemeEauCount},{label:"Dans une famille de disciples",value:dansFamilleDiscipleCount},{label:"Intégrés en CDM",value:integreCDMCount},{label:"Souhaitent servir",value:veutServirCount},{label:"Devenus S.T.A.R",value:devenuStarCount}]}
            participation={[{label:"Culte du dimanche",value:avgParticipationCulte},{label:"CDM du jeudi",value:avgParticipationCDM}]}
            families={[...new Set([...availableFamilies, ...filtered.map(g => g.famille_disciple).filter((f): f is string => !!f && f !== "AUCUNE")])].map(f => ({label:f,value:filtered.filter(g => g.famille_disciple === f).length})).concat([{label:"Sans famille affectée",value:filtered.filter(g => !g.famille_disciple || g.famille_disciple === "AUCUNE").length}])}
          />

          {selectedCounselorFilter !== "all" && (
            <section className={soulStyles.sectionStack}>
              <div className={soulStyles.contextBar}>
                <h2>Suivi de {selectedCounselorObj?.display_name || "ce conseiller"}</h2>
                {selectedCounselorObj && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={selectedCounselorReminderCount === 0}
                    onClick={() => handleOpenBulkCounselorWhatsApp(selectedCounselorObj, "reminder")}
                  >
                    <MessageSquare size={14} /> Préparer {selectedCounselorReminderCount} relance{selectedCounselorReminderCount === 1 ? "" : "s"}
                  </button>
                )}
              </div>

              {filtered.length === 0 ? (
                <div className="people-empty" style={{ padding: "32px 16px" }}>
                  <Users size={28} />
                  <p>Aucune âme activement suivie par ce conseiller avec les filtres sélectionnés.</p>
                </div>
              ) : (
                <TriageListView
          followup
                  mode="all_guests"
                  guests={filtered}
                  counselors={counselors}
                  onAssign={handleAssignCounselor}
                  onOpenVoirPlus={setSelectedArrivalGuest}
                  onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
                  latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
                  latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
                  reminderHistoryLoading={reminderLog.loading}
                  reminderHistoryAvailable={reminderLog.available}
                  isLeader={true}
                />
              )}
            </section>
          )}
        </section>
      ) : currentView === 'unassigned' ? (
        <TriageListView
          followup
          key="unassigned"
          mode="unassigned"
          guests={unassignedGuests}
          counselors={counselors}
          onAssign={handleAssignCounselor}
          onOpenVoirPlus={setSelectedArrivalGuest}
          onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
          latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
          latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
          reminderHistoryLoading={reminderLog.loading}
          isLeader={true}
        />
      ) : currentView === 'my_assignments' ? (
        <TriageListView
          followup
          key="my_assignments"
          mode="my_assignments"
          today={today}
          guests={myPendingGuests}
          counselors={counselors}
          onOpenConserver={setQualifyingGuest}
          onOpenEnSuivi={g => setExpandedId(g.id)}
          onLogFailedAttempt={handleLogFailedAttempt}
          onOpenRetirer={setRetiringGuest}
          onOpenVoirPlus={setSelectedArrivalGuest}
          onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
          latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
          latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
          reminderHistoryLoading={reminderLog.loading}
          reminderHistoryAvailable={reminderLog.available}
        />
      ) : currentView === 'my_retries' ? (
        <TriageListView
          followup
          key="my_retries"
          mode="my_retries"
          today={today}
          guests={myRetryGuests}
          counselors={counselors}
          onOpenConserver={setQualifyingGuest}
          onOpenEnSuivi={g => setExpandedId(g.id)}
          onLogFailedAttempt={handleLogFailedAttempt}
          onScheduleRetry={handleScheduleRetry}
          onOpenRetirer={setRetiringGuest}
          onOpenVoirPlus={setSelectedArrivalGuest}
          onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
          latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
          latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
          reminderHistoryLoading={reminderLog.loading}
          reminderHistoryAvailable={reminderLog.available}
        />
      ) : currentView === 'my_closed' ? (
        <TriageListView
          followup
          key="my_closed"
          mode="my_closed"
          today={today}
          guests={myClosedGuests}
          counselors={counselors}
          onReopenGuest={handleReopenGuest}
          onOpenVoirPlus={setSelectedArrivalGuest}
        />
      ) : (currentView === 'completed' || currentView === 'my_fidelized') ? (
        <section className={soulStyles.sectionStack} aria-label="Suivi des personnes fidélisées">
          {fidelizedListSource.length > 0 && (
            <PeopleListToolbar
              compact
              search={completedSearch}
              onSearch={setCompletedSearch}
              countLabel={completedQuery ? personCount(visibleCompleted.length) : ""}
              activeCount={0}
              onReset={() => setCompletedSearch("")}
            />
          )}
          <div className={soulStyles.list}>
            {visibleCompleted.length === 0 && <SoulListEmpty
              filtered={Boolean(completedQuery)}
              title="Aucune personne fidélisée"
              description="Les personnes fidélisées apparaissent ici, même si leur accompagnement continue."
              onReset={() => setCompletedSearch("")}
            />}
            {visibleCompleted.map(guest => {
            const canEditCompletedFollowup = isIntegrationLeader || canDispatchAll ||
              Boolean(userId && (guest.assigned_to === userId || (guest.suiviTermine && guest.retirePar === userId)));
            const toggleDisabled = !canEditCompletedFollowup;

            return (
              <article key={guest.id} className={soulStyles.entry} data-expanded={expandedId === guest.id}>
                <SoulListRow
                  name={[guest.firstName, guest.lastName].filter(Boolean).join(" ").trim() || "Nom non renseigné"}
                  initials={initialsForGuest(guest)}
                  metadata={guest.arrivalDate && `Arrivée le ${formatMessageDate(guest.arrivalDate)}`}
                  status={guest.suiviTermine ? "Suivi terminé" : guest.choisiNotreEglise ? "Église choisie" : "Assiduité"}
                  action="Voir le parcours"
                  expanded={expandedId === guest.id}
                  panelId={`completed-${guest.id}`}
                  onToggle={() => setExpandedId(expandedId === guest.id ? null : guest.id)}
                />
                {expandedId === guest.id && (
                  <div id={`completed-${guest.id}`} className={`${soulStyles.panel} ${soulStyles.completedPanel}`}>
                    {!guest.suiviTermine && <p>Le suivi reste ouvert. La fidélisation ne clôture pas l’accompagnement.</p>}
                    <div className={soulStyles.panelActions}>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedArrivalGuest(guest)}>
                        <Eye size={14} /> Fiche d’arrivée
                      </button>
                    </div>
                    <section>
                      <h4 style={{ fontSize: 12, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.2, margin: "0 0 12px", fontFamily: "var(--font-body)", fontWeight: 700 }}>
                        PCNC & engagement spirituel
                      </h4>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 10 }}>
                        <SuiviToggle label="PCNC 001" checked={guest.pcnc} onChange={() => toggleSuivi(guest.id, "pcnc")} disabled={toggleDisabled} />
                        <SuiviToggle label="PCNC 101" checked={guest.p101} onChange={() => toggleSuivi(guest.id, "p101")} disabled={toggleDisabled} />
                        <SuiviToggle label="PCNC 201" checked={guest.p201} onChange={() => toggleSuivi(guest.id, "p201")} disabled={toggleDisabled} />
                        <SuiviToggle label="PCNC 301" checked={guest.p301} onChange={() => toggleSuivi(guest.id, "p301")} disabled={toggleDisabled} />
                        <SuiviToggle label="PCNC Terminé" checked={guest.terminePCNC} onChange={() => toggleSuivi(guest.id, "terminePCNC")} disabled={toggleDisabled} />
                        <SuiviToggle label="Baptême par immersion" checked={guest.baptemeEau} onChange={() => toggleSuivi(guest.id, "baptemeEau")} disabled={toggleDisabled} />
                        <SuiviToggle label="Veut servir" checked={guest.veutServir} onChange={() => toggleSuivi(guest.id, "veutServir")} disabled={toggleDisabled} />
                        <SuiviToggle label="Devenu S.T.A.R" checked={guest.devenuStar} onChange={() => toggleSuivi(guest.id, "devenuStar")} disabled={toggleDisabled} />
                      </div>
                      {guest.devenuStar && guest.departementStar && (
                        <div style={{ marginTop: 8, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-deep)", color: "var(--muted)", fontSize: 12 }}>
                          Département de service : <strong style={{ color: "var(--cream)" }}>{guest.departementStar.toLocaleUpperCase("fr-BE")}</strong>
                        </div>
                      )}
                      {starDepartmentPromptGuestId === guest.id && (
                        <div role="group" aria-label="Département de service S.T.A.R" style={{ display: "grid", gap: 8, marginTop: 10, padding: 12, border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-deep)" }}>
                          <label htmlFor={`completed-star-department-${guest.id}`} style={{ fontSize: 12, fontWeight: 600, color: "var(--cream)" }}>Département de service *</label>
                          <input id={`completed-star-department-${guest.id}`} className="input" type="text" value={starDepartmentDraft} onChange={event => { setStarDepartmentDraft(event.target.value.toLocaleUpperCase("fr-BE")); if (starDepartmentError) setStarDepartmentError(""); }} onKeyDown={event => { if (event.key === "Enter" && starDepartmentDraft.trim() && !isSavingStarDepartment) { event.preventDefault(); void saveStarDepartment(guest.id); } }} placeholder="Nom du département" disabled={isSavingStarDepartment} style={{ width: "100%", fontSize: 12, minHeight: 38, background: "var(--surface-solid)", color: "var(--cream)" }} />
                          {starDepartmentError && <div role="alert" style={{ color: "var(--danger, #dc6b6b)", fontSize: 11 }}>{starDepartmentError}</div>}
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            <button type="button" className="btn btn-subtle" disabled={isSavingStarDepartment} onClick={() => { setStarDepartmentPromptGuestId(null); setStarDepartmentDraft(""); setStarDepartmentError(""); }}>Annuler</button>
                            <button type="button" className="btn btn-primary" disabled={!starDepartmentDraft.trim() || isSavingStarDepartment} onClick={() => saveStarDepartment(guest.id)}>{isSavingStarDepartment && <Loader2 size={13} className="animate-spin" />} Confirmer le département</button>
                          </div>
                        </div>
                      )}
                    </section>

                    <section style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}>
                      <h4 style={{ fontSize: 12, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.2, margin: "0 0 12px", fontFamily: "var(--font-body)", fontWeight: 700 }}>
                        12 Piliers (formation - 4 séances)
                      </h4>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 10 }}>
                        <SuiviToggle label="Séance 1" checked={Boolean(guest.piliers1)} onChange={() => toggleSuivi(guest.id, "piliers1")} disabled={toggleDisabled} />
                        <SuiviToggle label="Séance 2" checked={Boolean(guest.piliers2)} onChange={() => toggleSuivi(guest.id, "piliers2")} disabled={toggleDisabled} />
                        <SuiviToggle label="Séance 3" checked={Boolean(guest.piliers3)} onChange={() => toggleSuivi(guest.id, "piliers3")} disabled={toggleDisabled} />
                        <SuiviToggle label="Séance 4" checked={Boolean(guest.piliers4)} onChange={() => toggleSuivi(guest.id, "piliers4")} disabled={toggleDisabled} />
                        <SuiviToggle label="12 Piliers Terminé" checked={Boolean(guest.termine12Piliers)} onChange={() => toggleSuivi(guest.id, "termine12Piliers")} disabled={toggleDisabled} />
                      </div>
                    </section>

                    <section style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}>
                      <h4 style={{ fontSize: 12, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.2, margin: "0 0 12px", fontFamily: "var(--font-body)", fontWeight: 700 }}>
                        Compléments demandés
                      </h4>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 10 }}>
                        <SuiviToggle label={chosenLocalChurchQuestion} checked={Boolean(guest.choisiNotreEglise)} onChange={() => toggleSuivi(guest.id, "choisiNotreEglise")} disabled={toggleDisabled} />
                        <SuiviToggle label="Cocktail de bienvenue" checked={guest.cocktailBienvenue} onChange={() => toggleSuivi(guest.id, "cocktailBienvenue")} disabled={toggleDisabled} />
                        <SuiviToggle label="Famille de Disciple" checked={guest.dansFamilleDisciple} onChange={() => toggleSuivi(guest.id, "dansFamilleDisciple")} disabled={toggleDisabled} />
                        <SuiviToggle label="A intégré C.D.M" checked={guest.integreCDM} onChange={() => toggleSuivi(guest.id, "integreCDM")} disabled={toggleDisabled} />
                        <SuiviToggle label="Groupe WhatsApp" checked={guest.groupeWhatsapp} onChange={() => toggleSuivi(guest.id, "groupeWhatsapp")} disabled={toggleDisabled} />
                      </div>
                      {churchId && (!toggleDisabled || cellReferrals[guest.id] || guest.integreCDM) && (
                        <div style={{ marginTop: 12 }}>
                          <GuestCellReferralCard
                            guestFirstName={guest.firstName}
                            guestAddress={guest.address}
                            interetCDM={guest.interetCDM}
                            integreCDM={guest.integreCDM}
                            cdmHostFirstName={guest.cdmHostFirstName}
                            referral={cellReferrals[guest.id] || null}
                            syncedAttendanceCount={cellSyncedAttendance[guest.id]?.length || 0}
                            disabled={toggleDisabled}
                            onOpenModal={() => setCellReferralGuest(guest)}
                          />
                        </div>
                      )}
                      {cdmHostPromptGuestId === guest.id && (
                        <div role="group" aria-label="Prénom de l’hôte de la cellule de maison" style={{ display: "grid", gap: 8, marginTop: 10, padding: 12, border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-deep)" }}>
                          <label htmlFor={`completed-cdm-host-${guest.id}`} style={{ fontSize: 12, fontWeight: 600, color: "var(--cream)" }}>Prénom de l’hôte *</label>
                          <input id={`completed-cdm-host-${guest.id}`} className="input" type="text" autoComplete="given-name" value={cdmHostFirstNameDraft} onChange={event => { setCdmHostFirstNameDraft(event.target.value); if (cdmHostError) setCdmHostError(""); }} onKeyDown={event => { if (event.key === "Enter" && cdmHostFirstNameDraft.trim() && !isSavingCdmHost) { event.preventDefault(); void saveCdmHostName(guest.id); } }} placeholder="Prénom de l’hôte" disabled={isSavingCdmHost} style={{ width: "100%", fontSize: 12, minHeight: 38, background: "var(--surface-solid)", color: "var(--cream)" }} />
                          {cdmHostError && <div role="alert" style={{ color: "var(--danger, #dc6b6b)", fontSize: 11 }}>{cdmHostError}</div>}
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            <button type="button" className="btn btn-subtle" disabled={isSavingCdmHost} onClick={() => { setCdmHostPromptGuestId(null); setCdmHostFirstNameDraft(""); setCdmHostError(""); }}>Annuler</button>
                            <button type="button" className="btn btn-primary" disabled={!cdmHostFirstNameDraft.trim() || isSavingCdmHost} onClick={() => saveCdmHostName(guest.id)}>{isSavingCdmHost && <Loader2 size={13} className="animate-spin" />} Confirmer l’intégration</button>
                          </div>
                        </div>
                      )}
                    </section>

                    <section style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}>
                      <label htmlFor={`completed-followup-notes-${guest.id}`} className="form-label" style={{ fontSize: 11 }}>Commentaires de suivi / Notes d'accompagnement</label>
                      <textarea
                        id={`completed-followup-notes-${guest.id}`}
                        className="input"
                        rows={4}
                        value={guest.commentaireSuivi || ""}
                        disabled={toggleDisabled}
                        placeholder="Notes détaillées sur son parcours spirituel, ses défis, ses besoins de prière…"
                        style={{ width: "100%", fontSize: 13, resize: "vertical", background: "var(--bg-deep)", minHeight: 100, padding: 12, opacity: toggleDisabled ? 0.55 : 1, cursor: toggleDisabled ? "not-allowed" : "text" }}
                        onChange={event => {
                          const value = event.target.value;
                          setGuests(prev => prev.map(current => current.id === guest.id ? { ...current, commentaireSuivi: value } : current));
                        }}
                        onBlur={async event => {
                          const value = event.target.value.trim();
                          const fullComment = replaceFollowupNote(guest.rawCommentaireSuivi || "", value);
                          setGuests(prev => prev.map(current => current.id === guest.id ? { ...current, commentaireSuivi: value, rawCommentaireSuivi: fullComment } : current));
                          await supabase.from("invites").update({ commentaire_suivi: fullComment }).eq("id", guest.id);
                        }}
                      />
                    </section>
                  </div>
                )}
              </article>
            );
            })}
          </div>
        </section>
      ) : currentView === 'retired' ? (
        <TriageListView
          followup
          key="retired"
          mode="retired"
          guests={retiredGuests}
          counselors={counselors}
          onAssign={handleAssignCounselor}
          onOpenVoirPlus={setSelectedArrivalGuest}
          onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
          isLeader={isIntegrationLeader || canDispatchAll}
        />
      ) : (
        <>
          {peopleToolbar}
          {currentView === "all_souls" && selectedCounselorObj && (
            <div className={soulStyles.contextBar}>
              <p>{selectedCounselorObj.display_name}</p>
              <div className={soulStyles.panelActions}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={selectedCounselorReminderCount === 0}
                  onClick={() => handleOpenBulkCounselorWhatsApp(selectedCounselorObj, "reminder")}
                >
                  <MessageSquare size={14} /> Préparer {selectedCounselorReminderCount} relance{selectedCounselorReminderCount === 1 ? "" : "s"}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={selectedCounselorAssignmentCount === 0}
                  onClick={() => handleOpenBulkCounselorWhatsApp(selectedCounselorObj, "assignment")}
                >
                  <MessageSquare size={14} /> Annoncer {selectedCounselorAssignmentCount} affectation{selectedCounselorAssignmentCount === 1 ? "" : "s"}
                </button>
              </div>
            </div>
          )}
          <div className={soulStyles.list}>
            {filtered.length === 0 && (
              <SoulListEmpty
                filtered={isAnyFilterActive || Boolean(personView.filter)}
                title={isMySouls ? undefined : "Aucune personne dans le suivi de l’équipe"}
                description={isMySouls ? undefined : "Les personnes confiées aux conseillers apparaîtront ici."}
                pending={isMySouls ? myPendingGuests.length : 0}
                onReset={() => { resetAllFilters(); personView.clearFilter(); }}
                onPending={() => setCurrentView("my_assignments")}
              />
            )}
            {filtered.map((guest) => {
              const rateCDM = calculateRate(guest, thursdays);
              const rateCulte = calculateRate(guest, sundays);
              const fidelised = isFidelise(guest);
              const isExpanded = expandedId === guest.id;
              const isLeader = Boolean(isAuthorizedLeader || isIntegrationLeader || canDispatchAll);
              const isRestricted = isLeader
                ? false
                : isIntegrationOrCounselor
                  ? guest.assigned_to !== userId
                  : guest.responsible !== userName;

              const name = [guest.firstName, guest.lastName].filter(Boolean).join(" ").trim() || "Nom non renseigné";
              const panelId = `followup-${guest.id}`;
              const toggleExpanded = () => setExpandedId(isExpanded ? null : guest.id);
              const guestRetryBadge = formatRetryBadge(guest.retryOn, today);

              return (
                <article
                  key={guest.id}
                  className={soulStyles.entry}
                  data-expanded={!isMySouls && isExpanded}
                >
                  <SoulListRow
                    name={name}
                    initials={initialsForGuest(guest)}
                    metadata={isMySouls
                      ? [
                          guest.arrivalDate && `Arrivée le ${formatMessageDate(guest.arrivalDate)}`,
                          guestRetryBadge && guestRetryBadge.label,
                        ].filter(Boolean).join(" · ")
                      : `Conseiller · ${resolveAssignedCounselor(guest, counselors)?.display_name || guest.responsible || "Non assigné"}`}
                    attendance={{ cdm: rateCDM, culte: rateCulte }}
                    status={fidelised ? "Fidélisé" : undefined}
                    expanded={isExpanded}
                    modal={isMySouls}
                    panelId={panelId}
                    onToggle={toggleExpanded}
                  />

                  {!isMySouls && isExpanded && (
                    <div id={panelId} className={`soul-card-body ${soulStyles.panel}`} style={{ borderTop: "1px solid var(--border)", background: "var(--surface-solid)" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", gap: 24, padding: 24 }}>
                        {/* Info Column */}
                        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                          <h4 style={{ fontSize: 11, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 4, fontFamily: "var(--font-body)", fontWeight: 700 }}>Informations Générales</h4>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                            <Mail size={14} style={{ color: "var(--muted)" }} /> <span style={{ color: "var(--cream-dim)", wordBreak: "break-all" }}>{guest.email || "Non renseigné"}</span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                            <Phone size={14} style={{ color: "var(--muted)" }} /> <span style={{ color: "var(--cream-dim)", wordBreak: "break-all" }}>{guest.phone || "Non renseigné"}</span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                            <Calendar size={14} style={{ color: "var(--gold)" }} /> <span style={{ color: "var(--cream-dim)" }}>Arrivé le: {guest.arrivalDate ? guest.arrivalDate.split('-').reverse().join('/') : ''}</span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                            <MapPin size={14} style={{ color: "var(--muted)" }} /> <span style={{ fontSize: 12, color: "var(--cream-dim)", wordBreak: "break-word" }}>{guest.address ? `${guest.address}${guest.pays ? ` (${guest.pays})` : ''}` : (guest.pays ? `Pays: ${guest.pays}` : "Adresse non renseignée")}</span>
                          </div>
                          <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
                            <span className="badge badge-gold" style={{ fontSize: 9 }}>{guest.event}</span>
                            <span className={`badge ${guest.aps ? "badge-green" : "badge-red"}`} style={{ fontSize: 9 }}>APS: {guest.aps ? "Oui" : "Non"}</span>
                            <span className={`badge ${guest.localChurch ? "badge-green" : "badge-red"}`} style={{ fontSize: 9 }}>Église locale: {guest.localChurch ? "Oui" : "Non"}</span>
                          </div>

                          <div style={{ marginTop: 10 }}>
                            <label className="form-label" style={{ fontSize: 9 }}>Commentaire d'arrivée</label>
                            <div className="soul-card-note" style={{ fontSize: 12, color: "var(--cream-dim)", background: "var(--bg)", padding: 12, borderRadius: 10, border: "1px solid var(--border)", lineHeight: 1.5 }}>
                              {guest.commentaire || <span style={{ fontStyle: "italic", color: "var(--muted)" }}>Aucun commentaire d'arrivée rédigé.</span>}
                            </div>
                          </div>
                          
                          <FamilyAssignment value={guest.famille_disciple} families={availableFamilies} person={guest.firstName + " " + guest.lastName} disabled={isRestricted} onChange={value => handleUpdateFamily(guest.id,value)} />

                          {!isRestricted && (
                            <div style={{ marginTop: 10, padding: "11px 12px", borderRadius: 11, border: "1px solid color-mix(in srgb, var(--orange) 28%, var(--border))", background: "color-mix(in srgb, var(--orange-bg) 38%, var(--surface-solid))", display: "grid", gap: 8 }}>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "var(--cream)" }}>
                                  <CalendarClock size={14} style={{ color: "var(--orange)" }} /> Rappel programmé
                                </span>
                                {guestRetryBadge && (
                                  <span style={{ fontSize: 11.5, fontWeight: 700, color: guestRetryBadge.overdue ? "var(--red)" : "var(--orange)" }}>
                                    {guestRetryBadge.label}
                                  </span>
                                )}
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                                <button type="button" className="btn btn-subtle btn-sm" style={{ minHeight: 32, padding: "4px 9px", fontSize: 12 }} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 1))}>Demain</button>
                                <button type="button" className="btn btn-subtle btn-sm" style={{ minHeight: 32, padding: "4px 9px", fontSize: 12 }} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 3))}>+3 j</button>
                                <button type="button" className="btn btn-subtle btn-sm" style={{ minHeight: 32, padding: "4px 9px", fontSize: 12 }} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 7))}>+7 j</button>
                                <input
                                  type="date"
                                  min={today}
                                  value={guest.retryOn || ""}
                                  aria-label={`Date de rappel pour ${name}`}
                                  onChange={e => void handleScheduleRetry(guest, e.target.value || null)}
                                  style={{ minHeight: 32, padding: "3px 8px", borderRadius: 8, border: "1px solid var(--control-border)", background: "var(--surface-solid)", color: "var(--cream)", fontSize: 12, fontWeight: 600 }}
                                />
                                {guest.retryOn && (
                                  <button type="button" className="btn btn-subtle btn-sm" style={{ minHeight: 32, padding: "4px 9px", fontSize: 12, color: "var(--green)", borderColor: "color-mix(in srgb, var(--green) 38%, var(--border))" }} onClick={() => void handleScheduleRetry(guest, null)}>
                                    <Check size={13} /> Rappel fait
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {guest.bergerie_id && (
                            <button 
                              className={`btn ${guest.isInBergerie ? "btn-subtle" : "btn-primary"} btn-sm`} 
                              style={{ 
                                marginTop: 12, 
                                width: "100%", 
                                display: "flex", 
                                alignItems: "center", 
                                justifyContent: "center", 
                                gap: 6,
                                ...(guest.isInBergerie ? { color: "var(--red)", borderColor: "color-mix(in srgb, var(--red) 30%, transparent)" } : { background: "var(--green)", color: "#ffffff", border: "1px solid var(--green)" })
                              }}
                              onClick={() => guest.isInBergerie ? removeFromMember(guest) : promoteToMember(guest)}
                            >
                              {guest.isInBergerie ? "Retirer de la Bergerie (Membre)" : "Ajouter à la Bergerie (Membre)"}
                            </button>
                          )}

                          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16, alignItems: "center" }}>
                            {(isIntegrationOrCounselor || isAuthorizedLeader) && (
                              <button type="button" className="btn btn-outline btn-sm" onClick={() => openEditModal(guest)}>
                                <Pencil size={14} /> Modifier la fiche
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              style={{ 
                                display: "inline-flex", 
                                alignItems: "center", 
                                gap: 6,
                                padding: "6px 12px",
                                fontSize: 12
                              }}
                              onClick={() => setSelectedArrivalGuest(guest)}
                              title="Voir toutes les informations d'arrivée et les coordonnées complètes"
                            >
                              <Eye size={14} /> Fiche d'arrivée complète
                            </button>

                            <button 
                              type="button" 
                              className="btn btn-subtle btn-sm" 
                              style={{ 
                                color: "#25d366", 
                                borderColor: "rgba(37, 211, 102, 0.3)", 
                                background: "rgba(37, 211, 102, 0.08)", 
                                display: "inline-flex", 
                                alignItems: "center", 
                                gap: 6, 
                                padding: "6px 12px", 
                                fontSize: 12 
                              }} 
                              onClick={() => handleOpenCrWhatsApp(guest)} 
                              title="Générer le CR d'appel WhatsApp"
                            >
                              <MessageSquare size={14} /> CR WhatsApp
                            </button>

                            {churchId && !guest.integreCDM && !isRestricted && (
                              <button
                                type="button"
                                style={{
                                  color: "var(--gold)",
                                  border: "1.5px solid color-mix(in srgb, var(--gold) 45%, var(--border))",
                                  background: "var(--tint)",
                                  borderRadius: 10,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "7px 13px",
                                  minHeight: 38,
                                  fontSize: 13,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  fontFamily: "inherit",
                                }}
                                onClick={() => setCellReferralGuest(guest)}
                                title="Trouver la cellule de maison la plus proche et prévenir le pilote"
                              >
                                <Home size={14} />
                                {cellReferrals[guest.id]
                                  ? `Cellule : ${cellReferrals[guest.id].cellName}`
                                  : "Orienter vers une cellule"}
                              </button>
                            )}

                            {churchId && guest.integreCDM && cellReferrals[guest.id] && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "7px 12px",
                                  minHeight: 36,
                                  borderRadius: 10,
                                  background: "var(--green-bg)",
                                  color: "var(--green)",
                                  fontSize: 13,
                                  fontWeight: 700,
                                }}
                              >
                                <CheckCircle2 size={14} />
                                Cellule : {cellReferrals[guest.id].cellName}
                              </span>
                            )}

                            {((isIntegrationLeader || canDispatchAll || isAuthorizedLeader) && (() => {
                              if (reminderLog.loading) return null;
                              const c = resolveAssignedCounselor(guest, counselors);
                              if (!c?.id) return null;
                              const historyKey = reminderHistoryKey(guest.id, c.id);
                              const lastReminderAt = reminderLog.latestByGuestAndCounselor[historyKey];
                              const lastReminderActor = reminderLog.latestActorByGuestAndCounselor[historyKey];
                              const readiness = getReminderEligibility(toGuestNotificationTarget({
                                ...guest,
                                lastReminderSentAt: lastReminderAt,
                                lastReminderSentBy: lastReminderActor
                              }));
                              return (
                                <>
                                  <span style={{ color: reminderLog.available && lastReminderAt ? "rgba(195, 235, 207, 0.78)" : "var(--muted)", fontSize: 11 }}>
                                    {!reminderLog.available ? "Historique indisponible" : lastReminderAt ? `Dernière relance : ${formatReminderTimestamp(lastReminderAt)}${lastReminderActor ? ` · ${lastReminderActor}` : ""}` : "Aucune relance enregistrée"}
                                  </span>
                                  {readiness.eligible ? (
                                    <button
                                      type="button"
                                      className="btn btn-subtle btn-sm"
                                      style={{
                                        color: "#25d366",
                                        borderColor: "rgba(37, 211, 102, 0.35)",
                                        background: "rgba(37, 211, 102, 0.1)",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 6,
                                        padding: "6px 12px",
                                        fontSize: 12,
                                        fontWeight: 600
                                      }}
                                      onClick={() => handleOpenCounselorWhatsApp(guest, c, "reminder")}
                                      title="Préparer une relance de suivi WhatsApp pour le conseiller"
                                    >
                                      <MessageSquare size={14} /> Préparer une relance
                                    </button>
                                  ) : <span title={readiness.reason} style={{ color: "var(--muted)", fontSize: 11 }}>{readiness.reason}</span>}
                                </>
                              );
                            })())}

                            {(isIntegrationOrCounselor || isAuthorizedLeader) && !isConseiller && (
                              <button 
                                className="btn btn-subtle btn-sm" 
                                style={{ color: "var(--red)", borderColor: "rgba(239, 68, 68, 0.2)" }}
                                onClick={() => handleDeleteGuest(guest.id)}
                              >
                                Supprimer définitivement
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Attendance Tracking (Dynamic) */}
                        <details className="people-card-section"><summary><span><strong>Présences</strong><small>CDM et culte</small></span><ChevronDown size={17} /></summary><div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                              <h4 style={{ fontSize: 11, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, margin: 0, fontFamily: "var(--font-body)", fontWeight: 700 }}>Présences CDM (Jeudi)</h4>
                              {cellReferrals[guest.id] && (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                    padding: "3px 9px",
                                    borderRadius: 999,
                                    background: "var(--green-bg)",
                                    color: "var(--green)",
                                    fontSize: 12,
                                    fontWeight: 700,
                                  }}
                                >
                                  <RefreshCw size={12} />
                                  Synchronisé avec « {cellReferrals[guest.id].cellName} »
                                </span>
                              )}
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {thursdays.filter(day => !guest.arrivalDate || day >= guest.arrivalDate).map((day) => {
                                const isBeforeArrival = guest.arrivalDate && day < guest.arrivalDate;
                                const isSyncedByCell = Boolean(cellSyncedAttendance[guest.id]?.includes(day));
                                const isPresent = Boolean(guest.attendance && guest.attendance[day]);
                                return (
                                  <button
                                    type="button"
                                    key={day}
                                    data-present={isPresent ? "true" : "false"}
                                    className={`attendance-day ${isPresent ? "attendance-day--present" : ""} ${isBeforeArrival ? "attendance-day--not-applicable" : ""} ${isRestricted ? "attendance-day--readonly" : ""}`}
                                    title={
                                      isBeforeArrival
                                        ? "Non applicable (avant l'arrivée)"
                                        : isSyncedByCell && isPresent
                                          ? `${day} : Présent(e) — coché automatiquement par la cellule « ${cellReferrals[guest.id]?.cellName || "CDM"} »`
                                          : `${day} : ${isPresent ? "Présent(e) (cliquer pour retirer)" : "Absent(e) (cliquer pour marquer présent)"}`
                                    }
                                    onClick={() => !isRestricted && !isBeforeArrival && toggleAttendance(guest.id, day)}
                                  >
                                    <span className="attendance-day-num">{parseInt(day.split('-')[2], 10)}</span>
                                    {isPresent && <span className="attendance-check-icon">✓</span>}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <h4 style={{ fontSize: 11, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 10, fontFamily: "var(--font-body)", fontWeight: 700 }}>Présences Culte (Dimanche)</h4>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {sundays.filter(day => !guest.arrivalDate || day >= guest.arrivalDate).map((day) => {
                                const isBeforeArrival = guest.arrivalDate && day < guest.arrivalDate;
                                const isPresent = Boolean(guest.attendance && guest.attendance[day]);
                                return (
                                  <button
                                    type="button"
                                    key={day}
                                    data-present={isPresent ? "true" : "false"}
                                    className={`attendance-day ${isPresent ? "attendance-day--present" : ""} ${isBeforeArrival ? "attendance-day--not-applicable" : ""} ${isRestricted ? "attendance-day--readonly" : ""}`}
                                    title={isBeforeArrival ? "Non applicable (avant l'arrivée)" : `${day} : ${isPresent ? "Présent(e) (cliquer pour retirer)" : "Absent(e) (cliquer pour marquer présent)"}`} 
                                    onClick={() => !isRestricted && !isBeforeArrival && toggleAttendance(guest.id, day)}
                                  >
                                    <span className="attendance-day-num">{parseInt(day.split('-')[2], 10)}</span>
                                    {isPresent && <span className="attendance-check-icon">✓</span>}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div></details>

                        {/* Suivi Groups */}
                        <details className="people-card-section"><summary><span><strong>Suivi et accompagnement</strong><small>Premier contact et intégration</small></span><ChevronDown size={17} /></summary><div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 16 }}>
                          <div className="glass glass-compact" style={{ background: "var(--surface-solid)", display: "flex", flexDirection: "column", gap: 10, border: "1px solid var(--border)" }}>
                            <h4 style={{ fontSize: 10, color: "var(--gold-light)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4, fontFamily: "var(--font-body)", fontWeight: 700 }}>Premier Contact</h4>
                            <div>
                              <SuiviToggle label="Appel abouti" checked={guest.appelAbouti} onChange={() => toggleSuivi(guest.id, 'appelAbouti')} disabled={isRestricted} />
                              {!guest.appelAbouti && (
                                <>
                                  <SuiviToggle label="Ne décroche pas suite à plusieurs relances" checked={Boolean(guest.neDecrochePas)} onChange={() => toggleSuivi(guest.id, 'neDecrochePas')} disabled={isRestricted} />
                                  <SuiviToggle label="Faux numéro / Erroné" checked={Boolean(guest.fauxNumero)} onChange={() => toggleSuivi(guest.id, 'fauxNumero')} disabled={isRestricted} />
                                </>
                              )}
                              <SuiviToggle label="Souhait suivi" checked={Boolean(guest.souhaitSuivi)} onChange={() => toggleSuivi(guest.id, 'souhaitSuivi')} disabled={isRestricted} />
                              {!guest.appelAbouti && !isRestricted && (
                                <div 
                                  className="glass"
                                  style={{ 
                                    marginTop: 10, 
                                    padding: 12,
                                    background: "rgba(239, 68, 68, 0.04)",
                                    border: "1px dashed rgba(239, 68, 68, 0.3)",
                                    borderRadius: 10,
                                  }}
                                >
                                  <label className="form-label" style={{ color: "var(--red)", fontSize: 9 }}>Raison de l'échec</label>
                                  <textarea 
                                    placeholder="Pourquoi l'appel n'a pas abouti ? (ex: répondeur, faux numéro...)" 
                                    value={guest.raisonEchec || ""} 
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, raisonEchec: val } : g));
                                    }}
                                    onBlur={async (e) => {
                                      const val = e.target.value.trim();
                                      const baseRaw = (guest.rawCommentaireSuivi || "").replace(/\[RAISON_ECHEC:[^\]]*\]\s*/gi, "").trim();
                                      const fullComment = [val ? `[RAISON_ECHEC: ${val}]` : "", baseRaw].filter(Boolean).join(" ").trim();
                                      setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, raisonEchec: val, rawCommentaireSuivi: fullComment } : g));
                                      try {
                                        const actionRes = await updateGuestRecordAction({
                                          guestId: guest.id,
                                          churchId: churchId || undefined,
                                          updates: { raison_echec: val, commentaire_suivi: fullComment }
                                        });
                                        if (!actionRes.success) {
                                          const { error } = await supabase.from("invites").update({ raison_echec: val, commentaire_suivi: fullComment }).eq("id", guest.id);
                                          if (error) {
                                            await supabase.from("invites").update({ commentaire_suivi: fullComment }).eq("id", guest.id);
                                          }
                                        }
                                      } catch {}
                                    }}
                                    style={{ 
                                      width: "100%", 
                                      minHeight: 50,
                                      fontSize: 11, 
                                      background: "var(--bg-deep)", 
                                      border: "1px solid var(--border)", 
                                      borderRadius: 6, 
                                      padding: "8px", 
                                      color: "var(--cream)",
                                      resize: "vertical",
                                      lineHeight: "1.4"
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                            <SuiviToggle label="Groupe WhatsApp" checked={guest.groupeWhatsapp} onChange={() => toggleSuivi(guest.id, 'groupeWhatsapp')} disabled={isRestricted} />
                            <SuiviToggle label="Prévu de revenir" checked={guest.prevuRevenir} onChange={() => toggleSuivi(guest.id, 'prevuRevenir')} disabled={isRestricted} />
                            <SuiviToggle label="Revenu au culte" checked={guest.estRevenuCulte} onChange={() => toggleSuivi(guest.id, 'estRevenuCulte')} disabled={isRestricted} />
                            <SuiviToggle label={chosenLocalChurchQuestion} checked={Boolean(guest.choisiNotreEglise)} onChange={() => toggleSuivi(guest.id, 'choisiNotreEglise')} disabled={isRestricted} />
                          </div>
                          
                          <div className="glass glass-compact" style={{ background: "var(--surface-solid)", display: "flex", flexDirection: "column", gap: 10, border: "1px solid var(--border)" }}>
                            <h4 style={{ fontSize: 10, color: "var(--gold-light)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4, fontFamily: "var(--font-body)", fontWeight: 700 }}>Intégration & CDM</h4>
                            <SuiviToggle label="Intérêt PCNC" checked={guest.interetFormation} onChange={() => toggleSuivi(guest.id, 'interetFormation')} disabled={isRestricted} />
                            <SuiviToggle label="Sujet Prière/Partage" checked={guest.prierePartage} onChange={() => toggleSuivi(guest.id, 'prierePartage')} disabled={isRestricted} />
                            <SuiviToggle label="Intérêt C.D.M" checked={guest.interetCDM} onChange={() => toggleSuivi(guest.id, 'interetCDM')} disabled={isRestricted} />
                            {churchId && (!isRestricted || cellReferrals[guest.id] || guest.integreCDM) && (
                              <GuestCellReferralCard
                                guestFirstName={guest.firstName}
                                guestAddress={guest.address}
                                interetCDM={guest.interetCDM}
                                integreCDM={guest.integreCDM}
                                cdmHostFirstName={guest.cdmHostFirstName}
                                referral={cellReferrals[guest.id] || null}
                                syncedAttendanceCount={cellSyncedAttendance[guest.id]?.length || 0}
                                disabled={isRestricted}
                                onOpenModal={() => setCellReferralGuest(guest)}
                              />
                            )}
                            <SuiviToggle label="A intégré C.D.M" checked={guest.integreCDM} onChange={() => toggleSuivi(guest.id, 'integreCDM')} disabled={isRestricted} />
                            {guest.integreCDM && guest.cdmHostFirstName && (
                              <div style={{ fontSize: 11, color: "var(--muted)", paddingLeft: 22, marginTop: -4 }}>
                                Hôte : <strong style={{ color: "var(--cream)" }}>{guest.cdmHostFirstName}</strong>
                              </div>
                            )}
                            {cdmHostPromptGuestId === guest.id && (
                              <div role="group" aria-label="Prénom de l’hôte de la cellule de maison" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-deep)" }}>
                                <label htmlFor={`cdm-host-first-name-${guest.id}`} style={{ fontSize: 11, fontWeight: 600, color: "var(--cream)" }}>
                                  Prénom de l’hôte <span style={{ color: "var(--gold-light)" }}>*</span>
                                </label>
                                <input
                                  id={`cdm-host-first-name-${guest.id}`}
                                  className="input"
                                  type="text"
                                  autoComplete="given-name"
                                  value={cdmHostFirstNameDraft}
                                  onChange={event => {
                                    setCdmHostFirstNameDraft(event.target.value);
                                    if (cdmHostError) setCdmHostError("");
                                  }}
                                  onKeyDown={event => {
                                    if (event.key === "Enter" && cdmHostFirstNameDraft.trim() && !isSavingCdmHost) {
                                      event.preventDefault();
                                      void saveCdmHostName(guest.id);
                                    }
                                  }}
                                  placeholder="Prénom de l’hôte"
                                  disabled={isSavingCdmHost}
                                  style={{ width: "100%", fontSize: 12, minHeight: 38, background: "var(--surface-solid)", color: "var(--cream)" }}
                                />
                                {cdmHostError && <div role="alert" style={{ color: "var(--danger, #dc6b6b)", fontSize: 11 }}>{cdmHostError}</div>}
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 8, width: "100%", minWidth: 0 }}>
                                  <button
                                    type="button"
                                    className="btn btn-subtle"
                                    disabled={isSavingCdmHost}
                                    onClick={() => {
                                      setCdmHostPromptGuestId(null);
                                      setCdmHostFirstNameDraft("");
                                      setCdmHostError("");
                                    }}
                                    style={{ width: "100%", minWidth: 0, justifyContent: "center", padding: "7px 10px", fontSize: 11 }}
                                  >Annuler</button>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={!cdmHostFirstNameDraft.trim() || isSavingCdmHost}
                                    onClick={() => saveCdmHostName(guest.id)}
                                    style={{ width: "100%", minWidth: 0, justifyContent: "center", padding: "7px 10px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 6 }}
                                  >{isSavingCdmHost && <Loader2 size={13} className="animate-spin" />} Confirmer l’intégration</button>
                                </div>
                              </div>
                            )}
                            <SuiviToggle label="Famille Disciple" checked={guest.dansFamilleDisciple} onChange={() => toggleSuivi(guest.id, 'dansFamilleDisciple')} disabled={isRestricted} />
                            {guest.famille_disciple && guest.famille_disciple !== "AUCUNE" && (
                              <div style={{ fontSize: 10, color: "var(--gold-light)", fontWeight: 600, paddingLeft: 22, marginTop: -4 }}>
                                ↳ {guest.famille_disciple}
                              </div>
                            )}
                            {!guest.baptemeEau && !guest.baptemeEsprit && (
                              <SuiviToggle label="Intérêt Baptême" checked={guest.interetBapteme} onChange={() => toggleSuivi(guest.id, 'interetBapteme')} disabled={isRestricted} />
                            )}
                            <SuiviToggle label="RDV pastoral" checked={Boolean(guest.rdvPastoral)} onChange={() => toggleSuivi(guest.id, 'rdvPastoral')} disabled={isRestricted} />
                            <SuiviToggle label="Visite à domicile" checked={Boolean(guest.visiteDomicile)} onChange={() => toggleSuivi(guest.id, 'visiteDomicile')} disabled={isRestricted} />
                            <SuiviToggle label="Cocktail Bienvenue" checked={guest.cocktailBienvenue} onChange={() => toggleSuivi(guest.id, 'cocktailBienvenue')} disabled={isRestricted} />
                          </div>
                        </div></details>

                        {/* PCNC & Service */}
                        <details className="people-card-section"><summary><span><strong>Parcours et commentaires</strong><small>Formations, service et notes de suivi</small></span><ChevronDown size={17} /></summary><div className="glass glass-compact col-span-2" style={{ background: "var(--surface-solid)", border: "1px solid var(--border)" }}>
                          <h4 style={{ fontSize: 10, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 12, fontFamily: "var(--font-body)", fontWeight: 700 }}>PCNC & Engagement spirituel</h4>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
                            <SuiviToggle label="PCNC 001" checked={guest.pcnc} onChange={() => toggleSuivi(guest.id, 'pcnc')} disabled={isRestricted} />
                            <SuiviToggle label="PCNC 101" checked={guest.p101} onChange={() => toggleSuivi(guest.id, 'p101')} disabled={isRestricted} />
                            <SuiviToggle label="PCNC 201" checked={guest.p201} onChange={() => toggleSuivi(guest.id, 'p201')} disabled={isRestricted} />
                            <SuiviToggle label="PCNC 301" checked={guest.p301} onChange={() => toggleSuivi(guest.id, 'p301')} disabled={isRestricted} />
                            <SuiviToggle label="PCNC Terminé" checked={guest.terminePCNC} onChange={() => toggleSuivi(guest.id, 'terminePCNC')} disabled={isRestricted} />
                            <SuiviToggle label="Baptême par immersion" checked={guest.baptemeEau} onChange={() => toggleSuivi(guest.id, 'baptemeEau')} disabled={isRestricted} />
                            <SuiviToggle label="Veut servir" checked={guest.veutServir} onChange={() => toggleSuivi(guest.id, 'veutServir')} disabled={isRestricted} />
                            <SuiviToggle label="Devenu S.T.A.R" checked={guest.devenuStar} onChange={() => toggleSuivi(guest.id, 'devenuStar')} disabled={isRestricted} />
                            {guest.devenuStar && guest.departementStar && (
                              <div style={{ fontSize: 11, color: "var(--muted)", paddingLeft: 22, marginTop: -4 }}>
                                Département : <strong style={{ color: "var(--cream)" }}>{guest.departementStar.toLocaleUpperCase("fr-BE")}</strong>
                              </div>
                            )}
                            {starDepartmentPromptGuestId === guest.id && (
                              <div role="group" aria-label="Département de service S.T.A.R" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-deep)" }}>
                                <label htmlFor={`star-department-${guest.id}`} style={{ fontSize: 11, fontWeight: 600, color: "var(--cream)" }}>
                                  Département de service <span style={{ color: "var(--gold-light)" }}>*</span>
                                </label>
                                <input
                                  id={`star-department-${guest.id}`}
                                  className="input"
                                  type="text"
                                  value={starDepartmentDraft}
                                  onChange={event => {
                                    setStarDepartmentDraft(event.target.value.toLocaleUpperCase("fr-BE"));
                                    if (starDepartmentError) setStarDepartmentError("");
                                  }}
                                  onKeyDown={event => {
                                    if (event.key === "Enter" && starDepartmentDraft.trim() && !isSavingStarDepartment) {
                                      event.preventDefault();
                                      void saveStarDepartment(guest.id);
                                    }
                                  }}
                                  placeholder="Nom du département"
                                  disabled={isSavingStarDepartment}
                                  style={{ width: "100%", fontSize: 12, minHeight: 38, background: "var(--surface-solid)", color: "var(--cream)" }}
                                />
                                {starDepartmentError && <div role="alert" style={{ color: "var(--danger, #dc6b6b)", fontSize: 11 }}>{starDepartmentError}</div>}
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 8, width: "100%", minWidth: 0 }}>
                                  <button
                                    type="button"
                                    className="btn btn-subtle"
                                    disabled={isSavingStarDepartment}
                                    onClick={() => {
                                      setStarDepartmentPromptGuestId(null);
                                      setStarDepartmentDraft("");
                                      setStarDepartmentError("");
                                    }}
                                    style={{ width: "100%", minWidth: 0, justifyContent: "center", padding: "7px 10px", fontSize: 11 }}
                                  >Annuler</button>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={!starDepartmentDraft.trim() || isSavingStarDepartment}
                                    onClick={() => saveStarDepartment(guest.id)}
                                    style={{ width: "100%", minWidth: 0, minHeight: 40, justifyContent: "center", padding: "8px 12px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}
                                  >{isSavingStarDepartment && <Loader2 size={14} className="animate-spin" />} Confirmer le département</button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* 12 Piliers (Formation en 4 séances) */}
                          <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-light)" }}>
                            <h5 style={{ fontSize: 13.5, color: "var(--accent)", marginBottom: 12, fontFamily: "var(--font-body)", fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                              <span>🏛️</span> 12 Piliers (Formation — 4 séances)
                            </h5>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
                              <SuiviToggle label="Séance 1" checked={Boolean(guest.piliers1)} onChange={() => toggleSuivi(guest.id, 'piliers1')} disabled={isRestricted} />
                              <SuiviToggle label="Séance 2" checked={Boolean(guest.piliers2)} onChange={() => toggleSuivi(guest.id, 'piliers2')} disabled={isRestricted} />
                              <SuiviToggle label="Séance 3" checked={Boolean(guest.piliers3)} onChange={() => toggleSuivi(guest.id, 'piliers3')} disabled={isRestricted} />
                              <SuiviToggle label="Séance 4" checked={Boolean(guest.piliers4)} onChange={() => toggleSuivi(guest.id, 'piliers4')} disabled={isRestricted} />
                              <SuiviToggle label="12 Piliers Terminé" checked={Boolean(guest.termine12Piliers)} onChange={() => toggleSuivi(guest.id, 'termine12Piliers')} disabled={isRestricted} />
                            </div>
                          </div>
                          
                          <div style={{ marginTop: 16 }}>
                            <label className="form-label">Commentaires de suivi / Notes d&apos;accompagnement</label>
                            <textarea 
                              className="input" 
                              rows={3} 
                              value={guest.commentaireSuivi || ""} 
                              disabled={isRestricted}
                              placeholder="Notes détaillées sur son parcours spirituel, ses défis, ses besoins de prière..."
                              style={{ 
                                fontSize: 12, 
                                resize: "vertical", 
                                background: "var(--bg-deep)",
                                minHeight: 70,
                                padding: 12,
                                opacity: isRestricted ? 0.5 : 1,
                                cursor: isRestricted ? "not-allowed" : "text"
                              }}
                              onChange={(e) => {
                                const val = e.target.value;
                                setGuests(prev => prev.map(g => g.id === guest.id ? {...g, commentaireSuivi: val} : g));
                              }}
                              onBlur={async (e) => {
                                const val = e.target.value.trim();
                                const fullComment = replaceFollowupNote(guest.rawCommentaireSuivi || "", val);
                                setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, commentaireSuivi: val, rawCommentaireSuivi: fullComment } : g));
                                const actionRes = await updateGuestRecordAction({
                                  guestId: guest.id,
                                  churchId: churchId || undefined,
                                  updates: { commentaire_suivi: fullComment }
                                });
                                if (!actionRes.success) {
                                  await supabase.from("invites").update({ commentaire_suivi: fullComment }).eq("id", guest.id);
                                }
                              }}
                            />
                          </div>
                        </div></details>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Transfer Modal */}
          {typeof window !== "undefined" && isTransferModalOpen && transferringGuest && createPortal(
            <div className="modal-overlay">
              <div className="custom-modal fade-in" style={{ maxWidth: 450 }}>
                <button 
                  onClick={() => { setIsTransferModalOpen(false); setTransferringGuest(null); }} 
                  style={{ position: "absolute", top: 20, right: 20, background: "none", border: "none", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center" }}
                >
                  <X size={20} />
                </button>
                
                <h3 style={{ fontSize: 18, color: "var(--gold-light)", marginBottom: 20, fontFamily: "var(--font-display)" }}>
                  Confier l'invité
                </h3>
                
                <p style={{ fontSize: 13, color: "var(--cream-dim)", marginBottom: 20, lineHeight: 1.5 }}>
                  Sélectionnez la famille de disciples (Bergerie) à laquelle vous souhaitez confier <strong>{transferringGuest.firstName} {transferringGuest.lastName}</strong>.
                </p>
                
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div>
                    <label className="form-label" style={{ fontSize: 10, marginBottom: 6, display: "block" }}>CHOISIR UNE FAMILLE</label>
                    <CustomSelect 
                      value={selectedBergerieId} 
                      onChange={val => setSelectedBergerieId(val)}
                      placeholder="-- Choisir une famille --"
                      ariaLabel="Choisir une famille"
                      searchable={activeBergeries.length >= 6}
                      options={[
                        { value: "", label: "-- Choisir une famille --" },
                        ...activeBergeries.map(b => ({
                          value: b.id,
                          label: b.name
                        }))
                      ]}
                    />
                  </div>
                  
                  <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 10 }}>
                    <button 
                      type="button" 
                      className="btn btn-subtle" 
                      onClick={() => { setIsTransferModalOpen(false); setTransferringGuest(null); }}
                    >
                      Annuler
                    </button>
                    <button 
                      type="button" 
                      className="btn btn-primary" 
                      disabled={isTransferring || !selectedBergerieId}
                      onClick={handleTransferGuest}
                    >
                      {isTransferring ? "En cours..." : "Confier"}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )}
        </>
      )}

      {/* Modale de suivi complet (vue En suivi) */}
      {typeof document !== "undefined" && activeEnSuiviGuest && createPortal(
        (() => {
          const guest = activeEnSuiviGuest;
          const rateCDM = calculateRate(guest, thursdays);
          const rateCulte = calculateRate(guest, sundays);
          const fidelised = isFidelise(guest);
          const isLeader = Boolean(isAuthorizedLeader || isIntegrationLeader || canDispatchAll);
          const isRestricted = isLeader
            ? false
            : isIntegrationOrCounselor
              ? guest.assigned_to !== userId
              : guest.responsible !== userName;
          const name = [guest.firstName, guest.lastName].filter(Boolean).join(" ").trim() || "Nom non renseigné";
          const waPhone = formatWhatsAppPhone(guest.phone);
          const guestRetryBadge = formatRetryBadge(guest.retryOn, today);

          return (
            <div
              className={soulStyles.modalOverlay}
              onClick={event => {
                if (event.target === event.currentTarget) closeEnSuiviModal();
              }}
            >
              <div
                className={soulStyles.modalDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="en-suivi-modal-title"
              >
                <header className={soulStyles.modalHeader}>
                  <div className={soulStyles.modalIdentity}>
                    <span className={soulStyles.modalAvatar} aria-hidden="true">
                      {initialsForGuest(guest) || "?"}
                    </span>
                    <div className={soulStyles.modalIdentityText}>
                      <div className={soulStyles.modalTitleRow}>
                        <h2 id="en-suivi-modal-title">{name}</h2>
                        {fidelised && (
                          <span className={soulStyles.modalBadgeFidelized}>
                            <Check size={11} aria-hidden="true" /> Fidélisé
                          </span>
                        )}
                      </div>
                      <span>
                        {guest.arrivalDate ? `Arrivée le ${formatMessageDate(guest.arrivalDate)}` : "Date d’arrivée non précisée"}
                        {guest.phone ? ` · ${guest.phone}` : ""}
                      </span>
                    </div>
                  </div>
                  <div className={soulStyles.modalHeaderActions}>
                    {guest.phone && (
                      <a href={`tel:${guest.phone}`} className={soulStyles.modalIconBtn} title="Appeler" aria-label="Appeler">
                        <Phone size={15} />
                      </a>
                    )}
                    {waPhone && (
                      <a
                        href={`https://wa.me/${waPhone}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={soulStyles.modalIconBtn}
                        title="Écrire sur WhatsApp"
                        aria-label="Écrire sur WhatsApp"
                      >
                        <MessageCircle size={15} />
                      </a>
                    )}
                    <button
                      type="button"
                      className={soulStyles.modalIconBtn}
                      onClick={() => setSelectedArrivalGuest(guest)}
                      title="Fiche d’arrivée complète"
                      aria-label="Voir la fiche d’arrivée complète"
                    >
                      <Eye size={15} />
                    </button>
                    {(isIntegrationOrCounselor || isAuthorizedLeader) && (
                      <button
                        type="button"
                        className={soulStyles.modalIconBtn}
                        onClick={() => openEditModal(guest)}
                        title="Modifier la fiche"
                        aria-label="Modifier la fiche"
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={soulStyles.modalCloseBtn}
                      onClick={closeEnSuiviModal}
                      aria-label="Fermer la fenêtre"
                    >
                      <X size={18} />
                    </button>
                  </div>
                </header>

                <div key={guest.id} className={soulStyles.modalBody}>
                  {guest.toContactAgain && !isRestricted && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "12px 14px",
                        borderRadius: 12,
                        border: "1px solid color-mix(in srgb, var(--accent) 40%, var(--border))",
                        background: "color-mix(in srgb, var(--tint) 58%, var(--surface-solid))",
                      }}
                    >
                      <span style={{ fontSize: 13, color: "var(--cream)", lineHeight: 1.45 }}>
                        <strong>Mise à jour du suivi demandée</strong> — actualisez les champs ci-dessous puis validez pour replacer dans « En suivi ».
                      </span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          onClick={() => {
                            void handleScheduleRetry(guest, defaultRetryDay(today));
                            closeEnSuiviModal();
                          }}
                          style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}
                        >
                          <Bell size={13} aria-hidden="true" /> Pas de réponse → À recontacter
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleClearToContact(guest)}
                          style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}
                        >
                          <Check size={13} aria-hidden="true" /> Suivi à jour → En suivi
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Coordonnées & actions rapides */}
                  <div className={soulStyles.modalMetaCard}>
                    <div className={soulStyles.modalMetaGrid}>
                      {guest.email && (
                        <span className={soulStyles.modalMetaItem}>
                          <Mail size={14} aria-hidden="true" /> {guest.email}
                        </span>
                      )}
                      {(guest.address || guest.pays) && (
                        <span className={soulStyles.modalMetaItem}>
                          <MapPin size={14} aria-hidden="true" />
                          {guest.address ? `${guest.address}${guest.pays ? ` (${guest.pays})` : ""}` : `Pays : ${guest.pays}`}
                        </span>
                      )}
                      <div className={soulStyles.modalBadgesRow}>
                        {guest.event && <span className="badge badge-gold" style={{ fontSize: 10 }}>{guest.event}</span>}
                        <span className={`badge ${guest.aps ? "badge-green" : "badge-red"}`} style={{ fontSize: 10 }}>
                          APS : {guest.aps ? "Oui" : "Non"}
                        </span>
                        <span className={`badge ${guest.localChurch ? "badge-green" : "badge-red"}`} style={{ fontSize: 10 }}>
                          Église locale : {guest.localChurch ? "Oui" : "Non"}
                        </span>
                      </div>
                    </div>

                    {guest.commentaire && (
                      <div className={soulStyles.modalArrivalNote}>
                        <strong>Commentaire d’arrivée</strong>
                        {guest.commentaire}
                      </div>
                    )}

                    <div className={soulStyles.modalActionStrip}>
                      {!isRestricted && !guest.toContactAgain && (
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          style={{
                            color: "var(--accent)",
                            borderColor: "color-mix(in srgb, var(--accent) 40%, var(--border))",
                            background: "var(--tint)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 12px",
                            fontSize: 12,
                            fontWeight: 650,
                          }}
                          onClick={() => void handleQueueToContact(guest)}
                          title="Replacer cette personne dans la vue « À contacter » pour mettre son suivi à jour"
                        >
                          <Phone size={14} aria-hidden="true" /> Placer dans « À contacter »
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        style={{
                          color: "#25d366",
                          borderColor: "rgba(37, 211, 102, 0.3)",
                          background: "rgba(37, 211, 102, 0.08)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "6px 12px",
                          fontSize: 12,
                        }}
                        onClick={() => handleOpenCrWhatsApp(guest)}
                        title="Générer le CR d’appel WhatsApp"
                      >
                        <MessageSquare size={14} /> CR WhatsApp
                      </button>

                      {churchId && !guest.integreCDM && !isRestricted && (
                        <button
                          type="button"
                          style={{
                            color: "var(--gold)",
                            border: "1.5px solid color-mix(in srgb, var(--gold) 45%, var(--border))",
                            background: "var(--tint)",
                            borderRadius: 10,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 12px",
                            minHeight: 36,
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: "pointer",
                            fontFamily: "inherit",
                          }}
                          onClick={() => setCellReferralGuest(guest)}
                          title="Trouver la cellule de maison la plus proche et prévenir le pilote"
                        >
                          <Home size={14} />
                          {cellReferrals[guest.id]
                            ? `Cellule : ${cellReferrals[guest.id].cellName}`
                            : "Orienter vers une cellule"}
                        </button>
                      )}

                      {churchId && guest.integreCDM && cellReferrals[guest.id] && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 12px",
                            minHeight: 34,
                            borderRadius: 10,
                            background: "var(--green-bg)",
                            color: "var(--green)",
                            fontSize: 12.5,
                            fontWeight: 700,
                          }}
                        >
                          <CheckCircle2 size={14} />
                          Cellule : {cellReferrals[guest.id].cellName}
                        </span>
                      )}

                      {guest.bergerie_id && (
                        <button
                          type="button"
                          className={`btn ${guest.isInBergerie ? "btn-subtle" : "btn-primary"} btn-sm`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            ...(guest.isInBergerie
                              ? { color: "var(--red)", borderColor: "color-mix(in srgb, var(--red) 30%, transparent)" }
                              : { background: "var(--green)", color: "#ffffff", border: "1px solid var(--green)" }),
                          }}
                          onClick={() => guest.isInBergerie ? removeFromMember(guest) : promoteToMember(guest)}
                        >
                          {guest.isInBergerie ? "Retirer de la Bergerie" : "Ajouter à la Bergerie"}
                        </button>
                      )}

                      {(isIntegrationLeader || canDispatchAll || isAuthorizedLeader) && (() => {
                        if (reminderLog.loading) return null;
                        const c = resolveAssignedCounselor(guest, counselors);
                        if (!c?.id) return null;
                        const historyKey = reminderHistoryKey(guest.id, c.id);
                        const lastReminderAt = reminderLog.latestByGuestAndCounselor[historyKey];
                        const lastReminderActor = reminderLog.latestActorByGuestAndCounselor[historyKey];
                        const readiness = getReminderEligibility(toGuestNotificationTarget({
                          ...guest,
                          lastReminderSentAt: lastReminderAt,
                          lastReminderSentBy: lastReminderActor,
                        }));
                        return readiness.eligible ? (
                          <button
                            type="button"
                            className="btn btn-subtle btn-sm"
                            style={{
                              color: "#25d366",
                              borderColor: "rgba(37, 211, 102, 0.35)",
                              background: "rgba(37, 211, 102, 0.1)",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "6px 12px",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                            onClick={() => handleOpenCounselorWhatsApp(guest, c, "reminder")}
                            title={lastReminderAt ? `Dernière relance : ${formatReminderTimestamp(lastReminderAt)}` : "Préparer une relance WhatsApp"}
                          >
                            <MessageSquare size={14} /> Préparer une relance
                          </button>
                        ) : null;
                      })()}
                    </div>
                  </div>

                  {/* Rappel programmé */}
                  {!isRestricted && (
                    <div className={soulStyles.retryBar}>
                      <div className={soulStyles.retryBarInfo}>
                        <CalendarClock size={16} aria-hidden="true" />
                        <div>
                          <strong>Rappel programmé</strong>
                          <small>
                            {guestRetryBadge
                              ? `${guestRetryBadge.label}${guestRetryBadge.dueNow ? " · À recontacter" : ""}`
                              : "Programmez un prochain échange si nécessaire."}
                          </small>
                        </div>
                      </div>
                      <div className={soulStyles.retryBarActions}>
                        <button type="button" className={soulStyles.quickDateBtn} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 1))}>Demain</button>
                        <button type="button" className={soulStyles.quickDateBtn} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 3))}>+3 j</button>
                        <button type="button" className={soulStyles.quickDateBtn} onClick={() => void handleScheduleRetry(guest, addCalendarDays(today, 7))}>+7 j</button>
                        <input
                          type="date"
                          min={today}
                          value={guest.retryOn || ""}
                          aria-label={`Date de rappel pour ${name}`}
                          className={soulStyles.retryDateInput}
                          onChange={e => void handleScheduleRetry(guest, e.target.value || null)}
                        />
                        {guest.retryOn && (
                          <button type="button" className={soulStyles.quickDateClear} onClick={() => void handleScheduleRetry(guest, null)}>
                            <Check size={13} aria-hidden="true" /> Rappel fait
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Bloc clé : Église locale & Famille de disciples */}
                  <div className={soulStyles.keyBlock}>
                    <button
                      type="button"
                      className={soulStyles.localChurchToggle}
                      data-checked={guest.choisiNotreEglise ? "true" : "false"}
                      aria-pressed={Boolean(guest.choisiNotreEglise)}
                      disabled={isRestricted}
                      onClick={() => toggleSuivi(guest.id, "choisiNotreEglise")}
                    >
                      <span className={soulStyles.localChurchCopy}>
                        <strong>{chosenLocalChurchQuestion}</strong>
                        <small>Pris en compte dans la fidélisation.</small>
                      </span>
                      <span className={soulStyles.checkBox} aria-hidden="true">
                        {guest.choisiNotreEglise && <Check size={13} strokeWidth={2.8} />}
                      </span>
                    </button>

                    <FamilyAssignment
                      value={guest.famille_disciple}
                      families={availableFamilies}
                      person={name}
                      disabled={isRestricted}
                      onChange={value => handleUpdateFamily(guest.id, value)}
                    />
                  </div>

                  {/* Section 1 : Présences CDM & Culte */}
                  <section className={soulStyles.modalSection} aria-labelledby="modal-en-suivi-presences">
                    <div className={soulStyles.modalSectionHeader}>
                      <div className={soulStyles.modalSectionHeaderText}>
                        <h3 id="modal-en-suivi-presences">Présences</h3>
                        <small>{`${presencePeriod} ${selectedYear}`}</small>
                      </div>
                      <div className={soulStyles.modalSectionPills}>
                        <span className={soulStyles.modalRatePill}>CDM <strong>{rateCDM} %</strong></span>
                        <span className={soulStyles.modalRatePill}>Culte <strong>{rateCulte} %</strong></span>
                      </div>
                    </div>
                    <div className={soulStyles.modalSectionBody}>
                      <div className={soulStyles.attendanceStack}>
                        <div>
                          <div className={soulStyles.attendanceRowHead}>
                            <h4 className={soulStyles.groupHeading}>Présences CDM (Jeudi)</h4>
                            {cellReferrals[guest.id] && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                  padding: "3px 9px",
                                  borderRadius: 999,
                                  background: "var(--green-bg)",
                                  color: "var(--green)",
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                }}
                              >
                                <RefreshCw size={11} />
                                Synchronisé avec « {cellReferrals[guest.id].cellName} »
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {thursdays.filter(day => !guest.arrivalDate || day >= guest.arrivalDate).map(day => {
                              const isBeforeArrival = guest.arrivalDate && day < guest.arrivalDate;
                              const isSyncedByCell = Boolean(cellSyncedAttendance[guest.id]?.includes(day));
                              const isPresent = Boolean(guest.attendance && guest.attendance[day]);
                              return (
                                <button
                                  type="button"
                                  key={day}
                                  data-present={isPresent ? "true" : "false"}
                                  className={`attendance-day ${isPresent ? "attendance-day--present" : ""} ${isBeforeArrival ? "attendance-day--not-applicable" : ""} ${isRestricted ? "attendance-day--readonly" : ""}`}
                                  title={
                                    isBeforeArrival
                                      ? "Non applicable (avant l’arrivée)"
                                      : isSyncedByCell && isPresent
                                        ? `${day} : Présent(e) — coché automatiquement par la cellule « ${cellReferrals[guest.id]?.cellName || "CDM"} »`
                                        : `${day} : ${isPresent ? "Présent(e) (cliquer pour retirer)" : "Absent(e) (cliquer pour marquer présent)"}`
                                  }
                                  onClick={() => !isRestricted && !isBeforeArrival && toggleAttendance(guest.id, day)}
                                >
                                  <span className="attendance-day-num">{parseInt(day.split("-")[2], 10)}</span>
                                  {isPresent && <span className="attendance-check-icon">✓</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className={soulStyles.attendanceRowHead}>
                            <h4 className={soulStyles.groupHeading}>Présences Culte (Dimanche)</h4>
                          </div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {sundays.filter(day => !guest.arrivalDate || day >= guest.arrivalDate).map(day => {
                              const isBeforeArrival = guest.arrivalDate && day < guest.arrivalDate;
                              const isPresent = Boolean(guest.attendance && guest.attendance[day]);
                              return (
                                <button
                                  type="button"
                                  key={day}
                                  data-present={isPresent ? "true" : "false"}
                                  className={`attendance-day ${isPresent ? "attendance-day--present" : ""} ${isBeforeArrival ? "attendance-day--not-applicable" : ""} ${isRestricted ? "attendance-day--readonly" : ""}`}
                                  title={isBeforeArrival ? "Non applicable (avant l’arrivée)" : `${day} : ${isPresent ? "Présent(e) (cliquer pour retirer)" : "Absent(e) (cliquer pour marquer présent)"}`}
                                  onClick={() => !isRestricted && !isBeforeArrival && toggleAttendance(guest.id, day)}
                                >
                                  <span className="attendance-day-num">{parseInt(day.split("-")[2], 10)}</span>
                                  {isPresent && <span className="attendance-check-icon">✓</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Section 2 : Suivi et accompagnement */}
                  <section className={soulStyles.modalSection} aria-labelledby="modal-en-suivi-accompagnement">
                    <div className={soulStyles.modalSectionHeader}>
                      <div className={soulStyles.modalSectionHeaderText}>
                        <h3 id="modal-en-suivi-accompagnement">Suivi et accompagnement</h3>
                        <small>Premier contact, culte et intégration</small>
                      </div>
                    </div>
                    <div className={soulStyles.modalSectionBody}>
                      <div className={soulStyles.groupColumns}>
                        <div className={soulStyles.groupSection}>
                          <h4 className={soulStyles.groupHeading}>Premier contact</h4>
                          <ModalCheckToggle label="Appel abouti" checked={guest.appelAbouti} onChange={() => toggleSuivi(guest.id, "appelAbouti")} disabled={isRestricted} />
                          {!guest.appelAbouti && (
                            <>
                              <ModalCheckToggle label="Ne décroche pas suite à plusieurs relances" checked={Boolean(guest.neDecrochePas)} onChange={() => toggleSuivi(guest.id, "neDecrochePas")} disabled={isRestricted} />
                              <ModalCheckToggle label="Faux numéro / Erroné" checked={Boolean(guest.fauxNumero)} onChange={() => toggleSuivi(guest.id, "fauxNumero")} disabled={isRestricted} />
                            </>
                          )}
                          <ModalCheckToggle label="Souhait suivi" checked={Boolean(guest.souhaitSuivi)} onChange={() => toggleSuivi(guest.id, "souhaitSuivi")} disabled={isRestricted} />
                          {guest.appelAbouti && (
                            <ModalCheckToggle
                              label="Ne souhaite plus être contacté"
                              checked={guest.souhaiteEtreContacte === false}
                              onChange={() => toggleSuivi(guest.id, "souhaiteEtreContacte")}
                              disabled={isRestricted}
                            />
                          )}
                          {!guest.appelAbouti && !isRestricted && (
                            <div className={soulStyles.noteField}>
                              <label htmlFor={`modal-raison-echec-${guest.id}`}>Raison de l’échec d’appel</label>
                              <textarea
                                id={`modal-raison-echec-${guest.id}`}
                                className={soulStyles.noteTextarea}
                                style={{ minHeight: 62 }}
                                placeholder="Ex. répondeur, numéro injoignable, rappel demandé…"
                                value={guest.raisonEchec || ""}
                                onChange={e => {
                                  const val = e.target.value;
                                  setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, raisonEchec: val } : g));
                                }}
                                onBlur={async e => {
                                  const val = e.target.value.trim();
                                  const baseRaw = (guest.rawCommentaireSuivi || "").replace(/\[RAISON_ECHEC:[^\]]*\]\s*/gi, "").trim();
                                  const fullComment = [val ? `[RAISON_ECHEC: ${val}]` : "", baseRaw].filter(Boolean).join(" ").trim();
                                  setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, raisonEchec: val, rawCommentaireSuivi: fullComment } : g));
                                  try {
                                    const actionRes = await updateGuestRecordAction({
                                      guestId: guest.id,
                                      churchId: churchId || undefined,
                                      updates: { raison_echec: val, commentaire_suivi: fullComment }
                                    });
                                    if (!actionRes.success) {
                                      const { error } = await supabase.from("invites").update({ raison_echec: val, commentaire_suivi: fullComment }).eq("id", guest.id);
                                      if (error) {
                                        await supabase.from("invites").update({ commentaire_suivi: fullComment }).eq("id", guest.id);
                                      }
                                    }
                                  } catch {}
                                }}
                              />
                            </div>
                          )}
                          <ModalCheckToggle label="Groupe WhatsApp" checked={guest.groupeWhatsapp} onChange={() => toggleSuivi(guest.id, "groupeWhatsapp")} disabled={isRestricted} />
                          <ModalCheckToggle label="Prévu de revenir" checked={guest.prevuRevenir} onChange={() => toggleSuivi(guest.id, "prevuRevenir")} disabled={isRestricted} />
                          <ModalCheckToggle label="Revenu au culte" checked={guest.estRevenuCulte} onChange={() => toggleSuivi(guest.id, "estRevenuCulte")} disabled={isRestricted} />
                        </div>

                        <div className={soulStyles.groupSection}>
                          <h4 className={soulStyles.groupHeading}>Intégration &amp; C.D.M</h4>
                          <ModalCheckToggle label="Intérêt pour le PCNC" checked={guest.interetFormation} onChange={() => toggleSuivi(guest.id, "interetFormation")} disabled={isRestricted} />
                          {(guest.interetFormation || guest.pcnc) && (
                            <div className={soulStyles.conditionalChild}>
                              <ModalCheckToggle label="Enregistré pour la prochaine session" checked={guest.pcnc} onChange={() => toggleSuivi(guest.id, "pcnc")} disabled={isRestricted} />
                            </div>
                          )}
                          <ModalCheckToggle label="Sujet Prière / Partage" checked={guest.prierePartage} onChange={() => toggleSuivi(guest.id, "prierePartage")} disabled={isRestricted} />
                          <ModalCheckToggle label="Intérêt C.D.M" checked={guest.interetCDM} onChange={() => toggleSuivi(guest.id, "interetCDM")} disabled={isRestricted} />
                          {churchId && (!isRestricted || cellReferrals[guest.id] || guest.integreCDM) && (
                            <GuestCellReferralCard
                              guestFirstName={guest.firstName}
                              guestAddress={guest.address}
                              interetCDM={guest.interetCDM}
                              integreCDM={guest.integreCDM}
                              cdmHostFirstName={guest.cdmHostFirstName}
                              referral={cellReferrals[guest.id] || null}
                              syncedAttendanceCount={cellSyncedAttendance[guest.id]?.length || 0}
                              disabled={isRestricted}
                              onOpenModal={() => setCellReferralGuest(guest)}
                            />
                          )}
                          <ModalCheckToggle label="A intégré une CDM" checked={guest.integreCDM} onChange={() => toggleSuivi(guest.id, "integreCDM")} disabled={isRestricted} />
                          {guest.integreCDM && guest.cdmHostFirstName && (
                            <p className={soulStyles.inlineDetail}>
                              Pilote : <strong>{guest.cdmHostFirstName}</strong>
                            </p>
                          )}
                          {cdmHostPromptGuestId === guest.id && (
                            <div role="group" aria-label="Nom du pilote de la cellule de maison" style={{ display: "grid", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 11, background: "var(--surface-solid)" }}>
                              <label htmlFor={`modal-cdm-host-${guest.id}`} style={{ fontSize: 12.5, fontWeight: 650, color: "var(--cream)" }}>
                                Nom du pilote <span style={{ color: "var(--gold)" }}>*</span>
                              </label>
                              <input
                                id={`modal-cdm-host-${guest.id}`}
                                className="input"
                                type="text"
                                autoComplete="given-name"
                                value={cdmHostFirstNameDraft}
                                onChange={event => {
                                  setCdmHostFirstNameDraft(event.target.value);
                                  if (cdmHostError) setCdmHostError("");
                                }}
                                onKeyDown={event => {
                                  if (event.key === "Enter" && cdmHostFirstNameDraft.trim() && !isSavingCdmHost) {
                                    event.preventDefault();
                                    void saveCdmHostName(guest.id);
                                  }
                                }}
                                placeholder="Nom du pilote de la cellule"
                                disabled={isSavingCdmHost}
                                style={{ width: "100%", fontSize: 13, minHeight: 38, background: "var(--surface)", color: "var(--cream)" }}
                              />
                              {cdmHostError && <div role="alert" style={{ color: "var(--red)", fontSize: 12 }}>{cdmHostError}</div>}
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  disabled={isSavingCdmHost}
                                  onClick={() => {
                                    setCdmHostPromptGuestId(null);
                                    setCdmHostFirstNameDraft("");
                                    setCdmHostError("");
                                  }}
                                >Annuler</button>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={!cdmHostFirstNameDraft.trim() || isSavingCdmHost}
                                  onClick={() => saveCdmHostName(guest.id)}
                                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                                >{isSavingCdmHost && <Loader2 size={13} className="animate-spin" />} Confirmer l’intégration</button>
                              </div>
                            </div>
                          )}
                          <ModalCheckToggle label="Famille de Disciple" checked={guest.dansFamilleDisciple} onChange={() => toggleSuivi(guest.id, "dansFamilleDisciple")} disabled={isRestricted} />
                          {guest.famille_disciple && guest.famille_disciple !== "AUCUNE" && (
                            <p className={soulStyles.inlineDetail}>
                              ↳ <strong>{guest.famille_disciple}</strong>
                            </p>
                          )}
                          {!guest.baptemeEau && !guest.baptemeEsprit && (
                            <ModalCheckToggle label="Intérêt Baptême" checked={guest.interetBapteme} onChange={() => toggleSuivi(guest.id, "interetBapteme")} disabled={isRestricted} />
                          )}
                          <ModalCheckToggle label="RDV pastoral" checked={Boolean(guest.rdvPastoral)} onChange={() => toggleSuivi(guest.id, "rdvPastoral")} disabled={isRestricted} />
                          <ModalCheckToggle label="Visite à domicile" checked={Boolean(guest.visiteDomicile)} onChange={() => toggleSuivi(guest.id, "visiteDomicile")} disabled={isRestricted} />
                          <ModalCheckToggle label="Cocktail de bienvenue" checked={guest.cocktailBienvenue} onChange={() => toggleSuivi(guest.id, "cocktailBienvenue")} disabled={isRestricted} />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Section 3 : Parcours et commentaires */}
                  <section className={soulStyles.modalSection} aria-labelledby="modal-en-suivi-parcours">
                    <div className={soulStyles.modalSectionHeader}>
                      <div className={soulStyles.modalSectionHeaderText}>
                        <h3 id="modal-en-suivi-parcours">Parcours et commentaires</h3>
                        <small>PCNC, 12 Piliers, service S.T.A.R et notes d’accompagnement</small>
                      </div>
                    </div>
                    <div className={soulStyles.modalSectionBody}>
                      <div className={soulStyles.groupSection}>
                        <h4 className={soulStyles.groupHeading}>PCNC &amp; engagement spirituel</h4>
                        <div className={soulStyles.toggleGrid}>
                          <ModalCheckToggle label="PCNC 001" checked={guest.pcnc} onChange={() => toggleSuivi(guest.id, "pcnc")} disabled={isRestricted} />
                          <ModalCheckToggle label="PCNC 101" checked={guest.p101} onChange={() => toggleSuivi(guest.id, "p101")} disabled={isRestricted} />
                          <ModalCheckToggle label="PCNC 201" checked={guest.p201} onChange={() => toggleSuivi(guest.id, "p201")} disabled={isRestricted} />
                          <ModalCheckToggle label="PCNC 301" checked={guest.p301} onChange={() => toggleSuivi(guest.id, "p301")} disabled={isRestricted} />
                          <ModalCheckToggle label="PCNC Terminé" checked={guest.terminePCNC} onChange={() => toggleSuivi(guest.id, "terminePCNC")} disabled={isRestricted} />
                          <ModalCheckToggle label="Baptême par immersion" checked={guest.baptemeEau} onChange={() => toggleSuivi(guest.id, "baptemeEau")} disabled={isRestricted} />
                          <ModalCheckToggle label="Veut servir" checked={guest.veutServir} onChange={() => toggleSuivi(guest.id, "veutServir")} disabled={isRestricted} />
                          <ModalCheckToggle label="Devenu S.T.A.R" checked={guest.devenuStar} onChange={() => toggleSuivi(guest.id, "devenuStar")} disabled={isRestricted} />
                        </div>
                        {guest.devenuStar && guest.departementStar && (
                          <p className={soulStyles.inlineDetail}>
                            Département : <strong>{guest.departementStar.toLocaleUpperCase("fr-BE")}</strong>
                          </p>
                        )}
                        {starDepartmentPromptGuestId === guest.id && (
                          <div role="group" aria-label="Département de service S.T.A.R" style={{ display: "grid", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 11, background: "var(--surface-solid)" }}>
                            <label htmlFor={`modal-star-department-${guest.id}`} style={{ fontSize: 12.5, fontWeight: 650, color: "var(--cream)" }}>
                              Département de service <span style={{ color: "var(--gold)" }}>*</span>
                            </label>
                            <input
                              id={`modal-star-department-${guest.id}`}
                              className="input"
                              type="text"
                              value={starDepartmentDraft}
                              onChange={event => {
                                setStarDepartmentDraft(event.target.value.toLocaleUpperCase("fr-BE"));
                                if (starDepartmentError) setStarDepartmentError("");
                              }}
                              onKeyDown={event => {
                                if (event.key === "Enter" && starDepartmentDraft.trim() && !isSavingStarDepartment) {
                                  event.preventDefault();
                                  void saveStarDepartment(guest.id);
                                }
                              }}
                              placeholder="Nom du département"
                              disabled={isSavingStarDepartment}
                              style={{ width: "100%", fontSize: 13, minHeight: 38, background: "var(--surface)", color: "var(--cream)" }}
                            />
                            {starDepartmentError && <div role="alert" style={{ color: "var(--red)", fontSize: 12 }}>{starDepartmentError}</div>}
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                disabled={isSavingStarDepartment}
                                onClick={() => {
                                  setStarDepartmentPromptGuestId(null);
                                  setStarDepartmentDraft("");
                                  setStarDepartmentError("");
                                }}
                              >Annuler</button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!starDepartmentDraft.trim() || isSavingStarDepartment}
                                onClick={() => saveStarDepartment(guest.id)}
                                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                              >{isSavingStarDepartment && <Loader2 size={13} className="animate-spin" />} Confirmer le département</button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className={soulStyles.subsectionDivider}>
                        <h4 className={soulStyles.groupHeading}>12 Piliers (formation — 4 séances)</h4>
                        <div className={soulStyles.toggleGrid}>
                          <ModalCheckToggle label="Séance 1" checked={Boolean(guest.piliers1)} onChange={() => toggleSuivi(guest.id, "piliers1")} disabled={isRestricted} />
                          <ModalCheckToggle label="Séance 2" checked={Boolean(guest.piliers2)} onChange={() => toggleSuivi(guest.id, "piliers2")} disabled={isRestricted} />
                          <ModalCheckToggle label="Séance 3" checked={Boolean(guest.piliers3)} onChange={() => toggleSuivi(guest.id, "piliers3")} disabled={isRestricted} />
                          <ModalCheckToggle label="Séance 4" checked={Boolean(guest.piliers4)} onChange={() => toggleSuivi(guest.id, "piliers4")} disabled={isRestricted} />
                          <ModalCheckToggle label="12 Piliers Terminé" checked={Boolean(guest.termine12Piliers)} onChange={() => toggleSuivi(guest.id, "termine12Piliers")} disabled={isRestricted} />
                        </div>
                      </div>

                      <div className={soulStyles.subsectionDivider}>
                        <div className={soulStyles.noteField}>
                          <label htmlFor={`modal-followup-notes-${guest.id}`}>Commentaires de suivi / Notes d’accompagnement</label>
                          <textarea
                            id={`modal-followup-notes-${guest.id}`}
                            className={soulStyles.noteTextarea}
                            rows={3}
                            value={guest.commentaireSuivi || ""}
                            disabled={isRestricted}
                            placeholder="Notes détaillées sur son parcours spirituel, ses défis, ses besoins de prière…"
                            onChange={e => {
                              const val = e.target.value;
                              pendingFollowupNoteRef.current = {
                                guestId: guest.id,
                                note: val,
                                rawComment: guest.rawCommentaireSuivi || "",
                              };
                              setGuests(prev => prev.map(g => g.id === guest.id ? { ...g, commentaireSuivi: val } : g));
                            }}
                            onBlur={e => {
                              void persistFollowupNote(guest.id, guest.rawCommentaireSuivi || "", e.target.value);
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                <footer className={soulStyles.modalFooter}>
                  <div className={soulStyles.modalFooterLeft}>
                    <button
                      type="button"
                      className={soulStyles.modalCompleteBtn}
                      onClick={() => handleCompleteFollowup(guest.id)}
                      title="Terminer votre suivi et classer cette personne comme fidélisée"
                    >
                      <CheckCircle2 size={15} aria-hidden="true" /> Terminer le suivi
                    </button>
                    <span className={soulStyles.modalFooterStatus}>Enregistrement automatique</span>
                  </div>
                  <div className={soulStyles.modalFooterActions}>
                    {guest.toContactAgain && !isRestricted && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleClearToContact(guest)}
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
                        <Check size={14} aria-hidden="true" /> Suivi à jour → En suivi
                      </button>
                    )}
                    <button type="button" className={soulStyles.modalClosePrimaryBtn} onClick={closeEnSuiviModal}>
                      Fermer
                    </button>
                  </div>
                </footer>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* Modales pour le workflow de triage et qualification */}
      <GuestArrivalDetailsModal
        isOpen={Boolean(selectedArrivalGuest)}
        onClose={() => setSelectedArrivalGuest(null)}
        guest={selectedArrivalGuest}
      />

      <GuestCellReferralModal
        isOpen={Boolean(cellReferralGuest)}
        onClose={() => setCellReferralGuest(null)}
        churchId={churchId || ""}
        guest={cellReferralGuest}
        onReferred={({ guestId, cellId, cellName, alreadyExists, savedAddress }) => {
          setCellReferrals(prev => ({
            ...prev,
            [guestId]: { cellId, cellName, status: prev[guestId]?.status || "pending" },
          }));
          setGuests(prev => prev.map(item => (
            item.id === guestId
              ? { ...item, interetCDM: true, ...(savedAddress ? { address: savedAddress } : {}) }
              : item
          )));
          notify(
            alreadyExists
              ? `Cette personne figure déjà dans la cellule « ${cellName} ».`
              : savedAddress
                ? `Demande envoyée au pilote de « ${cellName} » et adresse enregistrée.`
                : `Demande envoyée au pilote de « ${cellName} ».`,
          );
        }}
      />

      <QualifyGuestModal
        isOpen={Boolean(qualifyingGuest)}
        onClose={() => setQualifyingGuest(null)}
        churchName={churchName}
        guest={qualifyingGuest}
        onConfirm={handleConfirmConserve}
        onRecontact={handleConfirmRecontact}
        onRetire={handleConfirmRetireFromCr}
      />

      <RetireGuestModal
        isOpen={Boolean(retiringGuest)}
        onClose={() => setRetiringGuest(null)}
        guest={retiringGuest}
        onConfirm={handleConfirmRetire}
      />

      <CounselorCrWhatsAppModal
        isOpen={isCrWhatsAppOpen}
        onClose={() => {
          setIsCrWhatsAppOpen(false);
          setCrWhatsAppGuest(null);
        }}
        initialGuest={crWhatsAppGuest}
        counselorGuests={myPendingGuests.concat(guests.filter(g => g.assigned_to === userId))}
      />

      <CounselorNotificationWhatsAppModal
        isOpen={counselorWhatsAppState.isOpen}
        onClose={() => setCounselorWhatsAppState(prev => ({ ...prev, isOpen: false, counselor: null, guests: [] }))}
        counselor={counselorWhatsAppState.counselor}
        guests={counselorWhatsAppState.guests}
        initialType={counselorWhatsAppState.initialType}
        reminderHistoryAvailable={reminderLog.available}
        onRecordReminderSent={handleRecordWhatsAppReminderSent}
      />
    </div>
  );
}

function ModalCheckToggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className={soulStyles.toggleItem}
      data-checked={checked ? "true" : "false"}
      aria-pressed={checked}
      disabled={disabled}
      onClick={onChange}
    >
      <span className={soulStyles.checkBox} aria-hidden="true">
        {checked && <Check size={13} strokeWidth={2.8} />}
      </span>
      <span>{label}</span>
    </button>
  );
}

function SuiviToggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange?: () => void; disabled?: boolean }) {
  return (
    <div 
      onClick={!disabled ? onChange : undefined}
      className={`suivi-toggle-row ${disabled ? "suivi-toggle-row--readonly" : ""}`}
      style={{ 
        display: "flex", 
        alignItems: "center", 
        justifyContent: "space-between", 
        padding: "8px 12px",
        background: "var(--bg-deep)",
        borderRadius: "8px",
        cursor: (onChange && !disabled) ? "pointer" : "default",
        transition: "all 0.2s ease",
        border: "1px solid var(--border)"
      }}
    >
      <span style={{ fontSize: 11, fontWeight: 700, color: checked ? "var(--cream)" : "var(--muted)", transition: "color 0.2s" }}>{label}</span>
      <button className={`toggle ${checked ? "on" : ""}`} style={{ transform: "scale(0.65)", transformOrigin: "right", pointerEvents: "none" }} />
    </div>
  );
}


export default function Page() {
  return <Suspense fallback={<PoimenLoader variant="page" label="Chargement de vos affectations…" />}><AffectationPage /></Suspense>;
}
