"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BarChart3,
  Check,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Eye,
  List,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import SalonLoungeFormFields from "@/components/integration/SalonLoungeFormFields";
import PoimenLoader from "@/components/brand/PoimenLoader";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import { getActiveContext, getActiveUserInfo, readJsonStorage } from "@/lib/client-session";
import { getFreshAccessToken } from "@/lib/supabase";
import { shortSalonLoungeUrl } from "@/lib/short-links";
import {
  buildSalonLoungeCsv,
  countDistribution,
  emptySalonLoungeForm,
  filterSalonLoungeEntries,
  formatSalonLoungeSummaryText,
  SALON_LOUNGE_BINOME_OPTIONS,
  SALON_LOUNGE_GI_OPTIONS,
  SALON_LOUNGE_PCNC_OPTIONS,
  SALON_LOUNGE_RDV_OPTIONS,
  SALON_LOUNGE_SERVE_OPTIONS,
  SALON_LOUNGE_VIE_OPTIONS,
  summarizeSalonLoungeEntries,
  validateSalonLoungeForm,
  type SalonLoungeEntry,
  type SalonLoungeFilterTag,
  type SalonLoungeFormData,
  type SalonLoungeSort,
  type SalonLoungeValidationIssue,
} from "@/lib/salon-lounge";
import {
  deleteSalonLoungeEntryAction,
  listSalonLoungeEntriesAction,
  saveSalonLoungeEntryAction,
} from "@/app/actions/auth";
import styles from "./SalonLoungeWorkspace.module.css";

function initials(name: string) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || "").join("") || "SL";
}

function formatDateFr(iso: string) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatMonthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const label = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function cleanWhatsAppDigits(phone: string) {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0") && digits.length === 10) return `32${digits.slice(1)}`;
  return digits;
}

function detailTone(kind: "pcnc" | "gi" | "rdv" | "vie" | "binome" | "serve", value: string) {
  if (kind === "pcnc") {
    if (value === "Souhaite s’inscrire" || value === "A été inscrit(e) lors de l’échange") return styles.detailCellHighlight;
    if (value === "S’est déjà inscrit(e) et y participe" || value === "Déjà fait") return styles.detailCellDone;
    return "";
  }
  if (value === "Oui") return styles.detailCellHighlight;
  if (value.startsWith("Déjà")) return styles.detailCellDone;
  return "";
}

function getRowActionTags(entry: SalonLoungeEntry): Array<{ label: string; tone: "accent" | "done" | "neutral" }> {
  const tags: Array<{ label: string; tone: "accent" | "done" | "neutral" }> = [];
  if (entry.pastoralAppointment === "Oui") tags.push({ label: "RDV pastoral", tone: "accent" });
  if (entry.desireToServe === "Oui") {
    tags.push({
      label: entry.serviceDepartment ? `Servir · ${entry.serviceDepartment.slice(0, 28)}` : "Désire servir",
      tone: "accent",
    });
  }
  if (entry.lifeGroupVisit === "Oui") tags.push({ label: "Visite VIE", tone: "accent" });
  if (entry.impactGroupsInterest === "Oui") tags.push({ label: "Groupes d’impact", tone: "accent" });
  if (entry.pcncStatus === "Souhaite s’inscrire") tags.push({ label: "PCNC à inscrire", tone: "accent" });
  else if (entry.pcncStatus === "A été inscrit(e) lors de l’échange") tags.push({ label: "PCNC inscrit", tone: "done" });
  if (entry.partnerAccompaniment === "Oui") tags.push({ label: "Binôme souhaité", tone: "accent" });
  if (tags.length === 0) {
    tags.push({ label: `PCNC · ${entry.pcncStatus}`, tone: "neutral" });
  }
  return tags;
}

export default function SalonLoungeWorkspace() {
  const { notify, confirm } = useFeedback();

  const [origin, setOrigin] = useState("");
  const [churchId, setChurchId] = useState("");
  const [churchName, setChurchName] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [teamFirstNames, setTeamFirstNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [missingMigration, setMissingMigration] = useState(false);
  const [entries, setEntries] = useState<SalonLoungeEntry[]>([]);

  const [viewMode, setViewMode] = useState<"list" | "stats">("list");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filterTag, setFilterTag] = useState<SalonLoungeFilterTag>("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [receptionDateFilter, setReceptionDateFilter] = useState("all");
  const [arrivalPeriodFilter, setArrivalPeriodFilter] = useState("all");
  const [leaderFilter, setLeaderFilter] = useState("all");
  const [partnerFilter, setPartnerFilter] = useState("all");
  const [pcncFilter, setPcncFilter] = useState("all");
  const [giFilter, setGiFilter] = useState("all");
  const [rdvFilter, setRdvFilter] = useState("all");
  const [vieFilter, setVieFilter] = useState("all");
  const [binomeFilter, setBinomeFilter] = useState("all");
  const [serveFilter, setServeFilter] = useState("all");
  const [sortBy, setSortBy] = useState<SalonLoungeSort>("newest");

  const [copiedLink, setCopiedLink] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<SalonLoungeEntry | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<SalonLoungeFormData>(() => emptySalonLoungeForm());
  const [formIssue, setFormIssue] = useState<SalonLoungeValidationIssue | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const modalBodyRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    if (typeof window !== "undefined") setOrigin(window.location.origin);

    const ctx = getActiveContext();
    const userInfo = getActiveUserInfo();
    const selectedChurch = readJsonStorage<{ id?: string; name?: string }>("selected_church");
    const resolvedChurchId = ctx?.church_id || selectedChurch?.id || userInfo?.churchId || "";
    const resolvedChurchName = selectedChurch?.name || "";

    if (!resolvedChurchId || resolvedChurchId === "default") {
      setLoading(false);
      setLoadError("Sélectionnez une église active pour accéder au Salon Lounge.");
      return;
    }

    setChurchId(resolvedChurchId);
    if (resolvedChurchName) setChurchName(resolvedChurchName);

    try {
      const accessToken = await getFreshAccessToken();
      let res = await listSalonLoungeEntriesAction(resolvedChurchId, accessToken || undefined);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) res = await listSalonLoungeEntriesAction(resolvedChurchId, refreshed);
      }

      if (!res.success) {
        setLoadError(res.error || "Impossible de charger les fiches Salon Lounge.");
        return;
      }

      setCanManage(res.canManage);
      if (res.churchName) setChurchName(res.churchName);
      setTeamFirstNames(res.teamFirstNames);
      setEntries(res.entries);
      setMissingMigration(res.missingMigration);
    } catch {
      setLoadError("Impossible de charger le Salon Lounge. Vérifiez votre connexion.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isModalOpen && !viewingEntry) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isModalOpen && !saving) {
        setIsModalOpen(false);
        setEditingId(null);
      } else if (viewingEntry) {
        setViewingEntry(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen, viewingEntry, saving]);

  const publicFormUrl = useMemo(
    () => (churchId ? shortSalonLoungeUrl(churchId, origin) : ""),
    [churchId, origin]
  );

  const summary = useMemo(() => summarizeSalonLoungeEntries(entries), [entries]);

  const filterOptions = useMemo(() => {
    const months = new Set<string>();
    const dates = new Set<string>();
    const periods = new Set<string>();
    const leaders = new Set<string>();
    const partners = new Set<string>();
    for (const entry of entries) {
      if (entry.receptionDate.length >= 7) months.add(entry.receptionDate.slice(0, 7));
      if (entry.receptionDate) dates.add(entry.receptionDate);
      if (entry.arrivalPeriod) periods.add(entry.arrivalPeriod);
      if (entry.leaderFirstName) leaders.add(entry.leaderFirstName.trim());
      if (entry.partnerCounselorFirstName) partners.add(entry.partnerCounselorFirstName.trim());
    }
    return {
      months: Array.from(months).sort((a, b) => b.localeCompare(a)),
      dates: Array.from(dates).sort((a, b) => b.localeCompare(a)),
      periods: Array.from(periods).sort((a, b) => a.localeCompare(b, "fr")),
      leaders: Array.from(leaders).sort((a, b) => a.localeCompare(b, "fr")),
      partners: Array.from(partners).sort((a, b) => a.localeCompare(b, "fr")),
    };
  }, [entries]);

  const activeAdvancedFilterCount = useMemo(() => {
    return [
      monthFilter !== "all",
      receptionDateFilter !== "all",
      arrivalPeriodFilter !== "all",
      leaderFilter !== "all",
      partnerFilter !== "all",
      pcncFilter !== "all",
      giFilter !== "all",
      rdvFilter !== "all",
      vieFilter !== "all",
      binomeFilter !== "all",
      serveFilter !== "all",
    ].filter(Boolean).length;
  }, [
    monthFilter,
    receptionDateFilter,
    arrivalPeriodFilter,
    leaderFilter,
    partnerFilter,
    pcncFilter,
    giFilter,
    rdvFilter,
    vieFilter,
    binomeFilter,
    serveFilter,
  ]);

  const filteredEntries = useMemo(
    () =>
      filterSalonLoungeEntries(entries, {
        query,
        tag: filterTag,
        month: monthFilter,
        receptionDate: receptionDateFilter,
        arrivalPeriod: arrivalPeriodFilter,
        leader: leaderFilter,
        partner: partnerFilter,
        pcncStatus: pcncFilter,
        impactGroupsInterest: giFilter,
        pastoralAppointment: rdvFilter,
        lifeGroupVisit: vieFilter,
        partnerAccompaniment: binomeFilter,
        desireToServe: serveFilter,
        sort: sortBy,
      }),
    [
      entries,
      query,
      filterTag,
      monthFilter,
      receptionDateFilter,
      arrivalPeriodFilter,
      leaderFilter,
      partnerFilter,
      pcncFilter,
      giFilter,
      rdvFilter,
      vieFilter,
      binomeFilter,
      serveFilter,
      sortBy,
    ]
  );

  const analytics = useMemo(() => {
    return {
      pcnc: countDistribution(filteredEntries, e => e.pcncStatus, SALON_LOUNGE_PCNC_OPTIONS),
      gi: countDistribution(filteredEntries, e => e.impactGroupsInterest, SALON_LOUNGE_GI_OPTIONS),
      rdv: countDistribution(filteredEntries, e => e.pastoralAppointment, SALON_LOUNGE_RDV_OPTIONS),
      vie: countDistribution(filteredEntries, e => e.lifeGroupVisit, SALON_LOUNGE_VIE_OPTIONS),
      binome: countDistribution(filteredEntries, e => e.partnerAccompaniment, SALON_LOUNGE_BINOME_OPTIONS),
      serve: countDistribution(filteredEntries, e => e.desireToServe, SALON_LOUNGE_SERVE_OPTIONS),
      leaders: countDistribution(filteredEntries, e => e.leaderFirstName),
      departments: countDistribution(
        filteredEntries.filter(e => Boolean(e.serviceDepartment.trim())),
        e => e.serviceDepartment.trim()
      ),
    };
  }, [filteredEntries]);

  const hasAnyFilter = Boolean(query.trim()) || filterTag !== "all" || activeAdvancedFilterCount > 0;

  const resetAllFilters = () => {
    setQuery("");
    setFilterTag("all");
    setMonthFilter("all");
    setReceptionDateFilter("all");
    setArrivalPeriodFilter("all");
    setLeaderFilter("all");
    setPartnerFilter("all");
    setPcncFilter("all");
    setGiFilter("all");
    setRdvFilter("all");
    setVieFilter("all");
    setBinomeFilter("all");
    setServeFilter("all");
  };

  const openNewModal = () => {
    const userInfo = getActiveUserInfo();
    setEditingId(null);
    setFormData(emptySalonLoungeForm({ leaderFirstName: userInfo?.firstName || "" }));
    setFormIssue(null);
    setFormError("");
    setIsModalOpen(true);
  };

  const openEditModal = (entry: SalonLoungeEntry) => {
    setViewingEntry(null);
    setEditingId(entry.id);
    setFormData({
      receptionDate: entry.receptionDate,
      arrivalPeriod: entry.arrivalPeriod,
      leaderFirstName: entry.leaderFirstName,
      partnerCounselorFirstName: entry.partnerCounselorFirstName,
      memberFullName: entry.memberFullName,
      memberPhone: entry.memberPhone,
      pcncStatus: entry.pcncStatus,
      impactGroupsInterest: entry.impactGroupsInterest,
      pastoralAppointment: entry.pastoralAppointment,
      lifeGroupVisit: entry.lifeGroupVisit,
      partnerAccompaniment: entry.partnerAccompaniment,
      desireToServe: entry.desireToServe,
      serviceDepartment: entry.serviceDepartment,
      interests: entry.interests,
      exchangeComment: entry.exchangeComment,
    });
    setFormIssue(null);
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!churchId || saving) return;

    const issue = validateSalonLoungeForm(formData);
    setFormIssue(issue);
    setFormError("");
    if (issue) {
      setFormError(issue.message);
      requestAnimationFrame(() => {
        const el = modalBodyRef.current?.querySelector<HTMLElement>(`[data-field="${issue.field}"]`);
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }

    setSaving(true);
    try {
      const accessToken = await getFreshAccessToken();
      let res = await saveSalonLoungeEntryAction({
        churchId,
        entryId: editingId,
        data: formData,
        accessToken: accessToken || undefined,
      });
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) {
          res = await saveSalonLoungeEntryAction({
            churchId,
            entryId: editingId,
            data: formData,
            accessToken: refreshed,
          });
        }
      }

      if (!res.success) {
        if (res.missingMigration) setMissingMigration(true);
        setFormError(res.error || "Impossible d’enregistrer cette fiche.");
        return;
      }

      setEntries(prev => {
        if (editingId) {
          return prev.map(item => (item.id === editingId ? res.entry : item));
        }
        return [res.entry, ...prev];
      });
      setIsModalOpen(false);
      setEditingId(null);
      notify(editingId ? "Fiche Salon Lounge mise à jour." : "Fiche Salon Lounge enregistrée.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: SalonLoungeEntry) => {
    if (!churchId || !canManage) return;
    const ok = await confirm(
      `Supprimer la fiche Salon Lounge de ${entry.memberFullName} ?`,
      { title: "Supprimer la fiche", confirmLabel: "Supprimer", tone: "danger" }
    );
    if (!ok) return;

    const accessToken = await getFreshAccessToken();
    const res = await deleteSalonLoungeEntryAction({
      churchId,
      entryId: entry.id,
      accessToken: accessToken || undefined,
    });
    if (!res.success) {
      notify(res.error || "Impossible de supprimer la fiche.");
      return;
    }
    setEntries(prev => prev.filter(item => item.id !== entry.id));
    if (viewingEntry?.id === entry.id) setViewingEntry(null);
    notify("Fiche supprimée.");
  };

  const handleCopyPublicLink = async () => {
    if (!publicFormUrl) return;
    try {
      await navigator.clipboard.writeText(publicFormUrl);
      setCopiedLink(true);
      notify("Lien Salon Lounge copié.");
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      notify("Copie impossible sur cet appareil.");
    }
  };

  const handleCopyEntrySummary = async (entry: SalonLoungeEntry) => {
    const text = formatSalonLoungeSummaryText(entry, churchName);
    try {
      await navigator.clipboard.writeText(text);
      notify("Résumé de la fiche copié.");
    } catch {
      notify("Copie impossible sur cet appareil.");
    }
  };

  const handleExportCsv = () => {
    if (filteredEntries.length === 0) return;
    const csv = buildSalonLoungeCsv(filteredEntries);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `salon-lounge-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify("Export CSV téléchargé.");
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <PoimenLoader label="Chargement du Salon Lounge…" />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.headerTitleRow}>
            <h1>Salon Lounge</h1>
            <span className={styles.countMeta}>
              {hasAnyFilter
                ? `${filteredEntries.length} / ${entries.length} fiche${entries.length > 1 ? "s" : ""}`
                : `${entries.length} fiche${entries.length > 1 ? "s" : ""}`}
            </span>
          </div>
          <p>
            Réception des nouveaux membres{churchName ? ` · ${churchName}` : ""} · fiches reçues, filtres croisés et synthèse.
          </p>
        </div>

        <div className={styles.headerActions}>
          <div className={styles.viewSwitcher} role="tablist" aria-label="Mode d’affichage">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              className={`${styles.viewTab} ${viewMode === "list" ? styles.viewTabActive : ""}`}
              onClick={() => setViewMode("list")}
            >
              <List size={14} aria-hidden="true" />
              <span>Liste</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "stats"}
              className={`${styles.viewTab} ${viewMode === "stats" ? styles.viewTabActive : ""}`}
              onClick={() => setViewMode("stats")}
            >
              <BarChart3 size={14} aria-hidden="true" />
              <span>Synthèse</span>
            </button>
          </div>

          {publicFormUrl && (
            <>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => void handleCopyPublicLink()}>
                {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedLink ? "Lien copié" : "Copier le lien"}</span>
              </button>
              <a
                href={publicFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-subtle btn-sm"
                style={{ textDecoration: "none" }}
                title="Ouvrir le formulaire en ligne"
              >
                <ExternalLink size={14} />
              </a>
            </>
          )}
          {filteredEntries.length > 0 && (
            <button type="button" className="btn btn-subtle btn-sm" onClick={handleExportCsv}>
              <Download size={14} />
              <span>CSV</span>
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={openNewModal}>
            <Plus size={16} />
            <span>Nouvelle fiche</span>
          </button>
        </div>
      </header>

      {loadError && (
        <div className={styles.noticeBanner} role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {missingMigration && (
        <div className={styles.noticeBanner}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>
            Exécutez la migration SQL <code>202612220003_salon_lounge.sql</code> dans Supabase pour activer l’enregistrement des fiches Salon Lounge.
          </span>
        </div>
      )}

      <div className={styles.kpiGrid}>
        <button
          type="button"
          className={`${styles.kpiCard} ${filterTag === "all" ? styles.kpiCardActive : ""}`}
          onClick={() => setFilterTag("all")}
        >
          <span className={styles.kpiLabel}>Fiches reçues</span>
          <span className={styles.kpiValue}>{summary.total}</span>
        </button>
        <button
          type="button"
          className={`${styles.kpiCard} ${filterTag === "actionable" ? styles.kpiCardActive : ""}`}
          onClick={() => setFilterTag(prev => (prev === "actionable" ? "all" : "actionable"))}
        >
          <span className={styles.kpiLabel}>Actions à suivre</span>
          <span className={styles.kpiValue}>{summary.actionable}</span>
        </button>
        <button
          type="button"
          className={`${styles.kpiCard} ${filterTag === "rdv_pastoral" ? styles.kpiCardActive : ""}`}
          onClick={() => setFilterTag(prev => (prev === "rdv_pastoral" ? "all" : "rdv_pastoral"))}
        >
          <span className={styles.kpiLabel}>RDV pastoral</span>
          <span className={styles.kpiValue}>{summary.rdvPastoral}</span>
        </button>
        <button
          type="button"
          className={`${styles.kpiCard} ${filterTag === "serve" ? styles.kpiCardActive : ""}`}
          onClick={() => setFilterTag(prev => (prev === "serve" ? "all" : "serve"))}
        >
          <span className={styles.kpiLabel}>Désire servir</span>
          <span className={styles.kpiValue}>{summary.serve}</span>
        </button>
      </div>

      <section className={styles.toolbar} aria-label="Recherche et filtres Salon Lounge">
        <div className={styles.toolbarTop}>
          <div className={styles.searchWrap}>
            <Search size={15} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Nom, téléphone, leader, binôme, département, commentaire…"
              aria-label="Rechercher dans les fiches Salon Lounge"
              className={styles.searchInput}
            />
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            className={`${styles.filterToggleBtn} ${filtersOpen || activeAdvancedFilterCount > 0 ? styles.filterToggleBtnActive : ""}`}
            onClick={() => setFiltersOpen(prev => !prev)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Filtres</span>
            {activeAdvancedFilterCount > 0 && <span className={styles.badgeCount}>{activeAdvancedFilterCount}</span>}
          </button>

          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as SalonLoungeSort)}
            aria-label="Trier les fiches"
            className={styles.sortSelect}
          >
            <option value="newest">Plus récents</option>
            <option value="oldest">Plus anciens</option>
            <option value="name_asc">Nom A → Z</option>
          </select>
        </div>

        <div className={styles.filterRow} role="group" aria-label="Filtres rapides">
          {[
            { id: "all" as const, label: "Tous", count: summary.total },
            { id: "actionable" as const, label: "À suivre", count: summary.actionable },
            { id: "rdv_pastoral" as const, label: "RDV pastoral", count: summary.rdvPastoral },
            { id: "serve" as const, label: "Désire servir", count: summary.serve },
            { id: "vie_visit" as const, label: "Visite VIE", count: summary.vieVisit },
            { id: "gi" as const, label: "Groupes d’impact", count: summary.gi },
            { id: "pcnc" as const, label: "PCNC", count: summary.pcncToEnroll },
            { id: "binome" as const, label: "Binôme", count: summary.binome },
          ].map(pill => (
            <button
              key={pill.id}
              type="button"
              className={`${styles.filterPill} ${filterTag === pill.id ? styles.filterPillActive : ""}`}
              onClick={() => setFilterTag(pill.id)}
            >
              <span>{pill.label}</span>
              <span className={styles.filterCount}>{pill.count}</span>
            </button>
          ))}
        </div>

        {filtersOpen && (
          <div className={styles.filterDrawer}>
            <div className={styles.filterDrawerGrid}>
              <div className={styles.filterField}>
                <label htmlFor="sl-filter-month">Mois de réception</label>
                <select
                  id="sl-filter-month"
                  value={monthFilter}
                  onChange={e => {
                    setMonthFilter(e.target.value);
                    setReceptionDateFilter("all");
                  }}
                  className={styles.drawerSelect}
                >
                  <option value="all">Tous les mois</option>
                  {filterOptions.months.map(ym => (
                    <option key={ym} value={ym}>{formatMonthLabel(ym)}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-date">Date exacte</label>
                <select
                  id="sl-filter-date"
                  value={receptionDateFilter}
                  onChange={e => setReceptionDateFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes les dates</option>
                  {filterOptions.dates.map(d => (
                    <option key={d} value={d}>{formatDateFr(d)}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-arrival">Période d’arrivée</label>
                <select
                  id="sl-filter-arrival"
                  value={arrivalPeriodFilter}
                  onChange={e => setArrivalPeriodFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes</option>
                  {filterOptions.periods.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-leader">Leader salon lounge</label>
                <select
                  id="sl-filter-leader"
                  value={leaderFilter}
                  onChange={e => setLeaderFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Tous les leaders</option>
                  {filterOptions.leaders.map(l => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-partner">Conseiller binôme</label>
                <select
                  id="sl-filter-partner"
                  value={partnerFilter}
                  onChange={e => setPartnerFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Tous les binômes</option>
                  {filterOptions.partners.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-pcnc">PCNC</label>
                <select
                  id="sl-filter-pcnc"
                  value={pcncFilter}
                  onChange={e => setPcncFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Tous les statuts</option>
                  {SALON_LOUNGE_PCNC_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-gi">Groupes d’impact</label>
                <select
                  id="sl-filter-gi"
                  value={giFilter}
                  onChange={e => setGiFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes réponses</option>
                  {SALON_LOUNGE_GI_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-rdv">RDV pastoral</label>
                <select
                  id="sl-filter-rdv"
                  value={rdvFilter}
                  onChange={e => setRdvFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes réponses</option>
                  {SALON_LOUNGE_RDV_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-vie">Visite groupes de VIE</label>
                <select
                  id="sl-filter-vie"
                  value={vieFilter}
                  onChange={e => setVieFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes réponses</option>
                  {SALON_LOUNGE_VIE_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-binome">Accompagnement binôme</label>
                <select
                  id="sl-filter-binome"
                  value={binomeFilter}
                  onChange={e => setBinomeFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes réponses</option>
                  {SALON_LOUNGE_BINOME_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="sl-filter-serve">Désire servir</label>
                <select
                  id="sl-filter-serve"
                  value={serveFilter}
                  onChange={e => setServeFilter(e.target.value)}
                  className={styles.drawerSelect}
                >
                  <option value="all">Toutes réponses</option>
                  {SALON_LOUNGE_SERVE_OPTIONS.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.filterDrawerFooter}>
              <span>
                {filteredEntries.length} résultat{filteredEntries.length > 1 ? "s" : ""} sur {entries.length}
              </span>
              {hasAnyFilter && (
                <button type="button" className="btn btn-subtle btn-sm" onClick={resetAllFilters}>
                  <RotateCcw size={13} />
                  <span>Réinitialiser les filtres</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {filteredEntries.length === 0 ? (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Coffee size={22} />
          </span>
          <h3>{entries.length === 0 ? "Aucune fiche Salon Lounge pour l’instant" : "Aucune fiche ne correspond aux filtres"}</h3>
          <p>
            {entries.length === 0
              ? "Remplissez une fiche ici ou partagez le lien court Salon Lounge aux leaders et binômes."
              : "Modifiez vos critères ou réinitialisez les filtres pour revoir toutes les fiches."}
          </p>
          <div className={styles.emptyActions}>
            {entries.length === 0 ? (
              <>
                <button type="button" className="btn btn-primary" onClick={openNewModal}>
                  <Plus size={15} /> Nouvelle fiche
                </button>
                {publicFormUrl && (
                  <button type="button" className="btn btn-subtle" onClick={() => void handleCopyPublicLink()}>
                    <Copy size={14} /> Copier le lien public
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="btn btn-subtle" onClick={resetAllFilters}>
                <RotateCcw size={14} /> Réinitialiser les filtres
              </button>
            )}
          </div>
        </div>
      ) : viewMode === "stats" ? (
        <section className={styles.statsGrid} aria-label="Synthèse Salon Lounge">
          {[
            { title: "PCNC", data: analytics.pcnc },
            { title: "Groupes d’impact", data: analytics.gi },
            { title: "RDV pastoral", data: analytics.rdv },
            { title: "Visite groupes de VIE", data: analytics.vie },
            { title: "Accompagnement binôme", data: analytics.binome },
            { title: "Désire servir", data: analytics.serve },
            { title: "Réceptions par Leader", data: analytics.leaders },
            ...(analytics.departments.length > 0
              ? [{ title: "Départements souhaités", data: analytics.departments }]
              : []),
          ].map(card => (
            <div key={card.title} className={styles.statsCard}>
              <h3>{card.title}</h3>
              <div className={styles.barList}>
                {card.data.map(item => (
                  <div key={item.label} className={styles.barItem}>
                    <div className={styles.barMeta}>
                      <span className={styles.barLabel}>{item.label}</span>
                      <span className={styles.barNumbers}>
                        {item.count} · {item.pct} %
                      </span>
                    </div>
                    <div className={styles.barTrack}>
                      <div className={styles.barFill} style={{ width: `${item.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      ) : (
        <div className={styles.listCard}>
          {filteredEntries.map(entry => {
            const waDigits = cleanWhatsAppDigits(entry.memberPhone);
            const tags = getRowActionTags(entry);
            return (
              <div key={entry.id} className={styles.row}>
                <button
                  type="button"
                  className={styles.rowMain}
                  onClick={() => setViewingEntry(entry)}
                >
                  <span className={styles.avatar} aria-hidden="true">
                    {initials(entry.memberFullName)}
                  </span>
                  <div className={styles.rowText}>
                    <div className={styles.rowTitleLine}>
                      <span className={styles.memberName}>{entry.memberFullName}</span>
                      <span className={styles.rowSub}>Reçu(e) le {formatDateFr(entry.receptionDate)}</span>
                    </div>
                    <div className={styles.rowSub}>
                      Arrivée : {entry.arrivalPeriod} · Leader : {entry.leaderFirstName} · Binôme : {entry.partnerCounselorFirstName}
                    </div>
                    <div className={styles.tagStrip}>
                      {tags.map(tag => (
                        <span
                          key={tag.label}
                          className={`${styles.needTag} ${
                            tag.tone === "done"
                              ? styles.needTagDone
                              : tag.tone === "neutral"
                                ? styles.needTagNeutral
                                : ""
                          }`}
                        >
                          {tag.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </button>

                <div className={styles.rowActions}>
                  {entry.memberPhone && (
                    <a
                      href={`tel:${entry.memberPhone.replace(/\s+/g, "")}`}
                      className={styles.actionBtn}
                      title="Appeler"
                    >
                      <Phone size={13} />
                      <span>Appeler</span>
                    </a>
                  )}
                  {waDigits && (
                    <a
                      href={`https://wa.me/${waDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${styles.actionBtn} ${styles.actionBtnWhatsapp}`}
                      title="WhatsApp"
                    >
                      <MessageCircle size={13} />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                    onClick={() => setViewingEntry(entry)}
                  >
                    <Eye size={13} />
                    <span>Fiche</span>
                  </button>
                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.actionBtnIcon}`}
                    title="Modifier"
                    onClick={() => openEditModal(entry)}
                  >
                    <Pencil size={14} />
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.actionBtnIcon} ${styles.actionBtnDanger}`}
                      title="Supprimer"
                      onClick={() => void handleDelete(entry)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Read-Only Detail Modal (all 15 filled fields) */}
      {typeof document !== "undefined" &&
        viewingEntry &&
        createPortal(
          <div
            className={styles.modalOverlay}
            onClick={event => {
              if (event.target === event.currentTarget) setViewingEntry(null);
            }}
          >
            <div className={styles.modalDialog} role="dialog" aria-modal="true" aria-labelledby="salon-lounge-detail-title">
              <header className={styles.modalHeader}>
                <span className={styles.modalEyebrow}>FICHE SALON LOUNGE</span>
                <h2 id="salon-lounge-detail-title">{viewingEntry.memberFullName}</h2>
                <p>
                  Reçu(e) le {formatDateFr(viewingEntry.receptionDate)} · {viewingEntry.memberPhone}
                </p>
                <button
                  type="button"
                  className={styles.modalClose}
                  aria-label="Fermer"
                  onClick={() => setViewingEntry(null)}
                >
                  <X size={19} />
                </button>
              </header>

              <div className={styles.modalBody}>
                <div className={styles.detailSections}>
                  <div className={styles.detailSection}>
                    <span className={styles.detailSectionTitle}>01 · Réception &amp; Équipe</span>
                    <div className={styles.detailGrid}>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>Date de réception au salon lounge</span>
                        <span className={styles.detailCellValue}>{formatDateFr(viewingEntry.receptionDate)}</span>
                      </div>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>
                          Période d’arrivée{churchName ? ` à ${churchName}` : ""}
                        </span>
                        <span className={styles.detailCellValue}>{viewingEntry.arrivalPeriod}</span>
                      </div>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>Leader au salon lounge</span>
                        <span className={styles.detailCellValue}>{viewingEntry.leaderFirstName}</span>
                      </div>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>Conseiller binôme</span>
                        <span className={styles.detailCellValue}>{viewingEntry.partnerCounselorFirstName}</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.detailSection}>
                    <span className={styles.detailSectionTitle}>02 · Nouveau membre</span>
                    <div className={styles.detailGrid}>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>Nom &amp; Prénom</span>
                        <span className={styles.detailCellValue}>{viewingEntry.memberFullName}</span>
                      </div>
                      <div className={styles.detailCell}>
                        <span className={styles.detailCellLabel}>Téléphone</span>
                        <span className={styles.detailCellValue}>{viewingEntry.memberPhone}</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.detailSection}>
                    <span className={styles.detailSectionTitle}>03 · Parcours, souhaits &amp; échange</span>
                    <div className={styles.detailGrid}>
                      <div className={`${styles.detailCell} ${detailTone("pcnc", viewingEntry.pcncStatus)}`}>
                        <span className={styles.detailCellLabel}>PCNC</span>
                        <span className={styles.detailCellValue}>{viewingEntry.pcncStatus}</span>
                      </div>
                      <div className={`${styles.detailCell} ${detailTone("gi", viewingEntry.impactGroupsInterest)}`}>
                        <span className={styles.detailCellLabel}>Groupes d’impact</span>
                        <span className={styles.detailCellValue}>{viewingEntry.impactGroupsInterest}</span>
                      </div>
                      <div className={`${styles.detailCell} ${detailTone("rdv", viewingEntry.pastoralAppointment)}`}>
                        <span className={styles.detailCellLabel}>RDV pastoral</span>
                        <span className={styles.detailCellValue}>{viewingEntry.pastoralAppointment}</span>
                      </div>
                      <div className={`${styles.detailCell} ${detailTone("vie", viewingEntry.lifeGroupVisit)}`}>
                        <span className={styles.detailCellLabel}>Visite groupes de VIE</span>
                        <span className={styles.detailCellValue}>{viewingEntry.lifeGroupVisit}</span>
                      </div>
                      <div className={`${styles.detailCell} ${detailTone("binome", viewingEntry.partnerAccompaniment)}`}>
                        <span className={styles.detailCellLabel}>Accompagnement en binôme</span>
                        <span className={styles.detailCellValue}>{viewingEntry.partnerAccompaniment}</span>
                      </div>
                      <div className={`${styles.detailCell} ${detailTone("serve", viewingEntry.desireToServe)}`}>
                        <span className={styles.detailCellLabel}>Désire servir dans un département</span>
                        <span className={styles.detailCellValue}>{viewingEntry.desireToServe}</span>
                      </div>

                      <div className={`${styles.detailCell} ${styles.detailFullCell}`}>
                        <span className={styles.detailCellLabel}>Département souhaité</span>
                        <span className={styles.detailCellValue}>
                          {viewingEntry.serviceDepartment || "Non renseigné"}
                        </span>
                      </div>
                      <div className={`${styles.detailCell} ${styles.detailFullCell}`}>
                        <span className={styles.detailCellLabel}>Centre d’intérêt</span>
                        <span className={styles.detailCellValue}>
                          {viewingEntry.interests || "Non renseigné"}
                        </span>
                      </div>
                      <div className={`${styles.detailCell} ${styles.detailFullCell}`}>
                        <span className={styles.detailCellLabel}>Commentaire sur l’échange et autres besoins</span>
                        <span className={styles.detailCellValue}>
                          {viewingEntry.exchangeComment || "Aucun commentaire"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <footer className={styles.modalFooter}>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => void handleCopyEntrySummary(viewingEntry)}
                >
                  <Copy size={14} />
                  <span>Copier résumé</span>
                </button>
                {cleanWhatsAppDigits(viewingEntry.memberPhone) && (
                  <a
                    href={`https://wa.me/${cleanWhatsAppDigits(viewingEntry.memberPhone)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-subtle btn-sm"
                    style={{ textDecoration: "none" }}
                  >
                    <MessageCircle size={14} />
                    <span>WhatsApp</span>
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openEditModal(viewingEntry)}
                >
                  <Pencil size={14} />
                  <span>Modifier</span>
                </button>
              </footer>
            </div>
          </div>,
          document.body
        )}

      {/* Create / Edit Modal */}
      {typeof document !== "undefined" &&
        isModalOpen &&
        createPortal(
          <div
            className={styles.modalOverlay}
            onClick={event => {
              if (event.target === event.currentTarget && !saving) {
                setIsModalOpen(false);
                setEditingId(null);
              }
            }}
          >
            <div className={styles.modalDialog} role="dialog" aria-modal="true" aria-labelledby="salon-lounge-modal-title">
              <header className={styles.modalHeader}>
                <span className={styles.modalEyebrow}>INTÉGRATION · SALON LOUNGE</span>
                <h2 id="salon-lounge-modal-title">
                  {editingId ? "Modifier la fiche Salon Lounge" : "Fiche Salon Lounge"}
                </h2>
                <p>Enregistrez la réception du nouveau membre et ses besoins d’accompagnement.</p>
                <button
                  type="button"
                  className={styles.modalClose}
                  aria-label="Fermer"
                  disabled={saving}
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingId(null);
                  }}
                >
                  <X size={19} />
                </button>
              </header>

              <form onSubmit={handleSave} className={styles.modalForm} noValidate>
                <div ref={modalBodyRef} className={styles.modalBody}>
                  {formError && (
                    <p className={styles.formErrorBanner} role="alert">
                      {formError}
                    </p>
                  )}
                  <SalonLoungeFormFields
                    value={formData}
                    onChange={patch => {
                      setFormData(prev => ({ ...prev, ...patch }));
                      if (formIssue && patch[formIssue.field] !== undefined) {
                        setFormIssue(null);
                        setFormError("");
                      }
                    }}
                    churchName={churchName}
                    teamFirstNames={teamFirstNames}
                    issue={formIssue}
                  />
                </div>

                <footer className={styles.modalFooter}>
                  <button
                    type="button"
                    className="btn btn-subtle"
                    disabled={saving}
                    onClick={() => {
                      setIsModalOpen(false);
                      setEditingId(null);
                    }}
                  >
                    Annuler
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving && <Loader2 size={15} className="animate-spin" />}
                    <span>{saving ? "Enregistrement…" : editingId ? "Enregistrer les modifications" : "Enregistrer la fiche"}</span>
                  </button>
                </footer>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
