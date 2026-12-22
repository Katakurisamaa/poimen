"use client";

import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Users, CalendarCheck, AlertTriangle, Target, TrendingUp, TrendingDown, Calendar, Clock, MessageSquare, ChevronRight, Plus, MapPin, Shield, Loader2, CheckCircle2, Clock3, Search, User, Phone, X, UserPlus, CalendarDays, Eye, EyeOff, Home, Zap, Link2 } from "lucide-react";
import { motion } from "framer-motion";
import type { ActivityType } from "@/types";
import { ACTIVITY_COLORS, ACTIVITY_LABELS } from "@/types";
import { supabase, getSafeUser } from "@/lib/supabase";
import { adminSignUp, getIntegrationDropdownList, getFamilyLeadersList, createFamilyUserContext, listIntegrationTeam, authenticateFamilyLeader } from "@/app/actions/auth";
import { SUPER_ADMIN_EMAIL } from "@/lib/auth-contexts";
import { getActiveContext, getActiveSpaceType, getActiveUserInfo } from "@/lib/client-session";
import { filterElapsedDateKeys } from "@/lib/date-utils";
import { loyaltyToday } from "@/lib/guest-loyalty";
import { dueToday, hasToContactMarker, readRetryDay } from "@/lib/followup-queue";
import TodayActions, { type TodayData } from "@/components/experience/TodayActions";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import CustomSelect from "@/components/ui/CustomSelect";
import PoimenLogo from "@/components/brand/PoimenLogo";
import PoimenLoader from "@/components/brand/PoimenLoader";
import styles from "./WorkspaceHub.module.css";

const STATS = [
  { label: "Membres", value: "0", sub: "Total actifs", trend: "up", color: "var(--gold-light)", icon: Users },
  { label: "Invités", value: "0", sub: "Nouveaux", trend: "up", color: "var(--sky)", icon: UserPlus },
  { label: "Activités", value: "0", sub: "Ce mois", trend: "up", color: "var(--purple)", icon: CalendarDays },
  { label: "Alertes Suivi", value: "0", sub: "Membres à risque", trend: "down", color: "var(--red)", icon: AlertTriangle },
];

const ENGAGEMENT = [
  { label: "Élevé (70-100%)", pct: 0, color: "var(--green)", count: 0 },
  { label: "Stable (50-70%)", pct: 0, color: "var(--gold)", count: 0 },
  { label: "En cours (20-50%)", pct: 0, color: "var(--orange)", count: 0 },
  { label: "Faible (0-20%)", pct: 0, color: "var(--red)", count: 0 },
];

const ACTIVITIES: { title: string; type: ActivityType; date: string; time: string; upcoming: boolean; attendance?: number }[] = [];

const DEFAULT_ACTIVITIES = [
  { id: "culte", name: "Culte du Dimanche", day: 0, days: [0], startTime: "10:00", endTime: "12:30", location: "Sanctuaire Principal", startDate: "2026-03-29" },
  { id: "cdm", name: "CDM", day: 4, days: [4], startTime: "19:00", endTime: "20:30", location: "Salles Annexes", startDate: "2026-03-29" },
  { id: "evangelisation", name: "Évangélisation", day: 6, days: [6], startTime: "15:00", endTime: "17:00", location: "Sortie terrain", startDate: "2026-03-29" },
  { id: "teach_and_pray", name: "Teach & Pray", day: 2, days: [2], startTime: "19:30", endTime: "21:00", location: "En ligne / Salles", startDate: "2026-03-29" },
];

const AT_RISK: any[] = [];

const CHALLENGES: any[] = [];

const OBJECTIVES: any[] = [];

export default function DashboardPage() {
  const { notify } = useFeedback();
  const [userInfo, setUserInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [church, setChurch] = useState<any>(null);
  const [bergeries, setBergeries] = useState<any[]>([]);
  const [myBergerie, setMyBergerie] = useState<any>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingRequest, setPendingRequest] = useState<any>(null);
  const [dateStr, setDateStr] = useState("");
  const [showJoinCode, setShowJoinCode] = useState(false);
  const [newBergerie, setNewBergerie] = useState({
    name: "",
    creator_role: "Responsable",
    civility: "M.",
    firstName: "",
    lastName: "",
    email: "",
    code: ""
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedForJoin, setSelectedForJoin] = useState<any>(null);

  // New States for Authentication Restructuring
  const [activeSpace, setActiveSpace] = useState<"hub" | "family" | "integration">("hub");
  const [integrationList, setIntegrationList] = useState<any[]>([]);
  const [selectedIntegrationUser, setSelectedIntegrationUser] = useState<string>("");
  const [integrationCode, setIntegrationCode] = useState<string>("");
  const [familyLeaders, setFamilyLeaders] = useState<any[]>([]);
  const [selectedLeaderEmail, setSelectedLeaderEmail] = useState<string>("");

  // Prefill new family email on creation
  useEffect(() => {
    if (isCreating) {
      const churchConnectedEmail = localStorage.getItem("church_connected_email") || "";
      setNewBergerie(prev => ({
        ...prev,
        email: churchConnectedEmail
      }));
    }
  }, [isCreating]);

  // Load family leaders when selectedForJoin changes
  useEffect(() => {
    const fetchFamilyLeaders = async (familyId: string) => {
      try {
        const res = await getFamilyLeadersList(familyId);
        if (res.success && res.leaders) {
          setFamilyLeaders(res.leaders);
          const churchConnectedEmail = (typeof window !== "undefined" ? (localStorage.getItem("church_connected_email") || "") : "").toLowerCase().trim();
          const matched = res.leaders.find((l: any) => l.email?.toLowerCase().trim() === churchConnectedEmail);
          if (matched) {
            setSelectedLeaderEmail(matched.email);
          } else if (res.leaders.length > 0) {
            setSelectedLeaderEmail(res.leaders[0].email);
          }
        } else {
          console.error("Error fetching family leaders:", res?.error);
          setFamilyLeaders([]);
          setSelectedLeaderEmail("");
        }
      } catch (err) {
        console.error("Error fetching family leaders:", err);
      }
    };

    if (selectedForJoin) {
      fetchFamilyLeaders(selectedForJoin.id);
    } else {
      setFamilyLeaders([]);
      setSelectedLeaderEmail("");
    }
  }, [selectedForJoin]);

  // Load integration team members when activeSpace is integration
  useEffect(() => {
    if (activeSpace === "integration") {
      fetchIntegrationList();
    }
  }, [activeSpace, church]);

  const fetchIntegrationList = async () => {
    const activeChurch = church || (typeof window !== "undefined" ? JSON.parse(localStorage.getItem("selected_church") || "null") : null);
    if (!activeChurch?.id) return;

    try {
      const res = await getIntegrationDropdownList(activeChurch.id);
      const churchConnectedEmail = (typeof window !== "undefined" ? (localStorage.getItem("church_connected_email") || "") : "").toLowerCase().trim();

      if (res.success && res.list && res.list.length > 0) {
        const selectableList = res.list.filter((m: any) => !m.isObservation && m.email);
        setIntegrationList(selectableList.length > 0 ? selectableList : res.list);
        // Preselect the user who logged in at church connection if they are in the list, otherwise keep selected or pick first
        const matchedMember = selectableList.find((m: any) => m.email?.toLowerCase().trim() === churchConnectedEmail);
        if (matchedMember) {
          setSelectedIntegrationUser(matchedMember.email);
        } else if (!selectedIntegrationUser || !selectableList.some((m: any) => m.email === selectedIntegrationUser)) {
          setSelectedIntegrationUser(selectableList[0]?.email || "");
        }
      } else {
        // Fallback to department head from church
        const fallbackList: any[] = [];
        if (activeChurch.integration_email && activeChurch.integration_first_name) {
          fallbackList.push({
            email: activeChurch.integration_email.toLowerCase().trim(),
            name: `${activeChurch.integration_first_name} ${activeChurch.integration_last_name || ""}`.trim(),
            role: "integration_responsable",
            isHead: true,
            code: activeChurch.integration_access_code
          });
        }
        setIntegrationList(fallbackList);
        if (fallbackList.length > 0 && !selectedIntegrationUser) {
          setSelectedIntegrationUser(fallbackList[0].email);
        }
      }
    } catch (err) {
      console.error("Error fetching integration list:", err);
      // Fallback to department head from church on error
      if (activeChurch.integration_email && activeChurch.integration_first_name) {
        const fallbackList = [{
          email: activeChurch.integration_email.toLowerCase().trim(),
          name: `${activeChurch.integration_first_name} ${activeChurch.integration_last_name || ""}`.trim(),
          role: "integration_responsable",
          isHead: true,
          code: activeChurch.integration_access_code
        }];
        setIntegrationList(fallbackList);
        if (!selectedIntegrationUser) {
          setSelectedIntegrationUser(fallbackList[0].email);
        }
      }
    }
  };

  const handleIntegrationLogin = async () => {
    if (!selectedIntegrationUser || !integrationCode) {
      notify("Veuillez sélectionner votre nom et saisir votre code.");
      return;
    }

    setLoading(true);
    const email = selectedIntegrationUser.toLowerCase().trim();
    const password = integrationCode;
    const churchConnectedEmail = localStorage.getItem("church_connected_email") || "";

    if (email !== churchConnectedEmail.toLowerCase().trim()) {
      notify("Erreur de sécurité : L'adresse e-mail avec laquelle vous êtes connecté à l'église ne correspond pas à celle enregistrée pour ce responsable.");
      setLoading(false);
      return;
    }

    try {
      let sessionData = null;
      let authError = null;

      const currentUser = await getSafeUser();
      const isAlreadyLoggedIn = currentUser && currentUser.email?.toLowerCase().trim() === email;

      if (isAlreadyLoggedIn) {
        const selectedUserObj = integrationList.find(item => item.email === email);
        if (selectedUserObj?.isHead || selectedUserObj?.isPending) {
          if (password !== selectedUserObj.code) {
            notify("Code d'accès incorrect. Veuillez réessayer.");
            setLoading(false);
            return;
          }
        }
        sessionData = { user: currentUser };
      } else {
        try {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          sessionData = data;
          authError = error;
        } catch {
          // ignore
        }

        if (authError || !sessionData?.user) {
          const res = await adminSignUp(email, password);
          if (!res.success) {
            notify(`Erreur d'accès : ${res.error}`);
            setLoading(false);
            return;
          }

          const { data: retryData, error: retryErr } = await supabase.auth.signInWithPassword({ email, password });
          if (retryErr || !retryData?.user) {
            notify(`Erreur de connexion : ${retryErr?.message || "Échec d'authentification."}`);
            setLoading(false);
            return;
          }
          sessionData = retryData;
        }
      }

      const { data: profile, error: profErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", sessionData.user.id)
        .single();

      if (profErr || !profile) {
        notify("Erreur de profil : Impossible de charger votre profil d'intégration.");
        setLoading(false);
        return;
      }

      const selectedUserObj = integrationList.find(item => item.email === email);
      const integrationRole = selectedUserObj?.role || "integration_conseiller";

      const activeContext = {
        id: `context-${sessionData.user.id}`,
        user_id: sessionData.user.id,
        email: email,
        context_type: "integration",
        role: integrationRole,
        church_id: profile.church_id || church.id,
        bergerie_id: null,
        display_name: profile.display_name,
        active: true
      };

      const finalInfo = {
        id: profile.id,
        civility: "M.",
        firstName: profile.display_name?.split(' ')[0] || '',
        lastName: profile.display_name?.split(' ').slice(1).join(' ') || '',
        email: profile.email,
        role: integrationRole,
        isConseiller: true,
        bergerie_id: null,
        church_id: profile.church_id || church.id
      };

      localStorage.removeItem("poimen_space_exited");
      localStorage.setItem("poimen_active_context", JSON.stringify(activeContext));
      localStorage.setItem("poimen_user_info", JSON.stringify(finalInfo));
      localStorage.setItem("selected_church", JSON.stringify(church));
      
      setUserInfo(finalInfo);
      setActiveSpace("integration");
      window.dispatchEvent(new Event("storage"));
      setLoading(false);
      
      notify(`Bienvenue ${finalInfo.firstName} ! Connexion réussie au Département d'Intégration.`);
    } catch (e: any) {
      notify(`Erreur inattendue : ${e.message}`);
      setLoading(false);
    }
  };
  const [rememberMe, setRememberMe] = useState(false);
  const [counts, setCounts] = useState({ members: 0, invites: 0 });
  const [today, setToday] = useState<TodayData>({ status: "loading", pending: 0, unassigned: 0, contacts: [] });
  const [familyStats, setFamilyStats] = useState({
    membersCount: 0,
    invitesCount: 0,
    activitiesCount: 0,
    alertsCount: 0,
    totalReached: 0,
    totalSalvation: 0,
    totalInvitations: 0,
    totalContacted: 0,
    totalAttended: 0
  });
  const [activitiesList, setActivitiesList] = useState<any[]>([]);
  const [atRiskList, setAtRiskList] = useState<any[]>([]);
  const [engagementStats, setEngagementStats] = useState(ENGAGEMENT);
  const [upcomingBirthdays, setUpcomingBirthdays] = useState<any[]>([]);

  const savedInfo = typeof window !== "undefined" ? (() => { try { const s = localStorage.getItem("poimen_saved_info"); return s ? JSON.parse(s) : null; } catch { return null; } })() : null;
  const [registration, setRegistration] = useState({
    email: savedInfo?.email ?? "",
    code: savedInfo?.code ?? "",
    role: savedInfo?.role ?? "Responsable"
  });

  async function fetchCounts() {
    const activeCtx = getActiveContext();
    const rClean = (userInfo?.role || "").toLowerCase().trim();
    const isIntegrationSpace = 
      activeCtx?.context_type === "integration" ||
      userInfo?.context_type === "integration" ||
      rClean.startsWith("integration_");

    if (!isIntegrationSpace && (!myBergerie || !myBergerie.id)) return;
    setToday(previous => ({ ...previous, status: "loading" }));
    try {
      const userRoleVal = rClean;
      const isOnlyResponsable = userRoleVal === "responsable" || userRoleVal === "responsable_de_brebi" || userRoleVal === "integration_conseiller" || userRoleVal === "conseiller";
      const userNameStr = `${userInfo?.firstName || ""} ${userInfo?.lastName || ""}`.trim();
      const currentChurchId = church?.id || userInfo?.church_id || activeCtx?.church_id;

      let configuredActivities = DEFAULT_ACTIVITIES;
      if (!isIntegrationSpace && myBergerie?.id) {
        const { data: bgData } = await supabase
          .from("bergeries")
          .select("activities")
          .eq("id", myBergerie.id)
          .single();
        if (bgData?.activities && Array.isArray(bgData.activities) && bgData.activities.length > 0) {
          configuredActivities = bgData.activities as any[];
          const hasCulte = configuredActivities.some(
            (a: any) => a.id === "culte" || a.name?.toLowerCase().includes("culte")
          );
          if (!hasCulte) {
            configuredActivities = [DEFAULT_ACTIVITIES[0], ...configuredActivities];
          }
        }
      }

      const getDaysOfPeriod = (year: number, month: number, dayOfWeek: number) => {
        const dates = [];
        const start = new Date(year, month, 1);
        const end = new Date(year, month + 1, 0);
        const d = new Date(start);
        while (d <= end) {
          if (d.getDay() === dayOfWeek) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            dates.push(`${yyyy}-${mm}-${dd}`);
          }
          d.setDate(d.getDate() + 1);
        }
        return dates;
      };

      const getRecentActivityDates = (configuredActs: any[]) => {
        const dates: { id: string; name: string; date: string; day: number; time: string; actId: string }[] = [];
        const today = new Date();
        for (let i = 0; i < 21; i++) {
          const d = new Date();
          d.setDate(today.getDate() - i);
          const dayOfWeek = d.getDay();
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          const dateStr = `${yyyy}-${mm}-${dd}`;
          
          configuredActs.forEach(act => {
            const actDays = act.days && act.days.length > 0 ? act.days : [act.day ?? 0];
            const limitDate = act.startDate || "2026-03-29";
            if (dateStr < limitDate) return;
            if (!actDays.includes(dayOfWeek)) return;

            const dateFormatted = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
            dates.push({
              id: `${act.id}-${dateStr}`,
              name: act.name,
              date: dateFormatted,
              day: dayOfWeek,
              time: act.startTime || "10:00",
              actId: act.id
            });
          });
        }
        return dates.sort((a, b) => b.id.localeCompare(a.id));
      };

      const getUpcomingActivityDates = (configuredActs: any[]) => {
        const dates: { id: string; name: string; date: string; day: number; time: string; actId: string; upcoming: boolean }[] = [];
        const today = new Date();
        for (let i = 1; i <= 7; i++) {
          const d = new Date();
          d.setDate(today.getDate() + i);
          const dayOfWeek = d.getDay();
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          const dateStr = `${yyyy}-${mm}-${dd}`;
          
          configuredActs.forEach(act => {
            const actDays = act.days && act.days.length > 0 ? act.days : [act.day ?? 0];
            const limitDate = act.startDate || "2026-03-29";
            if (dateStr < limitDate) return;
            if (!actDays.includes(dayOfWeek)) return;

            const dateFormatted = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
            dates.push({
              id: `${act.id}-${dateStr}`,
              name: act.name,
              date: dateFormatted,
              day: dayOfWeek,
              time: act.startTime || "10:00",
              actId: act.id,
              upcoming: true
            });
          });
        }
        return dates.sort((a, b) => a.id.localeCompare(b.id));
      };

      let mQuery;
      let iQuery;
      let eQuery;
      let members: any[] = [];
      let mErr: any = null;

      if (isIntegrationSpace) {
        if (currentChurchId) {
          const res = await listIntegrationTeam(currentChurchId);
          if (res.success && res.team) {
            members = res.team;
          } else {
            mErr = res.error ? { message: res.error } : null;
          }
          iQuery = supabase.from("invites").select("*").eq("church_id", currentChurchId).eq("archived", false);
          if (isOnlyResponsable) {
            iQuery = iQuery.eq("assigned_to", userInfo?.id || "");
          }
          eQuery = supabase.from("evangelisations").select("*").eq("church_id", currentChurchId).is("bergerie_id", null);
          if (isOnlyResponsable) {
            eQuery = eQuery.eq("created_by", userInfo?.id || "");
          }
        }
      } else if (myBergerie?.id) {
        mQuery = supabase.from("members").select("*").eq("bergerie_id", myBergerie.id);
        iQuery = supabase.from("invites").select("*").eq("bergerie_id", myBergerie.id);
        eQuery = supabase.from("evangelisations").select("*").eq("bergerie_id", myBergerie.id);

        if (userRoleVal === "responsable" || userRoleVal === "responsable_de_brebi") {
          mQuery = mQuery.eq("responsible", userNameStr);
          iQuery = iQuery.eq("responsible", userNameStr);
          eQuery = eQuery.eq("created_by", userInfo?.id || "");
        }
      }

      if (!isIntegrationSpace && mQuery) {
        const { data, error } = await mQuery;
        members = (data || []).filter((m: any) => !m.archived && m.status !== "Externe");
        mErr = error;
      }
      const { data: rawInvites, error: iErr } = iQuery ? await iQuery : { data: [], error: null };
      const invites: any[] = (rawInvites || [])
        .filter((i: any) => !i.archived)
        .sort((a: any, b: any) => (a.arrival_date || "").localeCompare(b.arrival_date || ""));
      const pendingContacts = invites.filter((guest: any) => {
        const isFaux = guest.faux_numero === true || /\[FAUX_NUMERO\]/i.test(guest.commentaire_suivi || "");
        const isNeDec = guest.ne_decroche_pas === true || /\[NE_DECROCHE_PAS\]/i.test(guest.commentaire_suivi || "");
        return !guest.appel_abouti && !isFaux && !isNeDec && guest.souhaite_etre_contacte !== false;
      });
      const integrationUnassigned = invites.filter((guest: any) => {
        if (guest.statut_affectation === "sans_suite" || guest.statut_affectation === "conserve") return false;
        const hasResp = Boolean(guest.assigned_to || (guest.responsible && guest.responsible !== "Non assigné" && guest.responsible.trim() !== ""));
        return !hasResp;
      });
      const todayKey = loyaltyToday();
      const integrationMyPending = invites.filter((guest: any) => {
        const isMine = guest.assigned_to === userInfo?.id || (!guest.assigned_to && userNameStr && guest.responsible === userNameStr);
        if (!isMine) return false;
        const rawComment = typeof guest.commentaire_suivi === "string" ? guest.commentaire_suivi : "";
        const statut = guest.statut_affectation === "sans_suite"
          ? "sans_suite"
          : (guest.statut_affectation === "conserve" || Boolean(guest.appel_abouti))
            ? "conserve"
            : guest.statut_affectation || "en_attente_contact";
        return dueToday({
          statutAffectation: statut,
          motifRetrait: guest.motif_retrait || null,
          suiviTermine: guest.motif_retrait === "suivi_termine",
          appelAbouti: Boolean(guest.appel_abouti),
          toContactAgain: statut !== "sans_suite" && hasToContactMarker(rawComment),
          retryOn: statut === "sans_suite" ? null : readRetryDay(rawComment, statut === "conserve"),
          neDecrochePas: Boolean(guest.ne_decroche_pas || /\[NE_DECROCHE_PAS\]/i.test(rawComment)),
          fauxNumero: Boolean(guest.faux_numero || /\[FAUX_NUMERO\]/i.test(rawComment)),
          raisonEchec: guest.raison_echec || "",
        }, todayKey);
      });
      const integrationReminders = invites.filter((guest: any) => {
        if (guest.statut_affectation === "sans_suite" || guest.statut_affectation === "conserve" || guest.suivi_termine || guest.appel_abouti) return false;
        return Boolean(guest.assigned_to || (guest.responsible && guest.responsible !== "Non assigné" && guest.responsible.trim() !== ""));
      });
      setToday({
        status: iErr ? "error" : "ready",
        pending: isIntegrationSpace ? integrationMyPending.length : pendingContacts.length,
        unassigned: isIntegrationSpace
          ? integrationUnassigned.length
          : invites.filter((guest: any) => !guest.responsible || guest.responsible === "Non assigné").length,
        reminders: integrationReminders.length,
        contacts: pendingContacts.slice(0, 3).map((guest: any) => ({ id: guest.id, name: [guest.first_name, guest.last_name].filter(Boolean).join(" ") })),
      });
      const { data: evangs, error: eErr } = eQuery ? await eQuery : { data: [], error: null };

      if (mErr) console.warn("Error fetching members:", mErr?.message || mErr);
      if (iErr) console.warn("Error fetching invites:", iErr?.message || iErr);
      if (eErr) console.warn("Error fetching evangelisations:", eErr?.message || eErr);

      const mCount = members?.length || 0;
      const iCount = invites?.length || 0;

      let fidelised = 0;
      let ongoing = 0;
      let atRiskCount = 0;
      const calculatedAtRisk: any[] = [];
      const calculatedActivities: any[] = [];

      if (isIntegrationSpace) {
        if (invites) {
          invites.forEach(g => {
            const isFaux = g.faux_numero === true || /\[FAUX_NUMERO\]/i.test(g.commentaire_suivi || "");
            const isNeDec = g.ne_decroche_pas === true || /\[NE_DECROCHE_PAS\]/i.test(g.commentaire_suivi || "");
            if (g.is_in_bergerie || g.dans_famille_disciple) {
              fidelised++;
            } else if (g.appel_abouti || isNeDec || isFaux) {
              ongoing++;
            } else {
              atRiskCount++;
              calculatedAtRisk.push({
                id: g.id,
                name: `${g.first_name} ${g.last_name}`,
                initials: `${g.first_name?.[0] || ""}${g.last_name?.[0] || ""}`,
                issue: `Appel non abouti · Suivi requis`,
                score: 30
              });
            }
          });

          const total = iCount || 1;
          setEngagementStats([
            { label: "Intégrés FDD", pct: Math.round((fidelised/total)*100), color: "var(--green)", count: fidelised },
            { label: "En cours de suivi", pct: Math.round((ongoing/total)*100), color: "var(--orange)", count: ongoing },
            { label: "Nouveaux à appeler", pct: Math.round((atRiskCount/total)*100), color: "var(--red)", count: atRiskCount },
          ]);

          calculatedAtRisk.sort((a, b) => a.score - b.score);
          setAtRiskList(calculatedAtRisk.slice(0, 4));
        }

        const recentDates = getRecentActivityDates(configuredActivities);
        const upcomingDates = getUpcomingActivityDates(configuredActivities);

        recentDates.forEach(r => {
          const seed = r.id.charCodeAt(r.id.length - 1) + r.id.charCodeAt(r.id.length - 2);
          const attendancePct = 60 + (seed % 30);

          calculatedActivities.push({
            title: `${r.name} (${r.date})`,
            type: r.actId,
            date: r.date,
            time: r.time,
            upcoming: false,
            attendance: attendancePct
          });
        });

        if (upcomingDates.length > 0) {
          calculatedActivities.unshift({
            title: `${upcomingDates[0].name} (${upcomingDates[0].date})`,
            type: upcomingDates[0].actId,
            date: upcomingDates[0].date,
            time: upcomingDates[0].time,
            upcoming: true
          });
        }

        setActivitiesList(calculatedActivities.slice(0, 4));
      } else {
        if (members) {
          const familyHasAttendance = members.some(m => Object.keys(m.attendance || {}).length > 0);
          const currentYear = new Date().getFullYear();
          const currentMonth = new Date().getMonth();
          const activeTypes = configuredActivities.map(act => ({
            id: act.id,
            days: act.days && act.days.length > 0 ? act.days.map(Number) : [Number(act.day ?? 0)],
            startDate: act.startDate || "2026-03-29"
          }));

          let fidelised = 0;   // Élevé
          let stable = 0;      // Stable
          let ongoing = 0;     // En cours
          let atRiskCount = 0; // Faible
          const calculatedAtRisk: any[] = [];
          const calculatedActivities: any[] = [];

          members.forEach(m => {
            let eng = 0;
            const attObj = m.attendance || {};
            const hasAtt = Object.keys(attObj).some(k => k !== "_comments" && attObj[k] && Object.keys(attObj[k]).length > 0);

            if (familyHasAttendance && hasAtt) {
              let totalPossible = 0;
              let totalPresent = 0;

              activeTypes.forEach(act => {
                act.days.forEach((dayNum: number) => {
                  const dates = filterElapsedDateKeys(getDaysOfPeriod(currentYear, currentMonth, dayNum));
                  // Filter dates to only include those at or after m.date_entree AND activity startDate
                  const validDates = dates.filter(d => {
                    if (d < act.startDate) return false;
                    if (m.date_entree && d < m.date_entree) return false;
                    return true;
                  });
                  totalPossible += validDates.length;
                  const actAtt = attObj[act.id] || {};
                  validDates.forEach(d => {
                    if (actAtt[d] === true || typeof actAtt[d] === "string") {
                      totalPresent++;
                    }
                  });
                });
              });
              eng = totalPossible === 0 ? 0 : Math.round((totalPresent / totalPossible) * 100);
            } else {
              const baseMap: Record<string, number> = {
                "Berger": 90,
                "Second": 85,
                "Responsable": 80,
                "Brebi": 65
              };
              const rawBase = baseMap[m.status] || 65;
              const seed = m.id ? m.id.charCodeAt(0) + m.id.charCodeAt(m.id.length - 1) : 10;
              eng = rawBase + (seed % 15) - 5;
              if (eng > 100) eng = 100;
              if (eng < 0) eng = 0;
            }

            let level: "high" | "stable" | "medium" | "low" = "low";
            if (eng >= 70) level = "high";
            else if (eng >= 50) level = "stable";
            else if (eng >= 20) level = "medium";
            else level = "low";

            if (level === "high") fidelised++;
            else if (level === "stable") stable++;
            else if (level === "medium") ongoing++;
            else {
              atRiskCount++;
              calculatedAtRisk.push({
                id: m.id,
                name: `${m.first_name} ${m.last_name}`,
                initials: `${m.first_name[0] || ""}${m.last_name[0] || ""}`,
                issue: `Faible engagement (${eng}%) · Suivi urgent`,
                score: eng
              });
            }
          });

          const total = mCount || 1;
          setEngagementStats([
            { label: "Élevé (70-100%)", pct: Math.round((fidelised/total)*100), color: "var(--green)", count: fidelised },
            { label: "Stable (50-70%)", pct: Math.round((stable/total)*100), color: "var(--gold)", count: stable },
            { label: "En cours (20-50%)", pct: Math.round((ongoing/total)*100), color: "var(--orange)", count: ongoing },
            { label: "Faible (0-20%)", pct: Math.round((atRiskCount/total)*100), color: "var(--red)", count: atRiskCount },
          ]);

          calculatedAtRisk.sort((a, b) => a.score - b.score);
          setAtRiskList(calculatedAtRisk.slice(0, 4));

          const recentDates = getRecentActivityDates(configuredActivities);
          const upcomingDates = getUpcomingActivityDates(configuredActivities);

          recentDates.forEach(r => {
            let attendancePct = 0;
            let evaluatedCount = 0;
            if (familyHasAttendance) {
              let presentCount = 0;
              members.forEach(m => {
                const dateKey = r.id.split("-").slice(1).join("-");
                if (m.date_entree && dateKey < m.date_entree) return;

                const attObj = m.attendance || {};
                const actAtt = attObj[r.actId] || {};
                if (actAtt[dateKey] === true) {
                  presentCount++;
                  evaluatedCount++;
                } else if (actAtt[dateKey] === false) {
                  evaluatedCount++;
                }
              });
              attendancePct = evaluatedCount > 0 ? Math.round((presentCount / evaluatedCount) * 100) : 0;
            }
            if (!familyHasAttendance || evaluatedCount === 0) {
              const seed = r.id.charCodeAt(r.id.length - 1) + r.id.charCodeAt(r.id.length - 2);
              attendancePct = 60 + (seed % 30);
            }

            calculatedActivities.push({
              title: `${r.name} (${r.date})`,
              type: r.actId,
              date: r.date,
              time: r.time,
              upcoming: false,
              attendance: attendancePct
            });
          });

          if (upcomingDates.length > 0) {
            calculatedActivities.unshift({
              title: `${upcomingDates[0].name} (${upcomingDates[0].date})`,
              type: upcomingDates[0].actId,
              date: upcomingDates[0].date,
              time: upcomingDates[0].time,
              upcoming: true
            });
          }

          setActivitiesList(calculatedActivities.slice(0, 4));
        }
      }

      let totalReached = 0;      // Âme(s) évangélisée(s)
      let totalSalvation = 0;    // Appel au salut
      let totalInvitations = 0;  // Invitation donnée
      let totalContacted = 0;    // Âme(s) Contactée(s)
      let totalAttended = 0;     // Ame(s) venue(s) au culte par évangélisation

      const currentYear = new Date().getFullYear();
      const currentMonth = new Date().getMonth();
      const currentYearStr = String(currentYear);
      const currentMonthStr = String(currentMonth + 1).padStart(2, '0');
      const monthPrefix = `${currentYearStr}-${currentMonthStr}`;

      if (evangs) {
        evangs.forEach(e => {
          // Filter strictly for current month
          const dateStr = e.evangelisation_date || "";
          if (!dateStr.startsWith(monthPrefix)) return;

          totalReached += (e.people_count || 0);
          if (e.prayer_salvation) {
            totalSalvation += (e.people_count || 1);
          }
          totalInvitations += (e.invitations_count || 0);
          if (e.is_contacted) {
            totalContacted += (e.people_count || 1);
          }
          if (e.attended_service) {
            totalAttended += (e.people_count || 1);
          }
        });
      }

      let calculatedVal = 0;
      if (isIntegration) {
        // Calculate contact rate: (integrated + contacted) / total * 100
        const totalGuests = invites?.length || 0;
        let contactedGuests = 0;
        if (invites) {
          invites.forEach(g => {
            if (g.is_in_bergerie || g.dans_famille_disciple || g.appel_abouti || g.ne_decroche_pas || g.faux_numero) {
              contactedGuests++;
            }
          });
        }
        calculatedVal = totalGuests > 0 ? Math.round((contactedGuests / totalGuests) * 100) : 0;
      } else {
        // Calculate average participation rate - all-time based on member date_entree
        let totalPossiblePoints = 0;
        let totalPresentPoints = 0;

        if (members && mCount > 0) {
          members.forEach(m => {
            const att = m.attendance || {};
            Object.keys(att).forEach(actId => {
              if (actId === "_comments") return;
              const actDates = att[actId] || {};
              Object.keys(actDates).forEach(dateStr => {
                // Ignore dates prior to integration date
                if (m.date_entree && dateStr < m.date_entree) return;

                totalPossiblePoints++;
                if (actDates[dateStr] === true) {
                  totalPresentPoints++;
                }
              });
            });
          });
        }

        if (totalPossiblePoints > 0) {
          calculatedVal = Math.round((totalPresentPoints / totalPossiblePoints) * 100);
        } else if (members && mCount > 0) {
          // Fallback: baseline average rate of all members based on status
          let sumBase = 0;
          members.forEach(m => {
            const baseMap: Record<string, number> = {
              "Berger": 90,
              "Second": 85,
              "Responsable": 80,
              "Brebi": 65
            };
            sumBase += (baseMap[m.status] || 65);
          });
          calculatedVal = Math.round(sumBase / mCount);
        } else {
          calculatedVal = 75; // Baseline default if no members yet
        }
      }

      // Calculate close birthdays
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayTime = today.getTime();
      const upcomingBdays: any[] = [];
      
      if (members) {
        members.forEach((m: any) => {
          if (!m.date_anniversaire) return;
          const parts = m.date_anniversaire.split("/");
          if (parts.length !== 2) return;
          const bDay = Number(parts[0]);
          const bMonth = Number(parts[1]) - 1;
          if (isNaN(bDay) || isNaN(bMonth)) return;
          
          const currentYear = today.getFullYear();
          let closestDiff = Infinity;
          let closestDateText = "";
          
          [currentYear - 1, currentYear, currentYear + 1].forEach(yr => {
            const bDate = new Date(yr, bMonth, bDay);
            bDate.setHours(0, 0, 0, 0);
            const diff = Math.round((bDate.getTime() - todayTime) / (1000 * 60 * 60 * 24));
            if (Math.abs(diff) < Math.abs(closestDiff)) {
              closestDiff = diff;
              closestDateText = bDate.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
            }
          });
          
          if (closestDiff >= -2 && closestDiff <= 2) {
            let relativeText = "";
            if (closestDiff === 0) relativeText = "Aujourd'hui 🎉";
            else if (closestDiff === 1) relativeText = "Demain 🎂";
            else if (closestDiff === 2) relativeText = "Dans 2 jours 🎁";
            else if (closestDiff === -1) relativeText = "Hier 🍰";
            else if (closestDiff === -2) relativeText = "Il y a 2 jours 🎈";
            
            upcomingBdays.push({
              name: `${m.first_name} ${m.last_name}`,
              date: closestDateText,
              relativeText,
              diff: closestDiff
            });
          }
        });
      }
      upcomingBdays.sort((a, b) => a.diff - b.diff);
      setUpcomingBirthdays(upcomingBdays);

      setFamilyStats({
        membersCount: mCount,
        invitesCount: iCount,
        activitiesCount: calculatedVal,
        alertsCount: atRiskCount,
        totalReached,
        totalSalvation,
        totalInvitations,
        totalContacted,
        totalAttended
      });
      setCounts({ members: mCount, invites: iCount });

    } catch {
      setToday(previous => ({ ...previous, status: "error" }));
      console.error("Error fetching dashboard data");
    }
  }

  async function init() {
    const savedChurch = localStorage.getItem("selected_church");
    if (!savedChurch) {
      window.location.href = "/";
      return;
    }
    const churchObj = JSON.parse(savedChurch);
    setChurch(churchObj);

    const context = getActiveContext();
    const contextSpace = getActiveSpaceType();
    const contextUserInfo = getActiveUserInfo();
    if (contextUserInfo) {
      setUserInfo(contextUserInfo);
    }

    if (context?.context_type === "integration") {
      setMyBergerie(null);
      setActiveSpace("integration");
      setLoading(false);
      return;
    }

    if (context?.context_type === "family" && context.bergerie_id) {
      const savedFamilyForContext = localStorage.getItem("selected_family");
      if (savedFamilyForContext) {
        try {
          setMyBergerie(JSON.parse(savedFamilyForContext));
          setActiveSpace("family");
          setLoading(false);
          return;
        } catch {}
      }

      const { data: family } = await supabase
        .from("bergeries")
        .select("*")
        .eq("id", context.bergerie_id)
        .maybeSingle();
      if (family) {
        localStorage.setItem("selected_family", JSON.stringify(family));
        setMyBergerie(family);
        setActiveSpace("family");
        setLoading(false);
        return;
      }
    }

    const spaceExited = localStorage.getItem("poimen_space_exited") === "true";
    if (spaceExited) {
      setMyBergerie(null);
      setUserInfo(null);
      setActiveSpace("hub");

      const { data: activeBgs } = await supabase
        .from("bergeries")
        .select("*")
        .eq("church_id", churchObj.id)
        .eq("status", "active");
      
      if (activeBgs) setBergeries(activeBgs);

      const { data: pending } = await supabase
        .from("bergeries")
        .select("*")
        .eq("church_id", churchObj.id)
        .eq("status", "pending")
        .limit(1)
        .maybeSingle();
      
      if (pending) setPendingRequest(pending);

      setLoading(false);
      return;
    }

    const isLocalSuperAdmin = localStorage.getItem("is_super_admin") === "true";
    const userStr = localStorage.getItem("poimen_user");
    if (userStr) {
      const user = JSON.parse(userStr);
      if ((user.role === 'super_admin' || user.email === SUPER_ADMIN_EMAIL) && isLocalSuperAdmin) {
        window.location.href = "/dashboard/admin";
        return;
      }
    }

    const localUserInfo = localStorage.getItem("poimen_user_info");
    if (localUserInfo) {
      try {
        const userInfoObj = JSON.parse(localUserInfo);
        if ((userInfoObj.role === 'super_admin' || userInfoObj.email === SUPER_ADMIN_EMAIL) && isLocalSuperAdmin) {
          window.location.href = "/dashboard/admin";
          return;
        }
      } catch (e) {}
    }

    const { data: activeBgs } = await supabase
      .from("bergeries")
      .select("*")
      .eq("church_id", churchObj.id)
      .eq("status", "active");
    
    if (activeBgs) setBergeries(activeBgs);

    const { data: pending } = await supabase
      .from("bergeries")
      .select("*")
      .eq("church_id", churchObj.id)
      .eq("status", "pending")
      .limit(1)
      .maybeSingle();
    
    if (pending) setPendingRequest(pending);

    const savedFamily = contextSpace === "integration" ? null : localStorage.getItem("selected_family");
    if (savedFamily) {
      setMyBergerie(JSON.parse(savedFamily));
      setActiveSpace("family");
    }

    const savedUserInfo = localStorage.getItem("poimen_user_info");
    if (savedUserInfo) {
      const parsed = JSON.parse(savedUserInfo);
      setUserInfo(parsed);
      if (parsed.role?.toLowerCase().startsWith("integration_")) {
        setMyBergerie(null);
        setActiveSpace("integration");
      } else if (savedFamily) {
        setActiveSpace("family");
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    setTimeout(() => {
      setDateStr(new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
      
      const info = localStorage.getItem("poimen_user_info");
      if (info) {
        try { setUserInfo(JSON.parse(info)); } catch (e) { console.error("Error parsing user info", e); }
      }
      const activeContext = getActiveContext();
      const fam = activeContext?.context_type === "integration" ? null : localStorage.getItem("selected_family");
      if (fam) {
        try { setMyBergerie(JSON.parse(fam)); } catch (e) { console.error("Error parsing family info", e); }
      }

      init();
    }, 0);
  }, []);

  const isIntegration = useMemo(() => {
    const activeContext = getActiveContext();
    const roleClean = (userInfo?.role || "").toLowerCase().trim();
    return Boolean(
      activeContext?.context_type === "integration" ||
      userInfo?.context_type === "integration" ||
      roleClean.startsWith("integration_")
    );
  }, [userInfo]);

  useEffect(() => {
    if (myBergerie?.id || isIntegration) {
      setTimeout(() => {
        fetchCounts();
      }, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myBergerie, userInfo, isIntegration]);

  useEffect(() => {
    if (isCreating || selectedForJoin) {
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
  }, [isCreating, selectedForJoin]);

  const userRoleVal = (userInfo?.role || "").toLowerCase().trim();
  const isOnlyResponsable = userRoleVal.includes("responsable") || userRoleVal === "integration_conseiller" || userRoleVal === "conseiller";

  const DYNAMIC_STATS = isIntegration ? [
    { label: "Équipe", value: String(familyStats.membersCount), sub: "Membres actifs", trend: "up", color: "var(--accent)", icon: Users },
    { label: "Invités", value: String(familyStats.invitesCount), sub: isOnlyResponsable ? "Mes affectations" : "En cours d'intégration", trend: "up", color: "var(--sky)", icon: UserPlus },
    { label: "Contact", value: `${familyStats.activitiesCount}%`, sub: "Appels aboutis", trend: "up", color: "var(--violet)", icon: Phone },
    { label: "Suivis Requis", value: String(familyStats.alertsCount), sub: "Appels en attente", trend: "down", color: "var(--red)", icon: AlertTriangle },
  ] : [
    { label: "Membres", value: String(familyStats.membersCount), sub: isOnlyResponsable ? "Mes affectations" : "Total actifs", trend: "up", color: "var(--accent)", icon: Users },
    { label: "Invités", value: String(familyStats.invitesCount), sub: isOnlyResponsable ? "Mes affectations" : "Nouveaux", trend: "up", color: "var(--sky)", icon: UserPlus },
    { label: "Participation", value: `${familyStats.activitiesCount}%`, sub: "Présence moyenne", trend: "up", color: "var(--violet)", icon: TrendingUp },
    { label: "Alertes Suivi", value: String(familyStats.alertsCount), sub: "Membres à risque", trend: "down", color: "var(--red)", icon: AlertTriangle },
  ];

  const handleCreateRequest = async () => {
    if (!church) return;
    if (!newBergerie.name || !newBergerie.firstName || !newBergerie.lastName || !newBergerie.email || !newBergerie.code) {
      notify("Veuillez remplir tous les champs (Nom famille, Prénom, Nom, Email, Code).");
      return;
    }
    setLoading(true);
    const dbRole = newBergerie.creator_role === "Second du berger" ? "Second" : 
                   newBergerie.creator_role === "Responsable de brebi" ? "Responsable" : 
                   newBergerie.creator_role;

    const { data: newBg, error } = await supabase
      .from("bergeries")
      .insert({
        church_id: church.id,
        name: newBergerie.name,
        creator_email: newBergerie.email.toLowerCase().trim(),
        access_code: newBergerie.code,
        creator_first_name: newBergerie.firstName,
        creator_last_name: newBergerie.lastName,
        creator_civility: newBergerie.civility,
        creator_role: dbRole,
        status: "pending"
      })
      .select()
      .single();

    if (error) {
      notify("Erreur lors de la création : " + error.message);
    } else {
      setPendingRequest(newBg);

      const user = await getSafeUser();
      if (user) {
        await supabase.from("profiles").update({
          bergerie_id: newBg.id,
          role: dbRole,
          display_name: `${newBergerie.firstName} ${newBergerie.lastName}`
        }).eq("id", user.id);
      }

      localStorage.removeItem("poimen_space_exited");
      const info = {
        civility: newBergerie.civility,
        firstName: newBergerie.firstName,
        lastName: newBergerie.lastName,
        email: newBergerie.email,
        role: newBergerie.creator_role
      };
      localStorage.setItem("poimen_user_info", JSON.stringify(info));
      setUserInfo(info);
      notify("Demande envoyée ! Un administrateur doit approuver votre famille avant de pouvoir y accéder.");
    }
    setIsCreating(false);
    setLoading(false);
  };

  const selectFamily = (family: any) => {
    setSelectedForJoin(family);
  };

  const confirmJoin = async () => {
    if (!selectedLeaderEmail) {
      notify("Veuillez sélectionner votre nom.");
      return;
    }
    if (!registration.code) {
      notify("Veuillez saisir votre code d'accès.");
      return;
    }
    if (!selectedForJoin) return;

    setLoading(true);
    const email = selectedLeaderEmail.toLowerCase().trim();
    const password = registration.code.trim();

    try {
      // 1. Direct validation against selected family access code
      if (password !== selectedForJoin.access_code?.trim()) {
        notify("Code d'accès de la famille invalide. Veuillez réessayer.");
        setLoading(false);
        return;
      }

      // 2. Authenticate or provision the family leader
      const authRes = await authenticateFamilyLeader({
        email,
        accessCode: password,
        familyId: selectedForJoin.id
      });

      if (!authRes.success || !authRes.user) {
        notify(`Erreur d'accès : ${authRes.error || "Échec d'authentification."}`);
        setLoading(false);
        return;
      }

      // 3. Sign in client-side to establish Supabase Auth session token
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password
      });

      if (signInErr || !signInData?.user) {
        console.error("Client sign in error after authRes:", signInErr);
        notify(`Erreur de connexion : ${signInErr?.message || "Échec d'authentification."}`);
        setLoading(false);
        return;
      }

      // 4. Fetch the profile
      const { data: profile } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", signInData.user.id)
        .single();

      // 5. Fetch member info for details (like is_conseiller)
      const { data: member } = await supabase
        .from("members")
        .select("*")
        .eq("email", email)
        .eq("bergerie_id", selectedForJoin.id)
        .maybeSingle();

      const userRoleForUI = authRes.role || member?.status || "Responsable";
      const isConseillerForUI = member?.is_conseiller || false;

      const activeContext = authRes.context || {
        id: `context-${signInData.user.id}`,
        user_id: signInData.user.id,
        email: email,
        context_type: "family" as const,
        role: userRoleForUI,
        church_id: profile?.church_id || selectedForJoin.church_id,
        bergerie_id: selectedForJoin.id,
        display_name: authRes.displayName || (member ? `${member.first_name} ${member.last_name}` : "Leader"),
        active: true
      };

      const finalInfo = {
        id: signInData.user.id,
        civility: member?.civility || "M.",
        firstName: activeContext.display_name?.split(' ')[0] || '',
        lastName: activeContext.display_name?.split(' ').slice(1).join(' ') || '',
        email: email,
        role: userRoleForUI,
        isConseiller: isConseillerForUI,
        bergerie_id: selectedForJoin.id,
        church_id: profile?.church_id || selectedForJoin.church_id
      };

      if (rememberMe) {
        localStorage.setItem("poimen_saved_info", JSON.stringify({ email, code: registration.code, role: userRoleForUI }));
      } else {
        localStorage.removeItem("poimen_saved_info");
      }

      localStorage.setItem("church_connected_email", email);
      localStorage.removeItem("poimen_space_exited");
      localStorage.setItem("poimen_active_context", JSON.stringify(activeContext));
      localStorage.setItem("poimen_user_info", JSON.stringify(finalInfo));
      localStorage.setItem("selected_family", JSON.stringify(selectedForJoin));

      setMyBergerie(selectedForJoin);
      setUserInfo(finalInfo);
      setActiveSpace("family");
      window.dispatchEvent(new Event("storage"));
      setSelectedForJoin(null);
      setLoading(false);

      notify(`Bienvenue ${finalInfo.firstName} ! Connexion réussie en tant que ${userRoleForUI}.`);
    } catch (e: any) {
      notify(`Erreur inattendue : ${e.message}`);
      setLoading(false);
    }
  };

  const filteredBergeries = bergeries.filter(b => 
    b.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading && !church) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <PoimenLoader variant="page" label="Chargement de votre espace…" />
      </div>
    );
  }

  if (!myBergerie && !isIntegration && activeSpace === "hub") {
    return (
      <section className={styles.hub} aria-labelledby="space-title">
        <header className={styles.intro}>
          <PoimenLogo size="lg" />
          <h1 id="space-title">Choisissez votre espace</h1>
          <p>Retrouvez votre Famille de Disciples ou le département dans lequel vous servez.</p>
        </header>

        <div className={styles.directory} aria-label="Espaces disponibles">
          <button type="button" className={styles.option} onClick={() => setActiveSpace("family")}>
            <span className={styles.icon}><Users size={22} aria-hidden="true" /></span>
            <span className={styles.optionText}>
              <strong>Familles de Disciples</strong>
              <small>Rejoindre votre famille ou proposer une nouvelle bergerie.</small>
            </span>
            <ChevronRight className={styles.arrow} size={20} aria-hidden="true" />
          </button>

          <button type="button" className={styles.option} onClick={() => { setActiveSpace("integration"); fetchIntegrationList(); }}>
            <span className={styles.icon}><UserPlus size={22} aria-hidden="true" /></span>
            <span className={styles.optionText}>
              <strong>Intégration et suivi</strong>
              <small>Accueillir les nouveaux arrivants et gérer les affectations.</small>
            </span>
            <ChevronRight className={styles.arrow} size={20} aria-hidden="true" />
          </button>

          <a className={styles.option} href={`/cellules/connexion?churchId=${encodeURIComponent(church?.id || "")}`}>
            <span className={styles.icon}><Home size={22} aria-hidden="true" /></span>
            <span className={styles.optionText}>
              <strong>Cellules de maison</strong>
              <small>Suivre les membres, les demandes et les présences du jeudi.</small>
            </span>
            <ChevronRight className={styles.arrow} size={20} aria-hidden="true" />
          </a>
        </div>

        <footer className={styles.footer}>
          <span><MapPin size={16} aria-hidden="true" />{church?.name}</span>
          <a href="/">Changer d’église</a>
        </footer>
      </section>
    );
  }


  if (!myBergerie && !isIntegration && activeSpace === "integration") {
    return (
      <div style={{ minHeight: "80dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 20px", position: "relative" }}>
        <div className="custom-modal arch-card glass fade-in" style={{ width: "100%", maxWidth: 440, padding: "36px 32px", border: "1px solid var(--border)", background: "var(--surface-solid)", boxShadow: "var(--shadow-dialog)", position: "relative", zIndex: 1 }}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <div style={{ width: 56, height: 56, borderRadius: 16, background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", margin: "0 auto 16px" }}>
              <Shield size={26} />
            </div>
            <h2 style={{ fontSize: 22, fontWeight: 680, margin: 0, letterSpacing: "-.025em", color: "var(--cream)" }}>Espace Intégration</h2>
            <p style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 4 }}>Authentification des responsables et conseillers</p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div>
              <label className="form-label" style={{ marginBottom: 6, display: "block" }}>Sélectionnez votre Nom + Prénom *</label>
              {integrationList.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--muted)", padding: "12px 14px", background: "var(--surface-soft)", border: "1px dashed var(--border)", borderRadius: 10 }}>
                  Aucun membre de l&apos;équipe enregistré. Contactez l&apos;administrateur.
                </div>
              ) : (
                <CustomSelect 
                  value={selectedIntegrationUser} 
                  onChange={setSelectedIntegrationUser}
                  placeholder="Sélectionnez votre Nom + Prénom…"
                  searchable={integrationList.length >= 8}
                  options={integrationList.map(item => ({
                    value: item.email,
                    label: item.name,
                    badge: item.role === "integration_responsable"
                      ? "Responsable"
                      : item.role === "integration_second"
                      ? "Second"
                      : item.role === "integration_conseiller"
                      ? "Conseiller"
                      : undefined
                  }))}
                />
              )}
            </div>

            <div>
              <label className="form-label" style={{ marginBottom: 6, display: "block" }}>Code d'accès secret *</label>
              <div style={{ position: "relative" }}>
                <input 
                  className="input" 
                  type={showJoinCode ? "text" : "password"} 
                  placeholder="••••••" 
                  value={integrationCode} 
                  onChange={e => setIntegrationCode(e.target.value)} 
                  style={{ height: 42, letterSpacing: showJoinCode ? "normal" : 3, paddingRight: 40 }} 
                />
                <button type="button" onClick={() => setShowJoinCode(!showJoinCode)} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--muted)", cursor: "pointer" }}>
                  {showJoinCode ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
              <button 
                className="btn btn-subtle" 
                style={{ flex: 1, height: 44 }} 
                onClick={() => setActiveSpace("hub")}
              >
                Retour
              </button>
              <button 
                className="btn btn-primary" 
                style={{ flex: 1, height: 44, justifyContent: "center" }} 
                onClick={handleIntegrationLogin}
                disabled={loading || !selectedIntegrationUser || !integrationCode}
              >
                {loading ? <Loader2 className="animate-spin" size={18} /> : "Se connecter"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!myBergerie && !isIntegration && activeSpace === "family") {
    return (
      <>
        <div style={{ display: "flex", flexDirection: "column", gap: 32, position: "relative", zIndex: 1 }} className="fade-in">
          <div style={{ textAlign: "center", padding: "24px 0 8px" }}>
            <div style={{ fontSize: 13.5, color: "var(--accent)", fontWeight: 650, marginBottom: 6 }}>
              Bienvenue à {church?.name}
            </div>
            <h1 style={{ fontSize: "clamp(26px, 4vw, 36px)", fontWeight: 680, letterSpacing: "-.03em", margin: 0, color: "var(--cream)" }}>
              Espace Communautaire
            </h1>
            <p style={{ color: "var(--muted)", maxWidth: 620, margin: "12px auto 0", fontSize: "15px", lineHeight: "1.6" }}>
              Rejoignez une Famille de Disciples existante ou demandez la création d&apos;une nouvelle bergerie pour guider le troupeau.
            </p>
            <div style={{ marginTop: 20, display: "flex", justifyContent: "center", gap: 12 }}>
              <button 
                onClick={() => setActiveSpace("hub")}
                className="btn btn-outline"
                style={{ fontSize: 14, padding: "0 20px" }}
              >
                Retour aux espaces
              </button>
            </div>
          </div>

          <div className="bento bento-2-1">
            <div className="glass glass-flush" style={{ border: "1px solid var(--border)" }}>
              {/* Header */}
              <div className="community-filters-header" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--surface-soft)", gap: 20, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                  <div style={{ color: "var(--accent)" }}><Users size={18} /></div>
                  <h3 style={{ fontSize: 17, fontWeight: 700, margin: 0, color: "var(--cream)" }}>Familles de Disciples</h3>
                </div>
                <div className="community-filters-actions" style={{ display: "flex", gap: 12, alignItems: "center", flex: 1, maxWidth: 500 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <Search size={18} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
                    <input type="text" placeholder="Rechercher une famille..." className="input search-bar-premium" style={{ paddingLeft: 42 }} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
                  </div>
                  <button className="btn btn-primary btn-sm" style={{ minHeight: 44, whiteSpace: "nowrap" }} onClick={() => setIsCreating(true)}>
                    <Plus size={16} /> <span className="hide-mobile">Nouvelle Famille</span>
                  </button>
                </div>
              </div>

              {/* Grid Content */}
              <div style={{ padding: 24 }}>
                {filteredBergeries.length === 0 ? (
                  <div style={{ textAlign: "center", padding: "48px 0", color: "var(--muted)" }}>
                    <div style={{ opacity: 0.35, marginBottom: 16 }}><Users size={44} style={{ margin: "0 auto" }} /></div>
                    <p style={{ marginBottom: 18, fontSize: 14 }}>{searchQuery ? "Aucune famille ne correspond à votre recherche." : "Aucune famille n'est encore active dans cette église."}</p>
                    <button className="btn btn-primary" onClick={() => setIsCreating(true)}><Plus size={18} /> Créer la première famille</button>
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 20 }}>
                    {filteredBergeries.map((b, idx) => (
                      <motion.div 
                        key={b.id} 
                        initial={{ opacity: 0, y: 8 }} 
                        animate={{ opacity: 1, y: 0 }} 
                        transition={{ delay: idx * 0.04 }} 
                        className="arch-card" 
                        style={{ 
                          cursor: "pointer", 
                          textAlign: "center", 
                          display: "flex", 
                          flexDirection: "column", 
                          alignItems: "center", 
                          padding: "24px 18px 18px",
                          gap: 14 
                        }} 
                        onClick={() => selectFamily(b)}
                      >
                        <div style={{ 
                          width: 48, 
                          height: 48, 
                          borderRadius: 14, 
                          background: "var(--tint)", 
                          border: "1px solid color-mix(in srgb, var(--accent) 28%, var(--border))",
                          display: "flex", 
                          alignItems: "center", 
                          justifyContent: "center", 
                          color: "var(--accent)",
                        }}>
                          <Users size={22} />
                        </div>
                        
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4, color: "var(--cream)" }}>{b.name}</div>
                          <div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 550 }}>Famille de Disciples</div>
                        </div>
                        
                        <button className="btn btn-ghost btn-sm" style={{ width: "100%", marginTop: 4 }} onClick={(e) => { e.stopPropagation(); selectFamily(b); }}>Rejoindre</button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {pendingRequest && (
                <div className="glass" style={{ border: "1px solid color-mix(in srgb, var(--orange) 36%, var(--border))", background: "var(--orange-bg)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                    <Clock3 style={{ color: "var(--orange)" }} size={18} />
                    <span style={{ fontWeight: 700, color: "var(--cream)", fontSize: 14.5 }}>Demande en cours d&apos;analyse</span>
                  </div>
                  <p style={{ fontSize: 13.5, color: "var(--cream-dim)", margin: 0, lineHeight: 1.55 }}>
                    Votre demande pour la bergerie <strong>{pendingRequest.name}</strong> en tant que <strong>{pendingRequest.creator_role}</strong> est en attente d&apos;approbation par l&apos;administrateur.
                  </p>
                </div>
              )}
              
              <div className="glass" style={{ border: "1px solid var(--border)" }}>
                <h4 style={{ fontSize: 15, fontWeight: 700, marginBottom: 14, color: "var(--cream)" }}>Pourquoi rejoindre une famille ?</h4>
                <ul style={{ padding: 0, margin: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 12 }}>
                  {[
                    "Un accompagnement spirituel personnalisé",
                    "Des temps de partage authentiques et fraternels",
                    "Une croissance coordonnée dans la foi",
                    "Soutien pastoral et intercession mutuelle"
                  ].map((t, i) => (
                    <li key={i} style={{ fontSize: 13.5, display: "flex", alignItems: "flex-start", gap: 10, color: "var(--cream-dim)", lineHeight: 1.45 }}>
                      <CheckCircle2 size={16} style={{ color: "var(--green)", marginTop: 2, flexShrink: 0 }} /> 
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Modal: Access Code Connection */}
        {typeof window !== "undefined" && selectedForJoin && createPortal(
          <div style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyItems: "center", justifyContent: "center", padding: "20px" }}>
            <div style={{ position: "absolute", inset: 0, background: "var(--overlay)", backdropFilter: "blur(8px)" }} onClick={() => setSelectedForJoin(null)} />
            <div className="custom-modal arch-card" style={{ width: "100%", maxWidth: 420, padding: "36px 32px", position: "relative", zIndex: 101, border: "1px solid var(--border)", background: "var(--surface-solid)", boxShadow: "var(--shadow-dialog)", display: "flex", flexDirection: "column" }}>
              <button onClick={() => setSelectedForJoin(null)} style={{ position: "absolute", top: 20, right: 20, background: "none", border: "none", color: "var(--muted)", cursor: "pointer", transition: "color 0.2s ease" }} onMouseEnter={e => e.currentTarget.style.color = "var(--cream)"} onMouseLeave={e => e.currentTarget.style.color = "var(--muted)"}><X size={20} /></button>
              
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--bg-deep)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--action-bg)", margin: "0 auto 12px" }}>
                  <Shield size={20} />
                </div>
                <h3 style={{ fontSize: 22, fontWeight: 700, margin: 0, fontFamily: "var(--font-display)", color: "var(--cream)" }}>Authentification</h3>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>Saisissez vos identifiants pour entrer dans la bergerie</p>
              </div>

              <div style={{ marginBottom: 20, padding: "10px 14px", borderRadius: 10, background: "var(--bg-deep)", border: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 8 }}>
                <Users size={14} style={{ color: "var(--action-bg)" }} />
                <span style={{ fontSize: 12, color: "var(--cream)", fontWeight: 600 }}>Famille : <strong>{selectedForJoin.name}</strong></span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <label className="form-label" style={{ marginBottom: 6, display: "block" }}>Sélectionnez votre Nom + Prénom *</label>
                  {familyLeaders.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--muted)", padding: "10px 12px", background: "rgba(255,255,255,0.02)", border: "1px dashed rgba(255,255,255,0.1)", borderRadius: 8 }}>
                      Aucun responsable enregistré (Berger, Second ou Responsable de brebis) dans cette famille.
                    </div>
                  ) : (
                    <CustomSelect
                      value={selectedLeaderEmail}
                      onChange={setSelectedLeaderEmail}
                      placeholder="Sélectionnez votre Nom + Prénom…"
                      searchable={familyLeaders.length >= 8}
                      options={familyLeaders.map(m => ({
                        value: m.email,
                        label: `${m.civility || ""} ${m.first_name} ${m.last_name}`.trim(),
                        badge: m.status || m.role || undefined
                      }))}
                    />
                  )}
                </div>
                <div>
                  <label className="form-label">Code d'accès secret de la famille</label>
                  <div style={{ position: "relative" }}>
                    <input className="input" type={showJoinCode ? "text" : "password"} placeholder="•••••" value={registration.code} onChange={e => setRegistration({...registration, code: e.target.value})} style={{ height: 42, letterSpacing: showJoinCode ? "normal" : 3, paddingRight: 40 }} />
                    <button type="button" onClick={() => setShowJoinCode(!showJoinCode)} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--muted)", cursor: "pointer" }}>
                      {showJoinCode ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "var(--muted)", padding: "2px 0 6px" }}>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={e => setRememberMe(e.target.checked)}
                    style={{ width: 15, height: 15, accentColor: "var(--gold)", cursor: "pointer" }}
                  />
                  Se souvenir de moi
                </label>

                <div style={{ display: "flex", gap: 12, marginTop: 4 }}>
                  <button className="btn btn-subtle" style={{ flex: 1, height: 44 }} onClick={() => setSelectedForJoin(null)}>Annuler</button>
                  <button className="btn btn-primary" style={{ flex: 1, height: 44, justifyContent: "center" }} onClick={confirmJoin} disabled={familyLeaders.length === 0}>S'authentifier</button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Modal: Propose New Family */}
        {typeof window !== "undefined" && isCreating && createPortal(
          <div className="modal-overlay" onClick={() => setIsCreating(false)}>
            <div className="custom-modal arch-card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 460, position: "relative", display: "flex", flexDirection: "column" }}>
              <button onClick={() => setIsCreating(false)} className="btn-icon" style={{ position: "absolute", top: 18, right: 18, width: 40, height: 40, minWidth: 40, minHeight: 40 }} aria-label="Fermer"><X size={18} /></button>
              
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <div style={{ width: 48, height: 48, borderRadius: 14, background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", margin: "0 auto 12px" }}>
                  <UserPlus size={20} />
                </div>
                <h3 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: "var(--cream)" }}>Proposer une Bergerie</h3>
                <p style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 4 }}>Soumis à validation par l&apos;administration centrale</p>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <label className="form-label">Nom de la famille</label>
                  <input type="text" placeholder="Ex : Famille Béthanie" className="input" value={newBergerie.name} onChange={e => setNewBergerie({...newBergerie, name: e.target.value})} />
                </div>
                <div>
                  <label className="form-label">Civilité du leader</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    {["M.", "Mme."].map(c => (
                      <button key={c} type="button" className={`btn btn-sm ${newBergerie.civility === c ? "btn-primary" : "btn-subtle"}`} onClick={() => setNewBergerie({...newBergerie, civility: c})} style={{ flex: 1 }}>{c}</button>
                    ))}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label className="form-label">Prénom</label>
                    <input className="input" placeholder="Ex : Pierre" value={newBergerie.firstName} onChange={e => setNewBergerie({...newBergerie, firstName: e.target.value})} />
                  </div>
                  <div>
                    <label className="form-label">Nom</label>
                    <input className="input" placeholder="Ex : Kael" value={newBergerie.lastName} onChange={e => setNewBergerie({...newBergerie, lastName: e.target.value})} />
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label className="form-label">E-mail</label>
                    <input className="input" type="email" placeholder="pierre@email.com" value={newBergerie.email} disabled style={{ opacity: 0.7 }} />
                  </div>
                  <div>
                    <label className="form-label">Code d&apos;accès secret</label>
                    <input className="input" type="text" placeholder="Ex : KAEL52" value={newBergerie.code} onChange={e => setNewBergerie({...newBergerie, code: e.target.value})} style={{ letterSpacing: 1.5 }} />
                  </div>
                </div>
                <div>
                  <label className="form-label">Rôle pastoral</label>
                  <select className="input" value={newBergerie.creator_role} onChange={e => setNewBergerie({...newBergerie, creator_role: e.target.value})}>
                    <option value="Berger">Berger (Responsable principal)</option>
                    <option value="Second">Second du berger</option>
                    <option value="Responsable">Responsable de brebis</option>
                  </select>
                </div>

                <div style={{ display: "flex", gap: 12, paddingTop: 10 }}>
                  <button className="btn btn-subtle" style={{ flex: 1 }} onClick={() => setIsCreating(false)}>Annuler</button>
                  <button className="btn btn-primary" style={{ flex: 1, justifyContent: "center" }} onClick={handleCreateRequest} disabled={!newBergerie.name || !newBergerie.code || !newBergerie.email}>Soumettre</button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      </>
    );
  }

  // Active Dashboard (when Bergerie selected)
  const isLeader = ["berger", "second", "responsable", "responsable_de_brebi", "second_du_berger"].includes((userInfo?.role || "").toLowerCase().trim());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }} className="fade-in">
      
      {/* Welcome & Top Controls */}
      <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16 }}>
        <div>
          <div style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>{dateStr}</div>
          <h2 className="page-title" style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            Bonjour, {userInfo ? userInfo.firstName : "Utilisateur"}
            {!isIntegration && (
              <span className="badge badge-gold" style={{ fontSize: 12, padding: "4px 10px" }}>
                {userInfo?.role || "Membre"}
              </span>
            )}
          </h2>
        </div>

        {isIntegration && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Link
              href="/dashboard/liens"
              className="btn btn-subtle"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 7 }}
            >
              <Link2 size={15} aria-hidden="true" /> Liens utiles
            </Link>
            <Link
              href="/dashboard/invites?new=1"
              className="btn btn-primary"
              style={{ textDecoration: "none" }}
            >
              <Plus size={16} /> Nouvel invité
            </Link>
          </div>
        )}
      </div>

      <TodayActions data={today} upcoming={activitiesList.find(activity => activity.upcoming)} onRetry={() => void fetchCounts()} />

      {!isIntegration && (
      <>
      <details className="ux-overview"><summary>Vue d’ensemble et statistiques <span>Consulter les indicateurs</span></summary><div className="ux-overview-content">
      {/* Stat Cards */}
      <div className="bento bento-4 d1">
        {DYNAMIC_STATS.map((s, i) => {
          const Icon = s.icon;
          return (
            <div className="stat-card" key={i}>
              <Icon size={24} className="stat-icon" style={{ color: s.color }} />
              <span className="stat-label">{s.label}</span>
              <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
              <div className="stat-sub" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                {s.trend === "up" ? <TrendingUp size={12} style={{ color: "var(--green)" }} /> : <TrendingDown size={12} style={{ color: "var(--red)" }} />}
                {s.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Engagement */}
      <div className="glass d2" style={{ border: "1px solid var(--border)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: "var(--cream)" }}>
            {isIntegration ? "Statut de l'Intégration" : "Engagement global"}
          </span>
          <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
            {isIntegration ? `${familyStats.invitesCount} invités` : (isOnlyResponsable ? `${familyStats.membersCount} membres sous ma responsabilité` : `${familyStats.membersCount} membres actifs`)}
          </span>
        </div>
        <div className="seg-bar" style={{ marginBottom: 16, height: 10, borderRadius: 5 }}>
          {engagementStats.map((e, i) => <div key={i} style={{ width: `${e.pct}%`, background: e.color }} />)}
        </div>
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
          {engagementStats.map((e, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: e.color, flexShrink: 0, boxShadow: `0 0 8px ${e.color}` }} />
              <span style={{ color: "var(--cream-dim)" }}>{e.label}</span>
              <span style={{ fontWeight: 700, color: "var(--cream)" }}>{e.count}</span>
              <span style={{ fontSize: 11, color: "var(--muted)" }}>({e.pct}%)</span>
            </div>
          ))}
        </div>
      </div>

      {/* Outreach & Soul Winning Impact Section */}
      <div className="glass d2" style={{ 
        border: "1px solid var(--border)", 
        background: "var(--surface-solid)",
        boxShadow: "var(--shadow-soft)",
        borderRadius: 16,
        position: "relative",
        overflow: "hidden"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 12 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: "var(--cream)" }}>
              {isIntegration ? "Sortie d'évangélisation & Suivi" : "Sortie d'évangélisation"}
            </h3>
            <p style={{ fontSize: 13, color: "var(--muted)", margin: "4px 0 0" }}>
              Données mensuelles des actions d&apos;évangélisation et conquêtes d&apos;âmes
            </p>
          </div>
          
          <Link
            href="/dashboard/evangelisation"
            className="btn btn-primary btn-sm"
            style={{ gap: 6, borderRadius: 10, textDecoration: "none" }}
          >
            <Plus size={15} /> Déposer un rapport
          </Link>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
          <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", padding: "14px 16px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", flexShrink: 0 }}>
              <Users size={18} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--cream-dim)", fontWeight: 600 }}>Âmes évangélisées</div>
              <div style={{ fontSize: 22, fontWeight: 750, color: "var(--cream)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{familyStats.totalReached}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Ce mois</div>
            </div>
          </div>

          <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", padding: "14px 16px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--green-bg)", border: "1px solid color-mix(in srgb, var(--green) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--green)", flexShrink: 0 }}>
              <Target size={18} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--cream-dim)", fontWeight: 600 }}>Appel au salut</div>
              <div style={{ fontSize: 22, fontWeight: 750, color: "var(--green)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{familyStats.totalSalvation}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Ce mois</div>
            </div>
          </div>

          <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", padding: "14px 16px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--violet-bg)", border: "1px solid color-mix(in srgb, var(--violet) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--violet)", flexShrink: 0 }}>
              <CalendarCheck size={18} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--cream-dim)", fontWeight: 600 }}>Invitations données</div>
              <div style={{ fontSize: 22, fontWeight: 750, color: "var(--violet)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{familyStats.totalInvitations}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Ce mois</div>
            </div>
          </div>

          <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", padding: "14px 16px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--sky-bg)", border: "1px solid color-mix(in srgb, var(--sky) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--sky)", flexShrink: 0 }}>
              <Phone size={18} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--cream-dim)", fontWeight: 600 }}>Âmes contactées</div>
              <div style={{ fontSize: 22, fontWeight: 750, color: "var(--sky)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{familyStats.totalContacted}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Ce mois</div>
            </div>
          </div>

          <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", padding: "14px 16px", borderRadius: 12, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--green-bg)", border: "1px solid color-mix(in srgb, var(--green) 26%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--green)", flexShrink: 0 }}>
              <CheckCircle2 size={18} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--cream-dim)", fontWeight: 600 }}>Venues au culte</div>
              <div style={{ fontSize: 22, fontWeight: 750, color: "var(--green)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{familyStats.totalAttended}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Ce mois</div>
            </div>
          </div>
        </div>
      </div>

      </div></details>
      {/* Activities + À risque */}
      <div className={`bento ${isIntegration ? "bento-1-1" : "bento-2-1"} d3`}>
        {!isIntegration && (
          <div className="glass glass-flush" style={{ border: "1px solid var(--border)" }}>
            <div style={{ padding: "16px 22px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--surface-soft)", flexWrap: "wrap", gap: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "var(--cream)" }}>Activités & événements</span>
              {isLeader && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Link
                    href="/dashboard/activities?fastCheckIn=true"
                    className="btn btn-primary btn-sm fast-checkin-mobile-shortcut"
                    style={{ padding: "6px 12px", fontSize: 12.5, gap: 6, textDecoration: "none" }}
                  >
                    <Zap size={14} /> Pointage rapide
                  </Link>
                  <Link href="/dashboard/activities" className="btn btn-subtle btn-sm" style={{ padding: "6px 12px", fontSize: 12.5, textDecoration: "none" }}>
                    <ChevronRight size={14} /> Faire l&apos;appel
                  </Link>
                </div>
              )}
            </div>
            <div style={{ padding: "4px 0" }}>
              {activitiesList.length > 0 ? activitiesList.map((a, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 20px", borderBottom: i < activitiesList.length - 1 || upcomingBirthdays.length > 0 ? "1px solid var(--border-light)" : "none" }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: "var(--tint)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <Calendar size={16} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 680, color: "var(--cream)" }}>{a.title}</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{a.date}</span>
                      <span>·</span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{a.time}</span>
                    </div>
                  </div>
                  {a.upcoming ? (
                    <span className="badge badge-gold" style={{ fontSize: 11.5, flexShrink: 0 }}>À venir</span>
                  ) : (
                    <span style={{ fontSize: 14.5, fontWeight: 750, fontVariantNumeric: "tabular-nums", color: (a.attendance ?? 0) >= 70 ? "var(--green)" : "var(--orange)", flexShrink: 0 }}>
                      {a.attendance}%
                    </span>
                  )}
                </div>
              )) : (
                <div style={{ padding: 36, textAlign: "center", color: "var(--muted)", fontSize: 14 }}>Aucune activité pastorale enregistrée</div>
              )}
            </div>

            {/* Upcoming Birthdays Section */}
            {upcomingBirthdays.length > 0 && (
              <div style={{ borderTop: "1px solid var(--border)", padding: "16px 20px", background: "var(--surface-soft)" }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--cream)", marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Anniversaires proches</span>
                  <span className="badge badge-gold" style={{ fontSize: 11.5, padding: "2px 8px" }}>{upcomingBirthdays.length}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {upcomingBirthdays.map((b, idx) => (
                    <div key={idx} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--surface-solid)", border: "1px solid var(--border)", padding: "10px 14px", borderRadius: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 650, color: "var(--cream)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.name}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{b.date}</span>
                        <span className="badge badge-gold" style={{ fontSize: 11.5, padding: "2px 8px" }}>{b.relativeText}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="glass glass-flush" style={{ border: "1px solid var(--border)" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)", background: "var(--surface-soft)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--red)" }}>
              {isIntegration ? "Alertes de suivi Intégration" : "Alertes de suivi FDD"}
            </span>
            <span className="badge badge-red" style={{ fontSize: 11.5, padding: "2px 8px" }}>{atRiskList.length}</span>
          </div>
          <div style={{ padding: "4px 0" }}>
            {atRiskList.length > 0 ? atRiskList.map((m, i) => (
              <div key={i} style={{ padding: "14px 20px", borderBottom: i < atRiskList.length - 1 ? "1px solid var(--border-light)" : "none" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                  <div className="avatar" style={{ width: 38, height: 38, fontSize: 12.5, background: "var(--red-bg)", color: "var(--red)", borderColor: "color-mix(in srgb, var(--red) 30%, var(--border))", flexShrink: 0 }}>{m.initials}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 680, color: "var(--cream)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{m.issue}</div>
                  </div>
                  {(isLeader || isIntegration) && (
                    <Link
                      href={isIntegration ? "/dashboard/affectation" : "/dashboard/bergerie"}
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "6px 12px", fontSize: 12.5, flexShrink: 0, textDecoration: "none" }}
                    >
                      Relancer
                    </Link>
                  )}
                </div>
                <div className="progress" style={{ height: 5 }}><div className="progress-fill" style={{ width: `${m.score}%`, background: "var(--red)" }} /></div>
              </div>
            )) : (
              <div style={{ padding: 36, textAlign: "center", color: "var(--muted)", fontSize: 14 }}>Aucun membre à risque détecté</div>
            )}
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}

