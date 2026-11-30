"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileImage,
  KeyRound,
  LayoutGrid,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Navigation,
  Pencil,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Sprout,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { getActiveContext } from "@/lib/client-session";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import {
  addHouseCellMember,
  archiveHouseCell,
  bulkUpdateHouseCellAttendance,
  createHouseCell,
  createHouseCellMeeting,
  createHouseCellStaffAccount,
  deleteHouseCell,
  deleteHouseCellMeeting,
  listCelluleWorkspace,
  recordHouseCellFollowup,
  removeHouseCellStaff,
  resetHouseCellStaffPassword,
  updateHouseCell,
  updateHouseCellAttendance,
  updateHouseCellMeeting,
  updateHouseCellMember,
} from "@/app/actions/cellules";
import {
  attendanceKey,
  buildAbsenceCheckInWhatsAppMessage,
  buildAddressShareWhatsAppMessage,
  buildCellWhatsAppUrl,
  buildGoogleMapsUrl,
  buildQrShareWhatsAppMessage,
  buildStaffCredentialsMessage,
  buildWelcomeRequestWhatsAppMessage,
  CELL_ATTENDANCE_LABELS,
  CELL_SOURCE_LABELS,
  CELL_STATUS_LABELS,
  computeCellHealth,
  computeMemberRecentAttendance,
  computeMembersToContact,
  computeRollingAttendanceRate,
  dateLabel,
  daysSince,
  DEFAULT_CELL_CAPACITY,
  generateSecureCellPassword,
  hoursSince,
  initials,
  localDateString,
  nextThursdayDateString,
  OVERDUE_REQUEST_HOURS,
  type CellHealthSummary,
  type CellRow,
  type MemberAttendanceDot,
} from "@/lib/cellules-helpers";
import { belgianLocality } from "@/lib/belgian-locality";
import { addressMatches } from "@/lib/cellules-proximity";
import { generatePrintableQrPoster } from "@/lib/cellules-poster";
import CustomSelect from "@/components/ui/CustomSelect";
import CellulesMap from "@/components/cellules/CellulesMap";
import CellulesMonthlyReport from "@/components/cellules/CellulesMonthlyReport";
import styles from "@/app/dashboard/cellules/Cellules.module.css";

type MainTab = "overview" | "cells" | "requests" | "attendance";
type Row = CellRow;
type CellForm = {
  name: string;
  description: string;
  city: string;
  meetingArea: string;
  meetingAddress: string;
  meetingDay: string;
  meetingTime: string;
  latitude: string;
  longitude: string;
  targetCapacity: string;
  hostName: string;
};

const EMPTY_CELL: CellForm = {
  name: "",
  description: "",
  city: "",
  meetingArea: "",
  meetingAddress: "",
  meetingDay: "Jeudi",
  meetingTime: "19:00",
  latitude: "",
  longitude: "",
  targetCapacity: String(DEFAULT_CELL_CAPACITY),
  hostName: "",
};

const VALID_TABS: MainTab[] = ["overview", "cells", "requests", "attendance"];

export default function CellulesWorkspace({ previewPayload }: { previewPayload?: Row } = {}) {
  const { notify } = useFeedback();
  const searchParams = useSearchParams();
  const initialUrlTab = searchParams.get("tab");
  const initialUrlCell = searchParams.get("cell") || "";
  const initialUrlMeeting = searchParams.get("meeting") || "";

  const [trackedQuery, setTrackedQuery] = useState(() => searchParams.toString());
  const [churchId, setChurchId] = useState(previewPayload ? "preview-church" : "");
  const [payload, setPayload] = useState<Row | null>(previewPayload ?? null);
  const [loading, setLoading] = useState(!previewPayload);
  const [tab, setTab] = useState<MainTab>(() => (initialUrlTab && VALID_TABS.includes(initialUrlTab as MainTab) ? (initialUrlTab as MainTab) : "overview"));
  const [reportOpen, setReportOpen] = useState(initialUrlTab === "report");
  const [cellId, setCellId] = useState<string>(() => initialUrlCell || String(previewPayload?.cells?.[0]?.id || ""));
  const [overviewDisplay, setOverviewDisplay] = useState<"cards" | "map">("cards");

  // Cell dialogs
  const [cellDialog, setCellDialog] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [cellForm, setCellForm] = useState<CellForm>(EMPTY_CELL);
  const [editingCellId, setEditingCellId] = useState("");
  const [geocodingCell, setGeocodingCell] = useState(false);

  // Cells list filters
  const [cellSearch, setCellSearch] = useState("");
  const [cellFilter, setCellFilter] = useState<"all" | "no_pilot" | "archived">("all");

  // Staff dialogs
  const [staffDialog, setStaffDialog] = useState(false);
  const [staffRole, setStaffRole] = useState<"pilote" | "copilote">("pilote");
  const [staffForm, setStaffForm] = useState({ firstName: "", lastName: "", email: "", password: "" });
  const [showStaffPassword, setShowStaffPassword] = useState(true);
  const [createdCredentials, setCreatedCredentials] = useState<{
    firstName: string;
    role: "pilote" | "copilote";
    cellName: string;
    email: string;
    password: string;
    isReset?: boolean;
  } | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<Row | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(true);
  const [removeStaffTarget, setRemoveStaffTarget] = useState<Row | null>(null);

  // Member dialogs & search
  const [memberDialog, setMemberDialog] = useState(false);
  const [memberForm, setMemberForm] = useState({ firstName: "", lastName: "", email: "", phone: "", comments: "" });
  const [memberSearch, setMemberSearch] = useState("");
  const [editingMember, setEditingMember] = useState<Row | null>(null);
  const [editMemberForm, setEditMemberForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    comments: "",
    status: "active",
    reason: "",
    targetCellId: "",
  });

  // Follow-up on repeated absences
  const [followupMemberId, setFollowupMemberId] = useState<string | null>(null);
  const [followupNote, setFollowupNote] = useState("");

  // QR code & printable poster
  const [qrCode, setQrCode] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [qrTitle, setQrTitle] = useState("");
  const [qrMeta, setQrMeta] = useState<{ subtitle?: string; city?: string; meetingArea?: string }>({});
  const [generalQrOpen, setGeneralQrOpen] = useState(false);
  const [exportingPoster, setExportingPoster] = useState(false);

  // Requests state
  const [requestOutcomes, setRequestOutcomes] = useState<Record<string, { status: string; reason: string; targetCellId: string }>>({});
  const [openOtherDecisionId, setOpenOtherDecisionId] = useState<string | null>(null);
  const [requestSearch, setRequestSearch] = useState("");
  const [requestFilterCell, setRequestFilterCell] = useState(initialUrlCell || "all");

  // Attendance state
  const [attendanceFilterCell, setAttendanceFilterCell] = useState<string>(() => initialUrlCell || String(previewPayload?.cells?.[0]?.id || ""));
  const [attendanceComments, setAttendanceComments] = useState<Record<string, string>>({});
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState<"all" | "not_reported" | "present" | "absent">("all");
  const [attendanceNoteMemberId, setAttendanceNoteMemberId] = useState<string | null>(null);
  const [selectedMeetingId, setSelectedMeetingId] = useState(initialUrlMeeting);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteMeetingTarget, setDeleteMeetingTarget] = useState<Row | null>(null);
  const [meetingDate, setMeetingDate] = useState(nextThursdayDateString());
  const [meetingDrafts, setMeetingDrafts] = useState<Record<string, { title?: string; notes?: string }>>({});
  const [pendingMemberSaves, setPendingMemberSaves] = useState<Record<string, boolean>>({});

  // Monthly report state
  const [reportMonth, setReportMonth] = useState(() => localDateString().slice(0, 7));

  const [saving, setSaving] = useState(false);

  // React to URL query parameters (e.g. deep link from NotificationCenter)
  const currentQuery = searchParams.toString();
  if (currentQuery !== trackedQuery) {
    setTrackedQuery(currentQuery);
    const urlTab = searchParams.get("tab");
    const urlCell = searchParams.get("cell");
    const urlMeeting = searchParams.get("meeting");
    if (urlTab === "report") {
      setReportOpen(true);
    } else if (urlTab && VALID_TABS.includes(urlTab as MainTab)) {
      setReportOpen(false);
      setTab(urlTab as MainTab);
    }
    if (urlCell) {
      setCellId(urlCell);
      setAttendanceFilterCell(urlCell);
      setRequestFilterCell(urlCell);
    }
    if (urlMeeting) setSelectedMeetingId(urlMeeting);
  }

  const syncUrl = useCallback((nextTab: MainTab | "report", nextCellId?: string) => {
    if (typeof window === "undefined" || previewPayload) return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", nextTab);
    if (nextCellId) params.set("cell", nextCellId);
    else params.delete("cell");
    params.delete("meeting");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
  }, [previewPayload]);

  const changeTab = (nextTab: MainTab, nextCellId?: string) => {
    setReportOpen(false);
    setTab(nextTab);
    if (nextCellId) {
      setCellId(nextCellId);
      if (nextTab === "attendance") setAttendanceFilterCell(nextCellId);
      if (nextTab === "requests") setRequestFilterCell(nextCellId);
    }
    syncUrl(nextTab, nextCellId || cellId);
  };

  const openReport = () => {
    setReportOpen(true);
    syncUrl("report", cellId);
  };

  const applyWorkspaceResult = useCallback((result: Row) => {
    setPayload(result);
    const availableCells = result.cells || [];
    setCellId(current => (availableCells.some((cell: Row) => cell.id === current) ? current : availableCells[0]?.id || ""));
    setAttendanceFilterCell(current => (availableCells.some((cell: Row) => cell.id === current) ? current : availableCells[0]?.id || ""));
  }, []);

  const refresh = useCallback(async (silent = false) => {
    if (previewPayload) return;
    if (!churchId) { setLoading(false); return; }
    if (!silent) setLoading(true);
    const result = await listCelluleWorkspace(churchId);
    if (!silent) setLoading(false);
    if (!result.success) {
      notify(result.error || "Impossible de charger vos cellules de maison.");
      if (!silent) setPayload(null);
      return;
    }
    applyWorkspaceResult(result);
  }, [applyWorkspaceResult, churchId, notify, previewPayload]);

  useEffect(() => {
    if (previewPayload) return;
    let cancelled = false;
    void (async () => {
      const context = getActiveContext();
      let church = context?.church_id || "";
      if (!church) {
        try { church = JSON.parse(localStorage.getItem("selected_church") || "{}").id || ""; } catch { church = ""; }
      }
      if (!church) {
        if (!cancelled) setLoading(false);
        return;
      }
      const result = await listCelluleWorkspace(church);
      if (cancelled) return;
      setChurchId(church);
      setLoading(false);
      if (!result.success) {
        notify(result.error || "Impossible de charger vos cellules de maison.");
        setPayload(null);
        return;
      }
      applyWorkspaceResult(result);
    })();
    return () => { cancelled = true; };
  }, [applyWorkspaceResult, notify, previewPayload]);

  const cells: Row[] = useMemo(() => payload?.cells || [], [payload?.cells]);
  const archivedCells: Row[] = useMemo(() => payload?.archivedCells || [], [payload?.archivedCells]);
  const members: Row[] = useMemo(() => payload?.members || [], [payload?.members]);
  const meetings: Row[] = useMemo(() => payload?.meetings || [], [payload?.meetings]);
  const attendance: Row[] = useMemo(() => payload?.attendance || [], [payload?.attendance]);
  const staff: Row[] = useMemo(() => payload?.staff || [], [payload?.staff]);

  const cellById = useMemo(() => new Map(cells.map(c => [c.id, c])), [cells]);
  const attendanceFor = useMemo(() => {
    const map = new Map<string, Row>();
    attendance.forEach(row => map.set(attendanceKey(row.meeting_id, row.member_id), row));
    return map;
  }, [attendance]);

  const activeCell = cells.find(cell => cell.id === cellId) || cells[0];
  const isResponsable = payload?.role === "responsable";
  const isPilotWorkspace = payload?.role === "pilote";
  const isCopilotWorkspace = payload?.role === "copilote";

  const isUserPilotOfCell = useCallback(
    (targetCellId?: string) =>
      !!targetCellId &&
      staff.some(person => person.user_id === payload?.userId && person.cell_id === targetCellId && person.role === "pilote"),
    [payload?.userId, staff],
  );
  const canOperateCell = useCallback(
    (targetCellId?: string) => !!targetCellId && (!isResponsable || isUserPilotOfCell(targetCellId)),
    [isResponsable, isUserPilotOfCell],
  );
  const hasCellTeam = useCallback(
    (targetCellId?: string) => !!targetCellId && staff.some(person => person.cell_id === targetCellId && (person.role === "pilote" || person.role === "copilote")),
    [staff],
  );
  const hasActivePilot = useCallback(
    (targetCellId?: string) => !!targetCellId && staff.some(person => person.cell_id === targetCellId && person.role === "pilote"),
    [staff],
  );

  const canOperateActiveCell = canOperateCell(activeCell?.id);
  const isActiveCellPilot = isUserPilotOfCell(activeCell?.id);
  const currentCellAssignment = staff.find(
    person => person.user_id === payload?.userId && person.cell_id === activeCell?.id && (person.role === "pilote" || person.role === "copilote"),
  );
  const pilotFirstName = String(currentCellAssignment?.profiles?.display_name || "").trim().split(/\s+/)[0];

  const activeCellMembers = useMemo(() => members.filter(member => member.cell_id === activeCell?.id), [members, activeCell?.id]);
  const activeCellActiveMembers = useMemo(() => activeCellMembers.filter(m => m.status === "active"), [activeCellMembers]);
  const activeCellMeetings = useMemo(() => meetings.filter(meeting => meeting.cell_id === activeCell?.id), [meetings, activeCell?.id]);
  const activeCellStaff = useMemo(() => staff.filter(person => person.cell_id === activeCell?.id), [staff, activeCell?.id]);

  const healthByCell = useMemo(() => {
    const map = new Map<string, CellHealthSummary>();
    for (const cell of cells) {
      map.set(
        cell.id,
        computeCellHealth(
          cell,
          members.filter(m => m.cell_id === cell.id),
          meetings.filter(m => m.cell_id === cell.id),
          attendance,
          staff.filter(s => s.cell_id === cell.id),
        ),
      );
    }
    return map;
  }, [cells, members, meetings, attendance, staff]);

  const attendanceCell = cells.find(cell => cell.id === attendanceFilterCell) || cells[0];
  const attendanceCellMembers = useMemo(
    () => members.filter(member => member.cell_id === attendanceCell?.id && member.status === "active"),
    [members, attendanceCell?.id],
  );
  const attendanceMeetings = useMemo(
    () => meetings.filter(meeting => meeting.cell_id === attendanceCell?.id),
    [meetings, attendanceCell?.id],
  );
  const selectedMeeting = attendanceMeetings.find(meeting => meeting.id === selectedMeetingId)
    || (selectedMeetingId === "new" ? undefined : attendanceMeetings[0]);

  const activeMeetingDraft = selectedMeeting ? meetingDrafts[selectedMeeting.id] : undefined;
  const meetingTitleDraft = activeMeetingDraft?.title ?? selectedMeeting?.title ?? "Rencontre de cellule";
  const meetingNotesDraft = activeMeetingDraft?.notes ?? selectedMeeting?.notes ?? "";
  const setMeetingTitleDraft = (title: string) => {
    if (!selectedMeeting) return;
    setMeetingDrafts(cur => ({ ...cur, [selectedMeeting.id]: { ...cur[selectedMeeting.id], title } }));
  };
  const setMeetingNotesDraft = (notes: string) => {
    if (!selectedMeeting) return;
    setMeetingDrafts(cur => ({ ...cur, [selectedMeeting.id]: { ...cur[selectedMeeting.id], notes } }));
  };

  const pendingRequests = useMemo(() => members.filter(member => ["pending", "contacting"].includes(member.status)), [members]);
  const overduePendingCount = useMemo(
    () => pendingRequests.filter(m => (hoursSince(m.requested_at || m.created_at) ?? 0) >= OVERDUE_REQUEST_HOURS).length,
    [pendingRequests],
  );
  const resolvedRequests = useMemo(() => members.filter(member => ["not_joined", "declined", "transferred", "inactive"].includes(member.status)), [members]);
  const activeMembers = useMemo(() => members.filter(member => member.status === "active"), [members]);
  const membersToContact = useMemo(() => computeMembersToContact(activeMembers, meetings, attendance), [activeMembers, meetings, attendance]);

  const thisMonth = localDateString().slice(0, 7);
  const monthHeldMeetings = useMemo(
    () => meetings.filter(m => m.held !== false && String(m.meeting_date).startsWith(thisMonth)),
    [meetings, thisMonth],
  );
  const rollingAttendance = useMemo(
    () => computeRollingAttendanceRate(meetings, attendance, { lastNHeld: 4 }),
    [meetings, attendance],
  );

  const upcomingThursday = nextThursdayDateString();
  const upcomingThursdayMeeting = activeCellMeetings.find(m => m.meeting_date === upcomingThursday);
  const upcomingThursdayPointedCount = useMemo(() => {
    if (!upcomingThursdayMeeting) return 0;
    return activeCellActiveMembers.filter(m => {
      const s = attendanceFor.get(attendanceKey(upcomingThursdayMeeting.id, m.id))?.status;
      return s && s !== "not_reported";
    }).length;
  }, [upcomingThursdayMeeting, activeCellActiveMembers, attendanceFor]);

  // Filtered lists
  const filteredCellsList = useMemo(() => {
    if (cellFilter === "archived") return archivedCells;
    const q = cellSearch.trim().toLocaleLowerCase("fr");
    return cells.filter(cell => {
      const h = healthByCell.get(cell.id);
      if (q && !`${cell.name || ""} ${cell.city || ""} ${cell.meeting_area || ""}`.toLocaleLowerCase("fr").includes(q)) return false;
      if (cellFilter === "no_pilot") return !h?.hasPilot;
      return true;
    });
  }, [cells, archivedCells, cellFilter, cellSearch, healthByCell]);

  const filteredActiveCellMembers = useMemo(() => {
    const q = memberSearch.trim().toLocaleLowerCase("fr");
    if (!q) return activeCellActiveMembers;
    return activeCellActiveMembers.filter(m =>
      `${m.first_name || ""} ${m.last_name || ""} ${m.phone || ""} ${m.email || ""}`.toLocaleLowerCase("fr").includes(q),
    );
  }, [activeCellActiveMembers, memberSearch]);

  const filteredPendingRequests = useMemo(() => {
    const q = requestSearch.trim().toLocaleLowerCase("fr");
    return pendingRequests.filter(member => {
      if (requestFilterCell !== "all" && member.cell_id !== requestFilterCell) return false;
      if (!q) return true;
      const cellName = cellById.get(member.cell_id)?.name || "";
      return `${member.first_name || ""} ${member.last_name || ""} ${member.phone || ""} ${member.email || ""} ${cellName}`.toLocaleLowerCase("fr").includes(q);
    });
  }, [pendingRequests, requestFilterCell, requestSearch, cellById]);

  const filteredResolvedRequests = useMemo(() => {
    const q = requestSearch.trim().toLocaleLowerCase("fr");
    return resolvedRequests.filter(member => {
      if (requestFilterCell !== "all" && member.cell_id !== requestFilterCell) return false;
      if (!q) return true;
      const cellName = cellById.get(member.cell_id)?.name || "";
      return `${member.first_name || ""} ${member.last_name || ""} ${member.phone || ""} ${member.email || ""} ${cellName}`.toLocaleLowerCase("fr").includes(q);
    });
  }, [resolvedRequests, requestFilterCell, requestSearch, cellById]);

  // QR helpers
  const openQr = async (title: string, url: string, meta: { subtitle?: string; city?: string; meetingArea?: string } = {}) => {
    try {
      setQrUrl(url);
      setQrMeta(meta);
      setQrCode(await QRCode.toDataURL(url, { width: 420, margin: 2, color: { dark: "#191915", light: "#fffdf7" } }));
      setQrTitle(title);
    } catch { notify("Le QR code n’a pas pu être créé."); }
  };
  const cellQr = async (cell: Row) => {
    if (!hasCellTeam(cell.id)) { notify("Nommez d’abord un pilote ou un copilote pour partager le QR code."); return; }
    setGeneralQrOpen(false);
    await openQr(`Cellule « ${cell.name} »`, `${window.location.origin}/cellules/${cell.public_code}`, {
      subtitle: [cell.meeting_area, cell.city].filter(Boolean).join(", ") || "Cellule de maison",
      city: cell.city,
      meetingArea: cell.meeting_area,
    });
  };
  const generalQr = async () => {
    setGeneralQrOpen(true);
    await openQr("Trouver une cellule près de chez vous", `${window.location.origin}/cellules`, {
      subtitle: "Scannez pour choisir la cellule la plus proche",
    });
  };
  const downloadQrPoster = async () => {
    if (!qrUrl) return;
    setExportingPoster(true);
    try {
      const dataUrl = await generatePrintableQrPoster({
        title: qrTitle,
        subtitle: qrMeta.subtitle,
        churchName: payload?.churchName || "Poimén",
        schedule: "Chaque jeudi à partir de 19 h 00",
        url: qrUrl,
      });
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = generalQrOpen ? "affiche-qr-cellules.png" : `affiche-${qrTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      notify("Affiche prête à imprimer téléchargée.");
    } catch {
      notify("Impossible de créer l’affiche sur cet appareil.");
    } finally {
      setExportingPoster(false);
    }
  };
  const copyText = async (text: string, success: string) => {
    try { await navigator.clipboard.writeText(text); notify(success); } catch { notify("Copie impossible sur cet appareil."); }
  };

  // Cell CRUD
  const showCreateCell = () => { setEditingCellId(""); setCellForm(EMPTY_CELL); setCellDialog(true); };
  const showEditCell = (cell: Row) => {
    setEditingCellId(cell.id);
    setCellForm({
      name: cell.name || "",
      description: cell.description || "",
      city: cell.city || "",
      meetingArea: cell.meeting_area || "",
      meetingAddress: cell.meeting_address || "",
      meetingDay: cell.meeting_day || "Jeudi",
      meetingTime: (cell.meeting_time || "19:00").slice(0, 5),
      latitude: cell.latitude == null ? "" : String(cell.latitude),
      longitude: cell.longitude == null ? "" : String(cell.longitude),
      targetCapacity: String(cell.target_capacity || DEFAULT_CELL_CAPACITY),
      hostName: cell.host_name || "",
    });
    setCellDialog(true);
  };
  const saveCell = async () => {
    if (!churchId || previewPayload) { setCellDialog(false); return; }
    setSaving(true);
    const input = {
      ...cellForm,
      latitude: cellForm.latitude ? Number(cellForm.latitude) : null,
      longitude: cellForm.longitude ? Number(cellForm.longitude) : null,
      targetCapacity: cellForm.targetCapacity ? Number(cellForm.targetCapacity) : DEFAULT_CELL_CAPACITY,
      hostName: cellForm.hostName,
    };
    const result = editingCellId ? await updateHouseCell(churchId, editingCellId, input) : await createHouseCell(churchId, input);
    setSaving(false);
    if (!result.success) { notify(result.error || "La cellule n’a pas été enregistrée."); return; }
    setCellDialog(false);
    notify(editingCellId ? "Cellule mise à jour." : "Cellule créée ! Vous pouvez maintenant nommer son pilote.");
    if (result.cell?.id) setCellId(result.cell.id);
    await refresh();
  };
  const toggleArchiveCell = async (cell: Row, archived: boolean) => {
    if (!churchId || previewPayload) return;
    setSaving(true);
    const result = await archiveHouseCell(churchId, cell.id, archived);
    setSaving(false);
    if (!result.success) { notify(result.error || "Action impossible."); return; }
    notify(archived ? `Cellule « ${cell.name} » archivée.` : `Cellule « ${cell.name} » réactivée.`);
    if (!archived) { setCellFilter("all"); setCellId(cell.id); }
    await refresh();
  };
  const removeCell = async () => {
    if (!deleteTarget || previewPayload) { setDeleteTarget(null); return; }
    setSaving(true);
    const result = await deleteHouseCell(churchId, deleteTarget.id);
    setSaving(false);
    if (!result.success) { notify(result.error || "La cellule n’a pas pu être supprimée."); return; }
    setDeleteTarget(null);
    setCellId("");
    setTab("cells");
    notify("Cellule supprimée.");
    await refresh();
  };
  const locateMeetingPoint = () => {
    if (!navigator.geolocation) { notify("La localisation n’est pas disponible sur cet appareil."); return; }
    navigator.geolocation.getCurrentPosition(
      position => setCellForm(current => ({ ...current, latitude: position.coords.latitude.toFixed(2), longitude: position.coords.longitude.toFixed(2) })),
      () => notify("Position indisponible. Essayez « Localiser automatiquement »."),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  };
  const geocodeFromLocality = async () => {
    const query = [cellForm.meetingArea, cellForm.city, payload?.churchCountry || ""].map(s => s.trim()).filter(Boolean).join(", ");
    if (query.length < 2) { notify("Indiquez d’abord la commune ou le quartier."); return; }
    setGeocodingCell(true);
    try {
      const localMatch = belgianLocality(cellForm.meetingArea) || belgianLocality(cellForm.city);
      if (localMatch && !cellForm.meetingArea.trim()) {
        setCellForm(cur => ({ ...cur, latitude: localMatch.latitude.toFixed(2), longitude: localMatch.longitude.toFixed(2) }));
        notify(`Zone repérée : ${localMatch.label}.`);
        return;
      }
      const params = new URLSearchParams({ q: query, limit: "3", lang: "fr" });
      if (localMatch) { params.set("lat", String(localMatch.latitude)); params.set("lon", String(localMatch.longitude)); }
      const resp = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, { cache: "no-store", referrerPolicy: "no-referrer" });
      if (resp.ok) {
        const matches = addressMatches((await resp.json()).features);
        if (matches[0]) {
          setCellForm(cur => ({ ...cur, latitude: matches[0].latitude.toFixed(2), longitude: matches[0].longitude.toFixed(2) }));
          notify(`Zone repérée : ${matches[0].label}.`);
          return;
        }
      }
      if (localMatch) {
        setCellForm(cur => ({ ...cur, latitude: localMatch.latitude.toFixed(2), longitude: localMatch.longitude.toFixed(2) }));
        notify(`Zone repérée : ${localMatch.label}.`);
        return;
      }
      notify("Zone non trouvée automatiquement. Vérifiez l’orthographe de la commune.");
    } catch {
      const localMatch = belgianLocality(cellForm.meetingArea) || belgianLocality(cellForm.city);
      if (localMatch) {
        setCellForm(cur => ({ ...cur, latitude: localMatch.latitude.toFixed(2), longitude: localMatch.longitude.toFixed(2) }));
        notify(`Zone repérée : ${localMatch.label}.`);
      } else {
        notify("Recherche géographique indisponible pour le moment.");
      }
    } finally {
      setGeocodingCell(false);
    }
  };

  // Staff CRUD
  const openStaff = (role: "pilote" | "copilote") => {
    setStaffRole(role);
    setStaffForm({ firstName: "", lastName: "", email: "", password: generateSecureCellPassword(14) });
    setShowStaffPassword(true);
    setStaffDialog(true);
  };
  const closeStaff = () => {
    setStaffDialog(false);
    setStaffForm({ firstName: "", lastName: "", email: "", password: "" });
  };
  const saveStaff = async () => {
    if (!activeCell || !staffForm.firstName.trim() || !staffForm.lastName.trim() || !staffForm.email.trim() || !staffForm.password || previewPayload) return;
    setSaving(true);
    const submitted = { ...staffForm };
    const result = await createHouseCellStaffAccount(churchId, activeCell.id, staffRole, submitted);
    setSaving(false);
    if (!result.success) { notify(result.error || "Affectation impossible."); return; }
    closeStaff();
    if (result.createdAuthUser || result.recoveredAuthUser) {
      setCreatedCredentials({
        firstName: submitted.firstName.trim(),
        role: staffRole,
        cellName: activeCell.name,
        email: submitted.email.trim().toLowerCase(),
        password: submitted.password,
      });
    } else {
      notify(`${submitted.firstName} a été ajouté(e) à « ${activeCell.name} » (son mot de passe existant reste inchangé).`);
    }
    await refresh();
  };
  const confirmRemoveStaff = async () => {
    if (!activeCell || !removeStaffTarget || previewPayload) { setRemoveStaffTarget(null); return; }
    setSaving(true);
    const res = await removeHouseCellStaff(churchId, activeCell.id, removeStaffTarget.id);
    setSaving(false);
    if (!res.success) { notify(res.error || "Impossible de retirer cette personne."); return; }
    setRemoveStaffTarget(null);
    notify("Personne retirée de l’équipe.");
    await refresh();
  };
  const confirmResetStaffPassword = async () => {
    if (!activeCell || !resetPasswordTarget || resetPasswordValue.length < 12 || previewPayload) return;
    setSaving(true);
    const target = resetPasswordTarget;
    const pwd = resetPasswordValue;
    const res = await resetHouseCellStaffPassword(churchId, activeCell.id, target.id, pwd);
    setSaving(false);
    if (!res.success) { notify(res.error || "La réinitialisation a échoué."); return; }
    setResetPasswordTarget(null);
    setResetPasswordValue("");
    setCreatedCredentials({
      firstName: String(target.profiles?.display_name || "").split(/\s+/)[0] || "Collaborateur",
      role: target.role === "pilote" ? "pilote" : "copilote",
      cellName: activeCell.name,
      email: target.profiles?.email || "",
      password: pwd,
      isReset: true,
    });
  };

  // Member CRUD
  const saveMember = async () => {
    if (!activeCell || !canOperateCell(activeCell.id) || previewPayload) { setMemberDialog(false); return; }
    setSaving(true);
    const result = await addHouseCellMember(churchId, activeCell.id, memberForm);
    setSaving(false);
    if (!result.success) { notify(result.error || "La personne n’a pas été ajoutée."); return; }
    setMemberDialog(false);
    setMemberForm({ firstName: "", lastName: "", email: "", phone: "", comments: "" });
    notify("Personne ajoutée. Vous pouvez confirmer son intégration dans « Demandes ».");
    await refresh();
  };
  const openEditMember = (member: Row) => {
    setEditingMember(member);
    setEditMemberForm({
      firstName: member.first_name || "",
      lastName: member.last_name || "",
      email: member.email || "",
      phone: member.phone || "",
      comments: member.comments || "",
      status: member.status || "active",
      reason: member.status_reason || "",
      targetCellId: member.transferred_to_cell_id || "",
    });
  };
  const saveEditMember = async () => {
    if (!editingMember || !canOperateCell(editingMember.cell_id) || previewPayload) { setEditingMember(null); return; }
    setSaving(true);
    const res = await updateHouseCellMember(churchId, editingMember.cell_id, editingMember.id, {
      firstName: editMemberForm.firstName,
      lastName: editMemberForm.lastName,
      email: editMemberForm.email,
      phone: editMemberForm.phone,
      comments: editMemberForm.comments,
      status: editMemberForm.status as any,
      reason: editMemberForm.reason,
      targetCellId: editMemberForm.status === "transferred" && editMemberForm.targetCellId ? editMemberForm.targetCellId : undefined,
    });
    setSaving(false);
    if (!res.success) { notify(res.error || "Impossible d’enregistrer cette fiche."); return; }
    setEditingMember(null);
    notify(res.transferredToName ? `Membre transféré vers « ${res.transferredToName} ».` : "Fiche mise à jour.");
    await refresh();
  };

  // Requests actions (1-click accept / contact / other)
  const recordDecision = async (
    member: Row,
    status: "active" | "contacting" | "pending" | "not_joined" | "declined" | "transferred",
    reason = "",
    targetCellId = "",
  ) => {
    if (!canOperateCell(member.cell_id) || previewPayload) return;
    setSaving(true);
    const result = await updateHouseCellMember(churchId, member.cell_id, member.id, {
      status,
      reason,
      ...(status === "transferred" && targetCellId ? { targetCellId } : {}),
    });
    setSaving(false);
    if (!result.success) { notify(result.error || "La décision n’a pas été enregistrée."); return; }
    setOpenOtherDecisionId(null);
    notify(
      result.transferredToName
        ? `${member.first_name} a été orienté(e) vers « ${result.transferredToName} ».`
        : status === "active"
          ? `${member.first_name} fait maintenant partie de la cellule !`
          : status === "contacting"
            ? `${member.first_name} est marqué(e) « Contact en cours ».`
            : status === "pending"
              ? "Demande réouverte."
              : "Décision enregistrée.",
    );
    await refresh();
  };

  // Repeated absence follow-up
  const submitFollowup = async (member: Row) => {
    if (!canOperateCell(member.cell_id) || previewPayload) { setFollowupMemberId(null); return; }
    setSaving(true);
    const res = await recordHouseCellFollowup(churchId, member.cell_id, member.id, followupNote);
    setSaving(false);
    if (!res.success) { notify(res.error || "Impossible d’enregistrer."); return; }
    setFollowupMemberId(null);
    setFollowupNote("");
    notify(`C’est noté pour ${member.first_name}.`);
    await refresh(true);
  };

  // Meetings & optimistic attendance
  const createMeeting = async () => {
    if (!attendanceCell || !canOperateCell(attendanceCell.id) || previewPayload) return;
    const existing = attendanceMeetings.find(meeting => meeting.meeting_date === meetingDate);
    if (existing) { setSelectedMeetingId(existing.id); return; }
    setSaving(true);
    const result = await createHouseCellMeeting(churchId, attendanceCell.id, { date: meetingDate });
    setSaving(false);
    if (!result.success) { notify(result.error || "Rencontre non créée."); return; }
    setSelectedMeetingId(result.meeting.id);
    notify("La feuille d’appel est prête.");
    await refresh(true);
  };

  const patchMeetingMeta = async (patch: { title?: string; notes?: string; held?: boolean; visitorCount?: number }, feedbackMsg?: string) => {
    if (!attendanceCell || !selectedMeeting || !canOperateCell(attendanceCell.id)) return;
    const prevMeetings = meetings;
    setPayload(cur => cur ? {
      ...cur,
      meetings: (cur.meetings || []).map((m: Row) =>
        m.id === selectedMeeting.id
          ? {
            ...m,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            ...(patch.held !== undefined ? { held: patch.held } : {}),
            ...(patch.visitorCount !== undefined ? { visitor_count: patch.visitorCount } : {}),
          }
          : m,
      ),
    } : cur);
    if (previewPayload) { if (feedbackMsg) notify(feedbackMsg); return; }
    const res = await updateHouseCellMeeting(churchId, attendanceCell.id, selectedMeeting.id, patch);
    if (!res.success) {
      setPayload(cur => cur ? { ...cur, meetings: prevMeetings } : cur);
      notify(res.error || "Mise à jour impossible.");
      return;
    }
    if (feedbackMsg) notify(feedbackMsg);
  };

  const confirmDeleteMeeting = async () => {
    if (!attendanceCell || !deleteMeetingTarget || previewPayload) { setDeleteMeetingTarget(null); return; }
    setSaving(true);
    const res = await deleteHouseCellMeeting(churchId, attendanceCell.id, deleteMeetingTarget.id);
    setSaving(false);
    if (!res.success) { notify(res.error || "Impossible de supprimer cette feuille."); return; }
    setDeleteMeetingTarget(null);
    setSelectedMeetingId("");
    notify("Feuille supprimée.");
    await refresh(true);
  };

  const recordAttendance = async (member: Row, status: "present" | "absent" | "excused" | "not_reported", comment?: string) => {
    if (!attendanceCell || !selectedMeeting || !canOperateCell(attendanceCell.id)) return false;
    const commentKey = attendanceKey(selectedMeeting.id, member.id);
    const savedRow = attendanceFor.get(commentKey);
    const nextComment = comment !== undefined ? comment : attendanceComments[commentKey] ?? savedRow?.comment ?? "";
    const prevAttendance = payload?.attendance || [];

    setPayload(cur => {
      if (!cur) return cur;
      const list: Row[] = [...(cur.attendance || [])];
      const idx = list.findIndex(r => r.meeting_id === selectedMeeting.id && r.member_id === member.id);
      const nextRow = { ...(idx >= 0 ? list[idx] : {}), meeting_id: selectedMeeting.id, member_id: member.id, status, comment: nextComment || null };
      if (idx >= 0) list[idx] = nextRow;
      else list.push(nextRow);
      return { ...cur, attendance: list };
    });
    if (previewPayload) return true;

    setPendingMemberSaves(cur => ({ ...cur, [member.id]: true }));
    const result = await updateHouseCellAttendance(churchId, attendanceCell.id, selectedMeeting.id, member.id, status, nextComment);
    setPendingMemberSaves(cur => {
      const next = { ...cur };
      delete next[member.id];
      return next;
    });
    if (!result.success) {
      setPayload(cur => cur ? { ...cur, attendance: prevAttendance } : cur);
      notify(result.error || "Présence non enregistrée.");
      return false;
    }
    return true;
  };

  const saveAttendanceComment = async (member: Row) => {
    if (!selectedMeeting) return;
    const key = attendanceKey(selectedMeeting.id, member.id);
    const row = attendanceFor.get(key);
    const saved = await recordAttendance(member, (row?.status || "not_reported") as any, attendanceComments[key] ?? row?.comment ?? "");
    if (saved) {
      setAttendanceNoteMemberId(null);
      notify("Note enregistrée.");
    }
  };

  const updateAllAttendance = async (status: "present" | "not_reported") => {
    if (!attendanceCell || !selectedMeeting || !canOperateCell(attendanceCell.id)) return;
    const entries = attendanceCellMembers.map(member => {
      const row = attendanceFor.get(attendanceKey(selectedMeeting.id, member.id));
      return { memberId: member.id, status, comment: row?.comment || "" };
    });
    const prevAttendance = payload?.attendance || [];

    setPayload(cur => {
      if (!cur) return cur;
      const map = new Map<string, Row>();
      for (const r of cur.attendance || []) map.set(attendanceKey(r.meeting_id, r.member_id), r);
      for (const e of entries) {
        const key = attendanceKey(selectedMeeting.id, e.memberId);
        map.set(key, { ...(map.get(key) || {}), meeting_id: selectedMeeting.id, member_id: e.memberId, status: e.status, comment: e.comment || null });
      }
      return { ...cur, attendance: [...map.values()] };
    });
    if (previewPayload) {
      notify(status === "present" ? "Tout le monde est marqué présent." : "La feuille est effacée.");
      return;
    }
    setSaving(true);
    const result = await bulkUpdateHouseCellAttendance(churchId, attendanceCell.id, selectedMeeting.id, entries);
    setSaving(false);
    if (!result.success) {
      setPayload(cur => cur ? { ...cur, attendance: prevAttendance } : cur);
      notify(result.error || "La feuille n’a pas pu être mise à jour.");
      return;
    }
    notify(status === "present" ? "Tout le monde est marqué présent." : "La feuille est remise à zéro.");
  };

  const attendanceStatusCount = (status: string) =>
    attendanceCellMembers.filter(member => (attendanceFor.get(attendanceKey(selectedMeeting?.id || "", member.id))?.status || "not_reported") === status).length;

  const filteredAttendanceMembers = attendanceCellMembers.filter(member => {
    const query = attendanceSearch.trim().toLocaleLowerCase("fr");
    const matchesSearch = !query || `${member.first_name} ${member.last_name} ${member.phone || ""}`.toLocaleLowerCase("fr").includes(query);
    const status = attendanceFor.get(attendanceKey(selectedMeeting?.id || "", member.id))?.status || "not_reported";
    return matchesSearch && (attendanceStatusFilter === "all" || status === attendanceStatusFilter);
  });

  const tabs: { id: MainTab; label: string; count?: number }[] = [
    { id: "overview", label: "Accueil" },
    { id: "cells", label: isPilotWorkspace ? "Ma cellule" : "Cellules", count: isPilotWorkspace ? undefined : cells.length },
    { id: "requests", label: "Demandes", count: pendingRequests.length },
    { id: "attendance", label: isPilotWorkspace ? "Pointage" : "Présences" },
  ];

  if (loading && !payload) {
    return <main className={styles.loading}><LoaderCircle className={styles.spin} size={24} />Chargement de vos cellules…</main>;
  }
  if (!churchId || !payload) {
    return (
      <main className={styles.page}>
        <div className={styles.empty}>
          <Users size={30} />
          <h1>Espace Cellules indisponible</h1>
          <p>Vérifiez que votre compte est bien relié à une cellule de maison, puis reconnectez-vous.</p>
        </div>
      </main>
    );
  }

  const activeHealth = activeCell ? healthByCell.get(activeCell.id) : undefined;
  const otherCellsForTransfer = cells.filter(c => c.id !== editingMember?.cell_id);

  // Clean full view for Monthly Report (keeps main nav strictly at 4 tabs!)
  if (reportOpen) {
    return (
      <main className={`${styles.page} ${isPilotWorkspace ? styles.pilotPage : ""}`}>
        <header className={styles.pageHeader}>
          <div>
            <button type="button" className={styles.textButton} onClick={() => changeTab(tab)}>
              <ArrowLeft size={16} /> Retour aux cellules
            </button>
            <h1>Bilan du mois</h1>
            <p>Suivez facilement la présence des jeudis et téléchargez votre récapitulatif.</p>
          </div>
        </header>
        <CellulesMonthlyReport
          churchName={payload.churchName || "Église"}
          cells={cells}
          members={members}
          meetings={meetings}
          attendance={attendance}
          month={reportMonth}
          onMonthChange={setReportMonth}
          onOpenCell={id => changeTab("cells", id)}
          onNotify={notify}
        />
      </main>
    );
  }

  return (
    <main className={`${styles.page} ${isPilotWorkspace ? styles.pilotPage : ""}`}>
      <header className={styles.pageHeader}>
        <div>
          <span className={styles.eyebrow}>{payload.churchName} · {isPilotWorkspace ? "MA CELLULE" : "CELLULES DE MAISON"}</span>
          <h1>{isPilotWorkspace ? `${activeCell?.name || "Ma cellule"}` : "Cellules de maison"}</h1>
          <p>
            {isPilotWorkspace
              ? `${pilotFirstName ? `Bonjour ${pilotFirstName}. ` : ""}Gérez simplement vos membres, vos demandes et l’appel du jeudi.`
              : isResponsable
                ? "Consultez vos cellules, répondez aux besoins et suivez les présences du jeudi."
                : "Retrouvez vos membres, les nouvelles demandes et l’appel du jeudi."}
          </p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.secondaryButton} onClick={openReport}>
            <BarChart3 size={17} /> Bilan du mois
          </button>
          {!isPilotWorkspace && (
            <button type="button" className={styles.secondaryButton} onClick={() => void generalQr()}>
              <QrCode size={17} /> QR d’inscription
            </button>
          )}
          {isResponsable && (
            <button type="button" className={styles.primaryButton} onClick={showCreateCell}>
              <Plus size={18} /> Nouvelle cellule
            </button>
          )}
        </div>
      </header>

      {/* Hero chaleureux et évident pour le Pilote / Copilote */}
      {tab === "overview" && (isPilotWorkspace || isCopilotWorkspace) && activeCell && (
        <section className={styles.pilotHero}>
          <div className={styles.pilotHeroCopy}>
            <span className={styles.pilotHeroLabel}><CalendarDays size={16} /> PROCHAINE RENCONTRE</span>
            <h2>Jeudi {dateLabel(upcomingThursday)} à 19 h</h2>
            <p>{activeCell.name}</p>
            <div className={styles.pilotHeroMeta}>
              <span><MapPin size={15} /> {[activeCell.meeting_area, activeCell.city].filter(Boolean).join(", ") || "Lieu à préciser"}</span>
              <span><Users size={15} /> {activeCellActiveMembers.length} membre{activeCellActiveMembers.length > 1 ? "s" : ""}</span>
              <span className={upcomingThursdayMeeting ? styles.heroStatusReady : styles.heroStatusTodo}>
                {upcomingThursdayMeeting
                  ? upcomingThursdayMeeting.held === false
                    ? "Pas de rencontre ce jeudi"
                    : `Appel en cours · ${upcomingThursdayPointedCount} sur ${activeCellActiveMembers.length}`
                  : "Prêt à faire l’appel"}
              </span>
            </div>
          </div>
          <div className={styles.pilotHeroActions}>
            <button
              type="button"
              className={styles.greenButton}
              onClick={() => {
                setAttendanceFilterCell(activeCell.id);
                setMeetingDate(upcomingThursday);
                setSelectedMeetingId(upcomingThursdayMeeting?.id || "new");
                changeTab("attendance", activeCell.id);
              }}
            >
              <Check size={18} /> {upcomingThursdayMeeting ? "Continuer l’appel" : "Faire l’appel de jeudi"}
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => changeTab("requests", activeCell.id)}>
              Voir les demandes <span className={styles.pilotBadgeCount}>{pendingRequests.length}</span>
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => void cellQr(activeCell)}>
              <QrCode size={16} /> Inviter (QR code)
            </button>
          </div>
        </section>
      )}

      {/* 4 onglets clairs (4 colonnes desktop · 2×2 symétrique mobile) */}
      <nav className={styles.tabs} aria-label="Rubriques des cellules">
        {tabs.map(item => (
          <button
            key={item.id}
            type="button"
            aria-current={tab === item.id ? "page" : undefined}
            className={tab === item.id ? styles.tabActive : ""}
            onClick={() => changeTab(item.id)}
          >
            {item.label}
            {item.count !== undefined && <span>{item.count}</span>}
          </button>
        ))}
      </nav>

      {/* ══════════════════ 1. ACCUEIL ══════════════════ */}
      {tab === "overview" && (
        <section className={styles.content}>
          <div className={styles.statGrid}>
            <div className={styles.statCard}>
              <span>{isResponsable ? "Cellules actives" : "Rencontres ce mois"}</span>
              <strong>
                {isResponsable
                  ? cells.length
                  : monthHeldMeetings.filter(m => (isPilotWorkspace ? m.cell_id === activeCell?.id : true)).length}
              </strong>
              <small>
                {isResponsable
                  ? archivedCells.length ? `${archivedCells.length} archivée${archivedCells.length > 1 ? "s" : ""}` : "Dans votre église"
                  : "Jeudis enregistrés"}
              </small>
            </div>
            <div className={styles.statCard}>
              <span>Membres</span>
              <strong>{activeMembers.length}</strong>
              <small>Intégrés dans {isPilotWorkspace ? "votre cellule" : "les cellules"}</small>
            </div>
            <div className={`${styles.statCard} ${pendingRequests.length ? styles.statAlert : ""}`}>
              <span>Demandes en attente</span>
              <strong>{pendingRequests.length}</strong>
              <small>
                {overduePendingCount > 0
                  ? `${overduePendingCount} depuis plus de 3 jours`
                  : pendingRequests.length ? "À confirmer" : "Tout est à jour"}
              </small>
            </div>
            <div className={styles.statCard}>
              <span>Présence récente</span>
              <strong>{rollingAttendance.meetingCount > 0 ? `${rollingAttendance.rate}%` : "—"}</strong>
              <small>
                {rollingAttendance.meetingCount > 0
                  ? `Sur les ${rollingAttendance.meetingCount} dernière${rollingAttendance.meetingCount > 1 ? "s" : ""} rencontre${rollingAttendance.meetingCount > 1 ? "s" : ""}`
                  : "Pas encore de pointage"}
              </small>
            </div>
          </div>

          {!isPilotWorkspace && (
            <>
              <div className={styles.sectionHeader}>
                <div>
                  <span className={styles.eyebrow}>VOTRE ÉGLISE</span>
                  <h2>{isResponsable ? "Vos cellules" : "Mes cellules"}</h2>
                </div>
                <div className={styles.sectionHeaderRight}>
                  {cells.length > 0 && (
                    <div className={styles.viewToggle} role="group" aria-label="Mode d’affichage">
                      <button
                        type="button"
                        aria-pressed={overviewDisplay === "cards"}
                        className={overviewDisplay === "cards" ? styles.viewToggleActive : ""}
                        onClick={() => setOverviewDisplay("cards")}
                      >
                        <LayoutGrid size={15} /> Liste
                      </button>
                      <button
                        type="button"
                        aria-pressed={overviewDisplay === "map"}
                        className={overviewDisplay === "map" ? styles.viewToggleActive : ""}
                        onClick={() => setOverviewDisplay("map")}
                      >
                        <MapIcon size={15} /> Carte
                      </button>
                    </div>
                  )}
                  <button type="button" className={styles.textButton} onClick={() => changeTab("cells")}>
                    Tout gérer <ExternalLink size={15} />
                  </button>
                </div>
              </div>

              {cells.length === 0 ? (
                <div className={styles.emptyCard}>
                  <Users size={28} />
                  <strong>Aucune cellule pour le moment</strong>
                  <span>{isResponsable ? "Créez votre première cellule de maison pour commencer." : "Aucune cellule ne vous a encore été confiée."}</span>
                  {isResponsable && (
                    <button className={styles.primaryButton} type="button" onClick={showCreateCell}>
                      <Plus size={17} /> Créer une cellule
                    </button>
                  )}
                </div>
              ) : overviewDisplay === "map" ? (
                <CellulesMap
                  mode="dashboard"
                  cells={cells.map(c => {
                    const h = healthByCell.get(c.id);
                    return {
                      id: c.id,
                      name: c.name,
                      city: c.city,
                      meeting_area: c.meeting_area,
                      latitude: c.latitude,
                      longitude: c.longitude,
                      activeCount: h?.activeCount ?? 0,
                      capacity: h?.capacity ?? DEFAULT_CELL_CAPACITY,
                      pendingCount: h?.pendingCount ?? 0,
                      hasPilot: h?.hasPilot ?? false,
                    };
                  })}
                  onSelectCell={id => changeTab("cells", id)}
                />
              ) : (
                <div className={styles.cellGrid}>
                  {cells.map(cell => (
                    <CellCard
                      key={cell.id}
                      cell={cell}
                      health={healthByCell.get(cell.id)!}
                      staff={staff.filter(person => person.cell_id === cell.id)}
                      onOpen={() => changeTab("cells", cell.id)}
                      onQr={() => void cellQr(cell)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {pendingRequests.length > 0 && (
            <div className={styles.followupBlock}>
              <div className={styles.followupHeader}>
                <div>
                  <span className={styles.eyebrow}>NOUVELLES PERSONNES</span>
                  <h2>Souhaitent rejoindre une cellule</h2>
                </div>
                <button type="button" className={styles.textButton} onClick={() => changeTab("requests")}>
                  Tout voir ({pendingRequests.length})
                </button>
              </div>
              {pendingRequests.slice(0, 4).map(member => {
                const cell = cellById.get(member.cell_id);
                const overdue = (hoursSince(member.requested_at || member.created_at) ?? 0) >= OVERDUE_REQUEST_HOURS;
                const ageDays = daysSince(member.requested_at || member.created_at) ?? 0;
                const waUrl = member.phone
                  ? buildCellWhatsAppUrl(
                    member.phone,
                    buildWelcomeRequestWhatsAppMessage({
                      firstName: member.first_name,
                      cellName: cell?.name || "notre cellule",
                      nextThursday: upcomingThursday,
                      pilotFirstName: pilotFirstName || undefined,
                    }),
                  )
                  : "";
                return (
                  <div className={styles.followupRow} key={member.id}>
                    <span className={styles.avatar}>{initials(member.first_name, member.last_name)}</span>
                    <div className={styles.followupInfo}>
                      <strong>
                        {member.first_name} {member.last_name}
                        {overdue && <span className={styles.overdueChip}><Clock size={12} /> Il y a {ageDays} jours</span>}
                      </strong>
                      <small>{cell?.name} · {dateLabel(member.requested_at?.slice(0, 10))}</small>
                    </div>
                    <div className={styles.followupRowActions}>
                      {waUrl && (
                        <a href={waUrl} target="_blank" rel="noreferrer" className={styles.waPill}>
                          <MessageCircle size={15} /> WhatsApp
                        </a>
                      )}
                      <button
                        type="button"
                        className={styles.actionPill}
                        onClick={() => { setRequestFilterCell(member.cell_id); changeTab("requests", member.cell_id); }}
                      >
                        Répondre
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {membersToContact.length > 0 && (
            <div className={`${styles.followupBlock} ${styles.absenceBlock}`}>
              <span className={styles.eyebrow}>ACCOMPAGNEMENT</span>
              <h2>Prendre des nouvelles</h2>
              <p className={styles.followupSubtitle}>Membres absents lors de 2 des 3 dernières rencontres.</p>
              {membersToContact.slice(0, 6).map(item => {
                const { member, absencesCount, followedUpRecently, lastFollowupAt, lastFollowupNote } = item;
                const cell = cellById.get(member.cell_id);
                const waUrl = member.phone
                  ? buildCellWhatsAppUrl(
                    member.phone,
                    buildAbsenceCheckInWhatsAppMessage({ firstName: member.first_name, cellName: cell?.name || "la cellule" }),
                  )
                  : "";
                const noteOpen = followupMemberId === member.id;
                return (
                  <div className={styles.absenceRowWrap} key={member.id}>
                    <div className={styles.followupRow}>
                      <span className={styles.avatar}>{initials(member.first_name, member.last_name)}</span>
                      <div className={styles.followupInfo}>
                        <strong>
                          {member.first_name} {member.last_name}
                          <span className={styles.overdueChip}>Absent(e) {absencesCount} fois</span>
                          {followedUpRecently && <span className={styles.followedUpBadge}><Check size={12} /> Contacté le {dateLabel(lastFollowupAt || "")}</span>}
                        </strong>
                        <small>{cell?.name}{lastFollowupNote ? ` · ${lastFollowupNote}` : ""}</small>
                      </div>
                      <div className={styles.followupRowActions}>
                        {member.phone && (
                          <a href={`tel:${member.phone}`} className={styles.actionPill}>
                            <Phone size={15} /> Appeler
                          </a>
                        )}
                        {waUrl && (
                          <a href={waUrl} target="_blank" rel="noreferrer" className={styles.waPill}>
                            <MessageCircle size={15} /> WhatsApp
                          </a>
                        )}
                        {canOperateCell(member.cell_id) && (
                          <button
                            type="button"
                            className={styles.actionPill}
                            onClick={() => { setFollowupMemberId(noteOpen ? null : member.id); setFollowupNote(""); }}
                          >
                            {noteOpen ? "Fermer" : "J’ai appelé"}
                          </button>
                        )}
                      </div>
                    </div>
                    {noteOpen && (
                      <div className={styles.inlineFollowupForm}>
                        <input
                          value={followupNote}
                          onChange={e => setFollowupNote(e.target.value)}
                          placeholder="Une courte note (ex. En voyage, revient jeudi prochain)"
                          maxLength={400}
                        />
                        <button type="button" className={styles.primaryButton} disabled={saving} onClick={() => void submitFollowup(member)}>
                          <Check size={16} /> Enregistrer
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ══════════════════ 2. CELLULES / MA CELLULE ══════════════════ */}
      {tab === "cells" && (
        <section className={styles.content}>
          {!isPilotWorkspace && (
            <div className={styles.sectionHeader}>
              <div>
                <span className={styles.eyebrow}>CELLULES DE MAISON</span>
                <h2>{cells.length} cellule{cells.length > 1 ? "s" : ""}</h2>
              </div>
            </div>
          )}

          {/* Barre de recherche uniquement si utile (> 4 cellules ou présence d'archives) */}
          {!isPilotWorkspace && (cells.length > 4 || archivedCells.length > 0) && (
            <div className={styles.filterBar}>
              {cells.length > 4 && (
                <label className={styles.searchField}>
                  <Search size={17} />
                  <input
                    value={cellSearch}
                    onChange={e => setCellSearch(e.target.value)}
                    placeholder="Chercher une cellule ou une commune…"
                  />
                </label>
              )}
              {isResponsable && (
                <div className={styles.filterChips}>
                  {[
                    { id: "all", label: `Actives (${cells.length})` },
                    { id: "no_pilot", label: "Sans pilote" },
                    ...(archivedCells.length > 0 ? [{ id: "archived", label: `Archivées (${archivedCells.length})` }] : []),
                  ].map(chip => (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={cellFilter === chip.id}
                      className={cellFilter === chip.id ? styles.filterChipActive : ""}
                      onClick={() => setCellFilter(chip.id as typeof cellFilter)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {cellFilter === "archived" ? (
            archivedCells.length === 0 ? (
              <div className={styles.emptyCard}><strong>Aucune cellule archivée.</strong></div>
            ) : (
              <div className={styles.archivedList}>
                {archivedCells.map(cell => (
                  <div className={styles.archivedCard} key={cell.id}>
                    <div>
                      <span className={`${styles.statusPill} ${styles.statusInactive}`}>Archivée</span>
                      <h3>{cell.name}</h3>
                      <small>{[cell.meeting_area, cell.city].filter(Boolean).join(", ") || "Commune non précisée"}</small>
                    </div>
                    <div className={styles.archivedActions}>
                      <button type="button" className={styles.secondaryButton} disabled={saving} onClick={() => void toggleArchiveCell(cell, false)}>
                        <ArchiveRestore size={16} /> Réactiver
                      </button>
                      <button type="button" className={styles.deleteButton} disabled={saving} onClick={() => setDeleteTarget(cell)}>
                        <Trash2 size={16} /> Supprimer
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : cells.length === 0 ? (
            <div className={styles.emptyCard}><strong>Aucune cellule à afficher.</strong></div>
          ) : (
            <div className={`${styles.cellWorkspace} ${isPilotWorkspace ? styles.pilotCellWorkspace : ""}`}>
              {/* Sélecteur propre sur mobile/tablette */}
              {!isPilotWorkspace && filteredCellsList.length > 1 && (
                <div className={styles.mobileCellPicker}>
                  <div className={styles.pickerField}>
                    Choisir une cellule
                    <CustomSelect
                      ariaLabel="Choisir une cellule"
                      searchable={filteredCellsList.length > 6}
                      value={activeCell?.id || ""}
                      options={filteredCellsList.map(c => ({
                        value: c.id,
                        label: c.name,
                        sublabel: `${c.city || "Commune"} · ${healthByCell.get(c.id)?.activeCount ?? 0} membres`,
                      }))}
                      onChange={id => { setCellId(id); syncUrl("cells", id); }}
                    />
                  </div>
                </div>
              )}

              {/* Liste latérale sur grand écran */}
              <div className={styles.cellList}>
                {filteredCellsList.length === 0 ? (
                  <p className={styles.muted}>Aucune cellule trouvée.</p>
                ) : filteredCellsList.map(cell => {
                  const h = healthByCell.get(cell.id);
                  return (
                    <button
                      type="button"
                      key={cell.id}
                      className={`${styles.cellListItem} ${activeCell?.id === cell.id ? styles.cellSelected : ""}`}
                      onClick={() => { setCellId(cell.id); syncUrl("cells", cell.id); }}
                    >
                      <span className={styles.cellIcon}><Users size={18} /></span>
                      <span>
                        <strong>{cell.name}</strong>
                        <small>{cell.city} · {h?.activeCount ?? 0} membre{(h?.activeCount ?? 0) > 1 ? "s" : ""}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeCell && (
                <div className={`${styles.cellDetail} ${isPilotWorkspace || isActiveCellPilot ? styles.personalCellDetail : ""}`}>
                  {(isPilotWorkspace || isActiveCellPilot) && (
                    <div className={styles.personalCellRibbon}>
                      <span>VOTRE CELLULE</span>
                      <strong>{activeCellActiveMembers.length} membre{activeCellActiveMembers.length > 1 ? "s" : ""}</strong>
                    </div>
                  )}

                  <div className={styles.detailTop}>
                    <div>
                      <h2>{activeCell.name}</h2>
                      {activeCell.description && <p>{activeCell.description}</p>}
                    </div>
                    <div className={styles.detailButtons}>
                      {hasCellTeam(activeCell.id) && (
                        <button type="button" className={styles.secondaryButton} onClick={() => void cellQr(activeCell)}>
                          <QrCode size={17} /> QR code
                        </button>
                      )}
                      {isResponsable && (
                        <button type="button" className={styles.secondaryButton} onClick={() => showEditCell(activeCell)}>
                          <Pencil size={16} /> Modifier
                        </button>
                      )}
                      {(isResponsable || hasCellTeam(activeCell.id)) && (
                        <details className={styles.moreMenu}>
                          <summary aria-label="Plus d’actions"><MoreHorizontal size={18} /> Plus</summary>
                          <div className={styles.moreMenuList}>
                            {hasCellTeam(activeCell.id) && (
                              <button
                                type="button"
                                onClick={() => void copyText(`${window.location.origin}/cellules/${activeCell.public_code}`, "Lien d’inscription copié.")}
                              >
                                <Copy size={16} /> Copier le lien d’inscription
                              </button>
                            )}
                            {isResponsable && (
                              <>
                                <button type="button" disabled={saving} onClick={() => void toggleArchiveCell(activeCell, true)}>
                                  <Archive size={16} /> Archiver la cellule
                                </button>
                                <button type="button" className={styles.moreMenuDanger} onClick={() => setDeleteTarget(activeCell)}>
                                  <Trash2 size={16} /> Supprimer définitivement
                                </button>
                              </>
                            )}
                          </div>
                        </details>
                      )}
                    </div>
                  </div>

                  <div className={styles.locationLine}>
                    <span><MapPin size={17} /> {[activeCell.meeting_area, activeCell.city].filter(Boolean).join(", ") || "Lieu à préciser"}</span>
                    <span><CalendarDays size={17} /> Chaque jeudi à 19 h</span>
                    {activeCell.host_name && <span><Users size={16} /> Accueillie chez {activeCell.host_name}</span>}
                    {activeHealth?.readyToMultiply && (
                      <span className={styles.multiplyPill}><Sprout size={16} /> Grande cellule · prête à essaimer</span>
                    )}
                  </div>

                  {activeCell.meeting_address && (
                    <div className={styles.privateAddressBar}>
                      <div>
                        <span className={styles.eyebrow}>ADRESSE EXACTE · VISIBLE UNIQUEMENT PAR L’ÉQUIPE</span>
                        <strong>{activeCell.meeting_address}</strong>
                      </div>
                      <div className={styles.privateAddressActions}>
                        <button
                          type="button"
                          className={styles.actionPill}
                          onClick={() => void copyText(activeCell.meeting_address, "Adresse copiée.")}
                        >
                          <Copy size={15} /> Copier
                        </button>
                        <a
                          className={styles.actionPill}
                          href={buildGoogleMapsUrl(activeCell.meeting_address, activeCell.meeting_area, activeCell.city, activeCell.latitude, activeCell.longitude)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Navigation size={15} /> Itinéraire
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Équipe de la cellule */}
                  <div className={styles.detailSection}>
                    <div className={styles.memberSectionHeading}>
                      <div>
                        <span className={styles.eyebrow}>RESPONSABLES</span>
                        <h3>Équipe de la cellule</h3>
                      </div>
                    </div>

                    <div className={styles.staffList}>
                      {activeCellStaff.map(person => {
                        const canManageThisStaff = isResponsable || (isActiveCellPilot && person.role === "copilote");
                        const nameParts = String(person.profiles?.display_name || "").trim().split(/\s+/);
                        return (
                          <div key={person.id} className={styles.staffRow}>
                            <div className={styles.staffIdentity}>
                              <span className={styles.avatar}>{initials(nameParts[0] || "", nameParts[1] || "")}</span>
                              <div>
                                <strong>{person.profiles?.display_name || "Compte"}</strong>
                                <small>{person.role === "pilote" ? "Pilote de la cellule" : "Copilote"}{person.profiles?.email ? ` · ${person.profiles.email}` : ""}</small>
                              </div>
                            </div>
                            {canManageThisStaff && (
                              <div className={styles.staffRowActions}>
                                <button
                                  type="button"
                                  className={styles.actionPill}
                                  onClick={() => {
                                    setResetPasswordTarget(person);
                                    setResetPasswordValue(generateSecureCellPassword(14));
                                    setShowResetPassword(true);
                                  }}
                                >
                                  <KeyRound size={15} /> Mot de passe
                                </button>
                                <button type="button" className={styles.dangerPill} onClick={() => setRemoveStaffTarget(person)}>
                                  <UserMinus size={15} /> Retirer
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {!hasActivePilot(activeCell.id) && (
                        <span className={styles.unassigned}>Aucun pilote nommé pour le moment</span>
                      )}
                    </div>

                    <div className={styles.staffAddBar}>
                      {isResponsable && (
                        <button type="button" className={styles.secondaryButton} onClick={() => openStaff("pilote")}>
                          <Users size={16} /> {hasActivePilot(activeCell.id) ? "Changer le pilote" : "Nommer un pilote"}
                        </button>
                      )}
                      {(isResponsable || isActiveCellPilot) && (
                        <button type="button" className={styles.secondaryButton} onClick={() => openStaff("copilote")}>
                          <Plus size={16} /> Ajouter un copilote
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Membres de la cellule */}
                  <div className={styles.detailSection}>
                    <div className={styles.memberSectionHeading}>
                      <div>
                        <span className={styles.eyebrow}>MEMBRES</span>
                        <h3>{activeCellActiveMembers.length} membre{activeCellActiveMembers.length > 1 ? "s" : ""}</h3>
                      </div>
                      <div className={styles.memberHeaderControls}>
                        {canOperateActiveCell && (
                          <button type="button" className={styles.primaryButton} onClick={() => setMemberDialog(true)}>
                            <Plus size={17} /> Ajouter une personne
                          </button>
                        )}
                      </div>
                    </div>

                    {activeCellActiveMembers.length > 5 && (
                      <div className={styles.filterBar}>
                        <label className={styles.searchField}>
                          <Search size={17} />
                          <input
                            value={memberSearch}
                            onChange={e => setMemberSearch(e.target.value)}
                            placeholder="Chercher un membre par nom ou téléphone…"
                          />
                        </label>
                      </div>
                    )}

                    {activeCellActiveMembers.length === 0 ? (
                      <p className={styles.muted}>Aucun membre confirmé pour le moment.</p>
                    ) : filteredActiveCellMembers.length === 0 ? (
                      <p className={styles.muted}>Aucun membre trouvé pour « {memberSearch} ».</p>
                    ) : (
                      <div className={styles.memberGrid}>
                        {filteredActiveCellMembers.map(member => {
                          const recent = computeMemberRecentAttendance(member.id, activeCellMeetings, attendanceFor, 5);
                          const waChatUrl = member.phone ? buildCellWhatsAppUrl(member.phone, `Bonjour ${member.first_name},`) : "";
                          const waAddressUrl = member.phone
                            ? buildCellWhatsAppUrl(
                              member.phone,
                              buildAddressShareWhatsAppMessage({
                                firstName: member.first_name,
                                cellName: activeCell.name,
                                address: activeCell.meeting_address,
                                meetingArea: activeCell.meeting_area,
                                city: activeCell.city,
                                nextThursday: upcomingThursday,
                              }),
                            )
                            : "";
                          return (
                            <details className={styles.memberCard} key={member.id}>
                              <summary>
                                <span className={styles.avatar}>{initials(member.first_name, member.last_name)}</span>
                                <span className={styles.memberText}>
                                  <strong>{member.first_name} {member.last_name}</strong>
                                  <small>{member.phone || member.email || "Contact non renseigné"}</small>
                                </span>
                                {recent.dots.length > 0 && (
                                  <span className={styles.memberDots} title={recent.rate !== null ? `Présence récente : ${recent.rate}%` : "Derniers jeudis"}>
                                    {recent.dots.map((dot: MemberAttendanceDot) => (
                                      <i
                                        key={dot.meetingId}
                                        className={styles[`dot_${dot.status}`]}
                                        title={`${dateLabel(dot.meetingDate)} : ${CELL_ATTENDANCE_LABELS[dot.status]}`}
                                      />
                                    ))}
                                  </span>
                                )}
                                <ChevronDown size={17} style={{ color: "var(--cell-muted)", flexShrink: 0 }} />
                              </summary>
                              <div className={styles.memberPrivate}>
                                <div className={styles.memberActionRow}>
                                  {member.phone && (
                                    <a href={`tel:${member.phone}`} className={styles.actionPill}>
                                      <Phone size={15} /> Appeler
                                    </a>
                                  )}
                                  {waChatUrl && (
                                    <a href={waChatUrl} target="_blank" rel="noreferrer" className={styles.waPill}>
                                      <MessageCircle size={15} /> WhatsApp
                                    </a>
                                  )}
                                  {waAddressUrl && (activeCell.meeting_address || activeCell.meeting_area) && (
                                    <a href={waAddressUrl} target="_blank" rel="noreferrer" className={styles.actionPill}>
                                      <Navigation size={15} /> Envoyer l’adresse
                                    </a>
                                  )}
                                  {canOperateActiveCell && (
                                    <button type="button" className={styles.actionPill} onClick={() => openEditMember(member)}>
                                      <Pencil size={15} /> Modifier
                                    </button>
                                  )}
                                </div>
                                <div className={styles.memberMetaLine}>
                                  {member.email && <span>Email : {member.email}</span>}
                                  {member.joined_at && <span>· Arrivé(e) le {dateLabel(member.joined_at)}</span>}
                                </div>
                                {member.comments && <p>{member.comments}</p>}
                              </div>
                            </details>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Dernières rencontres */}
                  <div className={styles.detailSection}>
                    <div className={styles.memberSectionHeading}>
                      <div>
                        <span className={styles.eyebrow}>RENCONTRES</span>
                        <h3>Derniers jeudis</h3>
                      </div>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() => {
                          setAttendanceFilterCell(activeCell.id);
                          changeTab("attendance", activeCell.id);
                        }}
                      >
                        {canOperateActiveCell ? "Faire l’appel" : "Voir toutes les présences"}
                      </button>
                    </div>
                    {activeCellMeetings.slice(0, 5).map(meeting => {
                      const rows = attendance.filter(row => row.meeting_id === meeting.id);
                      const present = rows.filter(row => row.status === "present").length;
                      const visitors = Number(meeting.visitor_count) || 0;
                      return (
                        <button
                          type="button"
                          className={styles.meetingRowButton}
                          key={meeting.id}
                          onClick={() => {
                            setAttendanceFilterCell(activeCell.id);
                            setSelectedMeetingId(meeting.id);
                            setMeetingDate(meeting.meeting_date);
                            changeTab("attendance", activeCell.id);
                          }}
                        >
                          <span>{dateLabel(meeting.meeting_date)}</span>
                          <strong>{meeting.title}</strong>
                          <small className={meeting.held === false ? styles.meetingCancelledTag : ""}>
                            {meeting.held === false
                              ? "Pas de rencontre"
                              : `${present} présent${present > 1 ? "s" : ""}${visitors > 0 ? ` + ${visitors} visiteur${visitors > 1 ? "s" : ""}` : ""}`}
                          </small>
                          <ChevronRight size={17} />
                        </button>
                      );
                    })}
                    {activeCellMeetings.length === 0 && <p className={styles.muted}>Aucune rencontre enregistrée pour le moment.</p>}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ══════════════════ 3. DEMANDES ══════════════════ */}
      {tab === "requests" && (
        <section className={styles.content}>
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.eyebrow}>NOUVELLES PERSONNES</span>
              <h2>Demandes à traiter</h2>
            </div>
            <span className={styles.counter}>{pendingRequests.length} en attente</span>
          </div>

          {(cells.length > 1 || pendingRequests.length > 3) && (
            <div className={styles.filterBar}>
              {pendingRequests.length > 3 && (
                <label className={styles.searchField}>
                  <Search size={17} />
                  <input
                    value={requestSearch}
                    onChange={e => setRequestSearch(e.target.value)}
                    placeholder="Chercher une personne…"
                  />
                </label>
              )}
              {cells.length > 1 && (
                <div className={styles.requestCellSelect}>
                  <CustomSelect
                    ariaLabel="Filtrer par cellule"
                    value={requestFilterCell}
                    options={[
                      { value: "all", label: "Toutes les cellules" },
                      ...cells.map(c => ({ value: c.id, label: c.name })),
                    ]}
                    onChange={setRequestFilterCell}
                  />
                </div>
              )}
            </div>
          )}

          {filteredPendingRequests.length === 0 ? (
            <div className={styles.emptyCard}>
              <strong>Tout est à jour !</strong>
              <span>Les prochaines personnes souhaitant rejoindre une cellule apparaîtront ici.</span>
            </div>
          ) : (
            <div className={styles.requestList}>
              {filteredPendingRequests.map(member => (
                <RequestCard
                  key={member.id}
                  member={member}
                  cell={cellById.get(member.cell_id)}
                  otherCells={cells.filter(c => c.id !== member.cell_id)}
                  pilotFirstName={pilotFirstName}
                  nextThursday={upcomingThursday}
                  otherOpen={openOtherDecisionId === member.id}
                  onToggleOther={() => setOpenOtherDecisionId(cur => (cur === member.id ? null : member.id))}
                  otherValue={requestOutcomes[member.id] || { status: "not_joined", reason: "", targetCellId: "" }}
                  onOtherChange={val => setRequestOutcomes(cur => ({ ...cur, [member.id]: val }))}
                  onAccept={() => void recordDecision(member, "active")}
                  onMarkContacting={() => void recordDecision(member, "contacting")}
                  onSaveOther={() => {
                    const choice = requestOutcomes[member.id] || { status: "not_joined", reason: "", targetCellId: "" };
                    void recordDecision(member, choice.status as any, choice.reason, choice.targetCellId);
                  }}
                  canEdit={canOperateCell(member.cell_id)}
                  saving={saving}
                />
              ))}
            </div>
          )}

          {filteredResolvedRequests.length > 0 && (
            <details className={styles.historyDetails}>
              <summary>
                <span>Historique des demandes traitées ({filteredResolvedRequests.length})</span>
                <ChevronDown size={18} />
              </summary>
              <div className={styles.historyList}>
                {filteredResolvedRequests.slice(0, 40).map(member => {
                  const transferredDest = member.transferred_to_cell_id ? cellById.get(member.transferred_to_cell_id)?.name : null;
                  return (
                    <div className={styles.historyRow} key={member.id}>
                      <div>
                        <strong>{member.first_name} {member.last_name}</strong>
                        <small>
                          {cellById.get(member.cell_id)?.name}
                          {transferredDest ? ` → ${transferredDest}` : ""} · {dateLabel(member.reviewed_at?.slice(0, 10) || member.requested_at?.slice(0, 10))}
                        </small>
                      </div>
                      <span className={`${styles.statusPill} ${member.status === "inactive" ? styles.statusInactive : styles.statusPending}`}>
                        {CELL_STATUS_LABELS[member.status]}
                      </span>
                      {canOperateCell(member.cell_id) && (
                        <button
                          type="button"
                          className={styles.actionPill}
                          disabled={saving}
                          onClick={() => void recordDecision(member, "pending")}
                        >
                          <RotateCcw size={14} /> Réouvrir
                        </button>
                      )}
                      {member.status_reason && <p>Motif : {member.status_reason}</p>}
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          <div className={styles.processNote}>
            <strong>Comment ça marche :</strong>
            {isResponsable && !cells.some(c => canOperateCell(c.id))
              ? "Les pilotes confirment ici les nouvelles arrivées de leur cellule. Vous suivez l’avancement de toutes les demandes."
              : "Appelez ou écrivez à la personne, puis cliquez sur « Accepter dans la cellule » dès qu’elle vous rejoint."}
          </div>
        </section>
      )}

      {/* ══════════════════ 4. PRÉSENCES / POINTAGE ══════════════════ */}
      {tab === "attendance" && (
        <section className={styles.content}>
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.eyebrow}>APPEL DU JEUDI</span>
              <h2>Feuille de présence</h2>
            </div>
          </div>

          <div className={styles.attendanceControls}>
            {cells.length > 1 ? (
              <div className={styles.pickerField}>
                Cellule
                <CustomSelect
                  ariaLabel="Cellule"
                  searchable={cells.length > 6}
                  value={attendanceCell?.id || ""}
                  options={cells.map(cell => ({ value: cell.id, label: cell.name }))}
                  onChange={id => { setAttendanceFilterCell(id); setSelectedMeetingId(""); }}
                />
              </div>
            ) : (
              <div className={styles.attendanceCellIdentity}>
                <span className={styles.eyebrow}>CELLULE</span>
                <strong>{attendanceCell?.name || "Aucune cellule"}</strong>
              </div>
            )}

            <div className={styles.pickerField}>
              Feuilles déjà créées
              <CustomSelect
                ariaLabel="Feuilles déjà créées"
                value={selectedMeeting?.id || ""}
                disabled={!attendanceMeetings.length}
                placeholder={attendanceMeetings.length ? "Choisir un jeudi" : "Aucune feuille enregistrée"}
                options={attendanceMeetings.map(m => ({
                  value: m.id,
                  label: dateLabel(m.meeting_date),
                  sublabel: m.held === false ? "Pas de rencontre" : m.title,
                }))}
                onChange={id => {
                  setSelectedMeetingId(id);
                  const meeting = attendanceMeetings.find(m => m.id === id);
                  if (meeting) setMeetingDate(meeting.meeting_date);
                }}
              />
            </div>

            {canOperateCell(attendanceCell?.id) && (
              <>
                <button type="button" className={styles.dateTrigger} aria-haspopup="dialog" onClick={() => setCalendarOpen(true)}>
                  <CalendarDays size={22} />
                  <span><small>Choisir un jeudi</small><strong>Jeudi {dateLabel(meetingDate)}</strong></span>
                </button>
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void createMeeting()}
                  disabled={!attendanceCell || saving}
                >
                  <CalendarDays size={17} />
                  {attendanceMeetings.some(meeting => meeting.meeting_date === meetingDate) ? "Ouvrir la feuille" : "Préparer l’appel"}
                </button>
              </>
            )}
            {isResponsable && !canOperateCell(attendanceCell?.id) && (
              <span className={styles.readOnlyNotice}>Consultation seule · le pilote fait l’appel.</span>
            )}
          </div>

          {!selectedMeeting ? (
            <div className={styles.emptyCard}>
              <strong>Aucune feuille ouverte</strong>
              <span>{canOperateCell(attendanceCell?.id) ? "Choisissez un jeudi ci-dessus puis cliquez sur « Préparer l’appel »." : "Le pilote n’a pas encore créé de feuille pour cette cellule."}</span>
            </div>
          ) : (
            <div className={styles.attendancePanel}>
              <div className={styles.attendancePanelHeader}>
                <div>
                  <span className={styles.eyebrow}>{attendanceCell?.name}</span>
                  <h3>Jeudi {dateLabel(selectedMeeting.meeting_date)}</h3>
                </div>
                <div className={styles.attendanceHeaderRight}>
                  <span>{attendanceCellMembers.length} membre{attendanceCellMembers.length > 1 ? "s" : ""}</span>
                </div>
              </div>

              {selectedMeeting.held === false ? (
                <div className={styles.cancelledBanner} style={{ marginTop: 18 }}>
                  <strong>Pas de rencontre ce jeudi</strong>
                  <span>Ce jeudi n’est pas compté dans les absences.</span>
                  {canOperateCell(attendanceCell?.id) && (
                    <div style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => void patchMeetingMeta({ held: true }, "Rencontre réactivée.")}
                      >
                        Finalement, la rencontre a eu lieu
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className={styles.attendanceSummary}>
                    <div className={styles.summaryPresent}>
                      <strong>{attendanceStatusCount("present")}</strong>
                      <span>Présent{attendanceStatusCount("present") > 1 ? "s" : ""}{Number(selectedMeeting.visitor_count) > 0 ? ` (+${selectedMeeting.visitor_count} vis.)` : ""}</span>
                    </div>
                    <div className={styles.summaryAbsent}><strong>{attendanceStatusCount("absent")}</strong><span>Absent{attendanceStatusCount("absent") > 1 ? "s" : ""}</span></div>
                    <div className={styles.summaryExcused}><strong>{attendanceStatusCount("excused")}</strong><span>Excusé{attendanceStatusCount("excused") > 1 ? "s" : ""}</span></div>
                    <div className={styles.summaryPending}><strong>{attendanceStatusCount("not_reported")}</strong><span>À pointer</span></div>
                  </div>

                  {/* Détails de la rencontre : discret & repliable */}
                  <details className={styles.meetingDetailsDisclosure}>
                    <summary>
                      <span>
                        Thème : <strong>{selectedMeeting.title || "Rencontre de cellule"}</strong>
                        {Number(selectedMeeting.visitor_count) > 0 ? ` · ${selectedMeeting.visitor_count} visiteur${selectedMeeting.visitor_count > 1 ? "s" : ""}` : ""}
                      </span>
                      <span className={styles.meetingSummaryHint}>Détails, visiteurs & compte rendu ▾</span>
                    </summary>
                    <div className={styles.meetingDetailsBody}>
                      <div className={styles.meetingDetailsRow}>
                        <label className={styles.field} style={{ flex: "1 1 240px" }}>
                          Thème de la rencontre
                          <input
                            value={meetingTitleDraft}
                            disabled={!canOperateCell(attendanceCell?.id)}
                            onChange={e => setMeetingTitleDraft(e.target.value)}
                            onBlur={() => {
                              if (meetingTitleDraft.trim() && meetingTitleDraft.trim() !== (selectedMeeting.title || "")) {
                                void patchMeetingMeta({ title: meetingTitleDraft.trim() });
                              }
                            }}
                            placeholder="Ex. Étude biblique, temps de prière…"
                          />
                        </label>
                        <div className={styles.visitorStepper}>
                          <span>Visiteurs de passage</span>
                          <div>
                            <button
                              type="button"
                              aria-label="Retirer un visiteur"
                              disabled={!canOperateCell(attendanceCell?.id) || (Number(selectedMeeting.visitor_count) || 0) <= 0}
                              onClick={() => void patchMeetingMeta({ visitorCount: Math.max(0, (Number(selectedMeeting.visitor_count) || 0) - 1) })}
                            >
                              −
                            </button>
                            <strong>{Number(selectedMeeting.visitor_count) || 0}</strong>
                            <button
                              type="button"
                              aria-label="Ajouter un visiteur"
                              disabled={!canOperateCell(attendanceCell?.id)}
                              onClick={() => void patchMeetingMeta({ visitorCount: (Number(selectedMeeting.visitor_count) || 0) + 1 })}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      <label className={styles.wideField}>
                        Compte rendu ou sujets de prière (facultatif)
                        <textarea
                          rows={3}
                          value={meetingNotesDraft}
                          disabled={!canOperateCell(attendanceCell?.id)}
                          onChange={e => setMeetingNotesDraft(e.target.value)}
                          placeholder="Notez ici un résumé de la soirée ou un sujet de prière…"
                        />
                      </label>

                      {canOperateCell(attendanceCell?.id) && (
                        <div className={styles.meetingDetailsFooter}>
                          <button
                            type="button"
                            className={styles.primaryButton}
                            onClick={() => void patchMeetingMeta({ title: meetingTitleDraft.trim() || "Rencontre de cellule", notes: meetingNotesDraft }, "Détails enregistrés.")}
                          >
                            <Check size={16} /> Enregistrer les détails
                          </button>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            <button
                              type="button"
                              className={styles.actionPill}
                              onClick={() => void patchMeetingMeta({ held: false }, "Ce jeudi est marqué sans rencontre.")}
                            >
                              Pas de rencontre ce jeudi
                            </button>
                            <button
                              type="button"
                              className={styles.dangerPill}
                              onClick={() => setDeleteMeetingTarget(selectedMeeting)}
                            >
                              <Trash2 size={14} /> Supprimer cette feuille
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </details>

                  {/* Barre d'actions simple au-dessus des membres */}
                  <div className={styles.attendanceToolbar}>
                    {attendanceCellMembers.length > 6 && (
                      <label className={styles.searchField} style={{ maxWidth: 300 }}>
                        <Search size={17} />
                        <input value={attendanceSearch} onChange={event => setAttendanceSearch(event.target.value)} placeholder="Chercher un membre…" />
                      </label>
                    )}

                    <div className={styles.filterChips}>
                      {[
                        { value: "all", label: `Tous (${attendanceCellMembers.length})` },
                        { value: "not_reported", label: `À pointer (${attendanceStatusCount("not_reported")})` },
                        { value: "present", label: `Présents (${attendanceStatusCount("present")})` },
                        { value: "absent", label: `Absents (${attendanceStatusCount("absent")})` },
                      ].map(filter => (
                        <button
                          key={filter.value}
                          type="button"
                          className={attendanceStatusFilter === filter.value ? styles.filterChipActive : ""}
                          aria-pressed={attendanceStatusFilter === filter.value}
                          onClick={() => setAttendanceStatusFilter(filter.value as typeof attendanceStatusFilter)}
                        >
                          {filter.label}
                        </button>
                      ))}
                    </div>

                    {canOperateCell(attendanceCell?.id) && attendanceCellMembers.length > 0 && (
                      <div className={styles.attendanceBulkActions}>
                        <button type="button" className={styles.waPill} onClick={() => void updateAllAttendance("present")} disabled={saving}>
                          <Check size={15} /> Tout le monde présent
                        </button>
                        <button type="button" className={styles.actionPill} onClick={() => setResetOpen(true)} disabled={saving}>
                          Tout effacer
                        </button>
                      </div>
                    )}
                  </div>

                  {canOperateCell(attendanceCell?.id) && attendanceCellMembers.length > 0 && (
                    <p className={styles.attendanceHint}>Appuyez sur Présent, Absent ou Excusé. Appuyez une seconde fois sur un choix pour l’annuler.</p>
                  )}

                  {attendanceCellMembers.length === 0 ? (
                    <p className={styles.muted}>Aucun membre actif dans cette cellule.</p>
                  ) : filteredAttendanceMembers.length === 0 ? (
                    <div className={styles.noAttendanceMatches}>Aucun membre dans cette catégorie.</div>
                  ) : (
                    <div className={styles.attendanceCardGrid}>
                      {filteredAttendanceMembers.map(member => {
                        const commentKey = attendanceKey(selectedMeeting.id, member.id);
                        const row = attendanceFor.get(commentKey);
                        const status = row?.status || "not_reported";
                        return (
                          <AttendanceMemberCard
                            key={member.id}
                            member={member}
                            status={status}
                            comment={row?.comment || ""}
                            canEdit={canOperateCell(attendanceCell?.id)}
                            saving={Boolean(pendingMemberSaves[member.id])}
                            noteOpen={attendanceNoteMemberId === member.id}
                            noteValue={attendanceComments[commentKey] ?? row?.comment ?? ""}
                            onStatus={nextStatus => void recordAttendance(member, nextStatus, attendanceComments[commentKey] ?? row?.comment ?? "")}
                            onOpenNote={() => setAttendanceNoteMemberId(current => (current === member.id ? null : member.id))}
                            onNoteChange={value => setAttendanceComments(current => ({ ...current, [commentKey]: value }))}
                            onSaveNote={() => void saveAttendanceComment(member)}
                          />
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <p className={styles.privacyHint}>Les notes restent privées entre l’équipe de la cellule et le responsable.</p>
        </section>
      )}

      {/* ══════════════════ MODALES ══════════════════ */}
      {calendarOpen && (
        <ThursdayCalendar
          value={meetingDate}
          meetings={attendanceMeetings}
          onClose={() => setCalendarOpen(false)}
          onPick={date => {
            setMeetingDate(date);
            setSelectedMeetingId(attendanceMeetings.find(m => m.meeting_date === date)?.id || "new");
            setCalendarOpen(false);
          }}
        />
      )}

      {resetOpen && (
        <Dialog title="Tout effacer sur cette feuille ?" onClose={() => setResetOpen(false)}>
          <p className={styles.dialogIntro}>
            Tous les membres de <strong>{attendanceCell?.name}</strong> (jeudi {dateLabel(selectedMeeting?.meeting_date)}) repasseront à « À pointer ». Vos notes seront gardées.
          </p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setResetOpen(false)}>Annuler</button>
            <button type="button" className={styles.deleteButton} onClick={() => { setResetOpen(false); void updateAllAttendance("not_reported"); }}>
              Oui, tout effacer
            </button>
          </div>
        </Dialog>
      )}

      {deleteMeetingTarget && (
        <Dialog title="Supprimer cette feuille ?" onClose={() => { if (!saving) setDeleteMeetingTarget(null); }}>
          <p className={styles.dialogIntro}>
            La feuille du <strong>{dateLabel(deleteMeetingTarget.meeting_date)}</strong> sera définitivement supprimée.
          </p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setDeleteMeetingTarget(null)} disabled={saving}>Annuler</button>
            <button type="button" className={styles.deleteButton} onClick={() => void confirmDeleteMeeting()} disabled={saving}>
              <Trash2 size={16} /> {saving ? "Suppression…" : "Supprimer"}
            </button>
          </div>
        </Dialog>
      )}

      {cellDialog && (
        <Dialog title={editingCellId ? "Modifier la cellule" : "Nouvelle cellule"} onClose={() => setCellDialog(false)}>
          <div className={styles.formGrid}>
            <Field label="Nom de la cellule *" value={cellForm.name} onChange={value => setCellForm({ ...cellForm, name: value })} placeholder="Ex. Cellule Espérance" />
            <Field label="Commune *" value={cellForm.city} onChange={value => setCellForm({ ...cellForm, city: value })} placeholder="Ex. Ixelles" />
            <Field label="Quartier ou zone" value={cellForm.meetingArea} onChange={value => setCellForm({ ...cellForm, meetingArea: value })} placeholder="Ex. Flagey" />
            <Field label="Adresse exacte (privée)" value={cellForm.meetingAddress} onChange={value => setCellForm({ ...cellForm, meetingAddress: value })} placeholder="Visible uniquement par l’équipe" />
            <div className={styles.scheduleFixed}>
              <CalendarDays size={20} />
              <div><strong>Chaque jeudi à 19 h</strong><span>Horaire habituel des cellules de maison</span></div>
            </div>
            <label className={styles.wideField}>
              Présentation courte (facultatif)
              <textarea rows={3} value={cellForm.description} onChange={event => setCellForm({ ...cellForm, description: event.target.value })} placeholder="Ex. Ambiance conviviale, ouverte aux familles et aux jeunes…" />
            </label>

            <details className={styles.advancedOptions}>
              <summary>Plus d’options (carte, hôte, taille de la cellule)</summary>
              <div className={styles.advancedOptionsBody}>
                <Field label="Nom de l’hôte (si différent du pilote)" value={cellForm.hostName} onChange={value => setCellForm({ ...cellForm, hostName: value })} />
                <Field label="Taille souhaitée (membres)" type="number" value={cellForm.targetCapacity} onChange={value => setCellForm({ ...cellForm, targetCapacity: value })} placeholder="12" />
                <p className={styles.geoHint}>Position approximative sur la carte (arrondie au quartier pour protéger l’adresse privée) :</p>
                <div className={styles.geoButtons}>
                  <button type="button" className={styles.secondaryButton} onClick={() => void geocodeFromLocality()} disabled={geocodingCell}>
                    {geocodingCell ? <LoaderCircle className={styles.spin} size={16} /> : <Search size={16} />}
                    Localiser automatiquement
                  </button>
                  <button type="button" className={styles.secondaryButton} onClick={locateMeetingPoint}>
                    <MapPin size={16} /> Ma position actuelle
                  </button>
                </div>
                <Field label="Latitude" value={cellForm.latitude} onChange={value => setCellForm({ ...cellForm, latitude: value })} />
                <Field label="Longitude" value={cellForm.longitude} onChange={value => setCellForm({ ...cellForm, longitude: value })} />
              </div>
            </details>
          </div>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setCellDialog(false)}>Annuler</button>
            <button type="button" className={styles.primaryButton} onClick={() => void saveCell()} disabled={saving}>
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <Check size={16} />}
              {editingCellId ? "Enregistrer" : "Créer la cellule"}
            </button>
          </div>
        </Dialog>
      )}

      {staffDialog && (
        <Dialog title={staffRole === "pilote" ? (hasActivePilot(activeCell?.id) ? "Changer le pilote" : "Nommer un pilote") : "Ajouter un copilote"} onClose={closeStaff}>
          <p className={styles.dialogIntro}>
            Un mot de passe sécurisé est déjà proposé ci-dessous. Vous pourrez le copier en un clic à l’étape suivante pour l’envoyer en privé.
          </p>
          <div className={styles.formGrid}>
            <Field label="Prénom *" value={staffForm.firstName} onChange={value => setStaffForm({ ...staffForm, firstName: value })} />
            <Field label="Nom *" value={staffForm.lastName} onChange={value => setStaffForm({ ...staffForm, lastName: value })} />
            <Field label="Email *" type="email" value={staffForm.email} onChange={email => setStaffForm({ ...staffForm, email })} />
            <label className={styles.field}>
              Mot de passe * (12+ car.)
              <div className={styles.passwordInputRow}>
                <input
                  type={showStaffPassword ? "text" : "password"}
                  minLength={12}
                  value={staffForm.password}
                  onChange={event => setStaffForm({ ...staffForm, password: event.target.value })}
                />
                <button type="button" className={styles.inlineIconBtn} aria-label={showStaffPassword ? "Masquer" : "Afficher"} onClick={() => setShowStaffPassword(v => !v)}>
                  {showStaffPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
                <button
                  type="button"
                  className={styles.inlineIconBtn}
                  title="Proposer un autre mot de passe"
                  aria-label="Nouveau mot de passe"
                  onClick={() => setStaffForm(cur => ({ ...cur, password: generateSecureCellPassword(14) }))}
                >
                  <RefreshCw size={17} />
                </button>
              </div>
            </label>
          </div>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={closeStaff}>Annuler</button>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void saveStaff()}
              disabled={!staffForm.firstName.trim() || !staffForm.lastName.trim() || !staffForm.email.trim() || staffForm.password.length < 12 || saving}
            >
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <Check size={16} />}
              Valider
            </button>
          </div>
        </Dialog>
      )}

      {resetPasswordTarget && (
        <Dialog title="Nouveau mot de passe" onClose={() => { if (!saving) setResetPasswordTarget(null); }}>
          <p className={styles.dialogIntro}>
            Choisissez un nouveau mot de passe Cellules pour <strong>{resetPasswordTarget.profiles?.display_name || "cette personne"}</strong>.
          </p>
          <label className={styles.field}>
            Nouveau mot de passe (12+ car.)
            <div className={styles.passwordInputRow}>
              <input
                type={showResetPassword ? "text" : "password"}
                minLength={12}
                value={resetPasswordValue}
                onChange={e => setResetPasswordValue(e.target.value)}
              />
              <button type="button" className={styles.inlineIconBtn} onClick={() => setShowResetPassword(v => !v)} aria-label="Afficher ou masquer">
                {showResetPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <button type="button" className={styles.inlineIconBtn} onClick={() => setResetPasswordValue(generateSecureCellPassword(14))} aria-label="Nouveau mot de passe">
                <RefreshCw size={17} />
              </button>
            </div>
          </label>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setResetPasswordTarget(null)} disabled={saving}>Annuler</button>
            <button type="button" className={styles.primaryButton} onClick={() => void confirmResetStaffPassword()} disabled={saving || resetPasswordValue.length < 12}>
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <KeyRound size={16} />}
              Enregistrer
            </button>
          </div>
        </Dialog>
      )}

      {createdCredentials && (
        <Dialog title={createdCredentials.isReset ? "Nouveau mot de passe prêt" : "Accès prêt à envoyer"} onClose={() => setCreatedCredentials(null)}>
          <p className={styles.dialogIntro}>
            Copiez ces informations et envoyez-les en message privé. Par sécurité, le mot de passe ne sera plus affiché après fermeture.
          </p>
          <div className={styles.credentialsCard}>
            <div><span>Page de connexion</span><strong>{typeof window !== "undefined" ? `${window.location.origin}/cellules/connexion` : "/cellules/connexion"}</strong></div>
            <div><span>Email</span><strong>{createdCredentials.email}</strong></div>
            <div><span>Mot de passe</span><code>{createdCredentials.password}</code></div>
          </div>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/cellules/connexion` : "/cellules/connexion";
                void copyText(buildStaffCredentialsMessage({ ...createdCredentials, loginUrl }), "Message d’accès copié.");
              }}
            >
              <Copy size={16} /> Copier le message
            </button>
            <button type="button" className={styles.primaryButton} onClick={() => setCreatedCredentials(null)}>
              <Check size={16} /> Terminé
            </button>
          </div>
        </Dialog>
      )}

      {removeStaffTarget && (
        <Dialog title="Retirer de l’équipe ?" onClose={() => { if (!saving) setRemoveStaffTarget(null); }}>
          <p className={styles.dialogIntro}>
            Voulez-vous retirer <strong>{removeStaffTarget.profiles?.display_name || "cette personne"}</strong> de la cellule <strong>{activeCell?.name}</strong> ?
          </p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setRemoveStaffTarget(null)} disabled={saving}>Annuler</button>
            <button type="button" className={styles.deleteButton} onClick={() => void confirmRemoveStaff()} disabled={saving}>
              <UserMinus size={16} /> {saving ? "Retrait…" : "Oui, retirer"}
            </button>
          </div>
        </Dialog>
      )}

      {memberDialog && (
        <Dialog title={`Ajouter une personne · ${activeCell?.name || ""}`} onClose={() => setMemberDialog(false)}>
          <p className={styles.dialogIntro}>La personne apparaîtra dans « Demandes » afin que vous confirmiez son arrivée.</p>
          <div className={styles.formGrid}>
            <Field label="Prénom *" value={memberForm.firstName} onChange={value => setMemberForm({ ...memberForm, firstName: value })} />
            <Field label="Nom *" value={memberForm.lastName} onChange={value => setMemberForm({ ...memberForm, lastName: value })} />
            <Field label="Téléphone" value={memberForm.phone} onChange={value => setMemberForm({ ...memberForm, phone: value })} />
            <Field label="Email" type="email" value={memberForm.email} onChange={value => setMemberForm({ ...memberForm, email: value })} />
            <label className={styles.wideField}>
              Note (facultatif)
              <textarea rows={3} value={memberForm.comments} onChange={event => setMemberForm({ ...memberForm, comments: event.target.value })} />
            </label>
          </div>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setMemberDialog(false)}>Annuler</button>
            <button type="button" className={styles.primaryButton} onClick={() => void saveMember()} disabled={saving}>
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <Plus size={16} />} Ajouter
            </button>
          </div>
        </Dialog>
      )}

      {editingMember && (
        <Dialog title={`${editingMember.first_name} ${editingMember.last_name}`} onClose={() => { if (!saving) setEditingMember(null); }}>
          <div className={styles.formGrid}>
            <Field label="Prénom *" value={editMemberForm.firstName} onChange={v => setEditMemberForm({ ...editMemberForm, firstName: v })} />
            <Field label="Nom *" value={editMemberForm.lastName} onChange={v => setEditMemberForm({ ...editMemberForm, lastName: v })} />
            <Field label="Téléphone" value={editMemberForm.phone} onChange={v => setEditMemberForm({ ...editMemberForm, phone: v })} />
            <Field label="Email" type="email" value={editMemberForm.email} onChange={v => setEditMemberForm({ ...editMemberForm, email: v })} />
            <div className={styles.field}>
              Situation
              <CustomSelect
                ariaLabel="Situation du membre"
                value={editMemberForm.status}
                options={[
                  { value: "active", label: "Membre actif de la cellule" },
                  { value: "transferred", label: "Transférer vers une autre cellule" },
                  { value: "inactive", label: "Ne fait plus partie de la cellule" },
                ]}
                onChange={status => setEditMemberForm({ ...editMemberForm, status })}
              />
            </div>
            {editMemberForm.status === "transferred" && otherCellsForTransfer.length > 0 && (
              <div className={styles.field}>
                Nouvelle cellule
                <CustomSelect
                  ariaLabel="Nouvelle cellule"
                  placeholder="Choisir une cellule"
                  value={editMemberForm.targetCellId}
                  options={otherCellsForTransfer.map(c => ({ value: c.id, label: c.name, sublabel: c.city }))}
                  onChange={targetCellId => setEditMemberForm({ ...editMemberForm, targetCellId })}
                />
              </div>
            )}
            {(editMemberForm.status === "inactive" || editMemberForm.status === "transferred") && (
              <div className={styles.wideField}>
                Motif *
                <input
                  value={editMemberForm.reason}
                  onChange={e => setEditMemberForm({ ...editMemberForm, reason: e.target.value })}
                  placeholder="Ex. Déménagement plus proche d’une autre cellule"
                />
              </div>
            )}
            <label className={styles.wideField}>
              Notes privées
              <textarea rows={3} value={editMemberForm.comments} onChange={e => setEditMemberForm({ ...editMemberForm, comments: e.target.value })} />
            </label>
          </div>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setEditingMember(null)} disabled={saving}>Annuler</button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={saving || ((editMemberForm.status === "inactive" || editMemberForm.status === "transferred") && !editMemberForm.reason.trim())}
              onClick={() => void saveEditMember()}
            >
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <Check size={16} />} Enregistrer
            </button>
          </div>
        </Dialog>
      )}

      {deleteTarget && (
        <Dialog title="Supprimer définitivement ?" onClose={() => { if (!saving) setDeleteTarget(null); }}>
          <div className={styles.deleteCellSummary}>
            <span className={styles.deleteCellIcon}><Trash2 size={22} /></span>
            <div><span>Suppression définitive</span><strong>{deleteTarget.name}</strong></div>
          </div>
          <p className={styles.deleteCellWarning}>
            Tous les membres et présences de cette cellule seront effacés. Si vous préférez garder l’historique, choisissez plutôt « Archiver la cellule ».
          </p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={saving}>Garder</button>
            <button type="button" className={styles.deleteButton} onClick={() => void removeCell()} disabled={saving}>
              {saving ? <LoaderCircle className={styles.spin} size={16} /> : <Trash2 size={16} />}
              {saving ? "Suppression…" : "Supprimer définitivement"}
            </button>
          </div>
        </Dialog>
      )}

      {qrCode && (
        <Dialog title={qrTitle} onClose={() => { setQrCode(""); setQrUrl(""); setGeneralQrOpen(false); }}>
          <div className={styles.qrBox}>
            <img src={qrCode} alt={`QR code — ${qrTitle}`} />
            <p>Montrez ce code ou partagez le lien pour inviter quelqu’un.</p>
            <div className={styles.qrActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => void copyText(qrUrl, "Lien copié.")}>
                <Copy size={16} /> Copier le lien
              </button>
              <a
                className={styles.waPill}
                style={{ minHeight: 46, padding: "0 16px", fontSize: 14 }}
                href={`https://wa.me/?text=${encodeURIComponent(buildQrShareWhatsAppMessage({ title: qrTitle, url: qrUrl, city: qrMeta.city, meetingArea: qrMeta.meetingArea }))}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle size={16} /> Partager sur WhatsApp
              </a>
              <a className={styles.secondaryButton} href={qrCode} download={generalQrOpen ? "qr-general-cellules.png" : "qr-cellule.png"}>
                <Download size={16} /> Image QR
              </a>
              <button type="button" className={styles.primaryButton} onClick={() => void downloadQrPoster()} disabled={exportingPoster}>
                {exportingPoster ? <LoaderCircle className={styles.spin} size={16} /> : <FileImage size={16} />}
                Affiche à imprimer
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function CellCard({
  cell,
  health,
  staff,
  onOpen,
  onQr,
}: {
  cell: Row;
  health: CellHealthSummary;
  staff: Row[];
  onOpen: () => void;
  onQr: () => void;
}) {
  const pilot = staff.find(person => person.role === "pilote");
  const primaryNotice = !health.hasPilot
    ? { text: "Aucun pilote nommé", tone: "warn" as const }
    : health.overduePendingCount > 0
      ? { text: `${health.overduePendingCount} demande${health.overduePendingCount > 1 ? "s" : ""} attend${health.overduePendingCount > 1 ? "ent" : ""} depuis +3 jours`, tone: "warn" as const }
      : health.readyToMultiply
        ? { text: "Grande cellule · prête à essaimer", tone: "success" as const }
        : null;

  return (
    <article className={styles.cellCard}>
      <div className={styles.cellCardTop}>
        <span className={styles.cellIcon}><Users size={20} /></span>
        <span className={`${styles.statusPill} ${health.rollingMeetingCount > 0 ? styles.statusActive : styles.statusInactive}`}>
          {health.rollingMeetingCount > 0 ? `${health.rollingRate}% présents` : "Active"}
        </span>
      </div>
      <h3>{cell.name}</h3>
      <p className={styles.cellLocation}>
        <MapPin size={15} />
        {[cell.meeting_area, cell.city].filter(Boolean).join(", ") || "Lieu à préciser"}
      </p>

      <div className={styles.cellMetrics}>
        <span><strong>{health.activeCount}</strong> membre{health.activeCount > 1 ? "s" : ""}</span>
        <span><strong>{health.pendingCount}</strong> demande{health.pendingCount > 1 ? "s" : ""}</span>
      </div>

      {pilot && (
        <div className={styles.cellPilot}>
          Pilote : {pilot.profiles?.display_name || "Compte"}
        </div>
      )}

      {primaryNotice && (
        <div className={`${styles.cellAlertBanner} ${primaryNotice.tone === "warn" ? styles.cellAlertWarn : styles.cellAlertSuccess}`}>
          {primaryNotice.text}
        </div>
      )}

      <div className={styles.cellActions}>
        <button type="button" className={styles.secondaryButton} onClick={onOpen}>Ouvrir</button>
        {health.hasTeam && (
          <button type="button" className={styles.secondaryButton} aria-label={`QR code de ${cell.name}`} onClick={onQr}>
            <QrCode size={17} /> QR
          </button>
        )}
      </div>
    </article>
  );
}

function AttendanceMemberCard({
  member,
  status,
  comment,
  canEdit,
  saving,
  noteOpen,
  noteValue,
  onStatus,
  onOpenNote,
  onNoteChange,
  onSaveNote,
}: {
  member: Row;
  status: string;
  comment: string;
  canEdit: boolean;
  saving: boolean;
  noteOpen: boolean;
  noteValue: string;
  onStatus: (status: "present" | "absent" | "excused" | "not_reported") => void;
  onOpenNote: () => void;
  onNoteChange: (value: string) => void;
  onSaveNote: () => void;
}) {
  const choices = [
    { value: "present", label: "Présent" },
    { value: "absent", label: "Absent" },
    { value: "excused", label: "Excusé" },
  ] as const;

  return (
    <article className={`${styles.attendanceCard} ${styles[`attendance_${status}`]}`}>
      <div className={styles.attendanceCardHeader}>
        <span className={styles.avatar}>{initials(member.first_name, member.last_name)}</span>
        <div className={styles.attendanceMemberIdentity}>
          <strong>{member.first_name} {member.last_name}</strong>
          {member.phone ? <a href={`tel:${member.phone}`}>{member.phone}</a> : member.email ? <a href={`mailto:${member.email}`}>{member.email}</a> : <span>Pas de contact</span>}
        </div>
        <span className={`${styles.attendanceStatusBadge} ${styles[`attendanceBadge_${status}`]}`}>
          {saving ? "…" : status === "not_reported" ? "À faire" : CELL_ATTENDANCE_LABELS[status]}
        </span>
      </div>

      {canEdit && (
        <div className={styles.attendanceStatusChoices} role="group" aria-label={`Présence de ${member.first_name} ${member.last_name}`}>
          {choices.map(option => {
            const active = status === option.value;
            return (
              <button
                key={option.value}
                type="button"
                className={active ? styles[`attendanceChoice_${option.value}`] : ""}
                aria-pressed={active}
                onClick={() => onStatus(active ? "not_reported" : option.value)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      )}

      {comment && <div className={styles.attendanceSavedNote}><MessageSquare size={15} /><span>{comment}</span></div>}

      {canEdit && (
        <div>
          <button type="button" className={styles.attendanceNoteToggle} onClick={onOpenNote} aria-expanded={noteOpen}>
            <MessageSquare size={15} /> {noteOpen ? "Fermer la note" : comment ? "Modifier la note" : "Ajouter une note"}
          </button>
          {noteOpen && (
            <div className={styles.attendanceNoteEditor}>
              <textarea rows={2} value={noteValue} onChange={event => onNoteChange(event.target.value)} placeholder="Ex. Malade, en déplacement…" />
              <button type="button" className={styles.secondaryButton} onClick={onSaveNote} disabled={saving}>Enregistrer la note</button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function RequestCard({
  member,
  cell,
  otherCells,
  pilotFirstName,
  nextThursday,
  otherOpen,
  onToggleOther,
  otherValue,
  onOtherChange,
  onAccept,
  onMarkContacting,
  onSaveOther,
  canEdit,
  saving,
}: {
  member: Row;
  cell?: Row;
  otherCells: Row[];
  pilotFirstName?: string;
  nextThursday: string;
  otherOpen: boolean;
  onToggleOther: () => void;
  otherValue: { status: string; reason: string; targetCellId: string };
  onOtherChange: (next: { status: string; reason: string; targetCellId: string }) => void;
  onAccept: () => void;
  onMarkContacting: () => void;
  onSaveOther: () => void;
  canEdit: boolean;
  saving: boolean;
}) {
  const ageDays = daysSince(member.requested_at || member.created_at) ?? 0;
  const overdue = (hoursSince(member.requested_at || member.created_at) ?? 0) >= OVERDUE_REQUEST_HOURS;
  const waUrl = member.phone
    ? buildCellWhatsAppUrl(
      member.phone,
      buildWelcomeRequestWhatsAppMessage({
        firstName: member.first_name,
        cellName: cell?.name || "notre cellule",
        nextThursday,
        pilotFirstName,
      }),
    )
    : "";

  return (
    <article className={`${styles.requestCard} ${overdue ? styles.requestCardOverdue : ""}`}>
      <div className={styles.requestIdentity}>
        <span className={styles.avatar}>{initials(member.first_name, member.last_name)}</span>
        <div>
          <h3>{member.first_name} {member.last_name}</h3>
          <span>
            {cell?.name || "Cellule"} · Demandé le {dateLabel(member.requested_at?.slice(0, 10))}
            {overdue && <strong className={styles.overdueInline}> · il y a {ageDays} jours</strong>}
          </span>
        </div>
        <span className={`${styles.statusPill} ${member.status === "contacting" ? styles.statusContacting : styles.statusPending}`}>
          {CELL_STATUS_LABELS[member.status]}
        </span>
      </div>

      <div className={styles.requestContacts}>
        {member.phone && (
          <a href={`tel:${member.phone}`} className={styles.actionPill}>
            <Phone size={15} /> {member.phone}
          </a>
        )}
        {waUrl && (
          <a href={waUrl} target="_blank" rel="noreferrer" className={styles.waPill}>
            <MessageCircle size={15} /> Écrire sur WhatsApp
          </a>
        )}
        {member.email && <a href={`mailto:${member.email}`} className={styles.actionPill}>{member.email}</a>}
        {member.source && CELL_SOURCE_LABELS[member.source] && (
          <span className={`${styles.sourceTag} ${member.source === "integration" ? styles.sourceIntegration : ""}`}>
            {member.source === "integration" && <Sparkles size={13} />} {CELL_SOURCE_LABELS[member.source]}
          </span>
        )}
      </div>

      {member.request_message && <blockquote>« {member.request_message} »</blockquote>}
      {member.comments && <p className={styles.internalNote}>Note : {member.comments}</p>}

      {canEdit ? (
        <>
          <div className={styles.requestQuickActions}>
            <button type="button" className={styles.greenButton} disabled={saving} onClick={onAccept}>
              <Check size={17} /> Accepter dans la cellule
            </button>
            {member.status !== "contacting" && (
              <button type="button" className={styles.secondaryButton} disabled={saving} onClick={onMarkContacting}>
                Contact en cours
              </button>
            )}
            <button type="button" className={styles.textButton} onClick={onToggleOther}>
              {otherOpen ? "Fermer" : "Autre décision…"}
            </button>
          </div>

          {otherOpen && (
            <div className={styles.requestOtherBox}>
              <div className={styles.field}>
                Décision
                <CustomSelect
                  ariaLabel="Autre décision"
                  value={otherValue.status}
                  options={[
                    { value: "not_joined", label: "N’a pas encore rejoint" },
                    { value: "transferred", label: "Orienter vers une autre cellule" },
                    { value: "declined", label: "Demande refusée" },
                  ]}
                  onChange={status => onOtherChange({ ...otherValue, status })}
                />
              </div>

              {otherValue.status === "transferred" && otherCells.length > 0 && (
                <div className={styles.field}>
                  Vers quelle cellule ?
                  <CustomSelect
                    ariaLabel="Cellule de destination"
                    placeholder="Choisir une cellule"
                    value={otherValue.targetCellId || ""}
                    options={otherCells.map(c => ({ value: c.id, label: c.name, sublabel: c.city }))}
                    onChange={targetCellId => onOtherChange({ ...otherValue, targetCellId })}
                  />
                </div>
              )}

              <label className={styles.wideField}>
                Motif (obligatoire)
                <input
                  value={otherValue.reason}
                  onChange={e => onOtherChange({ ...otherValue, reason: e.target.value })}
                  placeholder="Expliquez en quelques mots"
                />
              </label>

              <div className={styles.requestOtherFooter}>
                <button type="button" className={styles.secondaryButton} onClick={onToggleOther}>Annuler</button>
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={saving || !otherValue.reason.trim()}
                  onClick={onSaveOther}
                >
                  Enregistrer
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className={styles.muted}>Consultation seule · le pilote de cette cellule traite cette demande.</p>
      )}
    </article>
  );
}

function ThursdayCalendar({
  value,
  meetings,
  onClose,
  onPick,
}: {
  value: string;
  meetings: Row[];
  onClose: () => void;
  onPick: (date: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date(`${value.slice(0, 7)}-01T12:00:00`));
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1, 12));
  const monthName = month.toLocaleDateString("fr-BE", { month: "long", year: "numeric" });
  const offset = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <Dialog title="Choisir un jeudi" onClose={onClose}>
      <p className={styles.dialogIntro}>Sélectionnez un jeudi. Un point indique qu’une feuille existe déjà.</p>
      <div className={styles.monthNav}>
        <button type="button" aria-label="Mois précédent" onClick={() => shift(-1)}>‹</button>
        <strong aria-live="polite">{monthName}</strong>
        <button type="button" aria-label="Mois suivant" onClick={() => shift(1)}>›</button>
      </div>
      <div className={styles.monthGrid}>
        {["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map(label => <b key={label}>{label}</b>)}
        {Array.from({ length: offset }, (_, i) => <span key={`blank${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1, 12);
          const id = localDateString(date);
          const meeting = meetings.find(m => m.meeting_date === id);
          const isCancelled = meeting?.held === false;
          return date.getDay() !== 4 ? (
            <span key={id}>{i + 1}</span>
          ) : (
            <button
              type="button"
              key={id}
              aria-label={dateLabel(id) + (meeting ? (isCancelled ? ", pas de rencontre" : ", feuille enregistrée") : "")}
              aria-pressed={id === value}
              onClick={() => onPick(id)}
            >
              {i + 1}
              {meeting && <i className={isCancelled ? styles.calendarCancelledDot : ""} />}
            </button>
          );
        })}
      </div>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.secondaryButton} onClick={onClose}>Annuler</button>
        <button type="button" className={styles.primaryButton} onClick={() => onPick(nextThursdayDateString())}>Prochain jeudi</button>
      </div>
    </Dialog>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className={styles.dialogHeader}>
        <div>
          <span className={styles.eyebrow}>CELLULES DE MAISON</span>
          <h2>{title}</h2>
        </div>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Fermer"><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <input type={type} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    </label>
  );
}
