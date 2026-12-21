"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, BarChart3, Check, Copy, FileChartColumnIncreasing,
  HeartHandshake, LoaderCircle, Phone, PhoneForwarded, PhoneOff,
  Play, RotateCw, Save, Share2, Target, Users,
} from "lucide-react";
import { getIntegrationMonthlyReportPlan, getIntegrationMonthlySummary, saveIntegrationMonthlyReportPlan } from "@/app/actions/auth";
import IntegrationSubNav from "@/components/integration/IntegrationSubNav";
import PoimenLoader from "@/components/brand/PoimenLoader";
import { getActiveContext, getActiveUserInfo, readJsonStorage } from "@/lib/client-session";
import { getFreshAccessToken } from "@/lib/supabase";
import { LOYALTY_COHORT, LOYALTY_RULE, formatLoyaltyRate, monthlyLoyalty } from "@/lib/guest-loyalty";
import { useWorkspace } from "@/lib/use-workspace";
import IntegrationPresentation from "./IntegrationPresentation";
import styles from "./IntegrationMonthlyReport.module.css";

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const MONTH_SHORT = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sept", "Oct", "Nov", "Déc"];

type ReportResult = Extract<Awaited<ReturnType<typeof getIntegrationMonthlySummary>>, { success: true }>;
type PlanForm = { monthlyGuestTarget: string; observation: string; challenge: string; action: string; owner: string; dueDate: string };
const EMPTY_PLAN: PlanForm = { monthlyGuestTarget: "", observation: "", challenge: "", action: "", owner: "", dueDate: "" };

function MetricCard({ label, value, detail, icon: Icon }: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Users;
}) {
  return (
    <article className={styles.metric}>
      <span className={styles.metricIcon}><Icon size={19} /></span>
      <span className={styles.metricLabel}>{label}</span>
      <strong className={styles.metricValue}>{value}</strong>
      <span className={styles.metricDetail}>{detail}</span>
    </article>
  );
}

function LedgerRow({ label, detail, value, icon: Icon, tone = "default" }: {
  label: string;
  detail: string;
  value: string;
  icon: typeof Users;
  tone?: "default" | "alert" | "success";
}) {
  const rowClass = tone === "alert"
    ? `${styles.ledgerRow} ${styles.ledgerRowAlert}`
    : tone === "success"
      ? `${styles.ledgerRow} ${styles.ledgerRowSuccess}`
      : styles.ledgerRow;
  return (
    <div className={rowClass}>
      <span className={styles.ledgerIcon}><Icon size={18} /></span>
      <div className={styles.ledgerCopy}>
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <strong className={styles.ledgerValue}>{value}</strong>
    </div>
  );
}

function formatCount(value: number) {
  return new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 0 }).format(value);
}

export default function IntegrationMonthlyReportPage() {
  const workspace = useWorkspace();
  const [reportState, setReportState] = useState<{ key: string; report: ReportResult } | null>(null);
  const [requestState, setRequestState] = useState<{ key: string; loading: boolean; error?: string }>({ key: "", loading: true });
  const [selectedMonths, setSelectedMonths] = useState<number[]>([new Date().getMonth() + 1]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [copied, setCopied] = useState(false);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const [planRequest, setPlanRequest] = useState<{ key: string; loading: boolean; error?: string; setupRequired?: boolean }>({ key: "", loading: true });
  const [planForm, setPlanForm] = useState<PlanForm>(EMPTY_PLAN);
  const [planSaving, setPlanSaving] = useState(false);
  const [planSavedKey, setPlanSavedKey] = useState("");
  const [planRetryVersion, setPlanRetryVersion] = useState(0);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [presentationInitialMonths, setPresentationInitialMonths] = useState<number[]>([]);

  const role = workspace.role.toLowerCase().trim().replaceAll("_", " ");
  const canView = ["integration responsable", "integration second", "super admin", "admin"].includes(role);
  const context = typeof window === "undefined" ? null : getActiveContext();
  const activeUser = typeof window === "undefined" ? null : getActiveUserInfo();
  const selectedChurch = typeof window === "undefined" ? null : readJsonStorage<{ id?: string }>("selected_church");
  const churchId = (context?.context_type === "integration" ? context.church_id : "") || activeUser?.church_id || selectedChurch?.id || "";
  const requestKey = `${churchId}:${retryVersion}`;
  const sortedMonths = selectedMonths.slice().sort((a, b) => a - b);
  const reportPeriod = `${selectedYear}-${sortedMonths.map(month => String(month).padStart(2, "0")).join(",")}`;
  const planKey = `${churchId}:${reportPeriod}`;
  const planRequestKey = `${planKey}:${planRetryVersion}`;
  const report = reportState?.key === requestKey ? reportState.report : null;
  const planLoading = planRequest.key !== planRequestKey || planRequest.loading;
  const planError = planRequest.key === planRequestKey ? planRequest.error : "";
  const planSetupRequired = planRequest.key === planRequestKey && Boolean(planRequest.setupRequired);
  const loading = !workspace.ready || (canView && Boolean(churchId) && (requestState.key !== requestKey || requestState.loading));
  const error = workspace.ready && canView && !churchId
    ? "Aucune église n’est liée à cette session d’intégration."
    : requestState.key === requestKey ? requestState.error || "" : "";

  useEffect(() => {
    if (!workspace.ready || !canView || !churchId) return;

    let active = true;
    (async () => {
      try {
        const token = await getFreshAccessToken();
        let result = await getIntegrationMonthlySummary(churchId, token);
        if (!result.success && /non authentifi/i.test(result.error || "")) {
          const refreshed = await getFreshAccessToken(true);
          if (refreshed) {
            result = await getIntegrationMonthlySummary(churchId, refreshed);
          }
        }
        if (!active) return;
        if (result.success) {
          setReportState({ key: requestKey, report: result });
          setRequestState({ key: requestKey, loading: false });
        } else {
          setRequestState({ key: requestKey, loading: false, error: result.error });
        }
      } catch {
        if (active) setRequestState({ key: requestKey, loading: false, error: "Le bilan n’a pas pu être chargé. Réessaie dans un instant." });
      }
    })();
    return () => { active = false; };
  }, [canView, churchId, requestKey, workspace.ready]);

  useEffect(() => {
    if (!workspace.ready || !canView || !churchId) return;
    let active = true;
    (async () => {
      try {
        const token = await getFreshAccessToken();
        let result = await getIntegrationMonthlyReportPlan(churchId, reportPeriod, token);
        if (!result.success && /non authentifi/i.test(result.error || "")) {
          const refreshed = await getFreshAccessToken(true);
          if (refreshed) {
            result = await getIntegrationMonthlyReportPlan(churchId, reportPeriod, refreshed);
          }
        }
        if (!active) return;
        if (result.success) {
          const plan = result.plan;
          setPlanForm(plan ? {
            monthlyGuestTarget: plan.monthly_guest_target == null ? "" : String(plan.monthly_guest_target),
            observation: plan.observation || "",
            challenge: plan.challenge || "",
            action: plan.action || "",
            owner: plan.owner || "",
            dueDate: plan.due_date || "",
          } : EMPTY_PLAN);
          setPlanRequest({ key: planRequestKey, loading: false });
        } else {
          setPlanForm(EMPTY_PLAN);
          setPlanSavedKey("");
          setPlanRequest({ key: planRequestKey, loading: false, error: result.error, setupRequired: "setupRequired" in result && result.setupRequired });
        }
      } catch {
        if (active) {
          setPlanForm(EMPTY_PLAN);
          setPlanSavedKey("");
          setPlanRequest({ key: planRequestKey, loading: false, error: "Le plan d’action n’a pas pu être chargé." });
        }
      }
    })();
    return () => { active = false; };
  }, [canView, churchId, planRequestKey, reportPeriod, workspace.ready]);

  const selectedSummaries = useMemo(() => (report?.months || []).filter(summary => {
    const [year, month] = summary.month.split("-").map(Number);
    return year === selectedYear && selectedMonths.includes(month);
  }), [report, selectedMonths, selectedYear]);

  const totals = useMemo(() => selectedSummaries.reduce((sum, month) => ({
    guestsReceived: sum.guestsReceived + month.guestsReceived,
    guestsWithoutFamily: sum.guestsWithoutFamily + month.guestsWithoutFamily,
    guestsWithPhone: sum.guestsWithPhone + month.guestsWithPhone,
    wrongNumbers: sum.wrongNumbers + month.wrongNumbers,
    noAnswer: sum.noAnswer + (month.noAnswer ?? 0),
    callsReached: sum.callsReached + month.callsReached,
    withLocalChurch: sum.withLocalChurch + month.withLocalChurch,
    withoutLocalChurch: sum.withoutLocalChurch + month.withoutLocalChurch,
    chosenLocalChurch: sum.chosenLocalChurch + (month.chosenLocalChurch ?? 0),
    loyaltyEligible: sum.loyaltyEligible + (month.loyaltyEligible ?? month.withoutLocalChurch),
    salvationPrayer: sum.salvationPrayer + month.salvationPrayer,
    integratedCdm: sum.integratedCdm + month.integratedCdm,
    pcnc: sum.pcnc + month.pcnc,
    returnedToChurch: sum.returnedToChurch + month.returnedToChurch,
    returnedWithoutLocalChurch: sum.returnedWithoutLocalChurch + month.returnedWithoutLocalChurch,
    fidelizedWithoutLocalChurch: sum.fidelizedWithoutLocalChurch + month.fidelizedWithoutLocalChurch,
    uninitiatedCalls: sum.uninitiatedCalls + (month.uninitiatedCalls ?? month.guestsWithoutNextStep ?? 0),
    awaitingAssignment: sum.awaitingAssignment + (month.awaitingAssignment ?? 0),
    awaitingContact: sum.awaitingContact + (month.awaitingContact ?? 0),
    guestsWithoutNextStep: sum.guestsWithoutNextStep + (month.uninitiatedCalls ?? month.guestsWithoutNextStep ?? 0),
  }), {
    guestsReceived: 0, guestsWithoutFamily: 0, guestsWithPhone: 0, wrongNumbers: 0, noAnswer: 0, callsReached: 0,
    withLocalChurch: 0, withoutLocalChurch: 0, chosenLocalChurch: 0, loyaltyEligible: 0, salvationPrayer: 0, integratedCdm: 0,
    pcnc: 0, returnedToChurch: 0, returnedWithoutLocalChurch: 0, fidelizedWithoutLocalChurch: 0,
    uninitiatedCalls: 0, awaitingAssignment: 0, awaitingContact: 0, guestsWithoutNextStep: 0,
  }), [selectedSummaries]);

  const familyCounts = useMemo(() => {
    const normalize = (value: string) => value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
    const counts = new Map<string, { name: string; count: number }>();
    for (const name of report?.families || []) counts.set(normalize(name), { name, count: 0 });
    for (const month of selectedSummaries) {
      for (const family of month.families) {
        const key = normalize(family.familyName);
        const current = counts.get(key);
        counts.set(key, { name: current?.name || family.familyName, count: (current?.count || 0) + family.count });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  }, [report, selectedSummaries]);

  const guestsWithFamily = familyCounts.reduce((sum, family) => sum + family.count, 0);
  const formatRate = (numerator: number, denominator: number) => denominator > 0
    ? new Intl.NumberFormat("fr-BE", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(numerator / denominator)
    : "—";
  const loyaltyRate = formatLoyaltyRate(totals.fidelizedWithoutLocalChurch, totals.loyaltyEligible);
  const loyaltyDetail = `${formatCount(totals.fidelizedWithoutLocalChurch)} sur ${formatCount(totals.loyaltyEligible)} éligibles`;
  const contactRate = formatRate(totals.guestsWithPhone, totals.guestsReceived);
  const callRate = formatRate(totals.callsReached, totals.guestsWithPhone);
  const allMonthsSelected = selectedMonths.length === 12;
  const yearOptions = Array.from(new Set([
    new Date().getFullYear(),
    ...(report?.months || []).map(month => Number(month.month.slice(0, 4))),
  ])).sort((a, b) => b - a);
  const periodLabel = allMonthsSelected
    ? `Toute l’année ${selectedYear}`
    : `${selectedMonths.slice().sort((a, b) => a - b).map(month => MONTHS[month - 1]).join(", ")} ${selectedYear}`;

  const monthlyTrend = Array.from({ length: 12 }, (_, index) => {
    const monthNumber = index + 1;
    const summary = report?.months.find(item => item.month === `${selectedYear}-${String(monthNumber).padStart(2, "0")}`);
    const received = summary?.guestsReceived || 0;
    const { eligible, fidelized } = monthlyLoyalty(summary);
    return {
      month: MONTH_SHORT[index],
      monthNumber,
      received,
      fidelized,
      eligible,
      rateText: formatLoyaltyRate(fidelized, eligible),
      selected: selectedMonths.includes(monthNumber),
    };
  });
  const trendMax = Math.max(1, ...monthlyTrend.map(month => month.received));
  const targetValue = planForm.monthlyGuestTarget.trim() === "" ? null : Number(planForm.monthlyGuestTarget);
  const targetTotal = targetValue !== null && Number.isInteger(targetValue) && targetValue >= 0 ? targetValue * selectedMonths.length : null;
  const safeTargetTotal = targetTotal ?? 0;
  const targetProgress = targetTotal && targetTotal > 0 ? Math.min(100, Math.round(totals.guestsReceived / targetTotal * 100)) : null;

  const toggleMonth = (month: number) => setSelectedMonths(current => current.includes(month)
    ? current.length > 1 ? current.filter(value => value !== month) : current
    : [...current, month].sort((a, b) => a - b));

  const copySummary = async () => {
    const lines = [
      `Bilan mensuel — ${periodLabel}`,
      `Invités reçus : ${formatCount(totals.guestsReceived)}`,
      `Invités avec téléphone : ${formatCount(totals.guestsWithPhone)}`,
      `Taux de contact (avec téléphone / invités reçus) : ${contactRate}`,
      `Appels aboutis : ${formatCount(totals.callsReached)}`,
      `Appels aboutis parmi les numéros enregistrés : ${callRate}`,
      `Numéros erronés : ${formatCount(totals.wrongNumbers)}`,
      `Ne décroche pas suite à plusieurs relances : ${formatCount(totals.noAnswer)}`,
      `Avec église locale : ${formatCount(totals.withLocalChurch)}`,
      `Sans église locale : ${formatCount(totals.withoutLocalChurch)}`,
      `Prière du salut : ${formatCount(totals.salvationPrayer)}`,
      `Invités rattachés à une famille : ${formatCount(guestsWithFamily)}`,
      `Intégrés en C.D.M. : ${formatCount(totals.integratedCdm)}`,
      `Inscrits ou intéressés au P.C.N.C. : ${formatCount(totals.pcnc)}`,
      `Revenus au culte : ${formatCount(totals.returnedToChurch)}`,
      `Ont choisi notre église : ${formatCount(totals.chosenLocalChurch)}`,
      `Fidélisation : ${loyaltyDetail} (${loyaltyRate})`,
      LOYALTY_COHORT,
      LOYALTY_RULE,
      `Appels non entamés : ${formatCount(totals.uninitiatedCalls)} / ${formatCount(totals.guestsReceived)} (${formatCount(totals.awaitingAssignment)} en attente de conseiller, ${formatCount(totals.awaitingContact)} en attente de premier appel)`,
      ...(targetTotal === null ? [] : [`Objectif d’accueil : ${formatCount(targetValue ?? 0)} par mois, soit ${formatCount(targetTotal)} sur la période`]),
      `Évolution ${selectedYear} par mois d’arrivée`,
      ...monthlyTrend.filter(month => month.selected).map(month => `• ${MONTHS[month.monthNumber - 1]} : ${formatCount(month.received)} reçus, ${formatCount(month.fidelized)} fidélisés sur ${formatCount(month.eligible)} éligibles (${month.rateText})`),
      "Répartition par famille :",
      ...familyCounts.map(family => `• ${family.name} : ${formatCount(family.count)}`),
      `Sans famille affectée : ${formatCount(totals.guestsWithoutFamily)}`,
      ...(planForm.observation.trim() ? [`Constat : ${planForm.observation.trim()}`] : []),
      ...(planForm.challenge.trim() ? [`Défi : ${planForm.challenge.trim()}`] : []),
      ...(planForm.action.trim() ? [`Action : ${planForm.action.trim()}`] : []),
      ...(planForm.owner.trim() ? [`Responsable : ${planForm.owner.trim()}`] : []),
      ...(planForm.dueDate ? [`Échéance : ${planForm.dueDate}`] : []),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const copyPresentationLink = async () => {
    if (typeof window === "undefined") return;
    const url = new URL("/presentation", window.location.origin);
    if (churchId) url.searchParams.set("church", churchId);
    url.searchParams.set("year", String(selectedYear));
    url.searchParams.set("months", selectedMonths.slice().sort((a, b) => a - b).join(","));
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedPublicLink(true);
      window.setTimeout(() => setCopiedPublicLink(false), 2200);
    } catch {
      setCopiedPublicLink(false);
    }
  };

  const savePlan = async () => {
    if (!churchId || planLoading || planError || planSetupRequired) return;
    setPlanSaving(true);
    setPlanSavedKey("");
    try {
      const accessToken = await getFreshAccessToken();
      const result = await saveIntegrationMonthlyReportPlan({
        churchId,
        period: reportPeriod,
        monthlyGuestTarget: targetValue,
        observation: planForm.observation,
        challenge: planForm.challenge,
        action: planForm.action,
        owner: planForm.owner,
        dueDate: planForm.dueDate,
        accessToken,
      });
      if (result.success) {
        setPlanSavedKey(planKey);
        setPlanRequest({ key: planRequestKey, loading: false });
      } else {
        setPlanRequest({ key: planRequestKey, loading: false, error: result.error, setupRequired: "setupRequired" in result && result.setupRequired });
      }
    } catch {
      setPlanRequest({ key: planRequestKey, loading: false, error: "L’enregistrement a échoué. Réessaie dans un instant." });
    } finally {
      setPlanSaving(false);
    }
  };

  const closePresentation = useCallback(() => {
    setPresentationOpen(false);
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element;
        mozFullScreenElement?: Element;
        msFullscreenElement?: Element;
        webkitExitFullscreen?: () => void;
        mozCancelFullScreen?: () => void;
        msExitFullscreen?: () => void;
      };
      const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement);
      if (isFs) {
        if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => undefined);
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        else if (doc.mozCancelFullScreen) doc.mozCancelFullScreen();
        else if (doc.msExitFullscreen) doc.msExitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  const openPresentation = () => {
    setPresentationInitialMonths(selectedMonths.slice());
    setPresentationOpen(true);
  };

  if (!workspace.ready) return <PoimenLoader variant="page" label="Chargement du bilan…" />;

  if (!canView) {
    return (
      <main className={styles.page}>
        <IntegrationSubNav />
        <section className={styles.accessCard}>
          <FileChartColumnIncreasing size={26} />
          <h1>Bilan mensuel</h1>
          <p>Cette page est réservée aux responsables et seconds de l’Intégration.</p>
        </section>
      </main>
    );
  }

  return (
    <>
      <main className={styles.page}>
        <IntegrationSubNav />

        <header className={styles.header}>
          <div className={styles.heading}>
            <h1>Bilan mensuel</h1>
            <p>Synthèse de <strong>{periodLabel}</strong>, prête à partager ou à projeter au conseil pastoral.</p>
          </div>
          <div className={styles.headerActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => void copySummary()} disabled={loading || !report}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              <span>{copied ? "Résumé copié" : "Copier le résumé"}</span>
            </button>
            <button
              type="button"
              onClick={() => void copyPresentationLink()}
              className={styles.secondaryButton}
              title="Copier le lien direct ouvrable sans connexion sur un projecteur"
            >
              {copiedPublicLink ? <Check size={16} /> : <Share2 size={16} />}
              <span>{copiedPublicLink ? "Lien copié" : "Lien projecteur"}</span>
            </button>
            <button type="button" className={styles.presentationButton} onClick={openPresentation} disabled={loading || !report}>
              <Play size={15} fill="currentColor" />
              <span>Présenter le bilan</span>
            </button>
          </div>
        </header>

        <section className={styles.filterPanel} aria-label="Sélection de la période">
          <div className={styles.filterTop}>
            <div>
              <h2>Période analysée</h2>
              <p>Clique sur un ou plusieurs mois pour cumuler les indicateurs.</p>
            </div>
            <label className={styles.yearSelect}>
              Année
              <select value={selectedYear} onChange={event => setSelectedYear(Number(event.target.value))}>
                {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
            </label>
          </div>
          <div className={styles.monthControls}>
            <div className={styles.months} role="group" aria-label="Mois inclus dans le bilan">
              {MONTHS.map((month, idx) => (
                <button
                  key={month}
                  type="button"
                  aria-pressed={selectedMonths.includes(idx + 1)}
                  className={styles.monthButton}
                  onClick={() => toggleMonth(idx + 1)}
                >
                  {MONTH_SHORT[idx]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`${styles.allMonths} ${allMonthsSelected ? styles.allMonthsActive : ""}`}
              aria-pressed={allMonthsSelected}
              onClick={() => setSelectedMonths(allMonthsSelected ? [new Date().getMonth() + 1] : MONTHS.map((_, idx) => idx + 1))}
            >
              Toute l’année
            </button>
          </div>
        </section>

        {error && (
          <div className={styles.errorCard} role="alert">
            <span>{error}</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setRetryVersion(version => version + 1)}>Réessayer</button>
              {/non authentifi/i.test(error) && (
                <a href="/login" className={styles.presentationButton} style={{ textDecoration: "none" }}>Se reconnecter</a>
              )}
            </div>
          </div>
        )}

        {loading ? (
          <PoimenLoader variant="section" label="Chargement des indicateurs…" />
        ) : report && (
          <>
            {totals.guestsReceived === 0 && (
              <div className={styles.emptyPeriod}>Aucun invité n’a été enregistré sur cette période.</div>
            )}

            <section className={styles.heroMetrics} aria-label="Indicateurs principaux">
              <MetricCard
                label="Invités reçus"
                value={formatCount(totals.guestsReceived)}
                detail={totals.guestsReceived <= 1 ? "Selon sa date d’arrivée" : "Selon leur date d’arrivée"}
                icon={Users}
              />
              <MetricCard
                label="Numéro laissé"
                value={formatCount(totals.guestsWithPhone)}
                detail={`${contactRate} des invités reçus`}
                icon={Phone}
              />
              <MetricCard
                label="Appels aboutis"
                value={formatCount(totals.callsReached)}
                detail={`${callRate} des numéros enregistrés`}
                icon={RotateCw}
              />
              <MetricCard
                label="Fidélisation"
                value={loyaltyRate}
                detail={loyaltyDetail}
                icon={HeartHandshake}
              />
            </section>

            <section className={styles.contentSection} aria-labelledby="trend-title">
              <div className={styles.sectionHeader}>
                <div>
                  <h2 id="trend-title">Évolution mensuelle en {selectedYear}</h2>
                  <p>Invités reçus et taux de fidélisation actuel des invités éligibles, par mois d’arrivée.</p>
                </div>
                <div className={styles.chartLegend}>
                  <span><i /> Invités reçus</span>
                  <span className={styles.chartLegendTeal}><i /> Fidélisation (%)</span>
                </div>
              </div>
              <div className={styles.trendChartWrapper}>
                <div className={styles.trendChart} role="list" aria-label={`Invités reçus et fidélisation par mois en ${selectedYear}`}>
                  {monthlyTrend.map(month => (
                    <div
                      className={`${styles.trendMonth} ${month.selected ? styles.trendMonthSelected : ""}`}
                      key={month.monthNumber}
                      role="listitem"
                      aria-label={`${MONTHS[month.monthNumber - 1]} : ${formatCount(month.received)} invités reçus, fidélisation : ${month.eligible ? month.rateText : "non applicable"}`}
                    >
                      <span className={styles.trendCount}>{formatCount(month.received)}</span>
                      <div className={styles.trendBarTrack}>
                        <span style={{ height: `${month.received ? Math.max(6, month.received / trendMax * 100) : 0}%` }} />
                      </div>
                      <span className={styles.trendMonthLabel}>{month.month}</span>
                      <span className={`${styles.trendFidelized} ${month.eligible ? styles.trendFidelizedRate : ""}`}>
                        {month.rateText}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className={styles.contentSection} aria-labelledby="families-title">
              <div className={styles.sectionHeader}>
                <div>
                  <h2 id="families-title">Répartition par Famille de Disciples</h2>
                  <p>Invités de la période selon la famille renseignée sur leur fiche.</p>
                </div>
                <div className={styles.familyTotal}>
                  <strong>{formatCount(guestsWithFamily)}</strong>
                  <span>rattaché{guestsWithFamily > 1 ? "s" : ""}</span>
                </div>
              </div>
              <div className={styles.familyList}>
                {familyCounts.length ? familyCounts.map(family => (
                  <div className={styles.familyRow} key={family.name}>
                    <div className={styles.familyName}>{family.name}</div>
                    <div className={styles.familyTrack} aria-hidden="true">
                      <span style={{ width: `${guestsWithFamily ? family.count / guestsWithFamily * 100 : 0}%` }} />
                    </div>
                    <strong className={styles.familyCount}>{formatCount(family.count)}</strong>
                  </div>
                )) : <p className={styles.noFamilies}>Aucune famille n’est enregistrée pour cette église.</p>}
              </div>
              {totals.guestsWithoutFamily > 0 && (
                <p className={styles.historyNote}>
                  {formatCount(totals.guestsWithoutFamily)} invité{totals.guestsWithoutFamily > 1 ? "s" : ""} de la période {totals.guestsWithoutFamily > 1 ? "sont" : "est"} encore sans famille affectée.
                </p>
              )}
            </section>

            <div className={styles.lowerGrid}>
              <section className={styles.contentSection} aria-labelledby="welcome-title">
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 id="welcome-title">Accueil et profil des invités</h2>
                    <p>Situation déclarée à l’arrivée et points d’attention téléphoniques.</p>
                  </div>
                </div>
                <div className={styles.ledgerList}>
                  <LedgerRow label="Sans église locale déclarée" detail="À l’arrivée, y compris les réponses manquantes" value={formatCount(totals.withoutLocalChurch)} icon={Users} />
                  <LedgerRow label="Avec une église locale" detail="Déclarée sur la fiche d’accueil" value={formatCount(totals.withLocalChurch)} icon={Users} />
                  <LedgerRow label="Prière du salut" detail="Réponse positive lors du culte" value={formatCount(totals.salvationPrayer)} icon={HeartHandshake} />
                  <LedgerRow label="Numéros erronés" detail="Signalés comme invalides dans le suivi" value={formatCount(totals.wrongNumbers)} icon={PhoneOff} />
                  <LedgerRow label="Sans réponse aux relances" detail="Ne décroche pas après plusieurs essais" value={formatCount(totals.noAnswer)} icon={PhoneForwarded} />
                  <LedgerRow
                    label="Appels non entamés"
                    detail={totals.uninitiatedCalls === 0
                      ? "Tous les invités actifs ont été pris en charge."
                      : `${formatCount(totals.awaitingAssignment)} sans conseiller · ${formatCount(totals.awaitingContact)} sans premier échange`}
                    value={formatCount(totals.uninitiatedCalls)}
                    icon={Activity}
                    tone={totals.uninitiatedCalls > 0 ? "alert" : "success"}
                  />
                </div>
              </section>

              <section className={styles.contentSection} aria-labelledby="journey-title">
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 id="journey-title">Étapes d’ancrage dans l’église</h2>
                    <p>Avancée concrète des personnes accueillies sur la période.</p>
                  </div>
                </div>
                <div className={styles.ledgerList}>
                  <LedgerRow
                    label="Revenus au culte"
                    detail="Retour confirmé ou présence un dimanche après l’accueil"
                    value={formatCount(totals.returnedToChurch)}
                    icon={RotateCw}
                    tone={totals.returnedToChurch > 0 ? "success" : "default"}
                  />
                  <LedgerRow label="Intégrés en cellule (CDM)" detail="Participation active à une cellule de maison" value={formatCount(totals.integratedCdm)} icon={Users} />
                  <LedgerRow label="Parcours PCNC" detail="Inscrits ou intéressés par la formation" value={formatCount(totals.pcnc)} icon={FileChartColumnIncreasing} />
                  <LedgerRow label="Rattachés à une famille" detail={`${formatRate(guestsWithFamily, totals.guestsReceived)} des invités reçus`} value={formatCount(guestsWithFamily)} icon={Users} />
                  <LedgerRow label="Ont choisi notre église" detail="Choix déclaré, quelle que soit l’église d’origine" value={formatCount(totals.chosenLocalChurch)} icon={Users} />
                  <LedgerRow label="Invités fidélisés" detail={`${loyaltyRate} sur ${formatCount(totals.loyaltyEligible)} éligibles`} value={formatCount(totals.fidelizedWithoutLocalChurch)} icon={HeartHandshake} />
                </div>
              </section>
            </div>

            <section className={styles.contentSection} aria-labelledby="plan-title">
              <div className={styles.sectionHeader}>
                <div>
                  <h2 id="plan-title">Objectif et plan d’action</h2>
                  <p>Notes partagées entre responsables de l’Intégration et reprises dans la présentation.</p>
                </div>
                <span className={styles.planPeriod}>{periodLabel}</span>
              </div>
              {planLoading && <div className={styles.planStatus}>Chargement du plan…</div>}
              {planError && (
                <div className={styles.planError} role="alert">
                  <strong>{planError}</strong>
                  {planSetupRequired ? (
                    <span>Exécute le script <code>supabase/patch_v7.6_bilan_integration.sql</code> dans Supabase puis recharge la page.</span>
                  ) : (
                    <button type="button" className={styles.retryPlan} onClick={() => setPlanRetryVersion(version => version + 1)}>Réessayer</button>
                  )}
                </div>
              )}
              <div className={styles.planGrid}>
                <div className={styles.objectiveCard}>
                  <span className={styles.metricIcon}><Target size={19} /></span>
                  <label htmlFor="monthly-target">Objectif d’invités par mois</label>
                  <div className={styles.targetInputWrap}>
                    <input
                      id="monthly-target"
                      inputMode="numeric"
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      value={planForm.monthlyGuestTarget}
                      onChange={event => { setPlanForm(current => ({ ...current, monthlyGuestTarget: event.target.value })); setPlanSavedKey(""); }}
                      disabled={planLoading || Boolean(planError) || planSetupRequired}
                      placeholder="Ex. 25"
                    />
                    <span>invités / mois</span>
                  </div>
                  <p>
                    {targetTotal === null
                      ? "Aucun objectif défini pour l’instant."
                      : `Objectif cumulé : ${formatCount(safeTargetTotal)} (${formatCount(targetValue ?? 0)} × ${selectedMonths.length} mois)`}
                  </p>
                  {targetProgress !== null && (
                    <div className={styles.progressBlock}>
                      <div className={styles.progressTrack}><span style={{ width: `${targetProgress}%` }} /></div>
                      <span>{targetProgress} % atteint · {formatCount(totals.guestsReceived)} sur {formatCount(safeTargetTotal)}</span>
                    </div>
                  )}
                </div>

                <div className={styles.actionPlan}>
                  <div className={styles.planFields}>
                    <label className={styles.fullField}>
                      Constat principal
                      <textarea
                        maxLength={2000}
                        rows={2}
                        value={planForm.observation}
                        onChange={event => { setPlanForm(current => ({ ...current, observation: event.target.value })); setPlanSavedKey(""); }}
                        disabled={planLoading || Boolean(planError) || planSetupRequired}
                        placeholder="Que montrent les chiffres de cette période ?"
                      />
                    </label>
                    <label>
                      Défi prioritaire
                      <textarea
                        maxLength={2000}
                        rows={2}
                        value={planForm.challenge}
                        onChange={event => { setPlanForm(current => ({ ...current, challenge: event.target.value })); setPlanSavedKey(""); }}
                        disabled={planLoading || Boolean(planError) || planSetupRequired}
                        placeholder="Quel point demande une attention ?"
                      />
                    </label>
                    <label>
                      Action décidée
                      <textarea
                        maxLength={2000}
                        rows={2}
                        value={planForm.action}
                        onChange={event => { setPlanForm(current => ({ ...current, action: event.target.value })); setPlanSavedKey(""); }}
                        disabled={planLoading || Boolean(planError) || planSetupRequired}
                        placeholder="Quelle action concrète sera menée ?"
                      />
                    </label>
                    <label>
                      Responsable
                      <input
                        maxLength={200}
                        value={planForm.owner}
                        onChange={event => { setPlanForm(current => ({ ...current, owner: event.target.value })); setPlanSavedKey(""); }}
                        disabled={planLoading || Boolean(planError) || planSetupRequired}
                        placeholder="Nom du responsable"
                      />
                    </label>
                    <label>
                      Échéance
                      <input
                        type="date"
                        value={planForm.dueDate}
                        onChange={event => { setPlanForm(current => ({ ...current, dueDate: event.target.value })); setPlanSavedKey(""); }}
                        disabled={planLoading || Boolean(planError) || planSetupRequired}
                      />
                    </label>
                  </div>
                  <div className={styles.planFooter}>
                    <span className={styles.saveMessage} aria-live="polite">
                      {planSavedKey === planKey ? <><Check size={16} /> Plan enregistré et partagé</> : ""}
                    </span>
                    <button
                      type="button"
                      className={styles.presentationButton}
                      onClick={() => void savePlan()}
                      disabled={planSaving || planLoading || Boolean(planError) || planSetupRequired}
                    >
                      {planSaving ? <LoaderCircle size={16} /> : <Save size={16} />}
                      <span>{planSaving ? "Enregistrement…" : "Enregistrer le plan"}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <details className={styles.methodDetails}>
              <summary>
                <span className={styles.methodSummaryTitle}>
                  <BarChart3 size={17} />
                  <span>Comment lire et interpréter ces indicateurs</span>
                </span>
                <span className={styles.methodSummaryHint}>Afficher le détail</span>
              </summary>
              <ul className={styles.methodList}>
                <li>
                  <strong>Invités reçus :</strong>
                  <span>Nouveaux arrivants dont la date d’arrivée se situe dans les mois sélectionnés.</span>
                </li>
                <li>
                  <strong>Numéro laissé :</strong>
                  <span>Part des invités ayant indiqué un numéro de téléphone exploitable sur leur fiche.</span>
                </li>
                <li>
                  <strong>Appels aboutis :</strong>
                  <span>Proportion calculée parmi les invités ayant laissé un numéro.</span>
                </li>
                <li>
                  <strong>Fidélisation :</strong>
                  <span>{LOYALTY_COHORT} {LOYALTY_RULE}</span>
                </li>
                <li>
                  <strong>Appels non entamés :</strong>
                  <span>Invités actifs en attente de conseiller ou d’un premier échange téléphonique confirmé.</span>
                </li>
                <li>
                  <strong>Familles de Disciples :</strong>
                  <span>Famille actuellement renseignée sur la fiche de chaque invité reçu sur la période.</span>
                </li>
              </ul>
            </details>
          </>
        )}
      </main>

      {presentationOpen && (
        <IntegrationPresentation
          periodLabel={periodLabel}
          year={selectedYear}
          totals={totals}
          families={familyCounts}
          monthlyTrend={monthlyTrend}
          targetTotal={targetTotal}
          plan={planForm}
          planLoading={planLoading}
          planError={planError || (planSetupRequired ? "Le plan d’action nécessite une mise à jour." : undefined)}
          selectedMonths={selectedMonths}
          onSelectMonths={setSelectedMonths}
          initialMonths={presentationInitialMonths}
          onClose={closePresentation}
        />
      )}
    </>
  );
}
