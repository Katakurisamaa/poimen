"use client";

import { useEffect, useMemo, useState } from "react";
import { FileText, MessageSquare, RotateCcw, SlidersHorizontal } from "lucide-react";
import PoimenLoader from "@/components/brand/PoimenLoader";
import { getIntegrationInvites, listIntegrationTeam } from "@/app/actions/auth";
import IntegrationSubNav from "@/components/integration/IntegrationSubNav";
import PeopleStatistics from "@/components/experience/PeopleStatistics";
import CrCallCenterModal from "@/components/experience/CrCallCenterModal";
import CounselorCrWhatsAppModal from "@/components/experience/CounselorCrWhatsAppModal";
import CustomDatePicker from "@/components/ui/CustomDatePicker";
import CustomSelect from "@/components/ui/CustomSelect";
import { getActiveContext, getActiveUserInfo, readJsonStorage } from "@/lib/client-session";
import { getFreshAccessToken } from "@/lib/supabase";
import { assignedCounselorId } from "@/lib/counselor-assignment";
import { filterElapsedDateKeys } from "@/lib/date-utils";
import { DEFAULT_DISCIPLE_FAMILIES } from "@/lib/default-disciple-families";
import { hasChosenLocalChurch, hasReturnedToChurch, isGuestFidelized, loyaltyWindow } from "@/lib/guest-loyalty";
import { useWorkspace } from "@/lib/use-workspace";
import soulStyles from "../affectation/SoulsWorkspace.module.css";
import filterStyles from "../affectation/Affectation.module.css";

interface StatsGuest {
  id: string;
  civility: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  arrivalDate: string;
  event: string;
  aps: boolean;
  localChurch: boolean;
  choisiNotreEglise: boolean;
  autreEglise?: string;
  responsible: string;
  assigned_to?: string | null;
  status: string;
  famille_disciple?: string;
  statutAffectation?: string;
  suiviTermine?: boolean;
  motifRetrait?: string;
  archived?: boolean;
  attendance: Record<string, boolean>;
  appelAbouti: boolean;
  groupeWhatsapp: boolean;
  prevuRevenir: boolean;
  estRevenuCulte: boolean;
  cocktailBienvenue: boolean;
  pcnc: boolean;
  p101: boolean;
  p201: boolean;
  p301: boolean;
  terminePCNC: boolean;
  baptemeEau: boolean;
  veutServir: boolean;
  devenuStar: boolean;
  interetFormation: boolean;
  interetCDM: boolean;
  integreCDM: boolean;
  interetBapteme: boolean;
  dansFamilleDisciple: boolean;
  piliers1: boolean;
  piliers2: boolean;
  piliers3: boolean;
  piliers4: boolean;
  termine12Piliers: boolean;
  souhaitSuivi: boolean;
  rdvPastoral: boolean;
  neDecrochePas: boolean;
  fauxNumero: boolean;
  commentaire?: string;
  commentaireSuivi?: string;
  souhaiteEtreContacte?: boolean;
}

function mapGuest(g: any): StatsGuest {
  const isAssigned = Boolean(g.assigned_to || (g.responsible && g.responsible !== "Non assigné" && g.responsible.trim() !== ""));
  const rawStatut = g.statut_affectation || g.commentaire_suivi?.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const motifRetrait = g.motif_retrait || g.commentaire_suivi?.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const hadPastFollowup = rawStatut === "sans_suite" || rawStatut === "conserve" || Boolean(g.appel_abouti);
  const isFreshUnassigned = !isAssigned && !hadPastFollowup;
  return {
    id: g.id,
    civility: g.civility || "M.",
    firstName: g.first_name || "",
    lastName: g.last_name || "",
    phone: g.phone || "",
    email: g.email || "",
    arrivalDate: g.arrival_date || "",
    event: g.event || "Culte",
    aps: Boolean(g.aps),
    localChurch: Boolean(g.local_church),
    choisiNotreEglise: hasChosenLocalChurch(g),
    autreEglise: g.autre_eglise || "",
    responsible: g.responsible || "Non assigné",
    assigned_to: g.assigned_to || null,
    status: g.status || "Nouveau",
    famille_disciple: g.famille_disciple || "AUCUNE",
    statutAffectation:
      rawStatut === "sans_suite"
        ? "sans_suite"
        : rawStatut === "conserve" || (isAssigned && !isFreshUnassigned && Boolean(g.appel_abouti))
          ? "conserve"
          : rawStatut || (isAssigned ? "en_attente_contact" : "a_affecter"),
    suiviTermine: Boolean(g.suivi_termine || motifRetrait === "suivi_termine"),
    motifRetrait: motifRetrait || "",
    archived: Boolean(g.archived),
    attendance: g.attendance || {},
    appelAbouti: isFreshUnassigned ? false : Boolean(g.appel_abouti),
    groupeWhatsapp: isFreshUnassigned ? false : Boolean(g.groupe_whatsapp),
    prevuRevenir: isFreshUnassigned ? false : Boolean(g.prevu_revenir),
    estRevenuCulte: Boolean(g.est_revenu_culte),
    cocktailBienvenue: isFreshUnassigned ? false : Boolean(g.cocktail_bienvenue),
    pcnc: isFreshUnassigned ? false : Boolean(g.pcnc),
    p101: isFreshUnassigned ? false : Boolean(g.p101),
    p201: isFreshUnassigned ? false : Boolean(g.p201),
    p301: isFreshUnassigned ? false : Boolean(g.p301),
    terminePCNC: isFreshUnassigned ? false : Boolean(g.termine_pcnc),
    baptemeEau: isFreshUnassigned ? false : Boolean(g.bapteme_eau),
    veutServir: isFreshUnassigned ? false : Boolean(g.veut_servir),
    devenuStar: isFreshUnassigned ? false : Boolean(g.devenu_star),
    interetFormation: Boolean(g.interet_formation),
    interetCDM: isFreshUnassigned ? false : Boolean(g.interet_cdm),
    integreCDM: isFreshUnassigned ? false : Boolean(g.integre_cdm),
    interetBapteme: Boolean(g.interet_bapteme),
    dansFamilleDisciple: isFreshUnassigned ? false : Boolean(g.dans_famille_disciple),
    piliers1: isFreshUnassigned ? false : Boolean(g.piliers_1),
    piliers2: isFreshUnassigned ? false : Boolean(g.piliers_2),
    piliers3: isFreshUnassigned ? false : Boolean(g.piliers_3),
    piliers4: isFreshUnassigned ? false : Boolean(g.piliers_4),
    termine12Piliers: isFreshUnassigned ? false : Boolean(g.termine_12_piliers),
    souhaitSuivi: isFreshUnassigned ? false : Boolean(g.souhait_suivi),
    rdvPastoral: isFreshUnassigned ? false : Boolean(g.rdv_pastoral),
    neDecrochePas: isFreshUnassigned ? false : Boolean(g.ne_decroche_pas || /\[NE_DECROCHE_PAS\]/i.test(g.commentaire_suivi || "")),
    fauxNumero: isFreshUnassigned ? false : Boolean(g.faux_numero || /\[FAUX_NUMERO\]/i.test(g.commentaire_suivi || "")),
    commentaire: g.commentaire || "",
    commentaireSuivi: isFreshUnassigned ? "" : (g.commentaire_suivi || ""),
    souhaiteEtreContacte: g.souhaite_etre_contacte !== false,
  };
}

function getDaysOfMonth(year: number, month: number, dayOfWeek: number) {
  const dates: string[] = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    if (d.getDay() === dayOfWeek) {
      dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

export default function RapportsIntegrationPage() {
  const workspace = useWorkspace();
  const [loading, setLoading] = useState(true);
  const [guests, setGuests] = useState<StatsGuest[]>([]);
  const [counselors, setCounselors] = useState<{ id: string; display_name: string }[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [arrivalDates, setArrivalDates] = useState<string[]>([]);
  const [counselorFilter, setCounselorFilter] = useState("all");
  const [localChurchFilter, setLocalChurchFilter] = useState("all");
  const [familyFilter, setFamilyFilter] = useState("all");
  const [isCrCallCenterOpen, setIsCrCallCenterOpen] = useState(false);
  const [isCrWhatsAppOpen, setIsCrWhatsAppOpen] = useState(false);

  const roleClean = workspace.role.toLowerCase().trim().replaceAll("_", " ");
  const isLeader = ["integration responsable", "integration second", "super admin", "admin"].includes(roleClean);
  const activeContext = typeof window === "undefined" ? null : getActiveContext();
  const activeUser = typeof window === "undefined" ? null : getActiveUserInfo();
  const selectedChurch = typeof window === "undefined" ? null : readJsonStorage<{ id?: string }>("selected_church");
  const churchId = (activeContext?.context_type === "integration" ? activeContext.church_id : "") || activeUser?.church_id || selectedChurch?.id || "";
  const userId = activeUser?.id || "";

  useEffect(() => {
    if (!workspace.ready || !churchId) {
      if (workspace.ready) setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const token = await getFreshAccessToken();
        let [invitesRes, teamRes] = await Promise.all([
          getIntegrationInvites(churchId, token),
          listIntegrationTeam(churchId, token),
        ]);
        if ((!invitesRes.success || !teamRes.success) && (/non authentifi/i.test(invitesRes.error || "") || /non authentifi/i.test(teamRes.error || ""))) {
          const refreshed = await getFreshAccessToken(true);
          if (refreshed) {
            [invitesRes, teamRes] = await Promise.all([
              getIntegrationInvites(churchId, refreshed),
              listIntegrationTeam(churchId, refreshed),
            ]);
          }
        }
        if (cancelled) return;
        if (invitesRes.success && invitesRes.invites) {
          setGuests(invitesRes.invites.map(mapGuest).filter(g => !g.archived));
        }
        if (teamRes.success && teamRes.team) {
          setCounselors(teamRes.team.map((m: any) => ({ id: m.id, display_name: m.name })));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [workspace.ready, churchId]);

  const now = new Date();
  const thursdays = useMemo(() => getDaysOfMonth(now.getFullYear(), now.getMonth(), 4), []);
  const sundays = useMemo(() => getDaysOfMonth(now.getFullYear(), now.getMonth(), 0), []);

  const calculateRate = (guest: StatsGuest, dates: string[]) => {
    const eligible = guest.arrivalDate
      ? filterElapsedDateKeys(dates).filter(d => d >= guest.arrivalDate)
      : filterElapsedDateKeys(dates);
    if (eligible.length === 0) return 0;
    return Math.round((eligible.filter(d => guest.attendance[d]).length / eligible.length) * 100);
  };

  const filtered = useMemo(() => {
    return guests.filter(g => {
      if (g.statutAffectation === "sans_suite" && !g.suiviTermine) return false;
      if (!isLeader && userId && g.assigned_to !== userId) return false;
      if (arrivalDates.length > 0 && !arrivalDates.includes(g.arrivalDate)) return false;
      if (isLeader && counselorFilter !== "all" && assignedCounselorId(g, counselors) !== counselorFilter) return false;
      if (localChurchFilter === "yes" && !g.localChurch) return false;
      if (localChurchFilter === "no" && g.localChurch) return false;
      const fam = (g.famille_disciple || "AUCUNE").trim();
      if (familyFilter === "AUCUNE" && fam !== "AUCUNE" && fam !== "") return false;
      if (familyFilter !== "all" && familyFilter !== "AUCUNE" && fam.toLowerCase() !== familyFilter.toLowerCase()) return false;
      return true;
    });
  }, [guests, isLeader, userId, arrivalDates, counselorFilter, counselors, localChurchFilter, familyFilter]);

  const myCounselorGuests = useMemo(() => {
    const seen = new Set<string>();
    return guests.filter(g => {
      if (!userId || g.assigned_to !== userId || g.statutAffectation === "sans_suite") return false;
      if (seen.has(g.id)) return false;
      seen.add(g.id);
      return true;
    });
  }, [guests, userId]);

  const activeFilterCount =
    Number(arrivalDates.length > 0) +
    Number(isLeader && counselorFilter !== "all") +
    Number(localChurchFilter !== "all") +
    Number(familyFilter !== "all");

  const resetFilters = () => {
    setArrivalDates([]);
    setCounselorFilter("all");
    setLocalChurchFilter("all");
    setFamilyFilter("all");
  };

  const selectedCounselorName = counselors.find(c => c.id === counselorFilter)?.display_name;
  const avgCDM = Math.round(filtered.reduce((acc, g) => acc + calculateRate(g, thursdays), 0) / (filtered.length || 1));
  const avgCulte = Math.round(filtered.reduce((acc, g) => acc + calculateRate(g, sundays), 0) / (filtered.length || 1));
  const period = loyaltyWindow();
  const fidelises = filtered.filter(g => isGuestFidelized(g, period)).length;
  const availableFamilies = useMemo(() => [...DEFAULT_DISCIPLE_FAMILIES], []);

  return (
    <div className={soulStyles.workspace}>
      <IntegrationSubNav group="reports" />

      <header className={soulStyles.heading}>
        <div className={soulStyles.headingTitle}>
          <h1>{isLeader ? "Statistiques & CR" : "Mon CR & Statistiques"}</h1>
          {!loading && <span className={soulStyles.headingCount}>{filtered.length} personne{filtered.length === 1 ? "" : "s"}</span>}
        </div>
        <div className={soulStyles.headingActions}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(v => !v)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setIsCrWhatsAppOpen(true)}
          >
            <MessageSquare size={15} aria-hidden="true" /> Mon CR WhatsApp
          </button>
          {isLeader && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setIsCrCallCenterOpen(true)}
            >
              <FileText size={15} aria-hidden="true" /> CR Call Center
            </button>
          )}
        </div>
      </header>

      {filtersOpen && (
        <section className={soulStyles.contextBar} aria-label="Filtres des statistiques">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", width: "100%" }}>
            <div className={filterStyles.filterChip}>
              <span className={filterStyles.filterLabel}>Arrivée</span>
              <CustomDatePicker
                size="sm"
                multiple
                clearable
                values={arrivalDates}
                onChangeMultiple={setArrivalDates}
                placeholder="Toutes dates"
                style={{ minWidth: 150 }}
              />
            </div>

            {isLeader && counselors.length > 0 && (
              <div className={filterStyles.filterChip}>
                <span className={filterStyles.filterLabel}>Conseiller</span>
                <CustomSelect
                  size="sm"
                  ariaLabel="Filtrer par conseiller"
                  value={counselorFilter}
                  onChange={setCounselorFilter}
                  searchable={counselors.length >= 6}
                  style={{ minWidth: 170 }}
                  options={[
                    { value: "all", label: "Tous les conseillers" },
                    ...counselors.map(c => ({ value: c.id, label: c.display_name })),
                  ]}
                />
              </div>
            )}

            <div className={filterStyles.filterChip}>
              <span className={filterStyles.filterLabel}>Église</span>
              <CustomSelect
                size="sm"
                ariaLabel="Filtrer par église locale"
                value={localChurchFilter}
                onChange={setLocalChurchFilter}
                searchable={false}
                style={{ minWidth: 140 }}
                options={[
                  { value: "all", label: "Tous" },
                  { value: "no", label: "Sans église" },
                  { value: "yes", label: "Avec église" },
                ]}
              />
            </div>

            <div className={filterStyles.filterChip}>
              <span className={filterStyles.filterLabel}>Famille</span>
              <CustomSelect
                size="sm"
                ariaLabel="Filtrer par famille"
                value={familyFilter}
                onChange={setFamilyFilter}
                searchable={availableFamilies.length >= 8}
                style={{ minWidth: 155 }}
                options={[
                  { value: "all", label: "Toutes familles" },
                  { value: "AUCUNE", label: "Sans famille" },
                  ...availableFamilies.map(fam => ({ value: fam, label: fam })),
                ]}
              />
            </div>

            {activeFilterCount > 0 && (
              <button type="button" className="btn btn-subtle btn-sm" onClick={resetFilters}>
                <RotateCcw size={14} aria-hidden="true" /> Réinitialiser
              </button>
            )}
          </div>
        </section>
      )}

      {loading ? (
        <PoimenLoader variant="section" label="Chargement des rapports…" />
      ) : (
        <PeopleStatistics
          compact
          total={filtered.length}
          totalLabel={selectedCounselorName ? `Suivi · ${selectedCounselorName}` : isLeader ? "Invités suivis" : "Mes âmes"}
          brebis={filtered.filter(g => g.status === "Brebi").length}
          calls={filtered.filter(g => g.appelAbouti).length}
          loyal={fidelises}
          pcnc={[
            filtered.filter(g => g.pcnc).length,
            filtered.filter(g => g.p101).length,
            filtered.filter(g => g.p201).length,
            filtered.filter(g => g.p301).length,
          ]}
          pcncTotal={filtered.filter(g => g.pcnc || g.p101 || g.p201 || g.p301).length}
          followup={[
            { label: "Sans église", value: filtered.filter(g => !g.localChurch).length },
            { label: "Avec téléphone", value: filtered.filter(g => g.phone.trim() !== "").length },
            { label: "Fiches APS", value: filtered.filter(g => g.aps).length },
            { label: "Revenus au culte", value: filtered.filter(g => hasReturnedToChurch(g, period)).length },
            { label: "Groupe WhatsApp", value: filtered.filter(g => g.groupeWhatsapp).length },
            { label: "Cocktail de bienvenue", value: filtered.filter(g => g.cocktailBienvenue).length },
          ]}
          engagement={[
            { label: "Intérêt PCNC", value: filtered.filter(g => g.interetFormation).length },
            { label: "Baptême par immersion", value: filtered.filter(g => g.baptemeEau).length },
            { label: "Dans une famille", value: filtered.filter(g => g.dansFamilleDisciple).length },
            { label: "Intégrés en CDM", value: filtered.filter(g => g.integreCDM).length },
            { label: "Souhaitent servir", value: filtered.filter(g => g.veutServir).length },
            { label: "Devenus S.T.A.R", value: filtered.filter(g => g.devenuStar).length },
          ]}
          participation={[
            { label: "Culte du dimanche", value: avgCulte },
            { label: "CDM du jeudi", value: avgCDM },
          ]}
          families={[...new Set([...availableFamilies, ...filtered.map(g => g.famille_disciple).filter((f): f is string => Boolean(f) && f !== "AUCUNE")])]
            .map(f => ({ label: f, value: filtered.filter(g => g.famille_disciple === f).length }))
            .concat([{ label: "Sans famille", value: filtered.filter(g => !g.famille_disciple || g.famille_disciple === "AUCUNE").length }])}
        />
      )}

      {isLeader && (
        <CrCallCenterModal
          isOpen={isCrCallCenterOpen}
          onClose={() => setIsCrCallCenterOpen(false)}
          guests={guests}
          churchName={workspace.churchName || "CHARLEROI"}
        />
      )}

      <CounselorCrWhatsAppModal
        isOpen={isCrWhatsAppOpen}
        onClose={() => setIsCrWhatsAppOpen(false)}
        counselorGuests={myCounselorGuests}
      />
    </div>
  );
}
