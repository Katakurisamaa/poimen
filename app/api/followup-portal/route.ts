import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { CHOSEN_LOCAL_CHURCH_TAG, hasChosenLocalChurch, hasChosenLocalChurchMarker, loyaltyToday, stripChosenLocalChurchMarker } from "@/lib/guest-loyalty";
import { clearClosedMetadataTags, defaultRetryDay, dismissRetry, hasToContactMarker, isCalendarDay, isFailedCallMotif, isFollowupClosed, readRetryDay, replaceFollowupNote, setRetryDay, setToContactMarker } from "@/lib/followup-queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_RETIRE_MOTIFS = new Set([
  "ne_decroche_pas",
  "faux_numero",
  "numero_errone",
  "pas_de_numero",
  "autre_eglise",
  "pas_interesse",
  "demenagement",
  "autre",
]);

const BOOLEAN_FIELDS = [
  "aps",
  "souhaite_etre_contacte",
  "appel_abouti",
  "ne_decroche_pas",
  "faux_numero",
  "souhait_suivi",
  "groupe_whatsapp",
  "prevu_revenir",
  "est_revenu_culte",
  "choisi_notre_eglise",
  "interet_formation",
  "priere_partage",
  "interet_cdm",
  "integre_cdm",
  "dans_famille_disciple",
  "interet_bapteme",
  "rdv_pastoral",
  "visite_domicile",
  "cocktail_bienvenue",
  "pcnc",
  "p101",
  "p201",
  "p301",
  "termine_pcnc",
  "bapteme_eau",
  "veut_servir",
  "devenu_star",
  "piliers_1",
  "piliers_2",
  "piliers_3",
  "piliers_4",
  "termine_12_piliers",
] as const;

function sha256Hex(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function constantTimeHexEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Configuration serveur Supabase incomplète.");
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function parseRawStatut(g: Record<string, any>): string {
  const direct = typeof g.statut_affectation === "string" ? g.statut_affectation.trim() : "";
  if (direct) return direct;
  const match = typeof g.commentaire_suivi === "string"
    ? g.commentaire_suivi.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim()
    : "";
  return match || "";
}

function parseMotifRetrait(g: Record<string, any>): string {
  const direct = typeof g.motif_retrait === "string" ? g.motif_retrait.trim() : "";
  if (direct) return direct;
  const match = typeof g.commentaire_suivi === "string"
    ? g.commentaire_suivi.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim()
    : "";
  return match || "";
}

function isClosedRow(g: Record<string, any>): boolean {
  return isFollowupClosed({
    statutAffectation: parseRawStatut(g),
    motifRetrait: parseMotifRetrait(g),
    suiviTermine: Boolean(g.suivi_termine),
  });
}

function belongsToCounselor(
  g: Record<string, any>,
  counselorId: string | null,
  counselorName: string | null
): boolean {
  if (counselorId && g.assigned_to && String(g.assigned_to) === counselorId) return true;
  if (!g.assigned_to && counselorName) {
    const resp = typeof g.responsible === "string" ? g.responsible.trim().toLocaleLowerCase("fr") : "";
    if (resp && resp === counselorName.trim().toLocaleLowerCase("fr")) return true;
  }
  return false;
}

function cleanDisplayComment(raw?: string | null) {
  if (!raw) return "";
  return stripChosenLocalChurchMarker(
    raw
      .replace(/\[[A-Za-z0-9_]+:[^\]]*\]\s*/gi, "")
      .replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS|A_CONTACTER)\]\s*/gi, "")
      .trim()
  );
}

function mapGuestToPortal(g: Record<string, any>) {
  const rawComment = typeof g.commentaire_suivi === "string" ? g.commentaire_suivi : "";
  const rawStatut = parseRawStatut(g);
  const statut =
    isClosedRow(g)
      ? "sans_suite"
      : rawStatut === "conserve" || Boolean(g.appel_abouti)
        ? "conserve"
        : rawStatut || "en_attente_contact";
  const motif = parseMotifRetrait(g) || (g.suivi_termine ? "suivi_termine" : null);
  const fam = typeof g.famille_disciple === "string" && g.famille_disciple.trim()
    ? g.famille_disciple.trim()
    : "AUCUNE";

  return {
    id: g.id,
    civility: g.civility || "",
    firstName: g.first_name || "",
    lastName: g.last_name || "",
    age: g.age || "",
    phone: g.phone || "",
    email: g.email || "",
    address: g.address || "",
    pays: g.pays || (typeof g.commentaire === "string" ? g.commentaire.match(/\[(?:Pays de résidence|Pays)\s*:\s*([^\]]+)\]/i)?.[1]?.trim() || "" : ""),
    etatCivil: g.etat_civil || "",
    arrivalDate: g.arrival_date || "",
    event: g.event || "",
    aps: Boolean(g.aps),
    localChurch: Boolean(g.local_church),
    autreEglise: g.autre_eglise || "",
    choisiNotreEglise: hasChosenLocalChurch(g),
    aEteInvite: typeof g.a_ete_invite === "boolean" ? g.a_ete_invite : undefined,
    origineInvitation: g.origine_invitation || "",
    parQui: g.par_qui || "",
    souhaiteEtreContacte: typeof g.souhaite_etre_contacte === "boolean" ? g.souhaite_etre_contacte : undefined,
    commentaire: g.commentaire || "",
    statutAffectation: statut,
    motifRetrait: motif,
    toContactAgain: statut !== "sans_suite" && hasToContactMarker(rawComment),
    retryOn: statut === "sans_suite" ? null : readRetryDay(rawComment, statut === "conserve"),
    appelAbouti: Boolean(g.appel_abouti),
    neDecrochePas: Boolean(g.ne_decroche_pas || /\[NE_DECROCHE_PAS\]/i.test(rawComment)),
    fauxNumero: Boolean(g.faux_numero || /\[FAUX_NUMERO\]/i.test(rawComment)),
    souhaitSuivi: Boolean(g.souhait_suivi),
    raisonEchec: g.raison_echec || rawComment.match(/\[RAISON_ECHEC:\s*([^\]]+)\]/i)?.[1]?.trim() || "",
    groupeWhatsapp: Boolean(g.groupe_whatsapp),
    prevuRevenir: Boolean(g.prevu_revenir),
    estRevenuCulte: Boolean(g.est_revenu_culte),
    interetFormation: Boolean(g.interet_formation),
    prierePartage: Boolean(g.priere_partage),
    interetCDM: Boolean(g.interet_cdm),
    integreCDM: Boolean(g.integre_cdm),
    cdmHostFirstName: g.prenom_hote_cdm || rawComment.match(/\[HOTE_CDM:\s*([^\]]+)\]/i)?.[1]?.trim() || "",
    dansFamilleDisciple: Boolean(g.dans_famille_disciple || fam.toUpperCase() !== "AUCUNE"),
    familleDisciple: fam,
    interetBapteme: Boolean(g.interet_bapteme),
    rdvPastoral: Boolean(g.rdv_pastoral),
    visiteDomicile: Boolean(g.visite_domicile),
    cocktailBienvenue: Boolean(g.cocktail_bienvenue),
    pcnc: Boolean(g.pcnc),
    p101: Boolean(g.p101),
    p201: Boolean(g.p201),
    p301: Boolean(g.p301),
    terminePCNC: Boolean(g.termine_pcnc),
    baptemeEau: Boolean(g.bapteme_eau),
    veutServir: Boolean(g.veut_servir),
    devenuStar: Boolean(g.devenu_star),
    departementStar: g.departement_star || rawComment.match(/\[DEPARTEMENT_STAR:\s*([^\]]+)\]/i)?.[1]?.trim() || "",
    piliers1: Boolean(g.piliers_1),
    piliers2: Boolean(g.piliers_2),
    piliers3: Boolean(g.piliers_3),
    piliers4: Boolean(g.piliers_4),
    termine12Piliers: Boolean(g.termine_12_piliers),
    commentaireSuivi: cleanDisplayComment(rawComment),
    attendance: g.attendance && typeof g.attendance === "object" ? g.attendance : {},
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "Requête invalide." }, { status: 400 });
    }

    const mode = body.mode === "update" ? "update" : "load";
    const rawToken = typeof body.token === "string" ? body.token.trim() : "";
    if (!/^(?:[A-Za-z0-9_-]{22}|[0-9a-f]{64})$/.test(rawToken)) {
      return NextResponse.json({ ok: false, error: "Ce lien de suivi est incomplet ou invalide." });
    }

    const rpcToken = /^[0-9a-f]{64}$/.test(rawToken) ? rawToken : sha256Hex(rawToken);
    const tokenHash = sha256Hex(rpcToken);
    const supabase = getServiceClient();

    const { data: link, error: linkErr } = await supabase
      .from("counselor_followup_links")
      .select("id, church_id, pin_salt, pin_hash, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (linkErr) {
      const missingTable = linkErr.code === "42P01" || linkErr.code === "PGRST205" || /counselor_followup_links|schema cache/i.test(linkErr.message || "");
      return NextResponse.json({
        ok: false,
        error: missingTable
          ? "La migration Supabase 202612210001_followup_workspace_and_local_church_choice.sql doit être appliquée."
          : `Erreur de lecture du lien : ${linkErr.message}`,
      });
    }

    if (!link) {
      return NextResponse.json({ ok: false, error: "Ce lien de suivi est invalide ou a été remplacé." });
    }

    if (link.revoked_at) {
      return NextResponse.json({
        ok: false,
        error: "L’accès à ce lien de suivi est actuellement coupé par le responsable d’intégration.",
      });
    }

    const { data: church } = await supabase
      .from("churches")
      .select("name")
      .eq("id", link.church_id)
      .maybeSingle();
    const churchName = church?.name?.trim() || "notre église";

    const pinCode = typeof body.pinCode === "string" ? body.pinCode.trim() : "";
    if (!/^\d{4}$/.test(pinCode)) {
      return NextResponse.json({
        ok: true,
        requiresPin: true,
        churchName,
      });
    }

    const expectedPinHash = sha256Hex(`${link.pin_salt}:${pinCode}`);
    if (!constantTimeHexEqual(expectedPinHash, link.pin_hash)) {
      return NextResponse.json({
        ok: false,
        requiresPin: true,
        invalidPin: true,
        churchName,
        error: "Code PIN incorrect. Vérifiez les 4 chiffres partagés par le responsable.",
      });
    }

    // Best-effort touch last_used_at
    void supabase
      .from("counselor_followup_links")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", link.id);

    const counselorId = typeof body.counselorId === "string" && body.counselorId.trim() ? body.counselorId.trim() : null;
    const counselorName = typeof body.counselorName === "string" && body.counselorName.trim() ? body.counselorName.trim() : null;

    if (mode === "load") {
      const [contextsRes, profilesRes, bergeriesRes, allGuests] = await Promise.all([
        supabase
          .from("user_contexts")
          .select("user_id, display_name, email, role, active")
          .eq("church_id", link.church_id)
          .eq("context_type", "integration"),
        supabase
          .from("profiles")
          .select("id, display_name, email, role, active")
          .eq("church_id", link.church_id)
          .eq("active", true),
        supabase
          .from("bergeries")
          .select("name")
          .eq("church_id", link.church_id)
          .order("name"),
        (async () => {
          const rows: Record<string, any>[] = [];
          const pageSize = 1000;
          for (let start = 0; ; start += pageSize) {
            const { data, error } = await supabase
              .from("invites")
              .select("*")
              .eq("church_id", link.church_id)
              .order("arrival_date", { ascending: false })
              .range(start, start + pageSize - 1);
            if (error) throw error;
            rows.push(...(data || []));
            if ((data || []).length < pageSize) break;
          }
          return rows;
        })(),
      ]);

      const visibleGuests = allGuests.filter(g => !g.archived);
      const openGuests = visibleGuests.filter(g => !isClosedRow(g));

      // Deduplicate counselors across active contexts, legacy profiles (excluding revoked contexts), and open assigned guests
      const counselorMap = new Map<string, { id: string | null; name: string; priority: number }>();
      const registerCounselor = (id: string | null, name: string | null | undefined, priority: number) => {
        const cleanName = typeof name === "string" ? name.trim() : "";
        if (!cleanName || cleanName.toLocaleLowerCase("fr") === "non assigné") return;
        const key = id ? `id:${id}` : `legacy:${cleanName.toLocaleLowerCase("fr")}`;
        const existing = counselorMap.get(key);
        if (!existing || priority < existing.priority) {
          counselorMap.set(key, { id, name: cleanName, priority });
        }
      };

      const nameByUserId = new Map<string, string>();
      const activeContextUserIds = new Set<string>();
      const activeContextEmails = new Set<string>();
      const inactiveContextUserIds = new Set<string>();
      const inactiveContextEmails = new Set<string>();

      for (const c of contextsRes.data || []) {
        const role = String(c.role || "").toLowerCase().trim();
        const email = typeof c.email === "string" ? c.email.trim().toLowerCase() : "";
        if (c.active) {
          if (c.user_id) activeContextUserIds.add(c.user_id);
          if (email) activeContextEmails.add(email);
          if (["integration_responsable", "integration_second", "integration_conseiller"].includes(role)) {
            if (c.user_id && c.display_name?.trim()) nameByUserId.set(c.user_id, c.display_name.trim());
            registerCounselor(c.user_id, c.display_name, 1);
          }
        } else {
          if (c.user_id) inactiveContextUserIds.add(c.user_id);
          if (email) inactiveContextEmails.add(email);
        }
      }
      for (const p of profilesRes.data || []) {
        const role = String(p.role || "").toLowerCase().trim();
        const email = typeof p.email === "string" ? p.email.trim().toLowerCase() : "";
        if (["integration_responsable", "integration_second", "integration_conseiller", "conseiller"].includes(role)) {
          if (p.id && p.display_name?.trim() && !nameByUserId.has(p.id)) {
            nameByUserId.set(p.id, p.display_name.trim());
          }
          // Revoked integration contexts override stale active rows in profiles
          if (activeContextUserIds.has(p.id) || (email && activeContextEmails.has(email))) continue;
          if (inactiveContextUserIds.has(p.id) || (email && inactiveContextEmails.has(email))) continue;
          registerCounselor(p.id, p.display_name, 2);
        }
      }
      for (const g of openGuests) {
        if (g.assigned_to) {
          const resolvedName = nameByUserId.get(g.assigned_to) || g.responsible;
          registerCounselor(g.assigned_to, resolvedName, 3);
        } else if (g.responsible) {
          registerCounselor(null, g.responsible, 3);
        }
      }

      const counselors = Array.from(counselorMap.values())
        .map(c => ({
          id: c.id,
          name: c.name,
          assignedCount: openGuests.filter(g => belongsToCounselor(g, c.id, c.name)).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));

      const families = Array.from(
        new Set((bergeriesRes.data || []).map((b: any) => String(b.name || "").trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));

      const guests = counselorId || counselorName
        ? visibleGuests
            .filter(g => belongsToCounselor(g, counselorId, counselorName))
            .map(mapGuestToPortal)
            .sort((a, b) => {
              const d = (b.arrivalDate || "").localeCompare(a.arrivalDate || "");
              if (d !== 0) return d;
              return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "fr", { sensitivity: "base" });
            })
        : [];

      return NextResponse.json({
        ok: true,
        requiresPin: false,
        churchName,
        counselors,
        families,
        guests,
      });
    }

    // mode === "update"
    const guestId = typeof body.guestId === "string" ? body.guestId.trim() : "";
    const updates = body.updates && typeof body.updates === "object" ? (body.updates as Record<string, any>) : null;
    if (!guestId || !updates) {
      return NextResponse.json({ ok: false, error: "Paramètres de mise à jour invalides." });
    }

    const { data: existingGuest, error: guestErr } = await supabase
      .from("invites")
      .select("*")
      .eq("id", guestId)
      .eq("church_id", link.church_id)
      .maybeSingle();

    if (guestErr || !existingGuest || existingGuest.archived) {
      return NextResponse.json({ ok: false, error: "Fiche introuvable." });
    }

    if (!belongsToCounselor(existingGuest, counselorId, counselorName)) {
      return NextResponse.json({ ok: false, error: "Cette fiche n’est pas affectée à ce conseiller." });
    }

    if (updates.action === "retire" && !ALLOWED_RETIRE_MOTIFS.has(updates.motif_retrait)) {
      return NextResponse.json({ ok: false, error: "Choisissez un motif de classement sans suite." });
    }

    const reached = Boolean(updates.appel_abouti ?? existingGuest.appel_abouti);
    if (reached && (updates.action === "attempt" || updates.ne_decroche_pas || updates.faux_numero ||
      (updates.action === "retire" && isFailedCallMotif(updates.motif_retrait)))) {
      return NextResponse.json({ ok: false, error: "Ce motif est incompatible avec un appel abouti." });
    }
    if (updates.faux_numero && (updates.action === "attempt" || (updates.action === "schedule" && Boolean(updates.retryOn)))) {
      return NextResponse.json({ ok: false, error: "Un faux numéro ne peut pas être placé dans « À recontacter ». Classez-le en « Sans suite »." });
    }

    const rawComment = String(existingGuest.commentaire_suivi || "");
    const dbUpdate: Record<string, any> = {};

    for (const col of BOOLEAN_FIELDS) {
      if (col in updates) {
        dbUpdate[col] = Boolean(updates[col]);
      }
    }

    if ("famille_disciple" in updates) {
      const fam = typeof updates.famille_disciple === "string" && updates.famille_disciple.trim()
        ? updates.famille_disciple.trim()
        : "AUCUNE";
      dbUpdate.famille_disciple = fam;
      dbUpdate.dans_famille_disciple = fam.toUpperCase() !== "AUCUNE";
    } else if ("dans_famille_disciple" in updates && !updates.dans_famille_disciple) {
      dbUpdate.famille_disciple = "AUCUNE";
    }

    if ("prenom_hote_cdm" in updates) {
      dbUpdate.prenom_hote_cdm = typeof updates.prenom_hote_cdm === "string" && updates.prenom_hote_cdm.trim()
        ? updates.prenom_hote_cdm.trim()
        : null;
    } else if ("integre_cdm" in updates && !updates.integre_cdm) {
      dbUpdate.prenom_hote_cdm = null;
    }

    if ("departement_star" in updates) {
      dbUpdate.departement_star = typeof updates.departement_star === "string" && updates.departement_star.trim()
        ? updates.departement_star.trim().toLocaleUpperCase("fr-BE")
        : null;
    } else if ("devenu_star" in updates && !updates.devenu_star) {
      dbUpdate.departement_star = null;
    }

    if ("raison_echec" in updates) {
      dbUpdate.raison_echec = typeof updates.raison_echec === "string" ? updates.raison_echec.trim() : "";
    }

    if ("commentaire_suivi" in updates) {
      dbUpdate.commentaire_suivi = replaceFollowupNote(rawComment, typeof updates.commentaire_suivi === "string" ? updates.commentaire_suivi : "");
    }

    if (dbUpdate.choisi_notre_eglise === false && hasChosenLocalChurchMarker(existingGuest.commentaire_suivi)) {
      dbUpdate.commentaire_suivi = stripChosenLocalChurchMarker(dbUpdate.commentaire_suivi ?? existingGuest.commentaire_suivi);
    }

    let nextStatut = parseRawStatut(existingGuest) || null;
    let nextMotif = parseMotifRetrait(existingGuest) || null;
    const currentlyClosed = isClosedRow(existingGuest);

    if (currentlyClosed && updates.action !== "reopen_followup") {
      return NextResponse.json({ ok: false, error: "Réactivez d’abord ce dossier avant de modifier son suivi." });
    }

    let comment = dbUpdate.commentaire_suivi ?? rawComment;
    if (updates.appel_abouti === true && !existingGuest.appel_abouti) {
      dbUpdate.ne_decroche_pas = false;
      dbUpdate.faux_numero = false;
      comment = comment.replace(/\[(?:FAUX_NUMERO|NE_DECROCHE_PAS)\]\s*/gi, "").trim();
      if (comment !== rawComment) dbUpdate.commentaire_suivi = comment;
    }
    if (updates.action === "queue_to_contact") {
      dbUpdate.commentaire_suivi = setToContactMarker(setRetryDay(comment, null), true);
    } else if (updates.action === "mark_contacted_updated") {
      dbUpdate.commentaire_suivi = setToContactMarker(setRetryDay(comment, null), false);
    } else if (updates.action === "attempt") {
      const today = loyaltyToday();
      const day = updates.retryOn ?? defaultRetryDay(today);
      if (!isCalendarDay(day) || day < today) {
        return NextResponse.json({ ok: false, error: "Choisissez une date de rappel à partir d’aujourd’hui." });
      }
      dbUpdate.commentaire_suivi = setToContactMarker(setRetryDay(comment, day, new Date()), false);
    } else if (updates.action === "schedule") {
      if (updates.retryOn === null || updates.retryOn === "") {
        dbUpdate.commentaire_suivi = setToContactMarker(dismissRetry(comment), false);
      } else {
        const today = loyaltyToday();
        if (!isCalendarDay(updates.retryOn) || updates.retryOn < today) {
          return NextResponse.json({ ok: false, error: "Choisissez une date de rappel à partir d’aujourd’hui." });
        }
        dbUpdate.commentaire_suivi = setToContactMarker(setRetryDay(comment, updates.retryOn), false);
      }
    } else if ((updates.appel_abouti === true && !existingGuest.appel_abouti) || ["retire", "complete_followup", "reopen_followup"].includes(updates.action)) {
      const cleaned = clearClosedMetadataTags(setRetryDay(comment, null));
      if (cleaned !== comment) dbUpdate.commentaire_suivi = cleaned;
    }

    if (updates.clear_to_contact === true) {
      const base = dbUpdate.commentaire_suivi ?? comment;
      dbUpdate.commentaire_suivi = setToContactMarker(base, false);
    }

    if (updates.action === "complete_followup") {
      nextStatut = "sans_suite";
      nextMotif = "suivi_termine";
      dbUpdate.statut_affectation = nextStatut;
      dbUpdate.motif_retrait = nextMotif;
      dbUpdate.retire_at = new Date().toISOString();
    } else if (updates.action === "reopen_followup") {
      nextStatut = existingGuest.appel_abouti ? "conserve" : "en_attente_contact";
      if (existingGuest.suivi_termine) dbUpdate.suivi_termine = false;
      nextMotif = null;
      dbUpdate.statut_affectation = nextStatut;
      dbUpdate.motif_retrait = null;
      dbUpdate.retire_at = null;
      dbUpdate.commentaire_suivi = clearClosedMetadataTags(dbUpdate.commentaire_suivi ?? rawComment);
    } else if (updates.action === "retire") {
      nextStatut = "sans_suite";
      nextMotif = String(updates.motif_retrait);
      dbUpdate.statut_affectation = nextStatut;
      dbUpdate.motif_retrait = nextMotif;
      dbUpdate.retire_at = new Date().toISOString();
      if (nextMotif === "ne_decroche_pas") dbUpdate.ne_decroche_pas = true;
      if (nextMotif === "faux_numero" || nextMotif === "numero_errone") dbUpdate.faux_numero = true;
      if (nextMotif === "autre_eglise") dbUpdate.local_church = true;
    } else if (updates.appel_abouti === true && (!nextStatut || nextStatut === "en_attente_contact")) {
      nextStatut = "conserve";
      dbUpdate.statut_affectation = nextStatut;
    }

    // Resilient update: if any optional column doesn't exist yet on invites, strip it cleanly and preserve fallback markers in commentaire_suivi
    let payloadToWrite = { ...dbUpdate };
    let lastError: { message?: string; code?: string } | null = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { error } = await supabase
        .from("invites")
        .update(payloadToWrite)
        .eq("id", guestId)
        .eq("church_id", link.church_id);
      if (!error) {
        lastError = null;
        break;
      }
      lastError = error;
      const missingMatch =
        error.message?.match(/column\s+"?([a-z0-9_]+)"?\s+of relation/i) ||
        error.message?.match(/Could not find the '([a-z0-9_]+)' column/i);
      const missingCol = missingMatch?.[1];
      if (!missingCol || missingCol === "commentaire_suivi" || !(missingCol in payloadToWrite)) break;

      const droppedValue = payloadToWrite[missingCol];
      delete payloadToWrite[missingCol];

      // Preserve critical semantic flags inside commentaire_suivi when their dedicated column isn't migrated yet
      const baseComment = String(payloadToWrite.commentaire_suivi ?? existingGuest.commentaire_suivi ?? "").trim();
      if (missingCol === "choisi_notre_eglise") {
        const stripped = stripChosenLocalChurchMarker(baseComment);
        payloadToWrite.commentaire_suivi = droppedValue ? `${CHOSEN_LOCAL_CHURCH_TAG} ${stripped}`.trim() : stripped;
      } else if (missingCol === "prenom_hote_cdm" && droppedValue) {
        const stripped = baseComment.replace(/\[HOTE_CDM:[^\]]*\]\s*/gi, "").trim();
        payloadToWrite.commentaire_suivi = `[HOTE_CDM: ${droppedValue}] ${stripped}`.trim();
      } else if (missingCol === "departement_star" && droppedValue) {
        const stripped = baseComment.replace(/\[DEPARTEMENT_STAR:[^\]]*\]\s*/gi, "").trim();
        payloadToWrite.commentaire_suivi = `[DEPARTEMENT_STAR: ${droppedValue}] ${stripped}`.trim();
      } else if (missingCol === "statut_affectation" && droppedValue) {
        const stripped = baseComment.replace(/\[STATUT:[^\]]*\]\s*/gi, "").trim();
        payloadToWrite.commentaire_suivi = `[STATUT:${droppedValue}] ${stripped}`.trim();
      } else if (missingCol === "motif_retrait") {
        const stripped = baseComment.replace(/\[MOTIF_RETRAIT:[^\]]*\]\s*/gi, "").trim();
        payloadToWrite.commentaire_suivi = droppedValue ? `[MOTIF_RETRAIT:${droppedValue}] ${stripped}`.trim() : stripped;
      } else if (missingCol === "raison_echec") {
        const stripped = baseComment.replace(/\[RAISON_ECHEC:[^\]]*\]\s*/gi, "").trim();
        payloadToWrite.commentaire_suivi = droppedValue ? `[RAISON_ECHEC: ${droppedValue}] ${stripped}`.trim() : stripped;
      }
      if (Object.keys(payloadToWrite).length === 0) break;
    }

    if (lastError) {
      return NextResponse.json({
        ok: false,
        error: `Enregistrement impossible : ${lastError.message || "erreur base de données"}`,
      });
    }

    const updated = mapGuestToPortal({ ...existingGuest, ...payloadToWrite });

    return NextResponse.json({
      ok: true,
      statutAffectation: updated.statutAffectation,
      motifRetrait: updated.motifRetrait,
      toContactAgain: updated.toContactAgain,
      retryOn: updated.retryOn,
      appelAbouti: updated.appelAbouti,
      neDecrochePas: updated.neDecrochePas,
      fauxNumero: updated.fauxNumero,
      choisiNotreEglise: updated.choisiNotreEglise,
      souhaiteEtreContacte: updated.souhaiteEtreContacte,
      commentaireSuivi: updated.commentaireSuivi,
      familleDisciple: updated.familleDisciple,
      dansFamilleDisciple: updated.dansFamilleDisciple,
    });
  } catch (err) {
    console.error("[/api/followup-portal] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erreur serveur inattendue." },
      { status: 500 }
    );
  }
}
