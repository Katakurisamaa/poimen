"use client";

import { Suspense, useRef, useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import NextLink from "next/link";
import { createPortal } from "react-dom";
import { 
  Search, Plus, UserPlus, UserMinus, Filter, CheckCircle2, XCircle, X, Link,
  Calendar, CalendarDays, MapPin, Mail, Phone, User as UserIcon,
  ChevronDown, ChevronUp, MoreHorizontal, Loader2,
  Trash2, Trash, RotateCcw, Pencil, Archive, AlertTriangle,
  ListChecks, BarChart3, Home, LayoutGrid, Table as TableIcon, Eye, Check, FileText,
  QrCode, UserCheck, Video
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { autoAddLeaderToMembers, listIntegrationTeam, getIntegrationInvites, updateGuestRecordAction } from "@/app/actions/auth";
import { saveCounselorAssignment } from "@/lib/save-counselor-assignment";
import { assignedCounselorId } from "@/lib/counselor-assignment";
import { FollowupDrawerNav, FollowupHeading, type DrawerTabItem } from "../affectation/SoulsWorkspace";
import soulStyles from "../affectation/SoulsWorkspace.module.css";
import { getActiveContext, getActiveUserInfo } from "@/lib/client-session";
import { filterElapsedDateKeys } from "@/lib/date-utils";
import { PersonButton } from "@/components/experience/PersonPanel";
import { usePeopleView } from "@/lib/use-people-view";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import { hasChosenLocalChurch, hasReturnedToChurch, isGuestFidelized, loyaltyWindow } from "@/lib/guest-loyalty";
import PoimenLoader from "@/components/brand/PoimenLoader";
import PeopleNavigation from "@/components/experience/PeopleNavigation";
import PeopleStatistics from "@/components/experience/PeopleStatistics";
import FamilyAssignment from "@/components/experience/FamilyAssignment";
import IntegrationOverview from "@/components/experience/IntegrationOverview";
import PeopleListToolbar from "@/components/experience/PeopleListToolbar";
import styles from "../affectation/Affectation.module.css";
import viewStyles from "./Invites.module.css";
import CustomDatePicker from "@/components/ui/CustomDatePicker";
import GuestRegistrationFields, { emptyGuestRegistration } from "@/components/invites/GuestRegistrationFields";
import formStyles from "@/components/invites/GuestRegistrationFields.module.css";
import CustomSelect from "@/components/ui/CustomSelect";
import CountryPickerModal from "@/components/ui/CountryPickerModal";
import CrCallCenterModal from "@/components/experience/CrCallCenterModal";
import ShareInviteModal from "@/components/invites/ShareInviteModal";
import TriageListView from "@/components/experience/TriageListView";
import GuestArrivalDetailsModal from "@/components/experience/GuestArrivalDetailsModal";
import ArrivalDateFilterModal from "@/components/experience/ArrivalDateFilterModal";
import CounselorNotificationWhatsAppModal from "@/components/experience/CounselorNotificationWhatsAppModal";
import {
  getReminderEligibility,
  reminderHistoryKey,
  toGuestNotificationTarget,
  type GuestNotificationTarget
} from "@/lib/counselor-whatsapp-notifications";
import { useCounselorWhatsAppReminderLog } from "@/lib/use-counselor-whatsapp-reminder-log";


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
  autreEglise?: string;
  responsible: string;
  isInBergerie: boolean;
  status?: string; 
  attendance: Record<string, boolean>; 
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
  smsBienvenue: boolean;
  priere: boolean;
  interetEvenement: boolean;
  interetFormation: boolean;
  aEteInvite: boolean;
  origineInvitation?: string;
  parQui: string;
  interetCDM: boolean;
  integreCDM: boolean;
  prierePartage: boolean;
  dansFamilleDisciple: boolean;
  interetBapteme: boolean;
  commentaire: string;
  commentaireSuivi: string;
  archived: boolean;
  assigned_to?: string | null;
  statutAffectation?: 'a_affecter' | 'en_attente_contact' | 'conserve' | 'sans_suite';
  assignedAt?: string;
  rawCommentaireSuivi?: string;
  lastCallAttemptAt?: string;
  suiviTermine?: boolean;
  choisiNotreEglise?: boolean;
  church_id?: string | null;
  bergerie_id?: string | null;
  created_by?: string | null;
  famille_disciple?: string;
  etatCivil?: string;
  souhaiteEtreContacte?: boolean;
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
}

const MOCK_GUESTS: Guest[] = [];

const MOCK_RESPONSIBLES = ["Non assigné"];

const STATUS_OPTIONS = ["Brebi", "Faiseur de Disciple", "Responsable", "Second", "Berger"];

const FAMILY_KEYS = [
  "FAMILLE DE NOÉ",
  "FAMILLE DE DAVID",
  "FAMILLE CHARIS",
  "FAMILLE IT'S TIME",
  "FAMILLE GÉNÉRATION JOSUÉ",
  "FAMILLE DE MOÏSE",
  "AUCUNE"
];

const FAMILY_COLORS: Record<string, { main: string; glow: string; border: string }> = {
  "FAMILLE DE NOÉ": { main: "var(--accent)", glow: "var(--tint)", border: "color-mix(in srgb, var(--accent) 28%, transparent)" },
  "FAMILLE DE DAVID": { main: "var(--sky)", glow: "var(--sky-bg)", border: "color-mix(in srgb, var(--sky) 28%, transparent)" },
  "FAMILLE CHARIS": { main: "var(--green)", glow: "var(--green-bg)", border: "color-mix(in srgb, var(--green) 28%, transparent)" },
  "FAMILLE IT'S TIME": { main: "var(--orange)", glow: "var(--orange-bg)", border: "color-mix(in srgb, var(--orange) 28%, transparent)" },
  "FAMILLE GÉNÉRATION JOSUÉ": { main: "var(--violet)", glow: "var(--violet-bg)", border: "color-mix(in srgb, var(--violet) 28%, transparent)" },
  "FAMILLE DE MOÏSE": { main: "var(--red)", glow: "var(--red-bg)", border: "color-mix(in srgb, var(--red) 28%, transparent)" },
  "AUCUNE": { main: "var(--muted)", glow: "var(--surface-soft)", border: "var(--border)" },
};

function mapDbGuestToGuest(g: any): Guest {
  const isAssigned = Boolean(g.assigned_to || (g.responsible && g.responsible !== "Non assigné" && g.responsible.trim() !== ""));
  const rawStatut = (g.statut_affectation as any) || g.commentaire_suivi?.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const motifRetrait = g.motif_retrait || g.commentaire_suivi?.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const suiviTermine = motifRetrait === "suivi_termine";
  const hadPastFollowup = rawStatut === 'sans_suite' || rawStatut === 'conserve' || Boolean(g.appel_abouti) || Boolean(g.statut_affectation && g.statut_affectation !== 'a_affecter');
  const isFreshUnassigned = !isAssigned && !hadPastFollowup;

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
    assigned_to: g.assigned_to,
    assignedAt: g.assigned_at || undefined,
    rawCommentaireSuivi: g.commentaire_suivi || "",
    lastCallAttemptAt: g.commentaire_suivi?.match(/\[TENTATIVE:([^\]]+)\]/g)?.at(-1)?.slice(11, -1),
    statutAffectation: (() => {
      if (rawStatut === 'sans_suite') return 'sans_suite';
      if (rawStatut === 'conserve' || (isAssigned && !isFreshUnassigned && Boolean(g.appel_abouti))) return 'conserve';
      if (isAssigned) return 'en_attente_contact';
      return 'a_affecter';
    })() as Guest['statutAffectation'],
    suiviTermine,
    church_id: g.church_id,
    bergerie_id: g.bergerie_id,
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
    smsBienvenue: g.sms_bienvenue || false,
    priere: g.priere || false,
    interetEvenement: g.interet_evenement || false,
    interetFormation: g.interet_formation || false,
    aEteInvite: g.a_ete_invite || false,
    origineInvitation: g.origine_invitation || g.commentaire?.match(/\[Origine invitation:\s*([^\]]+)\]/i)?.[1]?.trim() || "",
    parQui: g.par_qui || "",
    interetCDM: isFreshUnassigned ? false : Boolean(g.interet_cdm),
    integreCDM: isFreshUnassigned ? false : Boolean(g.integre_cdm),
    prierePartage: isFreshUnassigned ? false : Boolean(g.priere_partage),
    dansFamilleDisciple: isFreshUnassigned ? false : Boolean(g.dans_famille_disciple),
    interetBapteme: g.interet_bapteme || false,
    commentaire: g.commentaire || "",
    commentaireSuivi: isFreshUnassigned ? "" : (g.commentaire_suivi || "").replace(/\[[A-Za-z0-9_]+:[^\]]*\]\s*/gi, "").replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS|CHOISI_NOTRE_EGLISE|A_CONTACTER)\]\s*/gi, "").trim(),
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
    archived: g.archived || false,
    created_by: g.created_by,
    famille_disciple: g.famille_disciple || "AUCUNE",
    etatCivil: g.etat_civil,
    souhaiteEtreContacte: g.souhaite_etre_contacte
  };
}

function InvitesPage() {
  const { notify, confirm } = useFeedback();
  const saveLock = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  useEffect(() => { if (isAddModalOpen) setFormError(""); }, [isAddModalOpen]);
  const [isCountryModalOpen, setIsCountryModalOpen] = useState(false);
  const [isCrModalOpen, setIsCrModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [churchName, setChurchName] = useState("CHARLEROI");
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [currentView, setCurrentView] = useState<'list' | 'stats' | 'families'>('list');
  const [expandedFamilies, setExpandedFamilies] = useState<Record<string, boolean>>({
    "FAMILLE DE NOÉ": true,
    "FAMILLE DE DAVID": true,
    "FAMILLE CHARIS": true,
    "FAMILLE IT'S TIME": true,
    "FAMILLE GÉNÉRATION JOSUÉ": true,
    "FAMILLE DE MOÏSE": true,
    "AUCUNE": true,
  });
  const [arrivalDatesFilter, setArrivalDatesFilter] = useState<string[]>([]);
  const [isArrivalDateModalOpen, setIsArrivalDateModalOpen] = useState(false);
  const [arrivalMonth, setArrivalMonth] = useState<string>("all");
  const [arrivalYear, setArrivalYear] = useState<string>("all");
  const [presenceDatesFilter, setPresenceDatesFilter] = useState<string[]>([]);
  const [localChurchFilter, setLocalChurchFilter] = useState<string>("all");
  const [familyFilter, setFamilyFilter] = useState<string>("all");
  // Table mode removed per user request
  const [userRole, setUserRole] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const info = getActiveUserInfo();
    if (info?.role) return info.role;
    try {
      const s = localStorage.getItem("poimen_user_info");
      return s ? JSON.parse(s)?.role || null : null;
    } catch { return null; }
  });
  const router = useRouter();
  const searchParams = useSearchParams();
  const userRoleClean = useMemo(() => (userRole || "").toLowerCase().trim(), [userRole]);

  useEffect(() => {
    // Restrict access: only leader (responsable or second) and admin/family leader can access Invités
    if (userRoleClean) {
      const isLeader = 
        userRoleClean === "integration_responsable" || 
        userRoleClean === "integration_second" || 
        userRoleClean === "super_admin" || 
        userRoleClean === "admin" ||
        userRoleClean === "berger" ||
        userRoleClean === "second";
      if (!isLeader) {
        const wantsNew = searchParams.get("new") === "1";
        router.replace(wantsNew ? "/dashboard/affectation?new=1" : "/dashboard/affectation");
      }
    }
  }, [userRoleClean, router, searchParams]);
  const canAddOrEditInvites = 
    userRoleClean === "integration_responsable" || 
    userRoleClean === "integration_second" ||
    userRoleClean === "integration_conseiller" ||
    userRoleClean === "conseiller" ||
    userRoleClean === "berger" ||
    userRoleClean.includes("second") ||
    userRoleClean.includes("responsable") ||
    userRoleClean.includes("coordonnateur") ||
    userRoleClean === "admin" ||
    userRoleClean === "super_admin";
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
  const [familyId, setFamilyId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const ctx = getActiveContext();
    if (ctx?.context_type === "integration") return null;
    try {
      const s = localStorage.getItem("selected_family");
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
  const [counselorFilter, setCounselorFilter] = useState<string>("all");
  const reminderLog = useCounselorWhatsAppReminderLog(churchId);
  const [loading, setLoading] = useState(true);
  const [guests, setGuests] = useState<Guest[]>([]);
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
    if (canAddOrEditInvites) {
      setNewGuest({ ...emptyGuestRegistration(), responsible: "Non assigné" });
      setEditingGuestId(null);
      setIsAddModalOpen(true);
    }
    acknowledgeCreate();
  }, [createRequested, loading, canAddOrEditInvites, acknowledgeCreate]);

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
  const [counselors, setCounselors] = useState<{ id: string; display_name: string; email: string; phone?: string }[]>([]);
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

  const handleRecordWhatsAppReminderSent = async (guestIds: string[], counselorId: string) => {
    const result = await reminderLog.recordSent({ guestIds, counselorId, actorId: userId || "", actorName: userName || undefined });
    if (!result.success) notify(`Le rappel n'a pas pu être inscrit dans l'historique : ${result.error}`);
    return result;
  };
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedDetailGuest, setSelectedDetailGuest] = useState<Guest | null>(null);
  const [deletingGuest, setDeletingGuest] = useState<Guest | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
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
  const [showCorbeille, setShowCorbeille] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const isIntegrationOrCounselor = useMemo(() => {
    return (
      userRoleClean.startsWith("integration_") ||
      userRoleClean === "conseiller" ||
      isConseiller ||
      userRoleClean === "admin" ||
      userRoleClean === "super_admin"
    );
  }, [userRoleClean, isConseiller]);

  const isIntegrationLeader = useMemo(() => {
    return userRoleClean === "integration_responsable" || userRoleClean === "integration_second" || userRoleClean === "admin" || userRoleClean === "super_admin";
  }, [userRoleClean]);

  const canViewCr = useMemo(() => {
    return isIntegrationLeader || canDispatchAll;
  }, [isIntegrationLeader, canDispatchAll]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const shouldLock = isAddModalOpen || editingGuestId !== null || confirmDeleteId !== null;
    if (shouldLock) {
      document.documentElement.classList.add("no-scroll");
      document.body.classList.add("no-scroll");
    } else {
      document.documentElement.classList.remove("no-scroll");
      document.body.classList.remove("no-scroll");
    }
    return () => {
      document.documentElement.classList.remove("no-scroll");
      document.body.classList.remove("no-scroll");
    };
  }, [isAddModalOpen, editingGuestId, confirmDeleteId]);

  useEffect(() => {
    const activeContext = getActiveContext();
    const activeUserInfo = getActiveUserInfo();
    const userInfoStr = activeUserInfo ? JSON.stringify(activeUserInfo) : localStorage.getItem("poimen_user_info");
    if (userInfoStr) {
      try {
        const parsed = JSON.parse(userInfoStr);
        setUserRole(parsed.role);
        setUserId(parsed.id);
        const rLower = (parsed.role || "").toLowerCase().trim();
        setIsConseiller(parsed.isConseiller === true || rLower === "integration_conseiller" || rLower === "conseiller");
        setCanDispatchAll(Boolean(parsed.canDispatchAll || parsed.metadata?.can_dispatch_all));
        
        let cId = parsed.church_id;
        try {
          const savedChurch = localStorage.getItem("selected_church");
          if (savedChurch) {
            const sc = JSON.parse(savedChurch);
            if (!cId) cId = sc.id;
            if (sc.name) setChurchName(sc.name);
          }
        } catch {}
        setChurchId(cId);
        
        // Robust name generation
        const firstName = (parsed.firstName || "").trim();
        const lastName = (parsed.lastName || "").trim();
        const name = [firstName, lastName].filter(Boolean).join(" ");
        
        if (name) {
          setUserName(name);
        }
      } catch (e) {
        console.error("Error parsing user info", e);
      }
    }
    const fam = activeContext?.context_type === "integration" ? null : localStorage.getItem("selected_family");
    if (fam) {
      const parsedFam = JSON.parse(fam);
      setFamilyId(parsedFam.id);
    }
  }, []);

  useEffect(() => {
    if (familyId || (isIntegrationOrCounselor && churchId)) {
      fetchGuests();
      fetchResponsibles();
      syncUserRole();

      // Realtime subscription for instant sync
      const channel = supabase
        .channel('invites_changes')
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'invites' 
        }, (payload) => {
          console.log("Change detected in Realtime:", payload);
          fetchGuests(); // Refresh list on any change
        })
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [familyId, isIntegrationOrCounselor, churchId]);

  const syncUserRole = async () => {
    const activeContext = getActiveContext();
    const userInfo = getActiveUserInfo() || JSON.parse(localStorage.getItem("poimen_user_info") || "{}");
    const userEmail = userInfo.email?.toLowerCase();
    if (!userEmail) return;

    if (activeContext) {
      if (userRole !== userInfo.role) {
        setUserRole(userInfo.role);
      }
      return;
    }

    // 1. Essayer de récupérer le rôle depuis la table profiles (officiel pour les connexions)
    const { data: profData, error: profErr } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userInfo.id || "")
      .single();

    if (!profErr && profData) {
      if (userRole !== profData.role) {
        console.log("Synchronized role from profiles:", profData.role);
        setUserRole(profData.role);
      }
      const updatedInfo = { ...userInfo, role: profData.role };
      localStorage.setItem("poimen_user_info", JSON.stringify(updatedInfo));
      return;
    }

    // 2. Repli vers la table members si profiles échoue
    const { data: memData, error: memErr } = await supabase
      .from("members")
      .select("status")
      .eq("email", userEmail)
      .single();

    if (!memErr && memData) {
      console.log("Synchronized role from members:", memData.status);
      setUserRole(memData.status);
      const updatedInfo = { ...userInfo, role: memData.status };
      localStorage.setItem("poimen_user_info", JSON.stringify(updatedInfo));
    }
  };

  const fetchResponsibles = async () => {
    if (isIntegrationOrCounselor) {
      if (!churchId) return;
      const res = await listIntegrationTeam(churchId);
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
      return;
    }

    if (!familyId) return;
    const { data, error } = await supabase
      .from("members")
      .select("first_name, last_name, status, email")
      .eq("bergerie_id", familyId);
    
    if (!error && data) {
      // Auto-add safety net: check if current user is in members
      const userInfo = getActiveUserInfo() || JSON.parse(localStorage.getItem("poimen_user_info") || "{}");
      const userEmail = userInfo.email?.toLowerCase();
      const userRoleVal = (userInfo.role || "").toLowerCase();
      const isLeader = userRoleVal.includes("berger") || userRoleVal.includes("second") || userRoleVal.includes("responsable");
      
      const me = data.find(m => m.email?.toLowerCase() === userEmail);
      if (!me && isLeader && userEmail) {
        // Add me to members table via Server Action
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
        } else {
          fetchResponsibles(); // Refresh to include me
        }
      }

      const leaders = data.filter(m => {
        const s = (m.status || "").toLowerCase();
        return s.includes("berger") || s.includes("second") || s.includes("responsable");
      });
      const names = leaders.map(m => [m.first_name, m.last_name].map(s => s?.trim()).filter(Boolean).join(" "));
      const uniqueNames = ["Non assigné", ...new Set(names)];
      setResponsibles(uniqueNames);

      // If userName is still empty, try to find current user in the list to sync the name
      if (!userName) {
          const userInfo = getActiveUserInfo() || JSON.parse(localStorage.getItem("poimen_user_info") || "{}");
        const userEmail = userInfo.email?.toLowerCase();
        const me = data.find(m => m.email?.toLowerCase() === userEmail);
        if (me) {
          const myName = [me.first_name, me.last_name].map(s => s?.trim()).filter(Boolean).join(" ");
          if (myName) {
            setUserName(myName);
          }
        }
      }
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
          const res = await getIntegrationInvites(churchId);
          if (res.success && res.invites) {
            setGuests(res.invites.map(mapDbGuestToGuest));
            if (res.canDispatchAll !== undefined) {
              setCanDispatchAll(Boolean(res.canDispatchAll));
            }
            return;
          }
          query = query.eq("church_id", churchId);
          if ((userRoleClean === "integration_conseiller" || userRoleClean === "conseiller") && userId && !canDispatchAll) {
            query = query.or(`created_by.eq.${userId},assigned_to.eq.${userId}`);
          }
        } else {
          return;
        }
      } else {
        if (familyId) {
          query = query.eq("bergerie_id", familyId);
          if (userRoleClean === "conseiller" && userId) {
            query = query.or(`created_by.eq.${userId},assigned_to.eq.${userId}`);
          }
        } else {
          return;
        }
      }

      const { data: dbGuests, error } = await query
        .order("arrival_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching guests:", error?.message || error?.details || error);
      } else {
        setGuests((dbGuests || []).map(mapDbGuestToGuest));
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  };

  const [newGuest, setNewGuest] = useState<Partial<Guest>>({
    civility: "M.",
    firstName: "",
    lastName: "",
    age: "26-30 ans",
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

    const isIntegrationLeader = userRoleClean === "integration_responsable" || userRoleClean === "integration_second" || userRoleClean === "admin" || userRoleClean === "super_admin";
    const isAssignedCounselor = guest.assigned_to === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
    const isCreator = guest.created_by === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
    
    const canEdit = canModifyInvites || isIntegrationLeader || isAssignedCounselor || isCreator;
    if (!canEdit) return;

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

  const toggleSuivi = async (guestId: string, field: keyof Guest) => {
    const guest = guests.find(g => g.id === guestId);
    if (!guest) return;

    const isIntegrationLeader = userRoleClean === "integration_responsable" || userRoleClean === "integration_second" || userRoleClean === "admin" || userRoleClean === "super_admin";
    const isAssignedCounselor = guest.assigned_to === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
    const isCreator = guest.created_by === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
    
    const canEdit = canModifyInvites || isIntegrationLeader || isAssignedCounselor || isCreator;
    if (!canEdit) return;

    const newValue = !guest[field];
    const extraUpdates: Partial<Guest> = {};
    const dbExtraUpdates: Record<string, any> = {};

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
      dbExtraUpdates.faux_numero = false;
      const cur = guest.commentaireSuivi || "";
      const cleaned = cur.replace(/\[FAUX_NUMERO\]/g, "").trim();
      extraUpdates.commentaireSuivi = cleaned;
      dbExtraUpdates.commentaire_suivi = cleaned;
    }

    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, [field]: newValue, ...extraUpdates } : g));

    const dbFieldMap: Record<string, string> = {
      appelAbouti: "appel_abouti",
      groupeWhatsapp: "groupe_whatsapp",
      prevuRevenir: "prevu_revenir",
      estRevenuCulte: "est_revenu_culte",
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
      famille_disciple: editingGuestId ? (newGuest.famille_disciple || "AUCUNE") : "AUCUNE",
      etat_civil: newGuest.etatCivil || "Célibataire",
      souhaite_etre_contacte: newGuest.souhaiteEtreContacte === true
    };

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
      payload.dans_famille_disciple = editingGuestId ? (newGuest.dansFamilleDisciple || false) : false;
      payload.interet_bapteme = newGuest.baptemeEau === false && newGuest.interetBapteme === true;
      payload.commentaire_suivi = newGuest.commentaireSuivi || "";
    }

    if (userRoleClean.startsWith("integration_")) {
      payload.church_id = churchId;
      payload.bergerie_id = null;
    } else {
      payload.bergerie_id = familyId;
    }

    if (editingGuestId) {
      if (userRoleClean.startsWith("integration_")) {
        payload.assigned_to = newGuest.assigned_to || null;
      } else {
        payload.responsible = newGuest.responsible || "Non assigné";
      }
    } else {
      payload.assigned_to = null;
      payload.responsible = "Non assigné";
      payload.created_by = userId;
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

        // Fallback if column autre_eglise, pays, or piliers does not exist yet in database
        if (error && (error.message.includes("autre_eglise") || error.message.includes("pays") || error.message.includes("piliers") || error.message.includes("souhait_suivi") || error.message.includes("rdv_pastoral") || error.message.includes("ne_decroche_pas") || error.message.includes("faux_numero") || error.code === "42703" || error.code === "PGRST204")) {
          const fallbackPayload = { ...payload };
          delete fallbackPayload.autre_eglise;
          delete fallbackPayload.pays;
          delete fallbackPayload.piliers_1;
          delete fallbackPayload.piliers_2;
          delete fallbackPayload.piliers_3;
          delete fallbackPayload.piliers_4;
          delete fallbackPayload.termine_12_piliers;
          delete fallbackPayload.souhait_suivi;
          delete fallbackPayload.rdv_pastoral;
          delete fallbackPayload.ne_decroche_pas;
          delete fallbackPayload.faux_numero;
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
      if (!userRoleClean.startsWith("integration_")) {
        payload.commentaire_suivi = "";
      }
      let { data: inserted, error } = await supabase
        .from("invites")
        .insert(payload)
        .select()
        .single();

      // Fallback if column autre_eglise, pays, or piliers does not exist yet in database
      if (error && (error.message.includes("autre_eglise") || error.message.includes("pays") || error.message.includes("piliers") || error.message.includes("souhait_suivi") || error.message.includes("rdv_pastoral") || error.message.includes("ne_decroche_pas") || error.message.includes("faux_numero") || error.code === "42703" || error.code === "PGRST204")) {
        const fallbackPayload = { ...payload };
        delete fallbackPayload.autre_eglise;
        delete fallbackPayload.pays;
        delete fallbackPayload.piliers_1;
        delete fallbackPayload.piliers_2;
        delete fallbackPayload.piliers_3;
        delete fallbackPayload.piliers_4;
        delete fallbackPayload.termine_12_piliers;
        delete fallbackPayload.souhait_suivi;
        delete fallbackPayload.rdv_pastoral;
        delete fallbackPayload.ne_decroche_pas;
        delete fallbackPayload.faux_numero;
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
      age: "26-30 ans",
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
      interetFormation: undefined,
      interetCDM: undefined,
      commentaire: "",
      commentaireSuivi: "",
      famille_disciple: "AUCUNE",
      etatCivil: "Célibataire",
      souhaiteEtreContacte: undefined,
    });
    } catch {
      setFormError("L’enregistrement a échoué. Votre saisie est conservée ; vérifiez votre connexion et réessayez.");
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const handleDeleteGuest = async (id: string) => {
    setDeleteError(null);
    setIsDeleting(true);
    try {
      const guest = guests.find(g => g.id === id);
      const isFamilyRole = !userRoleClean.startsWith("integration_") && userRoleClean !== "super_admin";
      
      if (isFamilyRole && guest && guest.church_id) {
        const { error } = await supabase
          .from("invites")
          .update({
            bergerie_id: null,
            dans_famille_disciple: false,
            responsible: "Non assigné"
          })
          .eq("id", id);
        if (error) throw error;
        setGuests(prev => prev.filter(g => g.id !== id));
        setDeletingGuest(null);
      } else {
        // Try archiving first (requires 'archived' column in DB)
        const { error } = await supabase
          .from("invites")
          .update({ archived: true })
          .eq("id", id);
        if (error) {
          // If the 'archived' column doesn't exist yet (PGRST204), fall back to direct deletion
          if (error.code === 'PGRST204' || error.message?.includes('archived')) {
            await handlePermanentDeleteGuest(id);
            return;
          }
          throw error;
        }
        setGuests(prev => prev.map(g => g.id === id ? { ...g, archived: true } : g));
        setDeletingGuest(null);
      }
    } catch (err: any) {
      console.error("Error archiving/deleting guest:", err);
      setDeleteError(err.message || String(err));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreGuest = async (id: string) => {
    try {
      const { error } = await supabase
        .from("invites")
        .update({ archived: false })
        .eq("id", id);
      if (error) {
        if (error.code === 'PGRST204' || error.message?.includes('archived')) {
          notify("La colonne 'archived' n'existe pas encore en base de données. Veuillez appliquer le patch SQL v2.5.");
          return;
        }
        throw error;
      }
      setGuests(guests.map(g => g.id === id ? { ...g, archived: false } : g));
    } catch (err: any) {
      console.error("Error restoring guest:", err);
      notify("Erreur lors de la restauration de l'invité : " + (err.message || err));
    }
  };

  const handlePermanentDeleteGuest = async (id: string) => {
    setDeleteError(null);
    setIsDeleting(true);
    try {
      const guest = guests.find(g => g.id === id);
      const isFamilyRole = !userRoleClean.startsWith("integration_") && userRoleClean !== "super_admin";
      
      if (isFamilyRole && guest && guest.church_id) {
        const { error } = await supabase
          .from("invites")
          .update({
            bergerie_id: null,
            dans_famille_disciple: false,
            responsible: "Non assigné"
          })
          .eq("id", id);
        if (error) throw error;
        setGuests(prev => prev.filter(g => g.id !== id));
        setDeletingGuest(null);
      } else {
        const { error } = await supabase
          .from("invites")
          .delete()
          .eq("id", id);
        if (error) throw error;
        setGuests(prev => prev.filter(g => g.id !== id));
        setDeletingGuest(null);
      }
    } catch (err: any) {
      console.error("Error permanent deleting guest:", err);
      setDeleteError(err.message || String(err));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSelfAssign = async (guestId: string) => {
    if (userRoleClean.startsWith("integration_") || counselors.length > 0) {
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


  const promoteToMember = async (guest: Guest) => {
    if (!familyId) return;
    
    if (!await confirm(`Voulez-vous vraiment transformer ${guest.firstName} ${guest.lastName} en membre de la Bergerie ?`)) return;

    setLoading(true);
    try {
      // 1. Insert into members
      const { error: insertError } = await supabase.from("members").insert({
        bergerie_id: familyId,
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
    if (!familyId) return;
    
    if (!await confirm(`Voulez-vous vraiment retirer ${guest.firstName} ${guest.lastName} de la Bergerie ?`)) return;

    setLoading(true);
    try {
      // 1. Delete from members
      // We match by personal info since we don't have a linked ID
      const { error: deleteError } = await supabase.from("members")
        .delete()
        .eq("bergerie_id", familyId)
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
      responsible: guest.responsible || "Non assigné",
      assigned_to: guest.assigned_to || null,
      created_by: guest.created_by || null,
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
      interetBapteme: guest.interetBapteme || false,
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

  useEffect(() => {
    const viewParam = searchParams.get("view");
    if (viewParam === "families") setCurrentView("families");
    else if (viewParam === "list") setCurrentView("list");
  }, [searchParams]);

  const filtered = useMemo(() => {
    return guests.filter(g => {
      if (personView.filter === "contact" && (g.appelAbouti || g.fauxNumero || g.neDecrochePas || g.souhaiteEtreContacte === false)) return false;
      if (personView.filter === "unassigned" && (userRole?.startsWith("integration_") ? !!g.assigned_to : !!g.responsible && g.responsible !== "Non assigné")) return false;
      const fullName = `${g.firstName} ${g.lastName}`.toLowerCase();
      const matchSearch = fullName.includes(search.toLowerCase());
      const matchArchived = (g.archived || false) === showCorbeille;
      const matchesLocalChurch = localChurchFilter === "all" || 
        (localChurchFilter === "yes" && g.localChurch) || 
        (localChurchFilter === "no" && !g.localChurch);
      const matchesFamily = familyFilter === "all" || 
        (familyFilter === "AUCUNE" ? (!g.famille_disciple || g.famille_disciple === "AUCUNE") : g.famille_disciple === familyFilter);
      const matchesCounselor = counselorFilter === "all" || (
        counselorFilter === "unassigned"
          ? !assignedCounselorId(g, counselors) && (!g.responsible || g.responsible === "Non assigné")
          : assignedCounselorId(g, counselors) === counselorFilter
      );
      
      const matchesArrival = arrivalDatesFilter.length === 0 || 
        arrivalDatesFilter.some(d => g.arrivalDate && g.arrivalDate.startsWith(d));
      const matchesPresence = presenceDatesFilter.length === 0 || 
        presenceDatesFilter.some(d => Boolean(g.attendance && g.attendance[d] === true));

      return matchSearch && matchArchived && matchesLocalChurch && matchesFamily && matchesCounselor && matchesArrival && matchesPresence;
    }).sort(compareGuestsByArrivalDesc);
  }, [guests, search, showCorbeille, localChurchFilter, familyFilter, counselorFilter, counselors, arrivalDatesFilter, arrivalMonth, arrivalYear, presenceDatesFilter, personView.filter, userRole]);

  const canModifyInvites = useMemo(() => {
    if (!userRole) return false;
    const role = userRole.toLowerCase();
    return (
      role.includes("berger") ||
      role.includes("second") ||
      role.includes("responsable") ||
      role.includes("coordonnateur") ||
      role === "admin" ||
      role === "super_admin" ||
      canDispatchAll
    );
  }, [userRole, canDispatchAll]);

  const guestsByFamily = useMemo(() => {
    const groups: Record<string, Guest[]> = {
      "FAMILLE DE NOÉ": [],
      "FAMILLE DE DAVID": [],
      "FAMILLE CHARIS": [],
      "FAMILLE IT'S TIME": [],
      "FAMILLE GÉNÉRATION JOSUÉ": [],
      "FAMILLE DE MOÏSE": [],
      "AUCUNE": [],
    };
    filtered.forEach(guest => {
      const fam = guest.famille_disciple || "AUCUNE";
      if (groups[fam]) {
        groups[fam].push(guest);
      } else {
        groups["AUCUNE"].push(guest);
      }
    });
    return groups;
  }, [filtered]);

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
    }
  }, [availableYears, selectedYear]);

  const calculateRate = (guest: Guest, dates: string[]) => {
    const eligibleDates = guest.arrivalDate 
      ? filterElapsedDateKeys(dates).filter(d => d >= guest.arrivalDate)
      : filterElapsedDateKeys(dates);
    if (eligibleDates.length === 0) return 0;
    const presents = eligibleDates.filter(d => guest.attendance[d]).length;
    return Math.round((presents / eligibleDates.length) * 100);
  };

  const period = loyaltyWindow();
  const isFidelise = (guest: Guest) => isGuestFidelized(guest, period);

  const statsBase = guests.filter(g => {
    if (g.archived) return false; // Ne pas inclure les archivés dans les stats générales
    const matchesArrival = arrivalDatesFilter.length === 0 || 
      arrivalDatesFilter.some(d => g.arrivalDate && g.arrivalDate.startsWith(d));
    const matchesPresence = presenceDatesFilter.length === 0 || 
      presenceDatesFilter.some(d => Boolean(g.attendance && g.attendance[d] === true));
    
    const userRoleLower = (userRole || "").toLowerCase();
    const isOnlyResponsable = userRoleLower === "responsable de brebi" || userRoleLower === "responsable";
    if (isOnlyResponsable && userName && g.responsible !== userName) return false;
    
    const matchesLocalChurch = localChurchFilter === "all" || 
      (localChurchFilter === "yes" && g.localChurch) || 
      (localChurchFilter === "no" && !g.localChurch);
      
    return matchesArrival && matchesPresence && matchesLocalChurch;
  });

  const brebisCount = statsBase.filter(g => g.status === "Brebi").length;
  const callsSuccess = statsBase.filter(g => g.appelAbouti).length;
  const noChurch = statsBase.filter(g => !g.localChurch).length;
  const apsCount = statsBase.filter(g => g.aps).length;
  const phoneCount = statsBase.filter(g => g.phone && g.phone.trim() !== "").length;
  const returnedCount = statsBase.filter(g => hasReturnedToChurch(g, period)).length;
  const interetPCNC = statsBase.filter(g => g.interetFormation).length;
  const pcnc001 = statsBase.filter(g => g.pcnc).length;
  const pcnc101 = statsBase.filter(g => g.p101).length;
  const pcnc201 = statsBase.filter(g => g.p201).length;
  const pcnc301 = statsBase.filter(g => g.p301).length;
  const totalPCNC = statsBase.filter(g => g.pcnc || g.p101 || g.p201 || g.p301).length;
  const fidelisees = statsBase.filter(isFidelise).length;
  const dansFamilleDiscipleCount = statsBase.filter(g => g.dansFamilleDisciple).length;
  const integreCDMCount = statsBase.filter(g => g.integreCDM).length;
  const veutServirCount = statsBase.filter(g => g.veutServir).length;
  const devenuStarCount = statsBase.filter(g => g.devenuStar).length;
  const baptemeEauCount = statsBase.filter(g => g.baptemeEau).length;
  
  const familyNoeCount = statsBase.filter(g => g.famille_disciple === "FAMILLE DE NOÉ").length;
  const familyDavidCount = statsBase.filter(g => g.famille_disciple === "FAMILLE DE DAVID").length;
  const familyCharisCount = statsBase.filter(g => g.famille_disciple === "FAMILLE CHARIS").length;
  const familyItsTimeCount = statsBase.filter(g => g.famille_disciple === "FAMILLE IT'S TIME").length;
  const familyJosueCount = statsBase.filter(g => g.famille_disciple === "FAMILLE GÉNÉRATION JOSUÉ").length;
  const familyMoiseCount = statsBase.filter(g => g.famille_disciple === "FAMILLE DE MOÏSE").length;
  const familyAucuneCount = statsBase.filter(g => !g.famille_disciple || g.famille_disciple === "AUCUNE").length;
  
  const avgParticipationCDM = Math.round(statsBase.reduce((acc, g) => acc + calculateRate(g, thursdays), 0) / (statsBase.length || 1));
  const avgParticipationCulte = Math.round(statsBase.reduce((acc, g) => acc + calculateRate(g, sundays), 0) / (statsBase.length || 1));
  
  const archivedGuests = guests.filter(g => g.archived);

  const availableFamilies = useMemo(() => {
    return FAMILY_KEYS.filter(f => f !== "AUCUNE");
  }, []);

  const isAnyFilterActive = search !== "" || 
    arrivalDatesFilter.length > 0 || 
    presenceDatesFilter.length > 0 || 
    localChurchFilter !== "all" || 
    familyFilter !== "all" || 
    showCorbeille;

  const resetAllFilters = () => {
    setSearch("");
    setArrivalDatesFilter([]);
    setPresenceDatesFilter([]);
    setLocalChurchFilter("all");
    setFamilyFilter("all");
    setCounselorFilter("all");
    setShowCorbeille(false);
  };

  const formatDisplayDate = (dStr: string) => {
    if (!dStr) return "—";
    try {
      const parts = dStr.split('-');
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
      }
      return dStr;
    } catch {
      return dStr;
    }
  };

  const getPcncStage = (g: Guest) => {
    if (g.terminePCNC) return { label: "Terminé", color: "var(--green)", bg: "var(--green-bg)" };
    if (g.p301) return { label: "P.301", color: "var(--accent)", bg: "var(--tint)" };
    if (g.p201) return { label: "P.201", color: "var(--sky)", bg: "var(--sky-bg)" };
    if (g.p101) return { label: "P.101", color: "var(--violet)", bg: "var(--violet-bg)" };
    if (g.pcnc) return { label: "Inscrit", color: "var(--muted)", bg: "var(--surface-soft)" };
    return null;
  };

  const handleUpdateFamily = async (guestId: string, newFamily: string) => {
    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, famille_disciple: newFamily } : g));
    try {
      const actionRes = await updateGuestRecordAction({
        guestId,
        churchId: churchId || undefined,
        updates: { famille_disciple: newFamily }
      });
      if (!actionRes.success) {
        const { error } = await supabase.from("invites").update({ famille_disciple: newFamily }).eq("id", guestId);
        if (error) {
          console.error("Error updating family assignment:", error);
        }
      }
    } catch (e) {
      console.error("Exception updating family:", e);
    }
  };

  if (!mounted || loading) {
    return <PoimenLoader variant="page" label="Chargement des invités…" />;
  }

  // Permissions logic for integration roles:
  // - Leaders (responsable, second) can add, edit, and delete.
  // - Counselors (conseiller) can add, but not delete.


  const canDeleteInvites = 
    userRoleClean === "integration_responsable" || 
    userRoleClean === "integration_second";

  return (
    <div className={`people-screen integration-people-screen ${isIntegrationOrCounselor ? soulStyles.workspace : viewStyles.page}`}>
      {!isIntegrationOrCounselor && <PeopleNavigation />}
      {personView.requestedId && !personView.selected && !loading && <div className="ux-list-context"><span>Cette fiche n’est pas disponible dans la liste actuelle.</span><button type="button" onClick={personView.closePerson}>Fermer</button></div>}
      {personView.selected && <GuestArrivalDetailsModal isOpen guest={personView.selected} onClose={personView.closePerson} />}
      {personView.filter && <div className="ux-list-context"><span>{personView.filter === "contact" ? "Premiers contacts à établir" : "Invités sans responsable"}</span><button type="button" onClick={personView.clearFilter}>Afficher tout</button></div>}
      {/* Delegation active banner */}
      {canDispatchAll && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller") && (
        <div style={{ padding: "12px 16px", borderRadius: 12, background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 28%, transparent)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 16 }}>✨</span>
          <span style={{ fontSize: 13, color: "var(--accent)", fontWeight: 600, lineHeight: 1.45 }}>
            Délégation active — Vous avez l&apos;autorisation accordée par le responsable de voir tous les invités et de les affecter aux conseillers. Les modifications de fiches restent strictement limitées à vos propres encodages.
          </span>
        </div>
      )}
      {/* Global Read-only banner */}
      {!canDeleteInvites && !isConseiller && !canDispatchAll && (
        <div style={{ padding: "12px 16px", borderRadius: 12, background: "var(--surface-soft)", border: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 16 }}>👁️</span>
          <span style={{ fontSize: 13, color: "var(--cream-dim)", fontWeight: 600, lineHeight: 1.45 }}>
            {canAddOrEditInvites 
              ? 'Mode Conseiller — Le suivi et les modifications s\'effectuent exclusivement dans "Mes Affectations".' 
              : 'Mode Lecture Uniquement — L\'ajout, le suivi et la promotion s\'effectuent exclusivement dans "Mes Affectations".'}
          </span>
        </div>
      )}
      {isIntegrationOrCounselor ? (
        <>
          <FollowupDrawerNav
            drawers={[
              { id: "mine", label: "Mon suivi", active: false, href: "/dashboard/affectation?tab=my_assignments" },
              ...(canViewCr
                ? [
                    {
                      id: "dispatch",
                      label: "Affectations",
                      count: guests.filter(g => !g.archived && g.statutAffectation !== "sans_suite" && g.statutAffectation !== "conserve" && !g.assigned_to && (!g.responsible || g.responsible === "Non assigné")).length,
                      active: false,
                      href: "/dashboard/affectation?tab=unassigned",
                    },
                    { id: "directory", label: "Annuaire", active: true, onSelect: () => setCurrentView("list") },
                  ]
                : []),
              { id: "archive", label: "Clôture", active: false, href: "/dashboard/affectation?tab=reminders" },
            ]}
            subItems={[
              { id: "all_souls", label: "Suivi de l’équipe", active: false, href: "/dashboard/affectation?tab=all_souls" },
              { id: "list", label: "Tous les invités", active: currentView === "list", onSelect: () => setCurrentView("list") },
              { id: "families", label: "Par famille", active: currentView === "families", onSelect: () => setCurrentView("families") },
            ]}
          />
          <FollowupHeading
            title={showCorbeille ? "Corbeille" : currentView === "families" ? "Par famille" : "Tous les invités"}
            count={`${filtered.length} invité${filtered.length > 1 ? "s" : ""}`}
            onAdd={canAddOrEditInvites ? () => {
              setNewGuest({ ...emptyGuestRegistration(), responsible: "Non assigné" });
              setEditingGuestId(null);
              setIsAddModalOpen(true);
            } : undefined}
            tools={(churchId || canDeleteInvites) ? (
              <details className="people-tools" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); } }}>
                <summary>Outils <ChevronDown size={14} /></summary>
                <div className="people-tools-menu" onClick={event => { const menu = event.currentTarget.closest("details"); menu?.removeAttribute("open"); menu?.querySelector("summary")?.focus(); }}>
                  {churchId && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setIsShareModalOpen(true)}
                    >
                      <QrCode size={14} /> Formulaire / QR Code
                    </button>
                  )}
                  {canDeleteInvites && (
                    <button
                      type="button"
                      className={`btn btn-trash-toggle ${showCorbeille ? "active" : ""}`}
                      onClick={() => setShowCorbeille(!showCorbeille)}
                    >
                      <Trash2 size={14} /> {showCorbeille ? "Quitter la corbeille" : `Corbeille${archivedGuests.length > 0 ? ` (${archivedGuests.length})` : ""}`}
                    </button>
                  )}
                </div>
              </details>
            ) : undefined}
          />
        </>
      ) : (
      <>
      <div className={`page-header people-page-header ${viewStyles.header}`}>
        <div>
          <h1 className="page-title">{isConseiller && !canDispatchAll ? "Ajouter un invité" : "Invités"}</h1>
          <p className={viewStyles.description}>
            Retrouvez chaque nouvel arrivant, son conseiller et sa famille de disciples.
          </p>
        </div>
        <div className="people-page-actions">
          {(churchId || canDeleteInvites || canViewCr) && <details className="people-tools" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); } }}><summary>Plus d’actions <ChevronDown size={14} /></summary><div className="people-tools-menu" onClick={event => { const menu = event.currentTarget.closest("details"); menu?.removeAttribute("open"); menu?.querySelector("summary")?.focus(); }}>
          {churchId && (
            <button 
              className="btn btn-outline" 
              style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
              onClick={() => setIsShareModalOpen(true)}
              title="Partager le lien ou afficher le QR Code à scanner"
            >
              <QrCode size={14} /> Partager / QR Code
            </button>
          )}
          {canDeleteInvites && (
            <button 
              className={`btn btn-trash-toggle ${showCorbeille ? 'active' : ''}`}
              onClick={() => setShowCorbeille(!showCorbeille)}
            >
              <Trash2 size={14} /> {showCorbeille ? "Quitter la Corbeille" : "Corbeille"}
              {!showCorbeille && archivedGuests.length > 0 && (
                <span style={{ background: "var(--red)", color: "#fff", borderRadius: 10, padding: "1px 7px", fontSize: 10, fontWeight: 700, marginLeft: 4 }}>
                  {archivedGuests.length}
                </span>
              )}
            </button>
          )}
          {canViewCr && (
            <button 
              className="btn btn-outline"
              onClick={() => setIsCrModalOpen(true)}
              style={{ display: "flex", alignItems: "center", gap: 6 }}
              title="Générer le Compte-Rendu Call Center pour le Pasteur"
            >
              <FileText size={14} /> CR Call Center
            </button>
          )}
          </div></details>}
          {canAddOrEditInvites && (
            <button className="btn btn-primary" onClick={() => {
              setNewGuest({...emptyGuestRegistration(), responsible: "Non assigné"});
              setEditingGuestId(null);
              setIsAddModalOpen(true);
            }}>
              <Plus size={16} /> Nouvel invité
            </button>
          )}
        </div>
      </div>

      {!isConseiller && <div className={viewStyles.overview}><IntegrationOverview items={[
        { label: "Invités enregistrés", value: guests.filter(g => !g.archived).length, detail: "L’ensemble des nouveaux arrivants", icon: <UserIcon size={16} /> },
        { label: "Sans conseiller", value: guests.filter(g => !g.archived && !g.assigned_to && (!g.responsible || g.responsible === "Non assigné")).length, detail: "Une affectation à prévoir", icon: <UserPlus size={16} /> },
        { label: "En famille", value: guests.filter(g => !g.archived && g.famille_disciple && g.famille_disciple !== "AUCUNE").length, detail: "Rattachés à une famille de disciples", icon: <Home size={16} /> }
      ]} /></div>}
      {/* View Switcher Tabs */}
      {!isConseiller && (
        <div className={viewStyles.tabs} role="group" aria-label="Vue des invités">
          <button 
            onClick={() => {
              setCurrentView('list');
              if (selectedMonth === -1) {
                setSelectedMonth(new Date().getMonth());
              }
            }}
            aria-pressed={currentView === 'list'} className={`${viewStyles.tab} ${currentView === 'list' ? viewStyles.tabActive : ''}`}
          >
            <span className={viewStyles.tabIcon}><ListChecks size={18} /></span>
            <span className={viewStyles.tabCopy}>
              <span className={viewStyles.tabTitle}>Tous les invités</span>
              <span className={viewStyles.tabSubtitle}>{filtered.length} invité{filtered.length > 1 ? "s" : ""} à suivre</span>
            </span>
          </button>
          <button 
            onClick={() => setCurrentView('stats')}
            aria-pressed={currentView === 'stats'} className={`${viewStyles.tab} ${currentView === 'stats' ? viewStyles.tabActive : ''}`}
          >
            <span className={viewStyles.tabIcon}><BarChart3 size={18} /></span>
            <span className={viewStyles.tabCopy}>
              <span className={viewStyles.tabTitle}>Statistiques</span>
              <span className={viewStyles.tabSubtitle}>Suivi, présences et progression</span>
            </span>
          </button>
        </div>
      )}
      </>
      )}

      {/* Filters in Stats View */}
      {currentView === 'stats' && (
        <div className="people-stat-filters" aria-label="Filtres des statistiques">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>ARRIVÉE</span>
            <CustomDatePicker
              size="sm"
              multiple={true}
              clearable={true}
              values={arrivalDatesFilter}
              onChangeMultiple={setArrivalDatesFilter}
              placeholder="Toutes dates d'arrivée"
              style={{ minWidth: 150 }}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>PRÉSENCES</span>
            <CustomDatePicker
              size="sm"
              multiple={true}
              clearable={true}
              values={presenceDatesFilter}
              onChangeMultiple={(dates) => {
                setPresenceDatesFilter(dates);
                if (dates.length > 0) {
                  const latest = [...dates].sort().reverse()[0];
                  const parts = latest.split("-").map(Number);
                  if (parts.length === 3) {
                    setSelectedYear(parts[0]);
                    setSelectedMonth(parts[1] - 1);
                  }
                }
              }}
              placeholder="Toutes présences"
              style={{ minWidth: 150 }}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>ÉGLISE LOCALE</span>
            <CustomSelect
              size="sm"
              style={{ width: 160 }}
              value={localChurchFilter}
              onChange={setLocalChurchFilter}
              searchable={false}
              options={[
                { value: "all", label: "Tous (avec/sans)" },
                { value: "yes", label: "Avec église" },
                { value: "no", label: "Sans église" }
              ]}
            />
          </div>
        </div>
      )}

      {currentView === 'stats' ? (<PeopleStatistics total={statsBase.length} totalLabel="Invités enregistrés" brebis={brebisCount} calls={callsSuccess} loyal={fidelisees} pcnc={[pcnc001,pcnc101,pcnc201,pcnc301]} pcncTotal={totalPCNC} followup={[{label:"Sans église",value:noChurch},{label:"Avec téléphone",value:phoneCount},{label:"Fiches APS",value:apsCount},{label:"Revenus au culte",value:returnedCount}]} engagement={[{label:"Intérêt PCNC",value:interetPCNC},{label:"Baptême par immersion",value:baptemeEauCount},{label:"Dans une famille de disciples",value:dansFamilleDiscipleCount},{label:"Intégrés en CDM",value:integreCDMCount},{label:"Souhaitent servir",value:veutServirCount},{label:"Devenus S.T.A.R",value:devenuStarCount},{label:"Intérêt CDM",value:statsBase.filter(g => g.interetCDM).length},{label:"Intérêt baptême",value:statsBase.filter(g => g.interetBapteme).length}]} participation={[{label:"Culte du dimanche",value:avgParticipationCulte},{label:"CDM du jeudi",value:avgParticipationCDM}]} families={[...new Set([...availableFamilies, ...statsBase.map(g => g.famille_disciple).filter((f): f is string => !!f && f !== "AUCUNE")])].map(f => ({label:f,value:statsBase.filter(g => g.famille_disciple === f).length})).concat([{label:"Sans famille affectée",value:statsBase.filter(g => !g.famille_disciple || g.famille_disciple === "AUCUNE").length}])} />) : (
        <>

      {/* Add Guest Modal */}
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
                <GuestRegistrationFields value={newGuest} onChange={patch => setNewGuest(previous => ({...previous, ...patch}))} onChooseCountry={() => setIsCountryModalOpen(true)}
                  assignment={!userRoleClean.startsWith("integration_") && <div className={formStyles.field}>
                    <label>Responsable assigné</label>
                    <CustomSelect ariaLabel="Responsable assigné" value={newGuest.responsible || "Non assigné"} onChange={responsible => setNewGuest(previous => ({...previous, responsible}))} disabled={isConseiller} searchable={responsibles.length >= 8} options={[
                      { value: "Non assigné", label: "Non assigné" },
                      ...responsibles.filter(name => name !== "Non assigné").map(name => ({ value: name, label: name })),
                      ...(newGuest.responsible && newGuest.responsible !== "Non assigné" && !responsibles.includes(newGuest.responsible) ? [{ value: newGuest.responsible, label: newGuest.responsible }] : [])
                    ]} />
                  </div>} />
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

      {/* Modern Filters & Controls */}
      <div className={viewStyles.toolbar}>
      <PeopleListToolbar
            search={search} onSearch={setSearch}
            countLabel={`${filtered.length} invité${filtered.length > 1 ? "s" : ""}`}
            showModes={false}
            activeCount={Number(arrivalDatesFilter.length > 0 || arrivalMonth !== "all" || arrivalYear !== "all") + Number(presenceDatesFilter.length > 0) + Number(localChurchFilter !== "all") + Number(familyFilter !== "all") + Number(counselorFilter !== "all")} onReset={resetAllFilters}
            period={presenceDatesFilter.length ? `Présences : ${presenceDatesFilter.length} date(s)` : undefined}>

          {/* Arrivée Filter */}
          <div className={styles.filterChip} role="group" aria-label="Date d’arrivée">
            <span className={styles.filterLabel}><Calendar size={12} /> Arrivée</span>
            <CustomDatePicker
              size="sm"
              multiple={true}
              clearable={true}
              values={arrivalDatesFilter}
              onChangeMultiple={setArrivalDatesFilter}
              placeholder="Toutes dates"
              style={{ minWidth: 140 }}
            />
          </div>

          {/* Présences Calculation Period Filter */}
          <div className={styles.filterChip} role="group" aria-label="Période des présences">
            <span className={styles.filterLabel}>Présences</span>
            <CustomDatePicker
              size="sm"
              multiple={true}
              clearable={true}
              values={presenceDatesFilter}
              onChangeMultiple={(dates) => {
                setPresenceDatesFilter(dates);
                if (dates.length > 0) {
                  const latest = [...dates].sort().reverse()[0];
                  const parts = latest.split("-").map(Number);
                  if (parts.length === 3) {
                    setSelectedYear(parts[0]);
                    setSelectedMonth(parts[1] - 1);
                  }
                }
              }}
              placeholder="Toutes présences"
              style={{ minWidth: 140 }}
            />
          </div>

          {/* Église Locale Filter */}
          <div className={styles.filterChip} role="group" aria-label="Église locale">
            <span className={styles.filterLabel}>Église</span>
            <CustomSelect
              size="sm"
              style={{ width: 135 }}
              value={localChurchFilter}
              onChange={setLocalChurchFilter}
              searchable={false}
              options={[
                { value: "all", label: "Tous (avec/sans)" },
                { value: "no", label: "Sans église" },
                { value: "yes", label: "Avec église" }
              ]}
            />
          </div>

          {/* Famille Filter */}
          <div className={styles.filterChip} role="group" aria-label="Famille de disciples">
            <span className={styles.filterLabel}>Famille</span>
            <CustomSelect
              size="sm"
              style={{ width: 145 }}
              value={familyFilter}
              onChange={setFamilyFilter}
              searchable={availableFamilies.length >= 8}
              options={[
                { value: "all", label: "Toutes familles" },
                { value: "AUCUNE", label: "Sans famille" },
                ...availableFamilies.map(fam => ({ value: fam, label: fam }))
              ]}
            />
          </div>

          {isIntegrationOrCounselor && counselors.length > 0 && (
            <div className={styles.filterChip} role="group" aria-label="Conseiller">
              <span className={styles.filterLabel}>Conseiller</span>
              <CustomSelect
                size="sm"
                style={{ minWidth: 165 }}
                value={counselorFilter}
                onChange={setCounselorFilter}
                searchable={counselors.length >= 6}
                options={[
                  { value: "all", label: "Tous les conseillers" },
                  { value: "unassigned", label: "À affecter" },
                  ...counselors.map(c => ({ value: c.id, label: c.display_name }))
                ]}
              />
            </div>
          )}

          
          </PeopleListToolbar>
      </div>

          {/* List or Families View */}
      {currentView === 'families' && isIntegrationOrCounselor ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
          <style dangerouslySetInnerHTML={{__html: `
            .family-table-row {
              transition: background-color 0.15s ease;
            }
            .family-table-row:hover {
              background-color: rgba(255, 255, 255, 0.025) !important;
            }
          `}} />
          {FAMILY_KEYS.map((famName) => {
            const famGuests = guestsByFamily[famName] || [];
            const isFamExpanded = expandedFamilies[famName] !== false;
            const colors = FAMILY_COLORS[famName] || FAMILY_COLORS["AUCUNE"];
            
            return (
              <div 
                key={famName} 
                className="glass" 
                style={{ 
                  border: `1px solid ${colors.border}`, 
                  background: `linear-gradient(180deg, ${colors.glow}, rgba(0,0,0,0.2))`,
                  borderRadius: 16,
                  overflow: "hidden"
                }}
              >
                {/* Header bar */}
                <div 
                  onClick={() => setExpandedFamilies(prev => ({ ...prev, [famName]: !isFamExpanded }))}
                  style={{ 
                    padding: "16px 24px", 
                    display: "flex", 
                    alignItems: "center", 
                    justifyContent: "space-between", 
                    cursor: "pointer",
                    borderBottom: isFamExpanded && famGuests.length > 0 ? `1px solid ${colors.border}` : "none",
                    background: "rgba(255,255,255,0.01)"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <span style={{ fontSize: 8, color: colors.main }}>●</span>
                    <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--cream)", letterSpacing: "0.5px" }}>{famName}</h3>
                    <span 
                      className="badge" 
                      style={{ 
                        background: colors.border, 
                        color: colors.main, 
                        fontSize: 11, 
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: 20
                      }}
                    >
                      {famGuests.length} invité{famGuests.length > 1 ? "s" : ""}
                    </span>
                  </div>
                  <div style={{ color: "var(--muted)" }}>
                    {isFamExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </div>
                </div>

                {/* Content panel */}
                {isFamExpanded && (
                  <div style={{ padding: famGuests.length > 0 ? "8px 0" : "24px", textAlign: famGuests.length > 0 ? "left" : "center" }}>
                    {famGuests.length === 0 ? (
                      <span style={{ fontSize: 13, color: "var(--muted)" }}>Aucun invité affecté à cette famille</span>
                    ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 800 }}>
                          <thead>
                            <tr style={{ borderBottom: `1px solid rgba(255,255,255,0.05)`, color: "var(--muted)", fontSize: 11, fontWeight: 600 }}>
                              <th style={{ padding: "12px 24px", textAlign: "left" }}>INVITÉ</th>
                              <th style={{ padding: "12px 16px", textAlign: "left" }}>DATE D'ARRIVÉE</th>
                              <th style={{ padding: "12px 16px", textAlign: "left" }}>ACCOMPAGNEMENT</th>
                              <th style={{ padding: "12px 16px", textAlign: "left" }}>RÉAFFECTER</th>
                              <th style={{ padding: "12px 24px", textAlign: "right" }}>ACTIONS</th>
                            </tr>
                          </thead>
                          <tbody>
                            {famGuests.map((guest) => {
                              const rateCDM = calculateRate(guest, thursdays);
                              const rateCulte = calculateRate(guest, sundays);
                              const isIntegrationLeader = userRoleClean === "integration_responsable" || userRoleClean === "integration_second";
                              const isAssignedCounselor = guest.assigned_to === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
                              const isCreator = guest.created_by === userId && (userRoleClean === "integration_conseiller" || userRoleClean === "conseiller");
                              const canEdit = canModifyInvites || isIntegrationLeader || isAssignedCounselor || isCreator;
                              
                              return (
                                <tr 
                                  key={guest.id} 
                                  style={{ 
                                    borderBottom: "1px solid rgba(255,255,255,0.02)", 
                                    fontSize: 13, 
                                    color: "var(--cream-dim)" 
                                  }}
                                  className="family-table-row"
                                >
                                  {/* Invité Info */}
                                  <td style={{ padding: "12px 24px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                      <div className="avatar" style={{ width: 28, height: 28, fontSize: 10 }}>
                                        {guest.firstName[0]}{guest.lastName[0]}
                                      </div>
                                      <div>
                                        <div style={{ fontWeight: 600, color: "var(--cream)" }}>
                                          <span>{guest.firstName} {guest.lastName}</span>
                                        </div>
                                        <div style={{ fontSize: 10, color: "var(--muted)" }}>{guest.age}</div>
                                      </div>
                                    </div>
                                  </td>

                                  {/* Date d'arrivée */}
                                  <td style={{ padding: "12px 16px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                      <Calendar size={13} style={{ color: colors.main }} />
                                      <span>{guest.arrivalDate ? guest.arrivalDate.split('-').reverse().join('/') : '-'}</span>
                                    </div>
                                  </td>

                                  {/* Accompagnement */}
                                  <td style={{ padding: "12px 16px" }}>
                                    {userRoleClean.startsWith("integration_") ? (
                                      <span style={{ fontSize: 12 }}>
                                        {guest.assigned_to === userId ? (
                                          <strong style={{ color: "var(--gold-light)" }}>Moi</strong>
                                        ) : (
                                          counselors.find(c => c.id === guest.assigned_to)?.display_name || "Non assigné"
                                        )}
                                      </span>
                                    ) : (
                                      <span style={{ fontSize: 12 }}>{guest.responsible || "Non assigné"}</span>
                                    )}
                                  </td>

                                  {/* Réaffecter Famille */}
                                  <td style={{ padding: "12px 16px" }}>
                                    <CustomSelect 
                                      value={guest.famille_disciple || "AUCUNE"} 
                                      disabled={!canEdit}
                                      size="sm"
                                      onChange={async (newFamily) => {
                                        setGuests(prev => prev.map(g => g.id === guest.id ? {...g, famille_disciple: newFamily} : g));
                                        await supabase.from("invites").update({ famille_disciple: newFamily }).eq("id", guest.id);
                                      }}
                                      placeholder="AUCUNE"
                                      ariaLabel="Réaffecter la famille"
                                      searchable={availableFamilies.length >= 6}
                                      options={[
                                        { value: "AUCUNE", label: "AUCUNE" },
                                        ...availableFamilies.filter(f => f !== "AUCUNE").map(f => ({ value: f, label: f }))
                                      ]}
                                      style={{ minWidth: 150 }}
                                    />
                                  </td>

                                  {/* Actions */}
                                  <td style={{ padding: "12px 24px", textAlign: "right" }}>
                                    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
                                      {guest.phone && (
                                        <a 
                                          href={`tel:${guest.phone}`} 
                                          className="btn-icon" 
                                          style={{ 
                                            background: "rgba(34, 197, 94, 0.08)", 
                                            color: "var(--green)", 
                                            padding: 6, 
                                            borderRadius: 6,
                                            display: "inline-flex",
                                            alignItems: "center"
                                          }} 
                                          title="Appeler"
                                        >
                                          <Phone size={12} />
                                        </a>
                                      )}
                                      <button 
                                        className="btn btn-subtle btn-sm" 
                                        style={{ padding: "4px 10px", fontSize: 11, height: "auto" }}
                                        onClick={() => {
                                          setCurrentView('list');
                                          setExpandedId(guest.id);
                                          setTimeout(() => {
                                            const el = document.getElementById(`guest-card-${guest.id}`);
                                            if (el) {
                                              el.scrollIntoView({ behavior: "smooth", block: "center" });
                                            }
                                          }, 150);
                                        }}
                                      >
                                        Voir la fiche
                                      </button>
                                      {(userRoleClean === "integration_responsable" || userRoleClean === "integration_second" || userRoleClean === "super_admin") && (
                                        <button 
                                          className="btn btn-subtle btn-sm" 
                                          style={{ padding: "4px 10px", fontSize: 11, height: "auto" }}
                                          onClick={() => openEditModal(guest)}
                                          title="Modifier les informations du formulaire"
                                        >
                                          Modifier
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Modern Card View identical to Mes affectations */
        <TriageListView
          mode="all_guests"
          guests={filtered}
          counselors={counselors}
          onAssign={handleAssignCounselor}
          onOpenVoirPlus={(g) => setSelectedDetailGuest(g)}
          onEditGuest={(g) => openEditModal(g as Guest)}
          onNotifyCounselorWhatsApp={handleOpenCounselorWhatsApp}
          latestReminderByGuest={reminderLog.latestByGuestAndCounselor}
          latestReminderActorByGuest={reminderLog.latestActorByGuestAndCounselor}
          reminderHistoryLoading={reminderLog.loading}
          reminderHistoryAvailable={reminderLog.available}
          onDeleteGuest={canDeleteInvites ? async (guestId) => {
            const guest = guests.find(g => g.id === guestId);
            if (!guest) return;
            if (!await confirm(`Voulez-vous vraiment supprimer définitivement ${guest.firstName} ${guest.lastName} de la base de données ? Cette action est irréversible.`)) {
              return;
            }
            await handlePermanentDeleteGuest(guestId);
            notify(`${guest.firstName} ${guest.lastName} a été supprimé(e) définitivement.`);
          } : undefined}
          isLeader={userRoleClean === "integration_responsable" || userRoleClean === "integration_second" || userRoleClean === "super_admin" || userRoleClean === "admin" || canDispatchAll}
        />
      )}

      {typeof window !== "undefined" && deletingGuest && createPortal(
        <div className="modal-overlay">
          <div className="custom-modal fade-in" style={{ border: "1px solid rgba(239, 68, 68, 0.5)", boxShadow: "0 25px 60px -15px rgba(0, 0, 0, 0.85), 0 0 50px rgba(239, 68, 68, 0.15)" }}>
            <button 
              type="button" 
              onClick={() => { setDeletingGuest(null); setDeleteError(null); }}
              style={{
                position: "absolute",
                top: 16,
                right: 16,
                background: "none",
                border: "none",
                color: "var(--cream-dim)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 6,
                borderRadius: "50%",
                transition: "all 0.2s ease"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "white";
                e.currentTarget.style.background = "rgba(255, 255, 255, 0.08)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--cream-dim)";
                e.currentTarget.style.background = "none";
              }}
              title="Fermer"
            >
              <X size={18} />
            </button>

            <div style={{
              display: "flex",
              justifyContent: "center",
              marginBottom: 20
            }}>
              <div style={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 0 20px rgba(239, 68, 68, 0.2)"
              }}>
                <AlertTriangle size={28} style={{ color: "var(--red)" }} />
              </div>
            </div>

            <h2 style={{
              color: "#f3f4f6",
              textAlign: "center",
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: "-0.025em",
              marginBottom: 8
            }}>
              {showCorbeille ? "Suppression définitive" : "Mise à la corbeille"}
            </h2>

            <p style={{
              fontSize: 14,
              color: "var(--cream-dim)",
              textAlign: "center",
              lineHeight: 1.6,
              marginBottom: 24
            }}>
              {showCorbeille ? (
                <>
                  Voulez-vous vraiment <strong style={{ color: "var(--red)" }}>supprimer définitivement</strong> l'invité{" "}
                  <span style={{
                    display: "inline-block",
                    background: "rgba(239, 68, 68, 0.1)",
                    border: "1px solid rgba(239, 68, 68, 0.2)",
                    padding: "2px 8px",
                    borderRadius: 6,
                    color: "var(--cream)",
                    fontWeight: 600
                  }}>
                    {deletingGuest.firstName} {deletingGuest.lastName}
                  </span> de l'application ? Cette action est définitive et irréversible.
                </>
              ) : (
                <>
                  Voulez-vous envoyer l'invité{" "}
                  <span style={{
                    display: "inline-block",
                    background: "rgba(255, 193, 7, 0.1)",
                    border: "1px solid rgba(255, 193, 7, 0.2)",
                    padding: "2px 8px",
                    borderRadius: 6,
                    color: "var(--cream)",
                    fontWeight: 600
                  }}>
                    {deletingGuest.firstName} {deletingGuest.lastName}
                  </span> à la corbeille ? Vous pourrez le restaurer plus tard si besoin.
                </>
              )}
            </p>

            {deleteError && (
              <div style={{ 
                marginBottom: 16, padding: "10px 14px", borderRadius: 8,
                background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)",
                fontSize: 12, color: "var(--red)", fontFamily: "monospace", wordBreak: "break-all", lineHeight: 1.4
              }}>
                ⚠️ <strong>Erreur :</strong> {deleteError}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {!showCorbeille ? (
                <>
                  <button 
                    type="button" 
                    className="btn btn-danger-solid" 
                    style={{
                      width: "100%",
                      borderRadius: 8,
                      padding: "12px 16px",
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      boxShadow: "0 4px 12px rgba(239, 68, 68, 0.2)"
                    }}
                    disabled={isDeleting} 
                    onClick={() => handleDeleteGuest(deletingGuest.id)}
                  >
                    {isDeleting ? (
                      <>
                        <Loader2 className="spinner" size={16} />
                        Archivage en cours...
                      </>
                    ) : (
                      <>
                        <Archive size={16} />
                        Envoyer à la corbeille
                      </>
                    )}
                  </button>

                  <div style={{ display: "flex", gap: 12 }}>
                    <button 
                      type="button" 
                      className="btn" 
                      onClick={() => { setDeletingGuest(null); setDeleteError(null); }}
                      style={{
                        flex: 1,
                        background: "rgba(255, 255, 255, 0.05)",
                        color: "#e2e8f0",
                        border: "1px solid rgba(255, 255, 255, 0.1)",
                        borderRadius: 8,
                        padding: "10px 16px",
                        fontWeight: 500,
                        cursor: "pointer",
                        transition: "all 0.2s ease"
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = "rgba(255, 255, 255, 0.1)";
                        e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.2)";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)";
                        e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.1)";
                      }}
                    >
                      Annuler
                    </button>

                    <button 
                      type="button" 
                      className="btn btn-danger-solid" 
                      style={{
                        flex: 1.5,
                        borderRadius: 8,
                        padding: "10px 16px",
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        boxShadow: "0 4px 12px rgba(239, 68, 68, 0.2)"
                      }}
                      disabled={isDeleting} 
                      onClick={() => handlePermanentDeleteGuest(deletingGuest.id)}
                    >
                      {isDeleting ? (
                        <>
                          <Loader2 className="spinner" size={14} />
                          Suppression...
                        </>
                      ) : (
                        <>
                          <Trash2 size={14} />
                          Détruire définitivement
                        </>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", gap: 12 }}>
                  <button 
                    type="button" 
                    className="btn" 
                    onClick={() => { setDeletingGuest(null); setDeleteError(null); }}
                    style={{
                      flex: 1,
                      background: "rgba(255, 255, 255, 0.05)",
                      color: "#e2e8f0",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      borderRadius: 8,
                      padding: "10px 16px",
                      fontWeight: 500,
                      cursor: "pointer",
                      transition: "all 0.2s ease"
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(255, 255, 255, 0.1)";
                      e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.2)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)";
                      e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.1)";
                    }}
                  >
                    Annuler
                  </button>

                  <button 
                    type="button" 
                    className="btn btn-danger-solid" 
                    style={{
                      flex: 1.5,
                      borderRadius: 8,
                      padding: "10px 16px",
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      boxShadow: "0 4px 12px rgba(239, 68, 68, 0.2)"
                    }}
                    disabled={isDeleting} 
                    onClick={() => handlePermanentDeleteGuest(deletingGuest.id)}
                  >
                    {isDeleting ? (
                      <>
                        <Loader2 className="spinner" size={14} />
                        Suppression...
                      </>
                    ) : (
                      <>
                        <Trash2 size={14} />
                        Supprimer définitivement
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )}

  <GuestArrivalDetailsModal
    isOpen={Boolean(selectedDetailGuest)}
    onClose={() => setSelectedDetailGuest(null)}
    guest={selectedDetailGuest}
      />

  <CrCallCenterModal
    isOpen={isCrModalOpen}
    onClose={() => setIsCrModalOpen(false)}
    guests={guests}
    churchName={churchName || "CHARLEROI"}
  />

  {churchId && (
    <ShareInviteModal
      isOpen={isShareModalOpen}
      onClose={() => setIsShareModalOpen(false)}
      churchId={churchId}
      churchName={churchName || "CHARLEROI"}
    />
  )}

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

function SuiviToggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange?: () => void; disabled?: boolean }) {
  return (
    <div 
      onClick={!disabled ? onChange : undefined}
      className="suivi-toggle-row"
      style={{ 
        display: "flex", 
        alignItems: "center", 
        justifyContent: "space-between", 
        padding: "6px 10px",
        background: "rgba(255,255,255,0.03)",
        borderRadius: "8px",
        cursor: (onChange && !disabled) ? "pointer" : "default",
        opacity: disabled ? 0.5 : 1,
        transition: "all 0.2s ease",
        border: "1px solid rgba(255,255,255,0.02)"
      }}
    >
      <span style={{ fontSize: 10, fontWeight: 600, color: checked ? "var(--cream)" : "var(--muted)", transition: "color 0.2s" }}>{label}</span>
      <button className={`toggle ${checked ? "on" : ""}`} style={{ transform: "scale(0.65)", transformOrigin: "right", pointerEvents: "none" }} />
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<PoimenLoader variant="page" label="Chargement des invités…" />}><InvitesPage /></Suspense>;
}
