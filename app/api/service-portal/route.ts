import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  collectUniqueCounselorNames,
  isValidMonthKey,
  type CrCulteRecord,
} from "@/lib/service-portal";
import type { PlanningIntegrationData, WeekSchedule } from "@/types/planning-integration";
import type { PositionnementPlanData, SeatAssignment } from "@/types/positionnement-integration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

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

function extractFirstName(fullName?: string | null): string {
  const clean = (fullName || "").trim();
  if (!clean) return "";
  return clean.split(/\s+/)[0] || "";
}

function cleanString(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sanitizeWeeks(raw: unknown): WeekSchedule[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 8).map((item: any, index: number) => ({
    id: cleanString(item?.id, 60) || `week-${index + 1}`,
    periode: cleanString(item?.periode, 120) || `Semaine ${index + 1}`,
    jeuneEtPriere: {
      lead: cleanString(item?.jeuneEtPriere?.lead, 160),
      adjoint: cleanString(item?.jeuneEtPriere?.adjoint, 160) || "/",
    },
    priereSamedi: {
      lead: cleanString(item?.priereSamedi?.lead, 160),
      adjoint: cleanString(item?.priereSamedi?.adjoint, 160) || "/",
    },
    priereMinisteres: {
      participants: cleanString(item?.priereMinisteres?.participants, 160) || "Tous",
      conducteur: cleanString(item?.priereMinisteres?.conducteur, 160),
      sousReserve: cleanString(item?.priereMinisteres?.sousReserve, 160),
    },
    serviceDimanche: {
      coordination: cleanString(item?.serviceDimanche?.coordination, 220),
      fanionStatsAccueil: cleanString(item?.serviceDimanche?.fanionStatsAccueil, 220),
      salonLoungeRestauration: cleanString(item?.serviceDimanche?.salonLoungeRestauration, 220),
      conseillerMobile: cleanString(item?.serviceDimanche?.conseillerMobile, 220),
      accueil: cleanString(item?.serviceDimanche?.accueil, 260),
      observationMembers: Array.isArray(item?.serviceDimanche?.observationMembers)
        ? item.serviceDimanche.observationMembers
            .map((n: unknown) => cleanString(n, 40).toUpperCase())
            .filter(Boolean)
            .slice(0, 40)
        : undefined,
      specialEvent: cleanString(item?.serviceDimanche?.specialEvent, 140),
    },
  }));
}

function cleanNonNegInt(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.trunc(n), 99999);
}

function sanitizeCrCulte(raw: any): Omit<CrCulteRecord, "id" | "church_id" | "created_at"> {
  return {
    date_culte: typeof raw?.date_culte === "string" ? raw.date_culte.trim().slice(0, 10) : "",
    salle_reception: cleanString(raw?.salle_reception, 160),
    effectif_global: cleanNonNegInt(raw?.effectif_global),
    avec_coordonnees: cleanNonNegInt(raw?.avec_coordonnees),
    adultes_hommes: cleanNonNegInt(raw?.adultes_hommes),
    adultes_femmes: cleanNonNegInt(raw?.adultes_femmes),
    ados: cleanNonNegInt(raw?.ados),
    enfants: cleanNonNegInt(raw?.enfants),
    aps: cleanNonNegInt(raw?.aps),
    piliers_12: cleanString(raw?.piliers_12, 40) || "0",
    sans_eglise_locale: cleanNonNegInt(raw?.sans_eglise_locale),
    avec_eglise_locale: cleanNonNegInt(raw?.avec_eglise_locale),
    autre_eglise_icc: cleanString(raw?.autre_eglise_icc, 40) || "0",
    cadeaux_offerts: cleanNonNegInt(raw?.cadeaux_offerts),
    salon_lounge_effectif: cleanNonNegInt(raw?.salon_lounge_effectif),
    bibles_distribuees: cleanNonNegInt(raw?.bibles_distribuees),
    cadeaux_recus: cleanNonNegInt(raw?.cadeaux_recus),
    souhait_pcnc: cleanNonNegInt(raw?.souhait_pcnc),
    souhait_suivi: cleanNonNegInt(raw?.souhait_suivi),
    desir_servir: cleanNonNegInt(raw?.desir_servir),
    rdv_pastoral: cleanNonNegInt(raw?.rdv_pastoral),
    cdm_souhait: cleanNonNegInt(raw?.cdm_souhait),
  };
}

function sanitizeSeats(raw: unknown): SeatAssignment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 32)
    .map((seat: any) => ({
      seatId: cleanString(seat?.seatId, 12),
      role: cleanString(seat?.role, 120),
      member: cleanString(seat?.member, 120),
      isObservation: Boolean(seat?.isObservation),
      ...(cleanString(seat?.mentorName, 80) ? { mentorName: cleanString(seat?.mentorName, 80) } : {}),
    }))
    .filter(s => Boolean(s.seatId));
}

async function resolveAndVerifyLink(supabase: ReturnType<typeof getServiceClient>, rawToken: string, rawPin: string | null) {
  if (!rawToken || rawToken.length < 12 || !/^[A-Za-z0-9_-]+$/.test(rawToken)) {
    return { ok: false as const, status: 400, payload: { ok: false, error: "Ce lien Service & Culte est invalide." } };
  }

  const expectedHash = sha256Hex(rawToken);
  const { data: linkRow, error: linkError } = await supabase
    .from("integration_service_links")
    .select("id, church_id, pin_salt, pin_hash, revoked_at")
    .eq("token_hash", expectedHash)
    .maybeSingle();

  if (linkError) {
    return {
      ok: false as const,
      status: 500,
      payload: { ok: false, error: "Impossible de vérifier ce lien pour le moment." },
    };
  }

  if (!linkRow || !linkRow.church_id) {
    return {
      ok: false as const,
      status: 404,
      payload: { ok: false, error: "Ce lien Service & Culte est invalide ou a été remplacé." },
    };
  }

  if (linkRow.revoked_at) {
    return {
      ok: false as const,
      status: 403,
      payload: { ok: false, error: "L’accès à ce lien est actuellement coupé par le responsable d’intégration." },
    };
  }

  const churchId = String(linkRow.church_id);
  const churchRes = await supabase
    .from("churches")
    .select("name, logo_url")
    .eq("id", churchId)
    .maybeSingle()
    .then(async res => {
      if (!res.error) return res;
      return supabase.from("churches").select("name").eq("id", churchId).maybeSingle();
    });

  const churchName = (churchRes.data as any)?.name?.trim() || "ICC";
  const logoUrl = typeof (churchRes.data as any)?.logo_url === "string" ? (churchRes.data as any).logo_url : undefined;

  const storedPinHash = typeof linkRow.pin_hash === "string" ? linkRow.pin_hash : "";
  const storedPinSalt = typeof linkRow.pin_salt === "string" ? linkRow.pin_salt : "";

  if (!/^[0-9a-f]{64}$/.test(storedPinHash) || !storedPinSalt) {
    return {
      ok: false as const,
      status: 403,
      payload: {
        ok: false,
        error: "Ce lien doit être régénéré avec un code PIN par le responsable d’intégration.",
      },
    };
  }

  const cleanPin = typeof rawPin === "string" ? rawPin.replace(/\D/g, "").slice(0, 4) : "";
  if (!/^\d{4}$/.test(cleanPin)) {
    return {
      ok: false as const,
      status: 200,
      payload: { ok: true, requiresPin: true, churchName },
    };
  }

  const computedPinHash = sha256Hex(`${storedPinSalt}:${cleanPin}`);
  if (!constantTimeHexEqual(computedPinHash, storedPinHash)) {
    return {
      ok: false as const,
      status: 401,
      payload: {
        ok: false,
        requiresPin: true,
        invalidPin: true,
        churchName,
        error: "Code PIN incorrect. Vérifiez les 4 chiffres partagés par le responsable.",
      },
    };
  }

  void supabase
    .from("integration_service_links")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", linkRow.id);

  return { ok: true as const, churchId, churchName, logoUrl };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const mode = typeof body?.mode === "string" ? body.mode : "load";
    const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
    const rawPin = typeof body?.pin === "string" ? body.pin : null;

    const supabase = getServiceClient();
    const auth = await resolveAndVerifyLink(supabase, rawToken, rawPin);
    if (!auth.ok) {
      return NextResponse.json(auth.payload, { status: auth.status, headers: NO_STORE });
    }

    const { churchId, churchName, logoUrl } = auth;

    // ── SAVE PLANNING ──
    if (mode === "save_planning") {
      const planning = body?.planning;
      const monthKey = typeof planning?.month_key === "string" ? planning.month_key.trim() : "";
      if (!isValidMonthKey(monthKey)) {
        return NextResponse.json(
          { ok: false, error: "Format du mois invalide (attendu AAAA-MM)." },
          { status: 400, headers: NO_STORE }
        );
      }

      const weeks = sanitizeWeeks(planning?.weeks);
      if (weeks.length === 0) {
        return NextResponse.json(
          { ok: false, error: "Le planning doit contenir au moins une semaine." },
          { status: 400, headers: NO_STORE }
        );
      }

      const globalObs = Array.isArray(planning?.globalObservationMembers)
        ? Array.from(
            new Set(
              planning.globalObservationMembers
                .map((n: unknown) => cleanString(n, 30).toUpperCase())
                .filter((n: string) => Boolean(n) && !/[()/]/.test(n))
            )
          ).slice(0, 60)
        : [];

      const keyDates = {
        formationDate: cleanString(planning?.key_dates?.formationDate, 60),
        formationDetails: cleanString(planning?.key_dates?.formationDetails, 240),
        reunionMensuelleDate: cleanString(planning?.key_dates?.reunionMensuelleDate, 60),
        reunionMensuelleDetails: cleanString(planning?.key_dates?.reunionMensuelleDetails, 240),
      };

      const guidelines = {
        backupNotice: cleanString(planning?.guidelines?.backupNotice, 400),
        cleaningNotice: cleanString(planning?.guidelines?.cleaningNotice, 400),
        ...(cleanString(planning?.guidelines?.customNotes, 400)
          ? { customNotes: cleanString(planning?.guidelines?.customNotes, 400) }
          : {}),
      };

      const now = new Date().toISOString();
      const payload = {
        church_id: churchId,
        month_key: monthKey,
        weeks,
        key_dates: keyDates,
        guidelines,
        global_observation_members: globalObs,
        updated_at: now,
      };

      let saveRes = await supabase
        .from("planning_integration")
        .upsert(payload, { onConflict: "church_id,month_key" })
        .select("*")
        .single();

      if (saveRes.error && /global_observation_members/i.test(saveRes.error.message || "")) {
        const { global_observation_members: _omit, ...legacyPayload } = payload;
        saveRes = await supabase
          .from("planning_integration")
          .upsert(legacyPayload, { onConflict: "church_id,month_key" })
          .select("*")
          .single();
      }

      if (saveRes.error || !saveRes.data) {
        return NextResponse.json(
          { ok: false, error: `Impossible d’enregistrer le planning : ${saveRes.error?.message || "erreur base"}` },
          { status: 500, headers: NO_STORE }
        );
      }

      const saved: PlanningIntegrationData = {
        id: saveRes.data.id,
        church_id: churchId,
        church_name: churchName,
        month_key: saveRes.data.month_key,
        weeks: Array.isArray(saveRes.data.weeks) ? saveRes.data.weeks : weeks,
        key_dates: saveRes.data.key_dates || keyDates,
        guidelines: saveRes.data.guidelines || guidelines,
        globalObservationMembers: Array.isArray(saveRes.data.global_observation_members)
          ? saveRes.data.global_observation_members
          : globalObs,
        created_at: saveRes.data.created_at,
        updated_at: saveRes.data.updated_at || now,
      };

      return NextResponse.json({ ok: true, planning: saved }, { headers: NO_STORE });
    }

    // ── SAVE POSITIONNEMENT ──
    if (mode === "save_positionnement") {
      const plan = body?.positionnement;
      const dateCulte = typeof plan?.date_culte === "string" ? plan.date_culte.trim().slice(0, 10) : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateCulte)) {
        return NextResponse.json(
          { ok: false, error: "Date du culte invalide (attendu AAAA-MM-JJ)." },
          { status: 400, headers: NO_STORE }
        );
      }

      const seats = sanitizeSeats(plan?.seats);
      const coordinationGenerale = cleanString(plan?.coordination_generale, 160);
      const cleaningNotice =
        cleanString(plan?.cleaning_notice, 400) ||
        "ATTENTION : TOUS LES CONSEILLERS EN SERVICE DOIVENT ASSURER LE NETTOYAGE APRÈS LE SERVICE";
      const now = new Date().toISOString();

      const { data, error } = await supabase
        .from("positionnement_integration")
        .upsert(
          {
            church_id: churchId,
            date_culte: dateCulte,
            coordination_generale: coordinationGenerale,
            cleaning_notice: cleaningNotice,
            seats,
            updated_at: now,
          },
          { onConflict: "church_id,date_culte" }
        )
        .select("*")
        .single();

      if (error || !data) {
        return NextResponse.json(
          { ok: false, error: `Impossible d’enregistrer le positionnement : ${error?.message || "erreur base"}` },
          { status: 500, headers: NO_STORE }
        );
      }

      const saved: PositionnementPlanData = {
        id: data.id,
        church_id: churchId,
        church_name: churchName,
        date_culte: String(data.date_culte).slice(0, 10),
        coordination_generale: data.coordination_generale || "",
        cleaning_notice: data.cleaning_notice || cleaningNotice,
        seats: Array.isArray(data.seats) ? data.seats : seats,
        updated_at: data.updated_at || now,
      };

      return NextResponse.json({ ok: true, positionnement: saved }, { headers: NO_STORE });
    }

    // ── SAVE CR CULTE ──
    if (mode === "save_cr_culte") {
      const rawCr = body?.crCulte;
      const sanitized = sanitizeCrCulte(rawCr);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sanitized.date_culte)) {
        return NextResponse.json(
          { ok: false, error: "Date du culte invalide (attendu AAAA-MM-JJ)." },
          { status: 400, headers: NO_STORE }
        );
      }

      const editId = typeof rawCr?.id === "string" && rawCr.id.trim() ? rawCr.id.trim() : null;
      const payload = { ...sanitized, church_id: churchId };

      const saveRes = editId
        ? await supabase
            .from("cr_culte")
            .update(payload)
            .eq("id", editId)
            .eq("church_id", churchId)
            .select("*")
            .maybeSingle()
        : await supabase
            .from("cr_culte")
            .insert(payload)
            .select("*")
            .single();

      if (saveRes.error || !saveRes.data) {
        return NextResponse.json(
          { ok: false, error: `Impossible d’enregistrer le CR du culte : ${saveRes.error?.message || "introuvable"}` },
          { status: 500, headers: NO_STORE }
        );
      }

      return NextResponse.json({ ok: true, crCulte: saveRes.data }, { headers: NO_STORE });
    }

    // ── DELETE CR CULTE ──
    if (mode === "delete_cr_culte") {
      const crId = typeof body?.crId === "string" ? body.crId.trim() : "";
      if (!crId) {
        return NextResponse.json(
          { ok: false, error: "Identifiant du compte rendu manquant." },
          { status: 400, headers: NO_STORE }
        );
      }

      const { error: delError } = await supabase
        .from("cr_culte")
        .delete()
        .eq("id", crId)
        .eq("church_id", churchId);

      if (delError) {
        return NextResponse.json(
          { ok: false, error: `Impossible de supprimer le CR : ${delError.message}` },
          { status: 500, headers: NO_STORE }
        );
      }

      return NextResponse.json({ ok: true, deletedId: crId }, { headers: NO_STORE });
    }

    // ── LOAD FULL PORTAL ──
    const [planningsRes, positionnementsRes, crCultesRes, contextsRes, profilesRes] = await Promise.all([
      supabase
        .from("planning_integration")
        .select("id, church_id, month_key, weeks, key_dates, guidelines, global_observation_members, created_at, updated_at")
        .eq("church_id", churchId)
        .order("month_key", { ascending: false })
        .then(async res => {
          if (!res.error) return res;
          return supabase
            .from("planning_integration")
            .select("id, church_id, month_key, weeks, key_dates, guidelines, created_at, updated_at")
            .eq("church_id", churchId)
            .order("month_key", { ascending: false });
        }),
      supabase
        .from("positionnement_integration")
        .select("id, church_id, date_culte, coordination_generale, cleaning_notice, seats, updated_at")
        .eq("church_id", churchId)
        .order("date_culte", { ascending: false }),
      supabase
        .from("cr_culte")
        .select("*")
        .eq("church_id", churchId)
        .order("date_culte", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("user_contexts")
        .select("display_name, role, active, metadata")
        .eq("church_id", churchId)
        .eq("context_type", "integration")
        .eq("active", true),
      supabase
        .from("profiles")
        .select("display_name, role, active")
        .eq("church_id", churchId)
        .eq("active", true),
    ]);

    const teamFirstNames: string[] = [];
    const teamObservationNames = new Set<string>();
    for (const ctx of contextsRes.data || []) {
      const role = String(ctx.role || "").toLowerCase();
      if (role.startsWith("integration_")) {
        const fn = extractFirstName(ctx.display_name);
        if (fn) {
          teamFirstNames.push(fn);
          const isObs = role === "integration_observation" || Boolean((ctx as any)?.metadata?.is_observation);
          if (isObs) teamObservationNames.add(fn.toUpperCase());
        }
      }
    }
    for (const prof of profilesRes.data || []) {
      const role = String(prof.role || "").toLowerCase();
      if (role.startsWith("integration_") || role === "conseiller") {
        const fn = extractFirstName(prof.display_name);
        if (fn) {
          teamFirstNames.push(fn);
          if (role === "integration_observation") teamObservationNames.add(fn.toUpperCase());
        }
      }
    }

    const plannings: PlanningIntegrationData[] = (planningsRes.data || [])
      .filter((row: any) => isValidMonthKey(row.month_key))
      .map((row: any) => {
        const weeks = Array.isArray(row.weeks) ? row.weeks : [];
        const obsNames = new Set<string>(teamObservationNames);
        if (Array.isArray(row.global_observation_members)) {
          for (const obs of row.global_observation_members) {
            if (typeof obs === "string" && obs.trim()) obsNames.add(obs.trim().toUpperCase());
          }
        }
        for (const w of weeks) {
          for (const obs of w?.serviceDimanche?.observationMembers || []) {
            if (typeof obs === "string" && obs.trim()) obsNames.add(obs.trim().toUpperCase());
          }
        }
        return {
          id: row.id,
          church_id: churchId,
          church_name: churchName,
          month_key: row.month_key,
          weeks,
          key_dates: row.key_dates || {
            formationDate: "",
            formationDetails: "",
            reunionMensuelleDate: "",
            reunionMensuelleDetails: "",
          },
          guidelines: row.guidelines || {
            backupNotice: "",
            cleaningNotice: "",
          },
          globalObservationMembers: Array.from(obsNames),
          created_at: row.created_at,
          updated_at: row.updated_at,
        };
      });

    const positionnements: PositionnementPlanData[] = (positionnementsRes.data || [])
      .filter((row: any) => typeof row.date_culte === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.date_culte))
      .map((row: any) => ({
        id: row.id,
        church_id: churchId,
        church_name: churchName,
        date_culte: String(row.date_culte).slice(0, 10),
        coordination_generale: row.coordination_generale || "",
        cleaning_notice: row.cleaning_notice || "",
        seats: Array.isArray(row.seats) ? row.seats : [],
        updated_at: row.updated_at,
      }));

    const crCultes: CrCulteRecord[] = (crCultesRes.data || []).map((row: any) => ({
      id: row.id,
      church_id: churchId,
      date_culte: String(row.date_culte || "").slice(0, 10),
      salle_reception: row.salle_reception || "",
      effectif_global: Number(row.effectif_global) || 0,
      avec_coordonnees: Number(row.avec_coordonnees) || 0,
      adultes_hommes: Number(row.adultes_hommes) || 0,
      adultes_femmes: Number(row.adultes_femmes) || 0,
      ados: Number(row.ados) || 0,
      enfants: Number(row.enfants) || 0,
      aps: Number(row.aps) || 0,
      piliers_12: String(row.piliers_12 ?? "0"),
      sans_eglise_locale: Number(row.sans_eglise_locale) || 0,
      avec_eglise_locale: Number(row.avec_eglise_locale) || 0,
      autre_eglise_icc: String(row.autre_eglise_icc ?? "0"),
      cadeaux_offerts: Number(row.cadeaux_offerts) || 0,
      salon_lounge_effectif: Number(row.salon_lounge_effectif) || 0,
      bibles_distribuees: Number(row.bibles_distribuees) || 0,
      cadeaux_recus: Number(row.cadeaux_recus) || 0,
      souhait_pcnc: Number(row.souhait_pcnc) || 0,
      souhait_suivi: Number(row.souhait_suivi) || 0,
      desir_servir: Number(row.desir_servir) || 0,
      rdv_pastoral: Number(row.rdv_pastoral) || 0,
      cdm_souhait: Number(row.cdm_souhait) || 0,
      created_at: row.created_at,
    }));

    const teamNames = collectUniqueCounselorNames(plannings, positionnements, teamFirstNames);

    return NextResponse.json(
      {
        ok: true,
        requiresPin: false,
        churchName,
        logoUrl,
        plannings,
        positionnements,
        crCultes,
        teamNames,
      },
      { headers: NO_STORE }
    );
  } catch (err: any) {
    console.error("[service-portal] unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "Impossible de charger l’espace Service & Culte." },
      { status: 500, headers: NO_STORE }
    );
  }
}
