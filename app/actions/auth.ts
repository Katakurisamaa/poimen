"use server";

if (typeof process !== "undefined" && process.env) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
}

import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase-server";
import { SUPER_ADMIN_EMAIL, inferContextType, normalizeFamilyRole } from "@/lib/auth-contexts";
import { isUuid, isFamilyLeader, validTeamInput, validObservationMemberInput } from "@/lib/security-validation";
import { DEFAULT_DISCIPLE_FAMILIES } from "@/lib/default-disciple-families";
import { isAssignmentDate, markCurrentAssignments, type AssignmentHistoryEntry, type AssignmentHistoryScope, type CurrentAssignment } from "@/lib/assignment-history";
import {
  CHOSEN_LOCAL_CHURCH_TAG, evaluateMonthlyLoyaltyGuest, hasChosenLocalChurch,
  hasChosenLocalChurchMarker, hasReturnedToChurch, loyaltyWindow, stripChosenLocalChurchMarker,
} from "@/lib/guest-loyalty";
import {
  DEFAULT_CHURCH_USEFUL_LINKS,
  sanitizeCustomUsefulLinks,
  type CustomUsefulLinkItem,
} from "@/lib/useful-links";
import {
  mapDbRowToSalonLoungeEntry,
  sanitizeSalonLoungeForm,
  toSalonLoungeDbRecord,
  validateSalonLoungeForm,
  type SalonLoungeFormData,
} from "@/lib/salon-lounge";

type ResolvedAccess = {
  role: string;
  churchId: string;
  bergerieId: string;
  displayName: string;
  churchData: any;
  familyData: any;
};

function isDuplicateAuthUserError(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("already") || normalized.includes("registered") || normalized.includes("exists");
}

async function upsertUserContext(supabase: any, userId: string, email: string, access: ResolvedAccess, allowReactivation = false) {
  const contextType = inferContextType(access.role, access.bergerieId);

  let query = supabase
    .from("user_contexts")
    .select("*")
    .eq("user_id", userId)
    .eq("context_type", contextType)
    .eq("role", access.role);

  query = access.churchId ? query.eq("church_id", access.churchId) : query.is("church_id", null);
  query = access.bergerieId ? query.eq("bergerie_id", access.bergerieId) : query.is("bergerie_id", null);

  const { data: existing, error: lookupError } = await query.maybeSingle();
  if (lookupError) return { data: null, error: lookupError };
  if (existing?.active === false && !allowReactivation) {
    return { data: null, error: { message: "Cet accès a été désactivé. Contactez un responsable." } };
  }
  const payload = {
    user_id: userId,
    email,
    context_type: contextType,
    role: access.role,
    church_id: access.churchId || null,
    bergerie_id: access.bergerieId || null,
    display_name: access.displayName,
    active: true
  };

  if (existing?.id) {
    return supabase.from("user_contexts").update(payload).eq("id", existing.id).select().single();
  }

  return supabase.from("user_contexts").insert(payload).select().single();
}

async function createOrPreserveProfile(supabase: any, userId: string, email: string, access: ResolvedAccess) {
  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (!existingProfile) {
    return supabase.from("profiles").insert({
      id: userId,
      email,
      display_name: access.displayName,
      role: access.role,
      church_id: access.churchId || null,
      bergerie_id: access.bergerieId || null,
      active: true
    });
  }

  return supabase
    .from("profiles")
    .update({
      email,
      display_name: existingProfile.display_name || access.displayName,
      church_id: existingProfile.church_id || access.churchId || null,
      bergerie_id: existingProfile.bergerie_id || access.bergerieId || null,
      active: existingProfile.active
    })
    .eq("id", userId);
}

async function getServiceSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error("Configuration Supabase manquante sur le serveur.");
  }

  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

async function findAuthUserByEmail(supabase: any, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;

    const found = data?.users?.find((u: any) => u.email?.toLowerCase().trim() === email);
    if (found) return found;
    if (!data?.users?.length || data.users.length < 100) break;
  }

  return null;
}

async function resolveServerSession(accessToken?: string) {
  const cookieClient = await createServerClient();
  const { data: { user: cookieUser }, error: cookieErr } = await cookieClient.auth.getUser();
  if (!cookieErr && cookieUser) {
    return { user: cookieUser, serverSupabase: cookieClient };
  }

  const cleanToken = typeof accessToken === "string" ? accessToken.trim() : "";
  if (cleanToken.length > 20) {
    const tokenClient = await createServerClient(cleanToken);
    const { data: { user: tokenUser }, error: tokenErr } = await tokenClient.auth.getUser(cleanToken);
    if (!tokenErr && tokenUser) {
      return { user: tokenUser, serverSupabase: tokenClient };
    }
  }

  return { user: null, serverSupabase: cookieClient };
}

async function assertCanManageIntegrationTeam(churchId: string, accessToken?: string) {
  if (!isUuid(churchId)) return { ok: false, error: "Église invalide." };
  const { user, serverSupabase } = await resolveServerSession(accessToken);

  if (!user) {
    return { ok: false, error: "Non authentifie." };
  }

  const cleanEmail = user.email?.toLowerCase().trim();
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    return { ok: true, user };
  }

  const normalizeRole = (value?: string | null) => (value || "").toLowerCase().trim().replaceAll("_", " ");
  const isLeaderRole = (value?: string | null) => ["integration responsable", "integration second"].includes(normalizeRole(value));

  // Contexts are authoritative, including revocations and demotions.
  const { data: memberships, error: membershipError } = await serverSupabase.from("user_contexts")
    .select("role, active").eq("user_id", user.id).eq("church_id", churchId).eq("context_type", "integration");
  if (membershipError) return { ok: false, error: "Vérification des droits impossible." };
  if (memberships?.length) {
    return memberships.some(m => m.active && isLeaderRole(m.role))
      ? { ok: true, user }
      : { ok: false, error: "Accès de gestion désactivé ou insuffisant." };
  }

  const { data: profile } = await serverSupabase
    .from("profiles")
    .select("role, church_id")
    .eq("id", user.id)
    .eq("active", true)
    .maybeSingle();

  if (isLeaderRole(profile?.role) && profile?.church_id === churchId) {
    return { ok: true, user };
  }

  if (cleanEmail) {
    const { data: churchRow } = await serverSupabase
      .from("churches")
      .select("integration_email")
      .eq("id", churchId)
      .maybeSingle();
    if (churchRow?.integration_email?.toLowerCase().trim() === cleanEmail) {
      return { ok: true, user };
    }
  }

  return { ok: false, error: "Non autorise. Gestion reservee aux responsables integration." };
}

async function assertCanReadIntegrationTeam(churchId: string, accessToken?: string) {
  if (!isUuid(churchId)) return { ok: false, error: "Église invalide." };
  const { user, serverSupabase } = await resolveServerSession(accessToken);

  if (!user) {
    return { ok: false, error: "Non authentifie." };
  }

  const cleanEmail = user.email?.toLowerCase().trim();
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    return { ok: true, user };
  }

  const normalizeRole = (value?: string | null) => (value || "").toLowerCase().trim().replaceAll("_", " ");
  const isIntegrationMemberRole = (value?: string | null) => {
    const r = normalizeRole(value);
    return r === "integration responsable" || r === "integration second" || r === "integration conseiller" || r === "conseiller";
  };

  const { data: memberships, error: membershipError } = await serverSupabase.from("user_contexts")
    .select("role, active").eq("user_id", user.id).eq("church_id", churchId).eq("context_type", "integration");
  if (membershipError) return { ok: false, error: "Vérification des droits impossible." };
  if (memberships?.length) {
    return memberships.some(m => m.active && isIntegrationMemberRole(m.role))
      ? { ok: true, user }
      : { ok: false, error: "Accès désactivé." };
  }

  const { data: profile } = await serverSupabase
    .from("profiles")
    .select("role, church_id")
    .eq("id", user.id)
    .eq("active", true)
    .maybeSingle();

  if (isIntegrationMemberRole(profile?.role) && profile?.church_id === churchId) {
    return { ok: true, user };
  }

  if (cleanEmail) {
    const { data: churchRow } = await serverSupabase
      .from("churches")
      .select("integration_email")
      .eq("id", churchId)
      .maybeSingle();
    if (churchRow?.integration_email?.toLowerCase().trim() === cleanEmail) {
      return { ok: true, user };
    }
  }

  return { ok: false, error: "Non autorise." };
}

export async function listIntegrationTeam(churchId: string, accessToken?: string) {
  try {
    const permission = await assertCanReadIntegrationTeam(churchId, accessToken);
    if (!permission.ok) return { success: false, error: permission.error };

    const supabase = await getServiceSupabase();

  const { data: contexts, error: contextsError } = await supabase
    .from("user_contexts")
    .select("*")
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", true)
    .in("role", ["integration_conseiller", "integration_second", "integration_responsable"]);

  if (contextsError) {
    return { success: false, error: contextsError.message };
  }

  const userIds = [...new Set((contexts || []).map((c: any) => c.user_id).filter(Boolean))];
  const userEmails = new Set((contexts || []).map((c: any) => c.email?.toLowerCase().trim()).filter(Boolean));

  // Query inactive contexts to never show deactivated members
  const { data: inactiveContexts } = await supabase
    .from("user_contexts")
    .select("user_id, email")
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", false);

  const inactiveUserIds = new Set((inactiveContexts || []).map(c => c.user_id).filter(Boolean));
  const inactiveEmails = new Set((inactiveContexts || []).map(c => c.email?.toLowerCase().trim()).filter(Boolean));

  const { data: allProfiles } = await supabase
    .from("profiles")
    .select("id, email, display_name, created_at, role, phone")
    .eq("church_id", churchId)
    .eq("active", true);

  const profileMap = new Map((allProfiles || []).map((p: any) => [p.id, p]));

  const { data: invites } = await supabase
    .from("invites")
    .select("assigned_to, bergerie_id")
    .eq("church_id", churchId);

  const workloadMap: Record<string, number> = {};
  (invites || []).forEach((inv: any) => {
    if (inv.assigned_to && !inv.bergerie_id) {
      workloadMap[inv.assigned_to] = (workloadMap[inv.assigned_to] || 0) + 1;
    }
  });

  // Query observation counselors (dedicated table or fallback storage)
  let obsMembers: any[] = [];
  try {
    const { data: obsData, error: obsErr } = await supabase
      .from("integration_observation_members")
      .select("*")
      .eq("church_id", churchId)
      .eq("active", true);

    if (!obsErr && obsData) {
      obsMembers = obsData;
    }
  } catch (e) {
    // Ignore schema cache errors before migration
  }

  // Also query observation counselors stored in pending_counselors (pre-migration fallback)
  try {
    const { data: pendingObs } = await supabase
      .from("pending_counselors")
      .select("*")
      .eq("church_id", churchId)
      .eq("role", "integration_observation");

    if (pendingObs && pendingObs.length > 0) {
      const existingIds = new Set(obsMembers.map((m: any) => m.id));
      pendingObs.forEach((p: any) => {
        if (!existingIds.has(p.id)) {
          obsMembers.push({
            id: p.id,
            first_name: p.first_name,
            last_name: p.last_name,
            email: p.email?.includes("@poimen.local") ? "" : p.email,
            role: "integration_observation",
            created_at: p.created_at,
            isPendingStorage: true
          });
        }
      });
    }
  } catch (e) {
    // Ignore error
  }

  const regularTeamById = new Map<string, any>();
  for (const context of contexts || []) {
    if (!context.user_id || regularTeamById.has(context.user_id)) continue;
    const profile = profileMap.get(context.user_id);
    regularTeamById.set(context.user_id, {
      id: context.user_id,
      contextId: context.id,
      email: context.email || profile?.email || "",
      name: (context.display_name || profile?.display_name || context.email || "Conseiller").trim(),
      phone: profile?.phone || (context.metadata as any)?.phone || "",
      role: context.role === "integration_responsable" ? "Responsable" : context.role === "integration_second" ? "Second" : "Conseiller",
      roleKey: context.role,
      canDispatchAll: Boolean(context.metadata?.can_dispatch_all),
      status: "active",
      workload: workloadMap[context.user_id] || 0,
      createdAt: context.created_at || profile?.created_at,
      isObservation: false
    });
  }
  const regularTeam = Array.from(regularTeamById.values());

  // Include legacy integration accounts from profiles that are not in user_contexts
  for (const prof of allProfiles || []) {
    if (userIds.includes(prof.id)) continue;
    const email = prof.email?.toLowerCase().trim();
    if (email && userEmails.has(email)) continue;
    if (inactiveUserIds.has(prof.id) || (email && inactiveEmails.has(email))) continue;
    const role = (prof.role || "").toLowerCase();
    if (role.startsWith("integration_") || role === "conseiller") {
      regularTeam.push({
        id: prof.id,
        contextId: prof.id,
        email: prof.email || "",
        name: prof.display_name || prof.email || "Conseiller",
        phone: prof.phone || "",
        role: role === "integration_responsable" ? "Responsable" : role === "integration_second" ? "Second" : "Conseiller",
        roleKey: role === "conseiller" ? "integration_conseiller" : role,
        canDispatchAll: false,
        status: "active",
        workload: workloadMap[prof.id] || 0,
        createdAt: prof.created_at,
        isObservation: false
      });
    }
  }

  const observationTeam = obsMembers.map((obs: any) => ({
    id: obs.id,
    contextId: obs.id,
    email: obs.email && !obs.email.includes("@poimen.local") ? obs.email : "",
    name: `${obs.first_name || ""} ${obs.last_name || ""}`.trim() || "Conseiller en observation",
    role: "En observation",
    roleKey: "integration_observation",
    canDispatchAll: false,
    status: "active",
    workload: 0,
    createdAt: obs.created_at || new Date().toISOString(),
    isObservation: true,
    isPendingStorage: Boolean(obs.isPendingStorage)
  }));

  return {
    success: true,
    team: [...regularTeam, ...observationTeam]
  };
  } catch (err: any) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Impossible de charger l’équipe."
    };
  }
}

export async function listIntegrationPresenceMembers(churchId: string) {
  const permission = await assertCanReadIntegrationTeam(churchId);
  if (!permission.ok) return { success: false, error: permission.error, members: [] };

  const supabase = await getServiceSupabase();
  const { data: contexts, error } = await supabase
    .from("user_contexts")
    .select("user_id, display_name, role")
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", true)
    .in("role", ["integration_responsable", "integration_second", "integration_conseiller"]);

  if (error) return { success: false, error: error.message, members: [] };

  const memberMap = new Map<string, { id: string; name: string; role: string }>();
  for (const context of contexts || []) {
    if (!context.user_id) continue;
    memberMap.set(context.user_id, {
      id: context.user_id,
      name: context.display_name?.trim() || "Membre de l’équipe",
      role: context.role
    });
  }

  // Get inactive integration contexts to avoid pulling revoked accounts via profiles
  const { data: inactiveContexts } = await supabase
    .from("user_contexts")
    .select("user_id, email")
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", false);

  const inactiveUserIds = new Set((inactiveContexts || []).map(c => c.user_id).filter(Boolean));
  const inactiveEmails = new Set((inactiveContexts || []).map(c => c.email?.toLowerCase().trim()).filter(Boolean));

  // Include legacy integration accounts that predate user_contexts.
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name, role, email")
    .eq("church_id", churchId)
    .eq("active", true);

  for (const profile of profiles || []) {
    if (!profile.id || memberMap.has(profile.id) || !profile.role?.toLowerCase().startsWith("integration_")) continue;
    const email = profile.email?.toLowerCase().trim();
    if (inactiveUserIds.has(profile.id) || (email && inactiveEmails.has(email))) continue;

    memberMap.set(profile.id, {
      id: profile.id,
      name: profile.display_name?.trim() || profile.email?.split("@")[0] || "Membre de l’équipe",
      role: profile.role
    });
  }

  return { success: true, members: [...memberMap.values()] };
}

export async function createIntegrationTeamMember(params: {
  churchId: string;
  firstName: string;
  lastName: string;
  email?: string;
  accessCode?: string;
  role: string;
  accessToken?: string;
}) {
  const permission = await assertCanManageIntegrationTeam(params?.churchId || "", params?.accessToken);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();

  // Special handling for counselors in observation phase (no app access, email optional)
  if (params?.role === "integration_observation") {
    if (!params || !validObservationMemberInput(params)) {
      return { success: false, error: "Coordonnées invalides (Prénom et nom requis)." };
    }

    const cleanEmail = params.email && typeof params.email === "string" && params.email.trim()
      ? params.email.toLowerCase().trim()
      : null;
    const firstName = params.firstName.trim();
    const lastName = params.lastName.trim();

    // 1. Try inserting into integration_observation_members
    const { data: obsCreated, error: obsErr } = await supabase
      .from("integration_observation_members")
      .insert({
        church_id: params.churchId,
        first_name: firstName,
        last_name: lastName,
        email: cleanEmail,
        role: "integration_observation",
        active: true
      })
      .select()
      .maybeSingle();

    if (obsErr) {
      // 2. Fallback to pending_counselors if table not yet created via migration
      const fallbackEmail = cleanEmail || `obs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@poimen.local`;
      const { error: fallbackErr } = await supabase
        .from("pending_counselors")
        .insert({
          church_id: params.churchId,
          first_name: firstName,
          last_name: lastName,
          email: fallbackEmail,
          access_code: "OBSERVATION_NO_LOGIN",
          role: "integration_observation"
        });

      if (fallbackErr) {
        return { success: false, error: fallbackErr.message };
      }
    }

    return {
      success: true,
      createdAuthUser: false,
      requiresPrimaryPassword: false,
      isObservation: true
    };
  }

  if (!params || !validTeamInput(params)) return { success: false, error: "Coordonnées invalides." };

  const cleanEmail = (params.email || "").toLowerCase().trim();
  const displayName = `${params.firstName.trim()} ${params.lastName.trim()}`.trim();
  const role = params.role === "integration_second" ? "integration_second" : "integration_conseiller";
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    return { success: false, error: "Le compte administrateur central ne peut pas être provisionné par cette action." };
  }

  let targetUser = await findAuthUserByEmail(supabase, cleanEmail);
  let createdAuthUser = false;

  if (!targetUser) {
    if (typeof params.accessCode !== "string" || params.accessCode.length < 12 || params.accessCode.length > 128) {
      return { success: false, error: "Le mot de passe initial doit comporter entre 12 et 128 caractères." };
    }
    const { data, error } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: params.accessCode,
      email_confirm: true
    });
    if (error) return { success: false, error: error.message };
    targetUser = data.user;
    createdAuthUser = true;
  }

  if (!targetUser?.id) {
    return { success: false, error: "Compte Auth introuvable ou impossible a creer." };
  }

  const access = {
    role,
    churchId: params.churchId,
    bergerieId: "",
    displayName,
    churchData: null,
    familyData: null
  };

  const { error: contextError } = await upsertUserContext(supabase, targetUser.id, cleanEmail, access, true);
  if (contextError) return { success: false, error: contextError.message };

  const { error: profileError } = await createOrPreserveProfile(supabase, targetUser.id, cleanEmail, access);
  if (profileError) return { success: false, error: profileError.message };

  await supabase
    .from("pending_counselors")
    .delete()
    .eq("church_id", params.churchId)
    .eq("email", cleanEmail);

  return {
    success: true,
    createdAuthUser,
    requiresPrimaryPassword: !createdAuthUser
  };
}

export async function deactivateIntegrationTeamMember(params: { churchId: string; userId: string; contextId?: string | null; accessToken?: string }) {
  if (!params || !isUuid(params.userId) || (params.contextId && !isUuid(params.contextId))) return { success: false, error: "Membre invalide." };
  const permission = await assertCanManageIntegrationTeam(params.churchId, params.accessToken);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();

  // 1. Check if member is in integration_observation_members
  try {
    const { data: obsMember } = await supabase
      .from("integration_observation_members")
      .select("id")
      .eq("id", params.userId)
      .eq("church_id", params.churchId)
      .maybeSingle();

    if (obsMember) {
      const { error: delErr } = await supabase
        .from("integration_observation_members")
        .delete()
        .eq("id", params.userId);
      if (delErr) return { success: false, error: delErr.message };
      return { success: true };
    }
  } catch (e) {
    // Ignore error if table not yet created
  }

  // 2. Check if member is in pending_counselors (observation role)
  try {
    const { data: pendingObsMember } = await supabase
      .from("pending_counselors")
      .select("id, role")
      .eq("id", params.userId)
      .eq("church_id", params.churchId)
      .maybeSingle();

    if (pendingObsMember) {
      const { error: delErr } = await supabase
        .from("pending_counselors")
        .delete()
        .eq("id", params.userId);
      if (delErr) return { success: false, error: delErr.message };
      return { success: true };
    }
  } catch (e) {
    // Ignore error
  }

  // 3. Find target in user_contexts or legacy profile
  const { data: targets, error: targetsError } = await supabase.from("user_contexts")
    .select("id, role, email, user_id").eq("user_id", params.userId).eq("church_id", params.churchId).eq("context_type", "integration");

  const { data: targetProfile } = await supabase.from("profiles")
    .select("id, role, email, church_id, display_name")
    .eq("id", params.userId)
    .eq("church_id", params.churchId)
    .maybeSingle();

  if ((!targets || targets.length === 0) && !targetProfile) {
    return { success: false, error: "Membre introuvable." };
  }

  if (params.contextId && targets?.length && !targets.some(t => t.id === params.contextId) && targetProfile?.id !== params.contextId) {
    return { success: false, error: "Accès introuvable dans cette église." };
  }

  const isResponsable = (targets || []).some(t => t.role === "integration_responsable") || targetProfile?.role === "integration_responsable";
  const targetEmail = (targets?.[0]?.email || targetProfile?.email || "").toLowerCase().trim();
  const isSuperAdminEmail = targetEmail === SUPER_ADMIN_EMAIL;

  if ((isResponsable || isSuperAdminEmail) && permission.user?.email?.toLowerCase().trim() !== SUPER_ADMIN_EMAIL) {
    return { success: false, error: "Seul l'administrateur central peut désactiver ce responsable." };
  }

  // 4. Delete integration context from user_contexts
  let delQuery = supabase
    .from("user_contexts")
    .delete()
    .eq("user_id", params.userId)
    .eq("church_id", params.churchId)
    .eq("context_type", "integration");

  if (params.contextId && targets?.some(t => t.id === params.contextId)) {
    delQuery = delQuery.eq("id", params.contextId);
  }

  const { error: contextDelError } = await delQuery;
  if (contextDelError) return { success: false, error: contextDelError.message };

  // 5. Unassign ONLY integration invites (preserve all family invites where bergerie_id is not null)
  await supabase
    .from("invites")
    .update({ assigned_to: null })
    .eq("church_id", params.churchId)
    .eq("assigned_to", params.userId)
    .is("bergerie_id", null);

  // 6. Clean up pending_counselors for this user
  if (targetEmail) {
    await supabase
      .from("pending_counselors")
      .delete()
      .eq("church_id", params.churchId)
      .eq("email", targetEmail);
  }

  // 7. Strictly preserve discipleship family roles and members:
  // Check if this user has any other active context (e.g. family leader: berger, second du berger, responsable de brebi)
  const { data: otherContexts } = await supabase
    .from("user_contexts")
    .select("role, context_type, active, bergerie_id")
    .eq("user_id", params.userId)
    .eq("active", true);

  const familyContext = otherContexts?.find(c => c.context_type === "family");

  if (familyContext) {
    // If user is a leader in a discipleship family, restore their profile role to that family role
    await supabase
      .from("profiles")
      .update({
        role: familyContext.role,
        bergerie_id: familyContext.bergerie_id || null,
        active: true
      })
      .eq("id", params.userId);
  } else {
    // If user has no other leadership/staff context, mark profile inactive
    // Discipleship family membership lives in the members table and is 100% preserved
    await supabase
      .from("profiles")
      .update({
        active: false
      })
      .eq("id", params.userId);
  }

  return { success: true };
}

export async function adminSignUp(email: string, accessCode: string) {
  if (typeof email !== "string" || typeof accessCode !== "string" || email.length > 254 || accessCode.length > 128 || !accessCode) {
    return { success: false, error: "Informations d'identification invalides." };
  }
  // A shared organisation code is not proof of ownership of an email address.
  // New accounts must be provisioned by an authorised manager.
  const sessionClient = await createServerClient();
  const { data: { user: caller }, error: sessionError } = await sessionClient.auth.getUser();
  if (sessionError || !caller?.email_confirmed_at || caller.email?.toLowerCase().trim() !== email.toLowerCase().trim()) {
    return { success: false, error: "Connectez-vous avec votre mot de passe personnel. Pour un premier accès, contactez votre responsable." };
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

  if (!supabaseUrl || !supabaseServiceKey) {
    return { success: false, error: "Configuration manquante sur le serveur." };
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const cleanEmail = email.toLowerCase().trim();

  let resolvedRole = "";
  let resolvedChurchId = "";
  let resolvedBergerieId = "";
  let resolvedDisplayName = "";
  let pendingCounselorIdToDelete = "";
  let churchData: any = null;
  let familyData: any = null;

  const { data: church, error: chErr } = await supabase
    .from("churches")
    .select("*")
    .eq("integration_email", cleanEmail)
    .eq("integration_access_code", accessCode)
    .maybeSingle();

  if (!chErr && church && !church.archived) {
    resolvedRole = "integration_responsable";
    resolvedChurchId = church.id;
    resolvedDisplayName = (church.integration_first_name && church.integration_last_name)
      ? `${church.integration_first_name} ${church.integration_last_name}`
      : "Responsable Integration";
    churchData = church;
  } else {
    const { data: pendingCounselor, error: pcErr } = await supabase
      .from("pending_counselors")
      .select("*")
      .eq("email", cleanEmail)
      .eq("access_code", accessCode)
      .maybeSingle();

    if (!pcErr && pendingCounselor && ["integration_conseiller", "integration_second"].includes(pendingCounselor.role)) {
      resolvedRole = pendingCounselor.role;
      resolvedChurchId = pendingCounselor.church_id;
      resolvedDisplayName = `${pendingCounselor.first_name} ${pendingCounselor.last_name}`;
      pendingCounselorIdToDelete = pendingCounselor.id;
    } else {
      const { data: member, error: memErr } = await supabase
        .from("members")
        .select("*, bergeries(*)")
        .eq("email", cleanEmail)
        .maybeSingle();

      if (!memErr && member && !member.archived && member.bergeries && !member.bergeries.archived && member.bergeries.status === "active" && isFamilyLeader(member.status)) {
        const familyCode = member.bergeries.access_code;
        if (familyCode && accessCode === familyCode) {
          resolvedRole = normalizeFamilyRole(member.status);
          resolvedBergerieId = member.bergerie_id;
          resolvedChurchId = member.bergeries.church_id;
          resolvedDisplayName = `${member.first_name} ${member.last_name}`;
          familyData = member.bergeries;

          const { data: chForFam } = await supabase
            .from("churches")
            .select("*")
            .eq("id", resolvedChurchId)
            .maybeSingle();
          if (chForFam) {
            churchData = chForFam;
          }
        }
      }
    }
  }

  if (!resolvedRole) {
    return { success: false, error: "Informations d'identification invalides. Veuillez verifier vos acces." };
  }

  const resolvedAccess = {
    role: resolvedRole,
    churchId: resolvedChurchId,
    bergerieId: resolvedBergerieId,
    displayName: resolvedDisplayName,
    churchData,
    familyData
  };

  const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
    email: cleanEmail,
    password: accessCode,
    email_confirm: true
  });

  let targetUserId = authData?.user?.id || "";
  let targetUser: any = authData?.user || null;
  let requiresPrimaryPassword = false;

  if (authErr) {
    if (!isDuplicateAuthUserError(authErr.message)) {
      return { success: false, error: authErr.message };
    }

    const existingUser = await findAuthUserByEmail(supabase, cleanEmail);
    if (!existingUser) {
      return { success: false, error: "Compte existant introuvable." };
    }

    targetUserId = existingUser.id;
    targetUser = existingUser;
    requiresPrimaryPassword = true;
    const sessionClient = await createServerClient();
    const { data: { user: caller }, error: callerError } = await sessionClient.auth.getUser();
    if (callerError || caller?.id !== targetUserId) {
      return { success: false, error: "Connectez-vous avec votre mot de passe personnel avant d'ajouter un espace." };
    }
  }

  if (!targetUserId || !targetUser) {
    return { success: false, error: "Echec de creation ou recuperation de l'utilisateur." };
  }

  const { data: context, error: contextError } = await upsertUserContext(supabase, targetUserId, cleanEmail, resolvedAccess);
  if (contextError) {
    return { success: false, error: `Creation de la casquette utilisateur echouee: ${contextError.message}` };
  }

  const { error: profError } = await createOrPreserveProfile(supabase, targetUserId, cleanEmail, resolvedAccess);
  if (profError) {
    return { success: false, error: `Creation ou mise a jour du profil echouee: ${profError.message}` };
  }

  if (pendingCounselorIdToDelete) {
    await supabase.from("pending_counselors").delete().eq("id", pendingCounselorIdToDelete);
  }

  return {
    success: true,
    user: { id: targetUserId },
    role: resolvedRole,
    displayName: resolvedDisplayName,
    churchId: resolvedChurchId,
    bergerieId: resolvedBergerieId,
    context,
    requiresPrimaryPassword
  };
}

export async function autoAddLeaderToMembers(params: {
  bergerie_id: string;
  civility?: string;
  first_name: string;
  last_name: string;
  email: string;
  status: string;
  is_conseiller?: boolean;
}) {
  if (!params || !validTeamInput({ churchId: params.bergerie_id, firstName: params.first_name, lastName: params.last_name, email: params.email })) {
    return { success: false, error: "Coordonnées invalides." };
  }
  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();

  if (authErr || !user) {
    return { success: false, error: "Non authentifie." };
  }

  const { data: profile } = await serverSupabase
    .from("profiles")
    .select("role, bergerie_id, active")
    .eq("id", user.id)
    .maybeSingle();

  const isSuperAdmin = profile?.role === "super_admin" || user.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;
  const isSelf = user.email?.toLowerCase().trim() === params.email.toLowerCase().trim();

  if (!isSelf && !isSuperAdmin) {
    return { success: false, error: "Non autorise. Vous ne pouvez ajouter que votre propre profil de leader." };
  }
  if (!isSuperAdmin && (!profile?.active || profile.bergerie_id !== params.bergerie_id || !isFamilyLeader(profile.role))) {
    return { success: false, error: "Vous ne disposez pas d'un rôle de leader dans cette famille." };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

  if (!supabaseUrl || !supabaseServiceKey) {
    return { success: false, error: "Configuration manquante sur le serveur." };
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const { data, error } = await supabase
    .from("members")
    .insert({
      bergerie_id: params.bergerie_id,
      civility: params.civility || "M.",
      first_name: params.first_name,
      last_name: params.last_name,
      email: params.email.toLowerCase().trim(),
      status: isSuperAdmin ? normalizeFamilyRole(params.status) : normalizeFamilyRole(profile!.role),
      is_conseiller: isSuperAdmin ? !!params.is_conseiller : false,
      attendance: {}
    })
    .select()
    .single();

  if (error) {
    console.error("Error in server-side auto-add:", error);
    return { success: false, error: error.message };
  }

  return { success: true, member: data };
}

export async function getIntegrationDropdownList(churchId: string) {
  try {
    if (!isUuid(churchId)) return { success: false, error: "Église invalide." };
    const supabase = await getServiceSupabase();

    // 1. Fetch church to verify existence
    const { data: church, error: churchErr } = await supabase
      .from("churches")
      .select("id, name, integration_email, integration_first_name, integration_last_name, integration_access_code, archived")
      .eq("id", churchId)
      .maybeSingle();

    if (churchErr || !church || church.archived) {
      return { success: false, error: "Église introuvable ou archivée." };
    }

    const list: any[] = [];
    const addedIds = new Set<string>();
    const addedEmails = new Set<string>();

    // 2. Add department head from church
    if (church.integration_first_name) {
      const headName = `${church.integration_first_name} ${church.integration_last_name || ""}`.trim();
      const headEmail = church.integration_email ? church.integration_email.toLowerCase().trim() : "";
      list.push({
        id: "church_head",
        email: headEmail,
        name: headName,
        displayName: headName,
        role: "integration_responsable",
        isHead: true,
        code: church.integration_access_code
      });
      if (headEmail) addedEmails.add(headEmail);
    }

    // 3. Fetch active integration contexts
    const { data: contexts, error: contextsErr } = await supabase
      .from("user_contexts")
      .select("id, user_id, email, display_name, role")
      .eq("church_id", churchId)
      .eq("context_type", "integration")
      .eq("active", true)
      .in("role", ["integration_responsable", "integration_second", "integration_conseiller", "integration_observation", "conseiller"]);

    const contextUserIds = [...new Set((contexts || []).map((c: any) => c.user_id).filter(Boolean))];
    let contextProfiles: any[] = [];
    if (contextUserIds.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, email, display_name, first_name, last_name")
        .in("id", contextUserIds);
      contextProfiles = profs || [];
    }
    const contextProfileMap = new Map(contextProfiles.map((p: any) => [p.id, p]));

    if (!contextsErr && contexts) {
      contexts.forEach((c: any) => {
        const prof = contextProfileMap.get(c.user_id);
        const email = (c.email || prof?.email)?.toLowerCase().trim() || "";
        const profileName = prof?.display_name || (prof?.first_name ? `${prof.first_name} ${prof.last_name || ""}`.trim() : "");
        const name = (c.display_name || profileName || email).trim();
        const id = c.id || c.user_id;
        if (name || email) {
          list.push({
            id,
            email,
            name: name || email,
            displayName: name || email,
            role: c.role === "conseiller" ? "integration_conseiller" : c.role,
            isContext: true
          });
          if (c.user_id) addedIds.add(c.user_id);
          if (c.id) addedIds.add(c.id);
          if (email) addedEmails.add(email);
        }
      });
    }

    // Query inactive integration contexts to ensure revoked members are never pulled via profiles
    const { data: inactiveContexts } = await supabase
      .from("user_contexts")
      .select("user_id, email")
      .eq("church_id", churchId)
      .eq("context_type", "integration")
      .eq("active", false);

    const inactiveUserIds = new Set((inactiveContexts || []).map(c => c.user_id).filter(Boolean));
    const inactiveEmails = new Set((inactiveContexts || []).map(c => c.email?.toLowerCase().trim()).filter(Boolean));

    // 4. Fetch active integration profiles (legacy accounts not in user_contexts)
    const { data: profiles, error: profilesErr } = await supabase
      .from("profiles")
      .select("id, email, display_name, first_name, last_name, role")
      .eq("church_id", churchId)
      .eq("active", true);

    if (!profilesErr && profiles) {
      profiles.forEach((p: any) => {
        const role = (p.role || "").toLowerCase();
        const email = p.email?.toLowerCase().trim() || "";
        if (addedIds.has(p.id) || (email && addedEmails.has(email))) return;
        if (inactiveUserIds.has(p.id) || (email && inactiveEmails.has(email))) return;

        if (role.startsWith("integration_") || role === "conseiller") {
          const name = (p.display_name || (p.first_name ? `${p.first_name} ${p.last_name || ""}`.trim() : "") || email).trim();
          if (name || email) {
            list.push({
              id: p.id,
              email,
              name: name || email,
              displayName: name || email,
              role: role === "conseiller" ? "integration_conseiller" : p.role,
              isProfile: true
            });
            addedIds.add(p.id);
            if (email) addedEmails.add(email);
          }
        }
      });
    }

    // 5. Fetch pending counselors
    const { data: pending, error: pendingErr } = await supabase
      .from("pending_counselors")
      .select("id, email, first_name, last_name, role, access_code")
      .eq("church_id", churchId);

    if (!pendingErr && pending) {
      pending.forEach((p: any) => {
        const email = (p.email?.includes("@poimen.local") ? "" : p.email?.toLowerCase().trim()) || "";
        const name = `${p.first_name || ""} ${p.last_name || ""}`.trim();
        if (name || email) {
          list.push({
            id: p.id,
            email,
            name: name || email,
            displayName: name || email,
            role: p.role || "integration_conseiller",
            isPending: true,
            isObservation: p.role === "integration_observation",
            code: p.access_code
          });
        }
      });
    }

    // 6. Fetch observation counselors from integration_observation_members
    try {
      const { data: obsData, error: obsErr } = await supabase
        .from("integration_observation_members")
        .select("id, email, first_name, last_name, role")
        .eq("church_id", churchId)
        .eq("active", true);

      if (!obsErr && obsData) {
        obsData.forEach((obs: any) => {
          const email = (obs.email?.includes("@poimen.local") ? "" : obs.email?.toLowerCase().trim()) || "";
          const name = `${obs.first_name || ""} ${obs.last_name || ""}`.trim();
          if (name || email) {
            list.push({
              id: obs.id,
              email,
              name: name || email,
              displayName: name || email,
              role: "integration_observation",
              isObservation: true
            });
          }
        });
      }
    } catch (e) {
      // Ignore if table schema error
    }

    // Deduplicate by name and email so counselors without email are preserved
    const uniqueMap = new Map<string, any>();
    list.forEach(item => {
      const email = (item.email || "").toLowerCase().trim();
      const hasEmail = Boolean(email && !email.includes("@poimen.local"));
      const rawName = (item.name || "").trim();
      const normName = rawName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      const nameKey = normName ? `name:${normName}` : "";
      const emailKey = hasEmail ? `email:${email}` : "";
      const idKey = item.id ? `id:${item.id}` : "";

      // Check if already registered under email or name
      if (emailKey && uniqueMap.has(emailKey)) {
        return;
      }
      if (nameKey && uniqueMap.has(nameKey)) {
        const existing = uniqueMap.get(nameKey);
        if (!existing.email && hasEmail) {
          existing.email = email;
          uniqueMap.set(emailKey, existing);
        }
        return;
      }

      const entry = {
        id: item.id,
        email: hasEmail ? email : "",
        name: rawName || email,
        displayName: rawName || email,
        role: item.role || "integration_conseiller",
        isHead: Boolean(item.isHead),
        isPending: Boolean(item.isPending),
        isObservation: Boolean(item.isObservation || item.role === "integration_observation"),
        code: item.code
      };

      const primaryKey = nameKey || emailKey || idKey || `rand:${Math.random()}`;
      uniqueMap.set(primaryKey, entry);
      if (emailKey) uniqueMap.set(emailKey, entry);
      if (nameKey) uniqueMap.set(nameKey, entry);
    });

    const uniqueList = Array.from(new Set(uniqueMap.values()));

    const roleRank = (role: string) => {
      const r = (role || "").toLowerCase();
      if (r === "integration_responsable") return 1;
      if (r === "integration_second") return 2;
      if (r === "integration_conseiller") return 3;
      if (r === "integration_observation") return 4;
      return 5;
    };

    uniqueList.sort((a, b) => {
      const rankDiff = roleRank(a.role) - roleRank(b.role);
      if (rankDiff !== 0) return rankDiff;
      return (a.name || "").localeCompare(b.name || "", "fr", { sensitivity: "base" });
    });

    return { success: true, list: uniqueList };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateIntegrationTeamMember(params: {
  churchId: string;
  userId: string;
  contextId: string;
  firstName: string;
  lastName: string;
  email?: string;
  accessCode?: string;
  role: string;
  canDispatchAll?: boolean;
  accessToken?: string;
}) {
  const permission = await assertCanManageIntegrationTeam(params?.churchId || "", params?.accessToken);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();

  // 1. Check if target is an observation member in integration_observation_members
  try {
    const { data: obsMember } = await supabase
      .from("integration_observation_members")
      .select("*")
      .eq("id", params.contextId || params.userId)
      .eq("church_id", params.churchId)
      .maybeSingle();

    if (obsMember) {
      if (!params.firstName?.trim() || !params.lastName?.trim()) {
        return { success: false, error: "Le prénom et le nom sont obligatoires." };
      }
      const cleanEmail = params.email && typeof params.email === "string" && params.email.trim()
        ? params.email.toLowerCase().trim()
        : null;

      const { error: updErr } = await supabase
        .from("integration_observation_members")
        .update({
          first_name: params.firstName.trim(),
          last_name: params.lastName.trim(),
          email: cleanEmail,
          updated_at: new Date().toISOString()
        })
        .eq("id", obsMember.id);

      if (updErr) return { success: false, error: updErr.message };
      return { success: true };
    }
  } catch (e) {
    // Ignore error if table not yet created
  }

  // 2. Check if target is an observation member in pending_counselors
  try {
    const { data: pendingObs } = await supabase
      .from("pending_counselors")
      .select("*")
      .eq("id", params.contextId || params.userId)
      .eq("church_id", params.churchId)
      .eq("role", "integration_observation")
      .maybeSingle();

    if (pendingObs) {
      if (!params.firstName?.trim() || !params.lastName?.trim()) {
        return { success: false, error: "Le prénom et le nom sont obligatoires." };
      }
      const cleanEmail = params.email && typeof params.email === "string" && params.email.trim()
        ? params.email.toLowerCase().trim()
        : pendingObs.email;

      const { error: updErr } = await supabase
        .from("pending_counselors")
        .update({
          first_name: params.firstName.trim(),
          last_name: params.lastName.trim(),
          email: cleanEmail
        })
        .eq("id", pendingObs.id);

      if (updErr) return { success: false, error: updErr.message };
      return { success: true };
    }
  } catch (e) {
    // Ignore error
  }

  if (!params || !validTeamInput(params) || !isUuid(params.userId) || !isUuid(params.contextId)) {
    return { success: false, error: "Membre invalide." };
  }

  const cleanEmail = (params.email || "").toLowerCase().trim();
  const displayName = `${params.firstName.trim()} ${params.lastName.trim()}`.trim();
  const role = params.role === "integration_second" ? "integration_second" : params.role === "integration_responsable" ? "integration_responsable" : "integration_conseiller";

  // An organisation manager may edit membership, never global account credentials.
  const { data: target, error: targetError } = await supabase.from("user_contexts")
    .select("id, email, role, metadata")
    .eq("id", params.contextId).eq("user_id", params.userId)
    .eq("church_id", params.churchId).eq("context_type", "integration").single();
  if (targetError || !target) return { success: false, error: "Membre introuvable dans cette église." };
  if (params.accessCode || cleanEmail !== target.email.toLowerCase().trim()) {
    return { success: false, error: "L'adresse de connexion et le mot de passe doivent être modifiés par le titulaire du compte." };
  }
  if ((role === "integration_responsable" || target.role === "integration_responsable") && permission.user?.email?.toLowerCase().trim() !== SUPER_ADMIN_EMAIL) {
    return { success: false, error: "Seul l'administrateur central peut modifier le responsable." };
  }

  // 2. Update user_contexts
  const contextUpdatePayload: Record<string, any> = {
    email: cleanEmail,
    display_name: displayName,
    role: role
  };
  if (params.canDispatchAll !== undefined) {
    contextUpdatePayload.metadata = {
      ...(target.metadata || {}),
      can_dispatch_all: Boolean(params.canDispatchAll)
    };
  }

  const { error: contextError } = await supabase
    .from("user_contexts")
    .update(contextUpdatePayload)
    .eq("id", params.contextId)
    .eq("user_id", params.userId)
    .eq("church_id", params.churchId)
    .eq("context_type", "integration");

  if (contextError) return { success: false, error: contextError.message };

  // 4. Update church integration settings if role is integration_responsable
  if (role === "integration_responsable") {
    const updateChurchPayload: any = {
      integration_email: cleanEmail,
      integration_first_name: params.firstName.trim(),
      integration_last_name: params.lastName.trim()
    };
    if (params.accessCode) {
      updateChurchPayload.integration_access_code = params.accessCode;
    }

    const { error: churchError } = await supabase
      .from("churches")
      .update(updateChurchPayload)
      .eq("id", params.churchId);

    if (churchError) return { success: false, error: churchError.message };
  }

  return { success: true };
}

export async function getFamilyLeadersList(familyId: string) {
  try {
    if (!isUuid(familyId)) return { success: false, error: "Famille invalide." };
    const supabase = await getServiceSupabase();

    // 1. Fetch family to verify existence and retrieve creator information
    const { data: family, error: famErr } = await supabase
      .from("bergeries")
      .select("id, name, creator_email, creator_first_name, creator_last_name, creator_civility, creator_role, berger_id, coordonnateur_id, archived")
      .eq("id", familyId)
      .maybeSingle();

    if (famErr || !family || family.archived) {
      return { success: false, error: "Famille introuvable ou archivée." };
    }

    // 2. Fetch all active members of this family
    const { data: members, error: memErr } = await supabase
      .from("members")
      .select("id, email, civility, first_name, last_name, status")
      .eq("bergerie_id", familyId)
      .eq("archived", false);

    if (memErr) throw memErr;

    const leadersMap = new Map<string, any>();

    (members || []).forEach((m: any) => {
      const status = (m.status || "").toLowerCase().trim();
      const isLeader =
        isFamilyLeader(status) ||
        status.includes("berger") ||
        status.includes("second") ||
        status.includes("responsable") ||
        status.includes("coordonnateur") ||
        (family.berger_id && m.id === family.berger_id) ||
        (family.coordonnateur_id && m.id === family.coordonnateur_id);

      if (isLeader && m.email) {
        const emailKey = m.email.toLowerCase().trim();
        leadersMap.set(emailKey, {
          id: m.id,
          email: emailKey,
          civility: m.civility || "M.",
          first_name: m.first_name,
          last_name: m.last_name,
          status: m.status
        });
      }
    });

    // 3. Fallback: If family creator exists and is not yet in leadersMap, add them
    if (family.creator_email) {
      const creatorKey = family.creator_email.toLowerCase().trim();
      if (!leadersMap.has(creatorKey)) {
        leadersMap.set(creatorKey, {
          id: `creator-${family.id}`,
          email: creatorKey,
          civility: family.creator_civility || "M.",
          first_name: family.creator_first_name || "Berger",
          last_name: family.creator_last_name || "",
          status: family.creator_role || "Berger"
        });
      }
    }

    const leaders = Array.from(leadersMap.values());

    // Rank leaders: 1 = Berger, 2 = Second, 3 = Responsable, 4 = Coordonnateur, 5 = other
    const getLeaderRank = (l: any) => {
      const st = (l.status || "").toLowerCase().trim();
      const isBergerById = family.berger_id && l.id === family.berger_id;
      if (isBergerById || (st.includes("berger") && !st.includes("second"))) {
        return 1;
      }
      if (st.includes("second")) {
        return 2;
      }
      if (st.includes("responsable")) {
        return 3;
      }
      if (st.includes("coordonnateur") || (family.coordonnateur_id && l.id === family.coordonnateur_id)) {
        return 4;
      }
      return 5;
    };

    leaders.sort((a, b) => {
      const rankA = getLeaderRank(a);
      const rankB = getLeaderRank(b);
      if (rankA !== rankB) return rankA - rankB;
      const nameA = `${a.first_name || ""} ${a.last_name || ""}`.trim();
      const nameB = `${b.first_name || ""} ${b.last_name || ""}`.trim();
      return nameA.localeCompare(nameB, "fr", { sensitivity: "base" });
    });

    return { success: true, leaders };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function authenticateFamilyLeader(params: {
  email: string;
  accessCode: string;
  familyId?: string;
}) {
  if (!params || typeof params.email !== "string" || typeof params.accessCode !== "string" || !params.email.trim() || !params.accessCode.trim()) {
    return { success: false, error: "Informations d'identification invalides." };
  }

  const cleanEmail = params.email.toLowerCase().trim();
  const cleanCode = params.accessCode.trim();
  const supabase = await getServiceSupabase();

  let targetFamily: any = null;
  let targetMember: any = null;

  if (params.familyId) {
    if (!isUuid(params.familyId)) {
      return { success: false, error: "Identifiant de famille invalide." };
    }
    const { data: family, error: famErr } = await supabase
      .from("bergeries")
      .select("*, churches(*)")
      .eq("id", params.familyId)
      .maybeSingle();

    if (famErr || !family || family.archived || family.status !== "active") {
      return { success: false, error: "Famille introuvable ou inactive." };
    }

    if (family.access_code?.trim() !== cleanCode) {
      return { success: false, error: "Code d'accès de la famille invalide." };
    }

    targetFamily = family;

    const { data: member } = await supabase
      .from("members")
      .select("*")
      .eq("email", cleanEmail)
      .eq("bergerie_id", params.familyId)
      .eq("archived", false)
      .maybeSingle();

    targetMember = member;
  } else {
    // FamilyId not provided (e.g. from /login)
    const { data: members } = await supabase
      .from("members")
      .select("*, bergeries(*, churches(*))")
      .eq("email", cleanEmail)
      .eq("archived", false);

    const matchingMember = (members || []).find((m: any) =>
      m.bergeries &&
      !m.bergeries.archived &&
      m.bergeries.status === "active" &&
      m.bergeries.access_code?.trim() === cleanCode
    );

    if (matchingMember) {
      targetMember = matchingMember;
      targetFamily = matchingMember.bergeries;
    } else {
      const { data: creatorFamilies } = await supabase
        .from("bergeries")
        .select("*, churches(*)")
        .eq("creator_email", cleanEmail)
        .eq("access_code", cleanCode)
        .eq("archived", false)
        .eq("status", "active");

      if (creatorFamilies && creatorFamilies.length > 0) {
        targetFamily = creatorFamilies[0];
      }
    }
  }

  if (!targetFamily) {
    return { success: false, error: "Aucune famille active ne correspond à ces identifiants." };
  }

  const isBergerCreator = targetFamily.creator_email?.toLowerCase().trim() === cleanEmail;
  const isMemberLeader = targetMember && isFamilyLeader(targetMember.status);

  if (!isBergerCreator && !isMemberLeader) {
    return { success: false, error: "Vous n'êtes pas enregistré comme responsable dans cette famille." };
  }

  const resolvedRole = normalizeFamilyRole(targetMember?.status || targetFamily.creator_role || "Berger");
  const displayName = targetMember
    ? `${targetMember.first_name} ${targetMember.last_name}`.trim()
    : `${targetFamily.creator_first_name || ""} ${targetFamily.creator_last_name || ""}`.trim();

  // Ensure Auth User exists and sync password to cleanCode
  const existingUser = await findAuthUserByEmail(supabase, cleanEmail);
  let targetUserId = existingUser?.id;

  if (existingUser) {
    const { error: updateErr } = await supabase.auth.admin.updateUserById(existingUser.id, {
      password: cleanCode
    });
    if (updateErr) {
      console.error("Error updating user password for family access:", updateErr);
    }
  } else {
    const { data: newAuth, error: createErr } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: cleanCode,
      email_confirm: true
    });
    if (createErr) {
      return { success: false, error: `Création du compte impossible: ${createErr.message}` };
    }
    targetUserId = newAuth.user.id;
  }

  if (!targetUserId) {
    return { success: false, error: "Impossible de résoudre le compte utilisateur." };
  }

  const resolvedAccess = {
    role: resolvedRole,
    churchId: targetFamily.church_id,
    bergerieId: targetFamily.id,
    displayName,
    churchData: targetFamily.churches || null,
    familyData: targetFamily
  };

  // Upsert user_contexts for this family
  const { data: context, error: contextErr } = await upsertUserContext(supabase, targetUserId, cleanEmail, resolvedAccess);
  if (contextErr) {
    console.error("Context creation error:", contextErr);
  }

  // Create or preserve profile
  await createOrPreserveProfile(supabase, targetUserId, cleanEmail, resolvedAccess);

  return {
    success: true,
    user: { id: targetUserId },
    role: resolvedRole,
    displayName,
    churchId: targetFamily.church_id,
    bergerieId: targetFamily.id,
    family: targetFamily,
    context
  };
}

export async function createFamilyUserContext(params: {
  userId: string;
  email: string;
  familyId: string;
  role: string;
  churchId: string;
  displayName: string;
}) {
  try {
    if (!params || !isUuid(params.familyId)) return { success: false, error: "Famille invalide." };
    const sessionClient = await createServerClient();
    const { data: { user }, error: authError } = await sessionClient.auth.getUser();
    if (authError || !user?.email || user.id !== params.userId) {
      return { success: false, error: "Non authentifié." };
    }
    const supabase = await getServiceSupabase();
    const cleanEmail = user.email.toLowerCase().trim();

    // 1. Check if member exists in members table
    const { data: member } = await supabase.from("members")
      .select("status, first_name, last_name, bergeries!inner(id, church_id, status, archived)")
      .eq("email", cleanEmail).eq("bergerie_id", params.familyId).eq("archived", false).maybeSingle();

    const memberFamily = member?.bergeries as any;
    let resolvedRole = member?.status ? normalizeFamilyRole(member.status) : null;
    let resolvedChurchId = memberFamily?.church_id;
    let resolvedDisplayName = member ? `${member.first_name} ${member.last_name}`.trim() : null;

    if (!member || !memberFamily || memberFamily.status !== "active" || memberFamily.archived || !isFamilyLeader(member.status)) {
      // 2. Check if user is the registered creator of the family
      const { data: famOnly } = await supabase.from("bergeries")
        .select("id, church_id, status, archived, creator_email, creator_role, creator_first_name, creator_last_name")
        .eq("id", params.familyId).maybeSingle();

      if (famOnly && famOnly.status === "active" && !famOnly.archived && famOnly.creator_email?.toLowerCase().trim() === cleanEmail) {
        resolvedRole = normalizeFamilyRole(famOnly.creator_role || "Berger");
        resolvedChurchId = famOnly.church_id;
        resolvedDisplayName = `${famOnly.creator_first_name || ""} ${famOnly.creator_last_name || ""}`.trim() || cleanEmail;
      } else {
        return { success: false, error: "Aucun rôle de leader actif dans cette famille." };
      }
    }
    
    const access = {
      role: resolvedRole || "responsable de brebi",
      churchId: resolvedChurchId || params.churchId,
      bergerieId: params.familyId,
      displayName: resolvedDisplayName || params.displayName || cleanEmail,
      churchData: null,
      familyData: null
    };

    const { data: context, error: contextError } = await upsertUserContext(supabase, params.userId, cleanEmail, access);
    if (contextError) throw contextError;

    const { error: profileError } = await createOrPreserveProfile(supabase, params.userId, cleanEmail, access);
    if (profileError) throw profileError;

    return { success: true, context };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function setCounselorDispatchPermission(params: {
  churchId: string;
  contextId: string;
  canDispatchAll: boolean;
  accessToken?: string;
}) {
  const permission = await assertCanManageIntegrationTeam(params.churchId, params.accessToken);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();
  const { data: target, error: targetError } = await supabase
    .from("user_contexts")
    .select("id, metadata, role, display_name")
    .eq("id", params.contextId)
    .eq("church_id", params.churchId)
    .eq("context_type", "integration")
    .single();

  if (targetError || !target) {
    return { success: false, error: "Membre introuvable." };
  }

  const newMeta = {
    ...(target.metadata || {}),
    can_dispatch_all: Boolean(params.canDispatchAll)
  };

  const { error: updateError } = await supabase
    .from("user_contexts")
    .update({ metadata: newMeta })
    .eq("id", params.contextId);

  if (updateError) return { success: false, error: updateError.message };
  return { 
    success: true, 
    canDispatchAll: Boolean(params.canDispatchAll), 
    memberName: target.display_name || "Conseiller" 
  };
}

export async function getIntegrationInvites(churchId: string, accessToken?: string) {
  const permission = await assertCanReadIntegrationTeam(churchId, accessToken);
  if (!permission.ok || !permission.user) return { success: false, error: permission.error };
  const user = permission.user;

  const supabase = await getServiceSupabase();
  const { data: contexts } = await supabase
    .from("user_contexts")
    .select("role, metadata, active")
    .eq("user_id", user.id)
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", true);

  const isLeader = (contexts || []).some(c => ["integration_responsable", "integration_second"].includes(c.role)) || user.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;
  const hasDispatchAll = (contexts || []).some(c => Boolean(c.metadata?.can_dispatch_all));

  let query = supabase.from("invites").select("*").eq("church_id", churchId);
  if (!isLeader && !hasDispatchAll) {
    query = query.or(`created_by.eq.${user.id},assigned_to.eq.${user.id}`);
  }

  const { data, error } = await query
    .order("arrival_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return { success: false, error: error.message };
  return { success: true, invites: data || [], canDispatchAll: hasDispatchAll || isLeader };
}

export async function listIntegrationAssignmentHistory(params: {
  churchId: string;
  fromDate: string;
  throughDate: string;
  scope: AssignmentHistoryScope;
}) {
  const { churchId, fromDate, throughDate, scope } = params;
  if (!isAssignmentDate(fromDate) || !isAssignmentDate(throughDate) || fromDate > throughDate) {
    return { success: false, error: "Choisissez une période valide." } as const;
  }
  if (scope !== "mine" && scope !== "team") return { success: false, error: "Vue invalide." } as const;

  const permission = await assertCanReadIntegrationTeam(churchId);
  if (!permission.ok || !permission.user) return { success: false, error: permission.error || "Accès indisponible." } as const;

  const supabase = await getServiceSupabase();
  if (scope === "team" && permission.user.email?.toLowerCase().trim() !== SUPER_ADMIN_EMAIL) {
    const { data: contexts, error } = await supabase.from("user_contexts")
      .select("role, metadata")
      .eq("user_id", permission.user.id)
      .eq("church_id", churchId)
      .eq("context_type", "integration")
      .eq("active", true);
    if (error || !contexts?.some(context => ["integration_responsable", "integration_second"].includes(context.role) || context.metadata?.can_dispatch_all === true)) {
      return { success: false, error: "Vous n’avez pas accès à l’historique de l’équipe." } as const;
    }
  }

  const entries: Omit<AssignmentHistoryEntry, "is_current">[] = [];
  const pageSize = 500;
  let before: (typeof entries)[number] | undefined;
  for (;;) {
    const { data, error } = await supabase.rpc("get_integration_assignment_history", {
      p_church_id: churchId,
      p_from_date: fromDate,
      p_through_date: throughDate,
      p_actor_id: scope === "mine" ? permission.user.id : null,
      p_before_at: before?.assigned_at ?? null,
      p_before_id: before?.id ?? null,
    }).order("assigned_at", { ascending: false }).order("id", { ascending: false }).limit(pageSize);
    if (error) {
      return {
        success: false,
        error: error.code === "PGRST202"
          ? "L’historique sera disponible après la mise à jour de la base de données."
          : "Impossible de charger l’historique des affectations.",
      } as const;
    }
    const page = (data || []) as typeof entries;
    entries.push(...page);
    if (page.length < pageSize) break;
    before = page[page.length - 1];
  }
  const guestIds = [...new Set(entries.map(entry => entry.guest_id))];
  const currentAssignments: CurrentAssignment[] = [];
  const guestBatchSize = 100;
  for (let offset = 0; offset < guestIds.length; offset += guestBatchSize) {
    const { data, error } = await supabase.from("invites")
      .select("id, assigned_to, assigned_at, archived")
      .eq("church_id", churchId)
      .in("id", guestIds.slice(offset, offset + guestBatchSize));
    if (error) return { success: false, error: "Impossible de vérifier les affectations actuelles." } as const;
    currentAssignments.push(...(data || []));
  }
  return { success: true, entries: markCurrentAssignments(entries, currentAssignments) } as const;
}

/**
 * Returns an anonymous monthly integration summary for the pastoral dashboard.
/**
 * Internal raw calculation of the anonymous monthly integration summary.
 */
async function computeIntegrationMonthlySummaryRaw(churchId: string) {
  try {
    const supabase = await getServiceSupabase();
    const [familyResult, arrivalRows] = await Promise.all([
      supabase.from("bergeries").select("id, name").eq("church_id", churchId).order("name"),
      (async () => {
        const rows: Record<string, any>[] = [];
        const pageSize = 1000;
        const baseColumns = "arrival_date, phone, faux_numero, ne_decroche_pas, appel_abouti, local_church, aps, dans_famille_disciple, famille_disciple, is_in_bergerie, bergerie_id, integre_cdm, pcnc, p101, p201, p301, interet_formation, est_revenu_culte, attendance, motif_retrait, statut_affectation, assigned_to, responsible, prevu_revenir, rdv_pastoral, souhait_suivi, commentaire_suivi";
        let selectColumns = `${baseColumns}, choisi_notre_eglise`;
        for (let start = 0; ; start += pageSize) {
          let { data, error } = await supabase.from("invites")
            .select(selectColumns)
            .eq("church_id", churchId)
            .eq("archived", false)
            .order("arrival_date", { ascending: true })
            .range(start, start + pageSize - 1);
          if (error && /choisi_notre_eglise/i.test(error.message || "") && selectColumns !== baseColumns) {
            selectColumns = baseColumns;
            const retry = await supabase.from("invites")
              .select(selectColumns)
              .eq("church_id", churchId)
              .eq("archived", false)
              .order("arrival_date", { ascending: true })
              .range(start, start + pageSize - 1);
            data = retry.data;
            error = retry.error;
          }
          if (error) throw error;
          rows.push(...(data || []));
          if ((data || []).length < pageSize) break;
        }
        return rows;
      })(),
    ]);

    if (familyResult.error) throw familyResult.error;

    const normalizeFamily = (name: string) => name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
    const familyNames = new Map<string, string>();
    const familyNamesById = new Map<string, string>();
    for (const name of DEFAULT_DISCIPLE_FAMILIES) familyNames.set(normalizeFamily(name), name);
    for (const row of familyResult.data || []) {
      if (row.name?.trim()) {
        familyNames.set(normalizeFamily(row.name), row.name.trim());
        familyNamesById.set(row.id, row.name.trim());
      }
    }

    const monthBuckets = new Map<string, {
      month: string;
      guestsReceived: number;
      guestsWithoutFamily: number;
      guestsWithPhone: number;
      wrongNumbers: number;
      noAnswer: number;
      callsReached: number;
      withLocalChurch: number;
      withoutLocalChurch: number;
      chosenLocalChurch: number;
      loyaltyEligible: number;
      salvationPrayer: number;
      integratedCdm: number;
      pcnc: number;
      returnedToChurch: number;
      returnedWithoutLocalChurch: number;
      fidelizedWithoutLocalChurch: number;
      uninitiatedCalls: number;
      awaitingAssignment: number;
      awaitingContact: number;
      guestsWithoutNextStep: number;
    }>();

    const familyAssignments = new Map<string, { familyName: string; count: number }>();
    const period = loyaltyWindow();

    for (const guest of arrivalRows) {
      const arrivalDate = typeof guest.arrival_date === "string" ? guest.arrival_date : "";
      const month = arrivalDate.slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;

      let bucket = monthBuckets.get(month);
      if (!bucket) {
        bucket = {
          month, guestsReceived: 0, guestsWithoutFamily: 0, guestsWithPhone: 0, wrongNumbers: 0, noAnswer: 0, callsReached: 0,
          withLocalChurch: 0, withoutLocalChurch: 0, chosenLocalChurch: 0, loyaltyEligible: 0, salvationPrayer: 0, integratedCdm: 0,
          pcnc: 0, returnedToChurch: 0, returnedWithoutLocalChurch: 0, fidelizedWithoutLocalChurch: 0,
          uninitiatedCalls: 0, awaitingAssignment: 0, awaitingContact: 0, guestsWithoutNextStep: 0,
        };
        monthBuckets.set(month, bucket);
      }

      bucket.guestsReceived += 1;
      if (typeof guest.phone === "string" && guest.phone.trim()) bucket.guestsWithPhone += 1;
      if (guest.faux_numero === true) bucket.wrongNumbers += 1;
      if (guest.ne_decroche_pas === true || guest.motif_retrait === "ne_decroche_pas" || /\[NE_DECROCHE_PAS\]/i.test(guest.commentaire_suivi || "")) {
        bucket.noAnswer += 1;
      }
      if (guest.appel_abouti === true) bucket.callsReached += 1;
      if (guest.local_church === true) bucket.withLocalChurch += 1;
      else bucket.withoutLocalChurch += 1;
      if (guest.aps === true) bucket.salvationPrayer += 1;
      if (guest.integre_cdm === true) bucket.integratedCdm += 1;
      if (guest.interet_formation === true || guest.pcnc === true || guest.p101 === true || guest.p201 === true || guest.p301 === true) bucket.pcnc += 1;
      const choseOurChurch = hasChosenLocalChurch(guest);
      if (choseOurChurch) bucket.chosenLocalChurch += 1;

      const recordedFamily = typeof guest.famille_disciple === "string" ? guest.famille_disciple.trim() : "";
      const hasRecordedFamily = !!recordedFamily && normalizeFamily(recordedFamily) !== "aucune";
      const hasFamily = guest.dans_famille_disciple === true || guest.is_in_bergerie === true || hasRecordedFamily;

      // Pipeline de qualification : Appels non entamés (À affecter ou À contacter)
      const rawStatut = (typeof guest.statut_affectation === "string" && guest.statut_affectation.trim())
        || (typeof guest.commentaire_suivi === "string" ? guest.commentaire_suivi.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim() : "")
        || "";
      const motifRetrait = (typeof guest.motif_retrait === "string" && guest.motif_retrait.trim())
        || (typeof guest.commentaire_suivi === "string" ? guest.commentaire_suivi.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim() : "")
        || "";
      const isAssigned = Boolean(guest.assigned_to || (typeof guest.responsible === "string" && !!guest.responsible.trim() && guest.responsible.trim() !== "Non assigné"));
      const isSansSuite = rawStatut === "sans_suite" || guest.statut_affectation === "sans_suite" || motifRetrait === "sans_suite";
      const isConserve = rawStatut === "conserve" || guest.statut_affectation === "conserve";
      const isSuiviTermine = motifRetrait === "suivi_termine";
      const profile = {
        arrivalDate,
        attendance: guest.attendance,
        estRevenuCulte: guest.est_revenu_culte,
        localChurch: guest.local_church === true,
        choisiNotreEglise: choseOurChurch,
        statutAffectation: rawStatut,
        motifRetrait,
      };
      if (hasReturnedToChurch(profile, period)) {
        bucket.returnedToChurch += 1;
        if (!profile.localChurch) bucket.returnedWithoutLocalChurch += 1;
      }
      const loyalty = evaluateMonthlyLoyaltyGuest(profile, period);
      if (loyalty.inLoyaltyCohort) bucket.loyaltyEligible += 1;
      if (loyalty.isFidelized) bucket.fidelizedWithoutLocalChurch += 1;

      const isAwaitingAssignment = !isSansSuite && !isConserve && !isSuiviTermine && !isAssigned;
      const isAwaitingContact = !isSansSuite && !isConserve && !isSuiviTermine && isAssigned && !guest.appel_abouti;

      if (isAwaitingAssignment) bucket.awaitingAssignment += 1;
      if (isAwaitingContact) bucket.awaitingContact += 1;
      if (isAwaitingAssignment || isAwaitingContact) {
        bucket.uninitiatedCalls += 1;
      }
      bucket.guestsWithoutNextStep = bucket.uninitiatedCalls;
      const familyName = hasRecordedFamily
        ? recordedFamily
        : hasFamily && typeof guest.bergerie_id === "string" ? familyNamesById.get(guest.bergerie_id) || "" : "";
      if (hasFamily && familyName && normalizeFamily(familyName) !== "aucune") {
        const key = normalizeFamily(familyName);
        familyNames.set(key, familyNames.get(key) || familyName);
        const familyKey = `${month}:${key}`;
        const current = familyAssignments.get(familyKey) || { familyName: familyNames.get(key) || familyName, count: 0 };
        current.count += 1;
        familyAssignments.set(familyKey, current);
      } else {
        bucket.guestsWithoutFamily += 1;
      }
    }

    const months = Array.from(monthBuckets.values()).map(bucket => ({
      ...bucket,
      families: Array.from(familyAssignments.entries())
        .filter(([key]) => key.startsWith(`${bucket.month}:`))
        .map(([, family]) => ({ familyName: family.familyName, count: family.count })),
    })).sort((a, b) => a.month.localeCompare(b.month));

    return {
      success: true as const,
      families: Array.from(familyNames.values()).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })),
      months,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de charger le bilan.";
    return {
      success: false as const,
      error: message,
    };
  }
}

/**
 * Returns an anonymous monthly integration summary for the pastoral dashboard.
 * The service role is used only after checking the active integration leader,
 * and the response contains aggregate values rather than guest contact details.
 */
export async function getIntegrationMonthlySummary(churchId: string, accessToken?: string) {
  const permission = await assertCanManageIntegrationTeam(churchId, accessToken);
  if (!permission.ok) return { success: false as const, error: permission.error };
  return computeIntegrationMonthlySummaryRaw(churchId);
}

/**
 * Loads the anonymous integration presentation data (summary, church info, and plan)
 * for public / projection display without requiring user login.
 */
export async function getPublicIntegrationPresentationData(churchId?: string, period?: string) {
  try {
    const supabase = await getServiceSupabase();
    const { data: churches, error: chErr } = await supabase
      .from("churches")
      .select("id, name, city")
      .order("name");

    if (chErr) throw chErr;
    const list = (churches || []).map((c: any) => ({
      id: c.id,
      name: (c.name || "").trim(),
      city: (c.city || "").trim(),
    }));

    if (list.length === 0) {
      return { success: false as const, error: "Aucune église configurée." };
    }

    const resolvedChurch = (churchId ? list.find(c => c.id === churchId) : null) || list[0];
    const summary = await computeIntegrationMonthlySummaryRaw(resolvedChurch.id);
    if (!summary.success) {
      return { success: false as const, error: summary.error };
    }

    let plan = null;
    if (period && isValidIntegrationReportPeriod(period)) {
      const { data } = await supabase.from(INTEGRATION_REPORT_PLAN_TABLE)
        .select("monthly_guest_target, observation, challenge, action, owner, due_date")
        .eq("church_id", resolvedChurch.id)
        .eq("report_period", period)
        .maybeSingle();
      if (data) plan = data;
    }

    return {
      success: true as const,
      church: resolvedChurch,
      churches: list,
      summary: {
        families: summary.families,
        months: summary.months,
      },
      plan: plan ? {
        monthlyGuestTarget: plan.monthly_guest_target == null ? "" : String(plan.monthly_guest_target),
        observation: plan.observation || "",
        challenge: plan.challenge || "",
        action: plan.action || "",
        owner: plan.owner || "",
        dueDate: plan.due_date || "",
      } : { monthlyGuestTarget: "", observation: "", challenge: "", action: "", owner: "", dueDate: "" },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de charger la présentation.";
    return {
      success: false as const,
      error: message,
    };
  }
}

/**
 * Loads the pastoral action plan for a specific church and period in public presentation mode.
 */
export async function getPublicIntegrationReportPlan(churchId: string, period: string) {
  if (!isValidIntegrationReportPeriod(period)) return { success: false as const, error: "Période invalide." };
  try {
    const supabase = await getServiceSupabase();
    const { data } = await supabase.from(INTEGRATION_REPORT_PLAN_TABLE)
      .select("monthly_guest_target, observation, challenge, action, owner, due_date")
      .eq("church_id", churchId)
      .eq("report_period", period)
      .maybeSingle();
    return {
      success: true as const,
      plan: data ? {
        monthlyGuestTarget: data.monthly_guest_target == null ? "" : String(data.monthly_guest_target),
        observation: data.observation || "",
        challenge: data.challenge || "",
        action: data.action || "",
        owner: data.owner || "",
        dueDate: data.due_date || "",
      } : null,
    };
  } catch {
    return { success: true as const, plan: null };
  }
}

const INTEGRATION_REPORT_PLAN_TABLE = "integration_monthly_report_plans";

function isMissingIntegrationReportPlanTable(error: any) {
  const message = String(error?.message || "").toLowerCase();
  return error?.code === "42P01" || error?.code === "PGRST205"
    || (message.includes(INTEGRATION_REPORT_PLAN_TABLE) && (message.includes("does not exist") || message.includes("schema cache")));
}

function isValidIntegrationReportPeriod(period: string) {
  return /^\d{4}-(0[1-9]|1[0-2])(,(0[1-9]|1[0-2])){0,11}$/.test(period)
    && new Set(period.slice(5).split(",")).size === period.slice(5).split(",").length;
}

/** Loads the shared preparation notes and optional monthly target for a selected report period. */
export async function getIntegrationMonthlyReportPlan(churchId: string, period: string, accessToken?: string) {
  const permission = await assertCanManageIntegrationTeam(churchId, accessToken);
  if (!permission.ok) return { success: false as const, error: permission.error };
  if (!isValidIntegrationReportPeriod(period)) return { success: false as const, error: "Période invalide." };

  try {
    const supabase = await getServiceSupabase();
    const { data, error } = await supabase.from(INTEGRATION_REPORT_PLAN_TABLE)
      .select("monthly_guest_target, observation, challenge, action, owner, due_date")
      .eq("church_id", churchId).eq("report_period", period).maybeSingle();
    if (error) {
      if (isMissingIntegrationReportPlanTable(error)) return { success: false as const, setupRequired: true as const, error: "La table des plans de bilan n’est pas encore installée." };
      throw error;
    }
    return { success: true as const, plan: data || null };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Impossible de charger le plan du bilan." };
  }
}

/** Saves shared report preparation notes and an optional target, limited to integration leaders. */
export async function saveIntegrationMonthlyReportPlan(params: {
  churchId: string;
  period: string;
  monthlyGuestTarget: number | null;
  observation: string;
  challenge: string;
  action: string;
  owner: string;
  dueDate: string;
  accessToken?: string;
}) {
  const permission = await assertCanManageIntegrationTeam(params.churchId, params.accessToken);
  if (!permission.ok) return { success: false as const, error: permission.error };
  if (!isValidIntegrationReportPeriod(params.period)) return { success: false as const, error: "Période invalide." };
  if (params.monthlyGuestTarget !== null && (!Number.isInteger(params.monthlyGuestTarget) || params.monthlyGuestTarget < 0 || params.monthlyGuestTarget > 1000000)) {
    return { success: false as const, error: "L’objectif mensuel doit être un nombre entier positif." };
  }
  const textFields = [params.observation, params.challenge, params.action, params.owner];
  if (textFields.some(value => typeof value !== "string" || value.length > 2000)) return { success: false as const, error: "Chaque note doit contenir au maximum 2 000 caractères." };
  if (params.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(params.dueDate)) return { success: false as const, error: "Date d’échéance invalide." };

  try {
    const supabase = await getServiceSupabase();
    const { error } = await supabase.from(INTEGRATION_REPORT_PLAN_TABLE).upsert({
      church_id: params.churchId,
      report_period: params.period,
      monthly_guest_target: params.monthlyGuestTarget,
      observation: params.observation.trim(),
      challenge: params.challenge.trim(),
      action: params.action.trim(),
      owner: params.owner.trim(),
      due_date: params.dueDate || null,
      updated_by: permission.user?.id ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "church_id,report_period" });
    if (error) {
      if (isMissingIntegrationReportPlanTable(error)) return { success: false as const, setupRequired: true as const, error: "La table des plans de bilan n’est pas encore installée." };
      throw error;
    }
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Impossible d’enregistrer le plan du bilan." };
  }
}

export async function assignCounselorToGuest(params: {
  churchId: string;
  guestId: string;
  counselorId: string | null;
}) {
  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { success: false, error: "Non authentifié." };

  const permission = await assertCanReadIntegrationTeam(params.churchId);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();
  const { data: contexts } = await supabase
    .from("user_contexts")
    .select("role, metadata, active")
    .eq("user_id", user.id)
    .eq("church_id", params.churchId)
    .eq("context_type", "integration")
    .eq("active", true);

  const isLeader = (contexts || []).some(c => ["integration_responsable", "integration_second"].includes(c.role)) || user.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;
  const hasDispatchAll = (contexts || []).some(c => Boolean(c.metadata?.can_dispatch_all));
  const isSelfAssign = params.counselorId === user.id;

  if (!isLeader && !hasDispatchAll && !isSelfAssign) {
    return { success: false, error: "Vous n'avez pas l'autorisation d'affecter cette âme à un tiers." };
  }

  let respName = "";
  if (params.counselorId) {
    const { data: cProfile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", params.counselorId)
      .maybeSingle();
    
    if (cProfile?.display_name) {
      respName = cProfile.display_name;
    } else {
      const { data: cContext } = await supabase
        .from("user_contexts")
        .select("display_name")
        .eq("user_id", params.counselorId)
        .eq("church_id", params.churchId)
        .eq("context_type", "integration")
        .maybeSingle();
      respName = cContext?.display_name || "";
    }
  } else {
    respName = "Non assigné";
  }

  const { data: savedAt, error: saveError } = await supabase.rpc("save_integration_assignment", {
    p_church_id: params.churchId,
    p_guest_id: params.guestId,
    p_counselor_id: params.counselorId,
    p_counselor_name: respName,
    p_actor_id: user.id,
  });
  let assignedAt = typeof savedAt === "string" ? savedAt : undefined;

  if (saveError) {
    if (saveError.code !== "PGRST202") return { success: false, error: saveError.message };

    // Keep existing installations usable while the history migration is being rolled out.
    const assignment = { assigned_to: params.counselorId, responsible: respName };
    const updateInvite = (values: typeof assignment & { statut_affectation?: string }) => supabase
      .from("invites").update(values).eq("id", params.guestId).eq("church_id", params.churchId).select().maybeSingle();

    let { data: guest, error } = await updateInvite({ ...assignment, statut_affectation: params.counselorId ? "en_attente_contact" : "a_affecter" });
    if (error?.message.includes("statut_affectation")) ({ data: guest, error } = await updateInvite(assignment));
    if (error) return { success: false, error: error.message };
    if (!guest || guest.assigned_to !== params.counselorId) return { success: false, error: "L’affectation n’a pas été enregistrée." };
    respName = guest.responsible ?? respName;
    assignedAt = guest.assigned_at || undefined;
  }

  // Enregistrement de la notification pour le conseiller (non-bloquant)
  if (params.counselorId) {
    try {
      const { data: gData } = await supabase
        .from("invites")
        .select("first_name, last_name, civility, phone")
        .eq("id", params.guestId)
        .maybeSingle();

      const guestFullName = [gData?.civility, gData?.first_name, gData?.last_name].filter(Boolean).join(" ").trim() || "Un nouvel invité";

      await supabase.from("notifications").insert({
        church_id: params.churchId,
        user_id: params.counselorId,
        type: "assignment",
        title: "Nouvel invité confié",
        message: `${guestFullName} vous a été confié(e) pour le suivi pastoral.`,
        guest_id: params.guestId,
        guest_name: guestFullName,
        guest_phone: gData?.phone || null,
        is_read: false
      });
    } catch {
      // Ignoré sans bloquer si la table notifications n'a pas encore été créée
    }
  }

  return { success: true, responsible: respName, assignedAt };
}

export interface ConserveGuestPayload {
  prevuRevenir?: boolean;
  estRevenuCulte?: boolean;
  choisiNotreEglise?: boolean;
  groupeWhatsapp?: boolean;
  interetFormation?: boolean;
  pcnc?: boolean;
  interetCDM?: boolean;
  integreCDM?: boolean;
  cdmHostFirstName?: string;
  piliers1?: boolean;
  souhaitSuivi?: boolean;
  neSouhaitePlusEtreContacte?: boolean;
  rdvPastoral?: boolean;
  visiteDomicile?: boolean;
  aps?: boolean;
  commentaireSuivi?: string;
}

export async function conserveGuestAction(params: {
  churchId: string;
  guestId: string;
  payload: ConserveGuestPayload;
}) {
  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { success: false, error: "Non authentifié." };

  const permission = await assertCanReadIntegrationTeam(params.churchId);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();

  // Fetch current guest comment to preserve it
  const { data: currentGuest } = await supabase
    .from("invites")
    .select("commentaire_suivi, assigned_to")
    .eq("id", params.guestId)
    .maybeSingle();

  const prevComment = currentGuest?.commentaire_suivi || "";
  const cleanedPrev = prevComment
    .replace(/\[STATUT:[^\]]+\]\s*/gi, "")
    .replace(/\[RAPPEL:[^\]]*\]\s*/gi, "")
    .replace(/\[HOTE_CDM:[^\]]*\]\s*/gi, "")
    .replace(/\[CHOISI_NOTRE_EGLISE\]\s*/gi, "")
    .trim();
  const newComment = params.payload.commentaireSuivi ? params.payload.commentaireSuivi.trim() : "";
  const integreCdm = Boolean(params.payload.interetCDM && params.payload.integreCDM);
  const cdmHost = integreCdm ? (params.payload.cdmHostFirstName || "").trim() : "";
  const hostTag = cdmHost ? `[HOTE_CDM: ${cdmHost}]` : "";
  const combinedComment = ["[STATUT:conserve]", hostTag, newComment || cleanedPrev].filter(Boolean).join(" ").trim();
  const fallbackCommentWithChoice = params.payload.choisiNotreEglise
    ? `${CHOSEN_LOCAL_CHURCH_TAG} ${combinedComment}`.trim()
    : combinedComment;

  const updateData: Record<string, any> = {
    appel_abouti: true,
    statut_affectation: "conserve",
    prevu_revenir: Boolean(params.payload.prevuRevenir),
    est_revenu_culte: Boolean(params.payload.estRevenuCulte),
    choisi_notre_eglise: Boolean(params.payload.choisiNotreEglise),
    groupe_whatsapp: Boolean(params.payload.groupeWhatsapp),
    interet_formation: Boolean(params.payload.interetFormation),
    pcnc: Boolean(params.payload.interetFormation && params.payload.pcnc),
    interet_cdm: Boolean(params.payload.interetCDM),
    integre_cdm: integreCdm,
    prenom_hote_cdm: cdmHost || null,
    piliers_1: Boolean(params.payload.piliers1),
    souhait_suivi: params.payload.neSouhaitePlusEtreContacte ? false : Boolean(params.payload.souhaitSuivi),
    souhaite_etre_contacte: !params.payload.neSouhaitePlusEtreContacte,
    rdv_pastoral: Boolean(params.payload.rdvPastoral),
    visite_domicile: Boolean(params.payload.visiteDomicile),
    aps: Boolean(params.payload.aps),
    commentaire_suivi: combinedComment
  };

  const { error: updateError } = await supabase
    .from("invites")
    .update(updateData)
    .eq("id", params.guestId)
    .eq("church_id", params.churchId);

  if (updateError) {
    console.warn("Full conserve update failed, attempting safe fallback:", updateError.message);
    // Try without newer optional columns
    const safeData: Record<string, any> = {
      appel_abouti: true,
      commentaire_suivi: fallbackCommentWithChoice,
      prevu_revenir: Boolean(params.payload.prevuRevenir),
      est_revenu_culte: Boolean(params.payload.estRevenuCulte),
      aps: Boolean(params.payload.aps)
    };
    const { error: safeErr } = await supabase
      .from("invites")
      .update(safeData)
      .eq("id", params.guestId)
      .eq("church_id", params.churchId);

    if (safeErr) {
      // Minimal fallback: only core columns guaranteed in invites
      const { error: minErr } = await supabase
        .from("invites")
        .update({ appel_abouti: true, commentaire_suivi: fallbackCommentWithChoice })
        .eq("id", params.guestId)
        .eq("church_id", params.churchId);
      if (minErr) return { success: false, error: minErr.message };
    }
  }

  return { success: true };
}

export async function retireGuestAction(params: {
  churchId: string;
  guestId: string;
  motif: string;
  autreEglise?: string;
  commentaire: string;
  appelAbouti?: boolean;
}) {
  const allowedMotifs = new Set(["ne_decroche_pas", "faux_numero", "numero_errone", "pas_de_numero", "autre_eglise", "pas_interesse", "demenagement", "autre"]);
  if (!allowedMotifs.has(params.motif)) return { success: false, error: "Motif de retrait invalide." };

  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { success: false, error: "Non authentifié." };

  const permission = await assertCanReadIntegrationTeam(params.churchId);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();

  const isFauxNumero = params.motif === "faux_numero" || params.motif === "numero_errone";
  const isPasDeNumero = params.motif === "pas_de_numero";
  const isNeDecrochePas = params.motif === "ne_decroche_pas";
  const isAutreEglise = params.motif === "autre_eglise";
  const isPasInteresse = params.motif === "pas_interesse";

  // Détermination de l'aboutissement de l'appel :
  // Si le conseiller a explicitement indiqué appelAbouti, on respecte son choix.
  // Sinon valeur par défaut intelligente selon le motif choisi.
  let finalAppelAbouti = false;
  if (typeof params.appelAbouti === "boolean") {
    finalAppelAbouti = params.appelAbouti;
  } else if (isFauxNumero || isNeDecrochePas || isPasDeNumero) {
    finalAppelAbouti = false;
  } else if (["autre_eglise", "pas_interesse", "demenagement"].includes(params.motif)) {
    finalAppelAbouti = true;
  }

  const { data: currentGuest } = await supabase
    .from("invites")
    .select("commentaire_suivi")
    .eq("id", params.guestId)
    .maybeSingle();

  const prevComment = currentGuest?.commentaire_suivi || "";
  const cleanedPrev = prevComment
    .replace(/\[[A-Za-z0-9_]+:[^\]]*\]\s*/gi, "")
    .replace(/\[(?:FAUX_NUMERO|PAS_DE_NUMERO|NE_DECROCHE_PAS)\]\s*/gi, "")
    .replace(/Retir[ée] directement depuis l'onglet Mes [âa]mes/gi, "")
    .trim();

  const isAutoPlaceholder = !params.commentaire || /retir[ée] directement depuis l'onglet mes [âa]mes/i.test(params.commentaire);
  const userComment = isAutoPlaceholder ? "" : params.commentaire.trim();

  const parts = [userComment, cleanedPrev].filter(Boolean);
  const commentNote = parts.length === 2 && userComment.includes(cleanedPrev)
    ? userComment
    : parts.join(" \n");

  const encodedTags = [
    `[STATUT:sans_suite]`,
    `[MOTIF_RETRAIT:${params.motif}]`,
    `[RETIRE_PAR:${user.id}]`,
    `[RETIRE_AT:${new Date().toISOString()}]`,
    `[RAISON_ECHEC:${params.motif}]`,
    `[APPEL_ABOUTI:${finalAppelAbouti ? "oui" : "non"}]`,
    isAutreEglise && params.autreEglise ? `[AUTRE_EGLISE:${params.autreEglise.trim()}]` : "",
    isFauxNumero ? `[FAUX_NUMERO]` : "",
    isPasDeNumero ? `[PAS_DE_NUMERO]` : "",
    isNeDecrochePas ? `[NE_DECROCHE_PAS]` : ""
  ].filter(Boolean).join(" ");

  const combinedComment = `${encodedTags} ${commentNote}`.trim();

  const updateData: Record<string, any> = {
    statut_affectation: "sans_suite",
    motif_retrait: params.motif,
    retire_par: user.id,
    retire_at: new Date().toISOString(),
    raison_echec: params.motif,
    commentaire_suivi: combinedComment,
    appel_abouti: finalAppelAbouti
  };

  if (isFauxNumero) {
    updateData.faux_numero = true;
    updateData.ne_decroche_pas = false;
  }
  if (isNeDecrochePas) {
    updateData.ne_decroche_pas = true;
    updateData.faux_numero = false;
  }
  if (isAutreEglise) {
    updateData.local_church = true;
  }
  if (isPasInteresse) {
    updateData.souhaite_etre_contacte = false;
    updateData.souhait_suivi = false;
  }

  const { error: updateError } = await supabase
    .from("invites")
    .update(updateData)
    .eq("id", params.guestId)
    .eq("church_id", params.churchId);

  if (updateError) {
    console.warn("Full retire update failed, attempting safe fallback:", updateError.message);
    
    // Remove columns that might not exist in the database yet (patch v7.2 and v7.3)
    delete updateData.statut_affectation;
    delete updateData.motif_retrait;
    delete updateData.retire_par;
    delete updateData.retire_at;
    delete updateData.raison_echec;
    delete updateData.faux_numero;
    delete updateData.ne_decroche_pas;
    delete updateData.souhait_suivi;

    const { error: retryError } = await supabase
      .from("invites")
      .update(updateData)
      .eq("id", params.guestId)
      .eq("church_id", params.churchId);

    if (retryError) {
      // Ultimate minimal fallback: only core columns guaranteed in invites
      const { error: minErr } = await supabase
        .from("invites")
        .update({ appel_abouti: finalAppelAbouti, commentaire_suivi: combinedComment })
        .eq("id", params.guestId)
        .eq("church_id", params.churchId);

      if (minErr) return { success: false, error: minErr.message };
    }
  }

  return { success: true };
}

/** Closes a counselor's active follow-up while recording the guest as fidelized. */
export async function completeGuestFollowupAction(params: {
  churchId: string;
  guestId: string;
}) {
  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { success: false, error: "Non authentifié." };

  const permission = await assertCanReadIntegrationTeam(params.churchId);
  if (!permission.ok) return { success: false, error: permission.error };

  const supabase = await getServiceSupabase();
  const { data: guest, error: guestError } = await supabase
    .from("invites")
    .select("assigned_to, responsible, appel_abouti, statut_affectation, motif_retrait, commentaire_suivi")
    .eq("id", params.guestId)
    .eq("church_id", params.churchId)
    .maybeSingle();

  if (guestError || !guest) {
    return { success: false, error: guestError?.message || "Invité introuvable." };
  }

  const counselorOwnsAssignment = guest.assigned_to === user.id;
  let legacyAssignmentName = "";
  if (!counselorOwnsAssignment && !guest.assigned_to) {
    const { data: memberships } = await supabase
      .from("user_contexts")
      .select("user_id, display_name")
      .eq("church_id", params.churchId)
      .eq("context_type", "integration")
      .eq("active", true)
      .in("role", ["integration_conseiller", "conseiller"]);
    const matchingMemberships = (memberships || []).filter((membership: { display_name?: string | null }) =>
      membership.display_name?.trim().toLocaleLowerCase("fr") === (guest.responsible || "").trim().toLocaleLowerCase("fr")
    );
    if (matchingMemberships.length === 1 && matchingMemberships[0].user_id === user.id) {
      legacyAssignmentName = matchingMemberships[0].display_name?.trim() || "";
    }
  }

  if (!counselorOwnsAssignment && !legacyAssignmentName) {
    return { success: false, error: "Seul le conseiller chargé de cet invité peut terminer son suivi." };
  }

  const previousComment = guest.commentaire_suivi || "";
  const previousMotif = guest.motif_retrait || previousComment.match(/\[MOTIF_RETRAIT:\s*([^\]]+)\]/i)?.[1]?.trim();
  const previousStatus = guest.statut_affectation || previousComment.match(/\[STATUT:\s*([^\]]+)\]/i)?.[1]?.trim();
  if (previousStatus === "sans_suite" && previousMotif === "suivi_termine") {
    return { success: false, error: "Ce suivi est déjà clôturé comme fidélisé." };
  }
  if (previousStatus === "sans_suite" || (previousStatus !== "conserve" && guest.appel_abouti !== true)) {
    return { success: false, error: "Seul un suivi actif peut être clôturé comme fidélisé." };
  }

  const retiredAt = new Date().toISOString();
  const cleanComment = previousComment
    .replace(/\[STATUT:\s*[^\]]+\]\s*/gi, "")
    .replace(/\[MOTIF_RETRAIT:\s*[^\]]+\]\s*/gi, "")
    .replace(/\[RAPPEL:[^\]]*\]\s*/gi, "")
    .replace(/\[RETIRE_PAR:\s*[^\]]+\]\s*/gi, "")
    .replace(/\[RETIRE_AT:\s*[^\]]+\]\s*/gi, "")
    .trim();
  const combinedComment = [
    "[STATUT:sans_suite]",
    "[MOTIF_RETRAIT:suivi_termine]",
    `[RETIRE_PAR:${user.id}]`,
    `[RETIRE_AT:${retiredAt}]`,
    cleanComment
  ].filter(Boolean).join(" ");

  const updateOwnedGuest = async (payload: Record<string, unknown>) => {
    let query = supabase.from("invites").update(payload).eq("id", params.guestId).eq("church_id", params.churchId);
    query = counselorOwnsAssignment
      ? query.eq("assigned_to", user.id)
      : query.is("assigned_to", null).eq("responsible", guest.responsible);
    return query.select("id").maybeSingle();
  };

  const { data: updated, error: updateError } = await updateOwnedGuest({
    statut_affectation: "sans_suite",
    motif_retrait: "suivi_termine",
    retire_par: user.id,
    retire_at: retiredAt,
    commentaire_suivi: combinedComment
  });

  if (updateError) {
    // Preserve compatibility with installations where some triage columns are not deployed yet.
    const { data: safeUpdated, error: safeError } = await updateOwnedGuest({
      statut_affectation: "sans_suite",
      motif_retrait: "suivi_termine",
      commentaire_suivi: combinedComment
    });
    if (safeError) {
      const { data: statusUpdated, error: statusError } = await updateOwnedGuest({
        statut_affectation: "sans_suite",
        commentaire_suivi: combinedComment
      });
      if (statusError) {
        const { data: motifUpdated, error: motifError } = await updateOwnedGuest({
          motif_retrait: "suivi_termine",
          commentaire_suivi: combinedComment
        });
        if (motifError) {
          const { data: commentUpdated, error: commentError } = await updateOwnedGuest({ commentaire_suivi: combinedComment });
          if (commentError) return { success: false, error: commentError.message };
          if (!commentUpdated) return { success: false, error: "L’affectation a changé. Rechargez la liste avant de réessayer." };
        } else if (!motifUpdated) {
          return { success: false, error: "L’affectation a changé. Rechargez la liste avant de réessayer." };
        }
      } else if (!statusUpdated) {
        return { success: false, error: "L’affectation a changé. Rechargez la liste avant de réessayer." };
      }
    } else if (!safeUpdated) {
      return { success: false, error: "L’affectation a changé. Rechargez la liste avant de réessayer." };
    }
  } else if (!updated) {
    return { success: false, error: "L’affectation a changé. Rechargez la liste avant de réessayer." };
  }

  return { success: true };
}

export async function updateGuestRecordAction(params: {
  guestId: string;
  churchId?: string;
  updates: Record<string, any>;
}) {
  if (!params.guestId) return { success: false, error: "Identifiant de l'invité manquant." };

  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { success: false, error: "Non authentifié." };

  const supabase = await getServiceSupabase();

  // Retrieve existing guest record
  const { data: existingGuest, error: fetchErr } = await supabase
    .from("invites")
    .select("*")
    .eq("id", params.guestId)
    .maybeSingle();

  if (fetchErr || !existingGuest) {
    return { success: false, error: "Invité introuvable." };
  }

  // Determine user authority (leaders or assigned counselor)
  const { data: userContexts } = await supabase
    .from("user_contexts")
    .select("role, active, church_id, bergerie_id")
    .eq("user_id", user.id)
    .eq("active", true);

  const { data: userProfile } = await supabase
    .from("profiles")
    .select("role, church_id, bergerie_id")
    .eq("id", user.id)
    .maybeSingle();

  const userEmail = (user.email || "").toLowerCase().trim();
  const isSuperAdmin = userEmail === SUPER_ADMIN_EMAIL.toLowerCase();

  const allRoles: string[] = [
    ...(userProfile?.role ? [userProfile.role.toLowerCase().trim()] : []),
    ...(userContexts || []).map((c: any) => (c.role || "").toLowerCase().trim())
  ];

  const isLeader = isSuperAdmin || allRoles.some(r =>
    r === "super_admin" ||
    r === "admin" ||
    r === "berger" ||
    r.includes("second") ||
    r.includes("responsable") ||
    r.includes("coordonnateur")
  );

  const isAssignedCounselor = existingGuest.assigned_to === user.id;

  if (!isLeader && !isAssignedCounselor) {
    return { success: false, error: "Vous n'avez pas l'autorisation de modifier cette fiche." };
  }

  // Prepare clean updates
  const cleanedUpdates = { ...params.updates };
  // An old comment marker must not restore a choice the counselor just cleared.
  if (cleanedUpdates.choisi_notre_eglise === false && hasChosenLocalChurchMarker(existingGuest.commentaire_suivi)) {
    cleanedUpdates.commentaire_suivi = stripChosenLocalChurchMarker(
      String(cleanedUpdates.commentaire_suivi ?? existingGuest.commentaire_suivi)
    );
  }

  // If the guest is unassigned (assigned_to IS NULL) and the caller is not assigning them:
  // Postgres trigger rejects modifying follow-up columns on unassigned guests.
  // If this update does not assign the guest, remove follow-up columns that are untouched or default false/null
  if (!existingGuest.assigned_to && !cleanedUpdates.assigned_to) {
    const followupCols = [
      "appel_abouti", "groupe_whatsapp", "prevu_revenir", "est_revenu_culte",
      "choisi_notre_eglise",
      "rencontre_effectuee", "visite_domicile", "cocktail_bienvenue", "pcnc",
      "p101", "p201", "p301", "termine_pcnc", "bapteme_eau", "bapteme_esprit",
      "veut_servir", "devenu_star", "interet_cdm", "integre_cdm", "priere_partage",
      "dans_famille_disciple", "interet_bapteme", "commentaire_suivi", "attendance",
      "piliers_1", "piliers_2", "piliers_3", "piliers_4", "termine_12_piliers",
      "souhait_suivi", "rdv_pastoral", "ne_decroche_pas", "faux_numero"
    ];

    for (const col of followupCols) {
      if (col in cleanedUpdates) {
        const curVal = (existingGuest as any)[col];
        const newVal = cleanedUpdates[col];
        const isBasicallySame = curVal === newVal || (curVal == null && (newVal === "" || newVal === false || newVal == null));
        if (isBasicallySame) {
          delete cleanedUpdates[col];
        }
      }
    }
  }

  const { data: updated, error: updateError } = await supabase
    .from("invites")
    .update(cleanedUpdates)
    .eq("id", params.guestId)
    .select()
    .single();

  if (updateError) {
    console.warn("Primary updateGuestRecordAction failed:", updateError.message);
    const fallbackUpdates = { ...cleanedUpdates };
    const optionalCols = [
      "autre_eglise", "pays", "piliers_1", "piliers_2", "piliers_3", "piliers_4",
      "termine_12_piliers", "souhait_suivi", "rdv_pastoral", "ne_decroche_pas",
      "faux_numero", "statut_affectation", "motif_retrait", "retire_par", "retire_at",
      "raison_echec", "departement_star", "prenom_hote_cdm", "choisi_notre_eglise"
    ];
    if ("choisi_notre_eglise" in cleanedUpdates) {
      const baseComment = String(fallbackUpdates.commentaire_suivi ?? existingGuest.commentaire_suivi ?? "")
        .replace(/\[CHOISI_NOTRE_EGLISE\]\s*/gi, "")
        .trim();
      fallbackUpdates.commentaire_suivi = cleanedUpdates.choisi_notre_eglise
        ? `${CHOSEN_LOCAL_CHURCH_TAG} ${baseComment}`.trim()
        : baseComment;
    }
    for (const c of optionalCols) {
      delete fallbackUpdates[c];
    }
    const { data: fallbackData, error: fallbackError } = await supabase
      .from("invites")
      .update(fallbackUpdates)
      .eq("id", params.guestId)
      .select()
      .single();

    if (fallbackError) {
      return { success: false, error: updateError.message || fallbackError.message };
    }
    return { success: true, data: fallbackData };
  }

  return { success: true, data: updated };
}

async function assertCanManageFollowupLink(churchId: string, accessToken?: string) {
  const managerCheck = await assertCanManageIntegrationTeam(churchId, accessToken);
  if (managerCheck.ok) return managerCheck;

  if (!isUuid(churchId)) return { ok: false as const, error: "Église invalide." };
  const { user, serverSupabase } = await resolveServerSession(accessToken);
  if (!user) return { ok: false as const, error: "Non authentifié." };

  const { data: contexts } = await serverSupabase
    .from("user_contexts")
    .select("active, metadata")
    .eq("user_id", user.id)
    .eq("church_id", churchId)
    .eq("context_type", "integration")
    .eq("active", true);

  if (contexts?.some((c: any) => Boolean(c.metadata?.can_dispatch_all))) {
    return { ok: true as const, user };
  }
  return managerCheck;
}

function isMissingShareTokenColumnError(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return err.code === "42703" || err.code === "PGRST204" || /share_token/i.test(err.message || "");
}

function hashFollowupShareToken(token: string) {
  const rpcToken = createHash("sha256").update(token, "utf8").digest("hex");
  return createHash("sha256").update(rpcToken, "utf8").digest("hex");
}

function hashServiceShareToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function fetchLatestFollowupLinkRow(supabase: any, churchId: string) {
  const full = await supabase
    .from("counselor_followup_links")
    .select("id, created_at, revoked_at, last_used_at, token_hash, share_token")
    .eq("church_id", churchId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!full.error) {
    return { data: full.data, error: null, hasShareTokenColumn: true };
  }
  if (!isMissingShareTokenColumnError(full.error)) {
    return { data: null, error: full.error, hasShareTokenColumn: true };
  }

  const legacy = await supabase
    .from("counselor_followup_links")
    .select("id, created_at, revoked_at, last_used_at, token_hash")
    .eq("church_id", churchId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return { data: legacy.data, error: legacy.error, hasShareTokenColumn: false };
}

async function fetchLatestServiceLinkRow(supabase: any, churchId: string) {
  const full = await supabase
    .from("integration_service_links")
    .select("id, created_at, revoked_at, last_used_at, pin_hash, token_hash, share_token")
    .eq("church_id", churchId)
    .maybeSingle();

  if (!full.error) {
    return { data: full.data, error: null, hasShareTokenColumn: true };
  }
  if (!isMissingShareTokenColumnError(full.error)) {
    return { data: null, error: full.error, hasShareTokenColumn: true };
  }

  const legacy = await supabase
    .from("integration_service_links")
    .select("id, created_at, revoked_at, last_used_at, pin_hash, token_hash")
    .eq("church_id", churchId)
    .maybeSingle();

  return { data: legacy.data, error: legacy.error, hasShareTokenColumn: false };
}

export async function getCounselorFollowupLinkStatusAction(churchId: string, accessToken?: string, knownToken?: string) {
  const perm = await assertCanManageFollowupLink(churchId, accessToken);
  if (!perm.ok) return { success: false as const, error: perm.error };

  const supabase = await getServiceSupabase();
  const { data, error, hasShareTokenColumn } = await fetchLatestFollowupLinkRow(supabase, churchId);

  if (error) {
    const missingTable = error.code === "42P01" || error.code === "PGRST205" || /counselor_followup_links|schema cache/i.test(error.message || "");
    return {
      success: false as const,
      missingMigration: missingTable,
      error: missingTable
        ? "Appliquez d’abord la migration Supabase 202612210001_followup_workspace_and_local_church_choice.sql."
        : error.message || "Impossible de lire le statut du lien.",
    };
  }

  if (!data) {
    return {
      success: true as const,
      exists: false,
      active: false,
      token: null as string | null,
      revokedAt: null,
      lastUsedAt: null,
      needsShareTokenMigration: !hasShareTokenColumn,
    };
  }

  let resolvedToken: string | null = typeof data.share_token === "string" && data.share_token.trim() ? data.share_token.trim() : null;
  const cleanKnown = typeof knownToken === "string" ? knownToken.trim() : "";
  if (!resolvedToken && cleanKnown && data.token_hash && hashFollowupShareToken(cleanKnown) === data.token_hash) {
    resolvedToken = cleanKnown;
    if (hasShareTokenColumn) {
      await supabase
        .from("counselor_followup_links")
        .update({ share_token: cleanKnown })
        .eq("id", data.id);
    }
  }

  return {
    success: true as const,
    exists: true,
    active: data.revoked_at === null,
    token: resolvedToken,
    createdAt: data.created_at,
    revokedAt: data.revoked_at,
    lastUsedAt: data.last_used_at,
    needsShareTokenMigration: !hasShareTokenColumn,
  };
}

export async function createCounselorFollowupLinkAction(params: {
  churchId: string;
  pinCode: string;
  accessToken?: string;
}) {
  const cleanPin = (params.pinCode || "").replace(/\D/g, "").slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    return { success: false as const, error: "Saisissez un code PIN à 4 chiffres (ex. 4829)." };
  }

  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok || !perm.user) {
    return { success: false as const, error: perm.error || "Accès insuffisant." };
  }

  const token = randomBytes(16).toString("base64url");
  const tokenHash = hashFollowupShareToken(token);
  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = createHash("sha256").update(`${pinSalt}:${cleanPin}`, "utf8").digest("hex");

  const supabase = await getServiceSupabase();

  const { error: delError } = await supabase
    .from("counselor_followup_links")
    .delete()
    .eq("church_id", params.churchId);

  if (delError) {
    const missingTable = delError.code === "42P01" || delError.code === "PGRST205" || /counselor_followup_links|schema cache/i.test(delError.message || "");
    return {
      success: false as const,
      error: missingTable
        ? "Appliquez d’abord la migration Supabase 202612210001_followup_workspace_and_local_church_choice.sql dans l’éditeur SQL."
        : `Impossible de préparer le lien : ${delError.message}`,
    };
  }

  let { data: inserted, error: insertError } = await supabase
    .from("counselor_followup_links")
    .insert({
      church_id: params.churchId,
      token_hash: tokenHash,
      share_token: token,
      pin_salt: pinSalt,
      pin_hash: pinHash,
      created_by: perm.user.id,
      revoked_at: null,
    })
    .select("id, created_at")
    .single();

  if (insertError && isMissingShareTokenColumnError(insertError)) {
    const retry = await supabase
      .from("counselor_followup_links")
      .insert({
        church_id: params.churchId,
        token_hash: tokenHash,
        pin_salt: pinSalt,
        pin_hash: pinHash,
        created_by: perm.user.id,
        revoked_at: null,
      })
      .select("id, created_at")
      .single();
    inserted = retry.data;
    insertError = retry.error;
  }

  if (insertError || !inserted) {
    return {
      success: false as const,
      error: `Impossible de créer le lien de suivi : ${insertError?.message || "erreur base de données"}`,
    };
  }

  return {
    success: true as const,
    token,
    pinCode: cleanPin,
    active: true,
    createdAt: inserted.created_at,
    updatedPinOnly: false,
  };
}

export async function updateCounselorFollowupPinAction(params: {
  churchId: string;
  pinCode: string;
  accessToken?: string;
  knownToken?: string;
}) {
  const cleanPin = (params.pinCode || "").replace(/\D/g, "").slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    return { success: false as const, error: "Saisissez un code PIN à 4 chiffres (ex. 4829)." };
  }

  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok || !perm.user) {
    return { success: false as const, error: perm.error || "Accès insuffisant." };
  }

  const supabase = await getServiceSupabase();
  const { data: existing, error: fetchError, hasShareTokenColumn } = await fetchLatestFollowupLinkRow(supabase, params.churchId);

  if (fetchError) {
    const missingTable = fetchError.code === "42P01" || fetchError.code === "PGRST205" || /counselor_followup_links|schema cache/i.test(fetchError.message || "");
    return {
      success: false as const,
      error: missingTable
        ? "Appliquez d’abord la migration Supabase 202612210001_followup_workspace_and_local_church_choice.sql."
        : fetchError.message || "Impossible de mettre à jour le code PIN.",
    };
  }

  if (!existing) {
    return createCounselorFollowupLinkAction({
      churchId: params.churchId,
      pinCode: cleanPin,
      accessToken: params.accessToken,
    });
  }

  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = createHash("sha256").update(`${pinSalt}:${cleanPin}`, "utf8").digest("hex");

  let resolvedToken: string | null = typeof existing.share_token === "string" && existing.share_token.trim() ? existing.share_token.trim() : null;
  const cleanKnown = typeof params.knownToken === "string" ? params.knownToken.trim() : "";
  const patch: Record<string, unknown> = {
    pin_salt: pinSalt,
    pin_hash: pinHash,
  };

  if (!resolvedToken && cleanKnown && existing.token_hash && hashFollowupShareToken(cleanKnown) === existing.token_hash) {
    resolvedToken = cleanKnown;
    if (hasShareTokenColumn) {
      patch.share_token = cleanKnown;
    }
  }

  const { error: updateError } = await supabase
    .from("counselor_followup_links")
    .update(patch)
    .eq("id", existing.id);

  if (updateError) {
    return {
      success: false as const,
      error: `Impossible de modifier le code PIN : ${updateError.message}`,
    };
  }

  return {
    success: true as const,
    token: resolvedToken,
    pinCode: cleanPin,
    active: existing.revoked_at === null,
    createdAt: existing.created_at,
    updatedPinOnly: true,
  };
}

export async function setCounselorFollowupLinkAccessAction(params: {
  churchId: string;
  enabled: boolean;
  accessToken?: string;
}) {
  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok) return { success: false as const, error: perm.error };

  const supabase = await getServiceSupabase();
  const nextRevokedAt = params.enabled ? null : new Date().toISOString();

  const primary = await supabase
    .from("counselor_followup_links")
    .update({ revoked_at: nextRevokedAt })
    .eq("church_id", params.churchId)
    .select("id, created_at, revoked_at, last_used_at, share_token")
    .maybeSingle();

  let data: { id: string; created_at: string; revoked_at: string | null; last_used_at: string | null; share_token?: string | null } | null = primary.data;
  let error = primary.error;

  if (error && isMissingShareTokenColumnError(error)) {
    const retry = await supabase
      .from("counselor_followup_links")
      .update({ revoked_at: nextRevokedAt })
      .eq("church_id", params.churchId)
      .select("id, created_at, revoked_at, last_used_at")
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return { success: false as const, error: error.message || "Impossible de modifier l’accès au lien." };
  }
  if (!data) {
    return { success: true as const, exists: false, active: false, token: null as string | null, revokedAt: null, lastUsedAt: null };
  }

  return {
    success: true as const,
    exists: true,
    active: data.revoked_at === null,
    token: typeof data.share_token === "string" && data.share_token.trim() ? data.share_token.trim() : null,
    createdAt: data.created_at,
    revokedAt: data.revoked_at,
    lastUsedAt: data.last_used_at,
  };
}

export async function getServiceShareLinkStatusAction(churchId: string, accessToken?: string, knownToken?: string) {
  const perm = await assertCanManageFollowupLink(churchId, accessToken);
  if (!perm.ok) return { success: false as const, error: perm.error };

  const supabase = await getServiceSupabase();
  const { data, error, hasShareTokenColumn } = await fetchLatestServiceLinkRow(supabase, churchId);

  if (error) {
    const missingTable = error.code === "42P01" || error.code === "PGRST205" || /integration_service_links|pin_hash|schema cache/i.test(error.message || "");
    return {
      success: false as const,
      missingMigration: missingTable,
      error: missingTable
        ? "Exécutez la migration SQL 202612220001_planning_positionnement_and_service_portal.sql dans Supabase."
        : error.message || "Impossible de lire le statut du lien Service & Culte.",
    };
  }

  if (!data) {
    return {
      success: true as const,
      exists: false,
      active: false,
      hasPin: false,
      token: null as string | null,
      revokedAt: null,
      lastUsedAt: null,
      needsShareTokenMigration: !hasShareTokenColumn,
    };
  }

  let resolvedToken: string | null = typeof data.share_token === "string" && data.share_token.trim() ? data.share_token.trim() : null;
  const cleanKnown = typeof knownToken === "string" ? knownToken.trim() : "";
  if (!resolvedToken && cleanKnown && data.token_hash && hashServiceShareToken(cleanKnown) === data.token_hash) {
    resolvedToken = cleanKnown;
    if (hasShareTokenColumn) {
      await supabase
        .from("integration_service_links")
        .update({ share_token: cleanKnown })
        .eq("church_id", churchId);
    }
  }

  return {
    success: true as const,
    exists: true,
    active: data.revoked_at === null,
    hasPin: typeof data.pin_hash === "string" && /^[0-9a-f]{64}$/.test(data.pin_hash),
    token: resolvedToken,
    createdAt: data.created_at,
    revokedAt: data.revoked_at,
    lastUsedAt: data.last_used_at,
    needsShareTokenMigration: !hasShareTokenColumn,
  };
}

export async function createServiceShareLinkAction(params: {
  churchId: string;
  pinCode: string;
  accessToken?: string;
}) {
  const cleanPin = (params.pinCode || "").replace(/\D/g, "").slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    return { success: false as const, error: "Saisissez un code PIN à 4 chiffres (ex. 4829)." };
  }

  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok || !perm.user) {
    return { success: false as const, error: perm.error || "Accès insuffisant." };
  }

  const token = randomBytes(16).toString("base64url");
  const tokenHash = hashServiceShareToken(token);
  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = createHash("sha256").update(`${pinSalt}:${cleanPin}`, "utf8").digest("hex");
  const now = new Date().toISOString();

  const supabase = await getServiceSupabase();
  let { error } = await supabase
    .from("integration_service_links")
    .upsert(
      {
        church_id: params.churchId,
        token_hash: tokenHash,
        share_token: token,
        pin_salt: pinSalt,
        pin_hash: pinHash,
        created_by: perm.user.id,
        created_at: now,
        revoked_at: null,
        last_used_at: null,
      },
      { onConflict: "church_id" }
    );

  if (error && isMissingShareTokenColumnError(error)) {
    const retry = await supabase
      .from("integration_service_links")
      .upsert(
        {
          church_id: params.churchId,
          token_hash: tokenHash,
          pin_salt: pinSalt,
          pin_hash: pinHash,
          created_by: perm.user.id,
          created_at: now,
          revoked_at: null,
          last_used_at: null,
        },
        { onConflict: "church_id" }
      );
    error = retry.error;
  }

  if (error) {
    const missingTable = error.code === "42P01" || error.code === "PGRST205" || /integration_service_links|pin_hash|pin_salt|schema cache/i.test(error.message || "");
    return {
      success: false as const,
      error: missingTable
        ? "Exécutez la migration SQL 202612220001_planning_positionnement_and_service_portal.sql dans Supabase."
        : `Impossible de créer le lien Service & Culte : ${error.message}`,
    };
  }

  return {
    success: true as const,
    token,
    pinCode: cleanPin,
    active: true,
    hasPin: true,
    createdAt: now,
    updatedPinOnly: false,
  };
}

export async function updateServiceSharePinAction(params: {
  churchId: string;
  pinCode: string;
  accessToken?: string;
  knownToken?: string;
}) {
  const cleanPin = (params.pinCode || "").replace(/\D/g, "").slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    return { success: false as const, error: "Saisissez un code PIN à 4 chiffres (ex. 4829)." };
  }

  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok || !perm.user) {
    return { success: false as const, error: perm.error || "Accès insuffisant." };
  }

  const supabase = await getServiceSupabase();
  const { data: existing, error: fetchError, hasShareTokenColumn } = await fetchLatestServiceLinkRow(supabase, params.churchId);

  if (fetchError) {
    const missingTable = fetchError.code === "42P01" || fetchError.code === "PGRST205" || /integration_service_links|pin_hash|schema cache/i.test(fetchError.message || "");
    return {
      success: false as const,
      error: missingTable
        ? "Exécutez la migration SQL 202612220001_planning_positionnement_and_service_portal.sql dans Supabase."
        : fetchError.message || "Impossible de mettre à jour le code PIN.",
    };
  }

  if (!existing) {
    return createServiceShareLinkAction({
      churchId: params.churchId,
      pinCode: cleanPin,
      accessToken: params.accessToken,
    });
  }

  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = createHash("sha256").update(`${pinSalt}:${cleanPin}`, "utf8").digest("hex");

  let resolvedToken: string | null = typeof existing.share_token === "string" && existing.share_token.trim() ? existing.share_token.trim() : null;
  const cleanKnown = typeof params.knownToken === "string" ? params.knownToken.trim() : "";
  const patch: Record<string, unknown> = {
    pin_salt: pinSalt,
    pin_hash: pinHash,
  };

  if (!resolvedToken && cleanKnown && existing.token_hash && hashServiceShareToken(cleanKnown) === existing.token_hash) {
    resolvedToken = cleanKnown;
    if (hasShareTokenColumn) {
      patch.share_token = cleanKnown;
    }
  }

  const { error: updateError } = await supabase
    .from("integration_service_links")
    .update(patch)
    .eq("church_id", params.churchId);

  if (updateError) {
    return {
      success: false as const,
      error: `Impossible de modifier le code PIN : ${updateError.message}`,
    };
  }

  return {
    success: true as const,
    token: resolvedToken,
    pinCode: cleanPin,
    active: existing.revoked_at === null,
    hasPin: true,
    createdAt: existing.created_at,
    updatedPinOnly: true,
  };
}

export async function setServiceShareLinkAccessAction(params: {
  churchId: string;
  enabled: boolean;
  accessToken?: string;
}) {
  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok) return { success: false as const, error: perm.error };

  const supabase = await getServiceSupabase();
  const nextRevokedAt = params.enabled ? null : new Date().toISOString();

  const primary = await supabase
    .from("integration_service_links")
    .update({ revoked_at: nextRevokedAt })
    .eq("church_id", params.churchId)
    .select("id, created_at, revoked_at, last_used_at, pin_hash, share_token")
    .maybeSingle();

  let data: { id: string; created_at: string; revoked_at: string | null; last_used_at: string | null; pin_hash?: string | null; share_token?: string | null } | null = primary.data;
  let error = primary.error;

  if (error && isMissingShareTokenColumnError(error)) {
    const retry = await supabase
      .from("integration_service_links")
      .update({ revoked_at: nextRevokedAt })
      .eq("church_id", params.churchId)
      .select("id, created_at, revoked_at, last_used_at, pin_hash")
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return { success: false as const, error: error.message || "Impossible de modifier l’accès au lien." };
  }
  if (!data) {
    return { success: true as const, exists: false, active: false, hasPin: false, token: null as string | null, revokedAt: null, lastUsedAt: null };
  }

  return {
    success: true as const,
    exists: true,
    active: data.revoked_at === null,
    hasPin: typeof data.pin_hash === "string" && /^[0-9a-f]{64}$/.test(data.pin_hash),
    token: typeof data.share_token === "string" && data.share_token.trim() ? data.share_token.trim() : null,
    createdAt: data.created_at,
    revokedAt: data.revoked_at,
    lastUsedAt: data.last_used_at,
  };
}

export async function getUsefulLinksHubDataAction(churchId: string, accessToken?: string) {
  if (!isUuid(churchId)) return { success: false as const, error: "Église invalide." };

  const manageCheck = await assertCanManageFollowupLink(churchId, accessToken);
  let canManage = manageCheck.ok;
  if (!canManage) {
    const readCheck = await assertCanReadIntegrationTeam(churchId, accessToken);
    if (!readCheck.ok) {
      return { success: false as const, error: readCheck.error || "Accès insuffisant." };
    }
  }

  const supabase = await getServiceSupabase();

  const [churchRes, customRes, followupRes, serviceRes] = await Promise.all([
    supabase.from("churches").select("name").eq("id", churchId).maybeSingle(),
    supabase.from("church_useful_links").select("items, updated_at").eq("church_id", churchId).maybeSingle(),
    fetchLatestFollowupLinkRow(supabase, churchId),
    fetchLatestServiceLinkRow(supabase, churchId),
  ]);

  const missingCustomTable = Boolean(
    customRes.error &&
      (customRes.error.code === "42P01" ||
        customRes.error.code === "PGRST205" ||
        /church_useful_links|schema cache/i.test(customRes.error.message || ""))
  );

  const hasSavedCustom = !customRes.error && Boolean(customRes.data);
  const savedItems = hasSavedCustom ? sanitizeCustomUsefulLinks(customRes.data?.items) : [];
  const customLinks: CustomUsefulLinkItem[] = hasSavedCustom
    ? savedItems
    : DEFAULT_CHURCH_USEFUL_LINKS.map(item => ({ ...item }));

  const followupRow = followupRes.error ? null : followupRes.data;
  const followupActive = Boolean(followupRow && followupRow.revoked_at === null);
  const followupTokenRaw = typeof followupRow?.share_token === "string" && followupRow.share_token.trim()
    ? followupRow.share_token.trim()
    : null;

  const serviceRow = serviceRes.error ? null : serviceRes.data;
  const serviceActive = Boolean(serviceRow && serviceRow.revoked_at === null);
  const serviceHasPin = typeof serviceRow?.pin_hash === "string" && /^[0-9a-f]{64}$/.test(serviceRow.pin_hash);
  const serviceTokenRaw = typeof serviceRow?.share_token === "string" && serviceRow.share_token.trim()
    ? serviceRow.share_token.trim()
    : null;

  return {
    success: true as const,
    canManage,
    churchName: typeof churchRes.data?.name === "string" ? churchRes.data.name : "",
    customLinks,
    customized: hasSavedCustom,
    missingUsefulLinksMigration: missingCustomTable || !followupRes.hasShareTokenColumn || !serviceRes.hasShareTokenColumn,
    followupLink: {
      exists: Boolean(followupRow),
      active: followupActive,
      token: canManage || followupActive ? followupTokenRaw : null,
      lastUsedAt: followupRow?.last_used_at ?? null,
      revokedAt: followupRow?.revoked_at ?? null,
    },
    serviceLink: {
      exists: Boolean(serviceRow),
      active: serviceActive,
      hasPin: serviceHasPin,
      token: canManage || (serviceActive && serviceHasPin) ? serviceTokenRaw : null,
      lastUsedAt: serviceRow?.last_used_at ?? null,
      revokedAt: serviceRow?.revoked_at ?? null,
    },
  };
}

export async function saveChurchUsefulLinksAction(params: {
  churchId: string;
  items: CustomUsefulLinkItem[];
  accessToken?: string;
}) {
  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok || !perm.user) {
    return { success: false as const, error: perm.error || "Accès insuffisant." };
  }

  const cleaned = sanitizeCustomUsefulLinks(params.items);
  const supabase = await getServiceSupabase();
  const now = new Date().toISOString();

  const { error } = await supabase
    .from("church_useful_links")
    .upsert(
      {
        church_id: params.churchId,
        items: cleaned,
        updated_by: perm.user.id,
        updated_at: now,
      },
      { onConflict: "church_id" }
    );

  if (error) {
    const missingTable = error.code === "42P01" || error.code === "PGRST205" || /church_useful_links|schema cache/i.test(error.message || "");
    return {
      success: false as const,
      missingMigration: missingTable,
      error: missingTable
        ? "Exécutez la migration SQL 202612220002_permanent_links_and_useful_links.sql dans Supabase pour synchroniser vos liens utiles."
        : `Impossible d’enregistrer les liens utiles : ${error.message}`,
    };
  }

  return {
    success: true as const,
    items: cleaned,
    updatedAt: now,
  };
}

function isMissingSalonLoungeTableError(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /salon_lounge_entries|schema cache/i.test(err.message || "");
}

export async function listSalonLoungeEntriesAction(churchId: string, accessToken?: string) {
  if (!isUuid(churchId)) return { success: false as const, error: "Église invalide." };

  const manageCheck = await assertCanManageFollowupLink(churchId, accessToken);
  const canManage = manageCheck.ok;
  if (!canManage) {
    const readCheck = await assertCanReadIntegrationTeam(churchId, accessToken);
    if (!readCheck.ok) {
      return { success: false as const, error: readCheck.error || "Accès insuffisant." };
    }
  }

  const supabase = await getServiceSupabase();
  const [churchRes, entriesRes, teamRes] = await Promise.all([
    supabase.from("churches").select("name").eq("id", churchId).maybeSingle(),
    supabase
      .from("salon_lounge_entries")
      .select("*")
      .eq("church_id", churchId)
      .order("reception_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("user_contexts")
      .select("display_name")
      .eq("church_id", churchId)
      .eq("context_type", "integration")
      .eq("active", true),
  ]);

  const teamFirstNames = Array.from(
    new Set(
      (teamRes.data || [])
        .map((row: any) => String(row?.display_name || "").trim().split(/\s+/)[0] || "")
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, "fr"));

  if (entriesRes.error) {
    if (isMissingSalonLoungeTableError(entriesRes.error)) {
      return {
        success: true as const,
        canManage,
        churchName: typeof churchRes.data?.name === "string" ? churchRes.data.name : "",
        entries: [],
        teamFirstNames,
        missingMigration: true,
      };
    }
    return {
      success: false as const,
      error: entriesRes.error.message || "Impossible de charger les fiches Salon Lounge.",
    };
  }

  return {
    success: true as const,
    canManage,
    churchName: typeof churchRes.data?.name === "string" ? churchRes.data.name : "",
    entries: (entriesRes.data || []).map((row: any) => mapDbRowToSalonLoungeEntry(row)),
    teamFirstNames,
    missingMigration: false,
  };
}

export async function saveSalonLoungeEntryAction(params: {
  churchId: string;
  entryId?: string | null;
  data: Partial<SalonLoungeFormData>;
  accessToken?: string;
}) {
  if (!isUuid(params.churchId)) return { success: false as const, error: "Église invalide." };

  const manageCheck = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  let actorUser = manageCheck.ok ? manageCheck.user : null;
  if (!actorUser) {
    const readCheck = await assertCanReadIntegrationTeam(params.churchId, params.accessToken);
    if (!readCheck.ok || !readCheck.user) {
      return { success: false as const, error: readCheck.error || "Accès insuffisant." };
    }
    actorUser = readCheck.user;
  }

  const issue = validateSalonLoungeForm(params.data);
  if (issue) {
    return { success: false as const, error: issue.message, field: issue.field };
  }

  const clean = sanitizeSalonLoungeForm(params.data);
  const record = toSalonLoungeDbRecord(clean);
  const supabase = await getServiceSupabase();

  if (params.entryId && isUuid(params.entryId)) {
    const { data: updated, error } = await supabase
      .from("salon_lounge_entries")
      .update({ ...record, updated_at: new Date().toISOString() })
      .eq("id", params.entryId)
      .eq("church_id", params.churchId)
      .select("*")
      .single();

    if (error || !updated) {
      return {
        success: false as const,
        missingMigration: isMissingSalonLoungeTableError(error),
        error: isMissingSalonLoungeTableError(error)
          ? "Exécutez la migration SQL 202612220003_salon_lounge.sql dans Supabase."
          : `Impossible de modifier la fiche : ${error?.message || "erreur base de données"}`,
      };
    }

    return {
      success: true as const,
      entry: mapDbRowToSalonLoungeEntry(updated),
    };
  }

  const { data: inserted, error } = await supabase
    .from("salon_lounge_entries")
    .insert({
      church_id: params.churchId,
      ...record,
      created_by: actorUser.id,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    return {
      success: false as const,
      missingMigration: isMissingSalonLoungeTableError(error),
      error: isMissingSalonLoungeTableError(error)
        ? "Exécutez la migration SQL 202612220003_salon_lounge.sql dans Supabase."
        : `Impossible d’enregistrer la fiche : ${error?.message || "erreur base de données"}`,
    };
  }

  return {
    success: true as const,
    entry: mapDbRowToSalonLoungeEntry(inserted),
  };
}

export async function deleteSalonLoungeEntryAction(params: {
  churchId: string;
  entryId: string;
  accessToken?: string;
}) {
  if (!isUuid(params.churchId) || !isUuid(params.entryId)) {
    return { success: false as const, error: "Identifiant invalide." };
  }
  const perm = await assertCanManageFollowupLink(params.churchId, params.accessToken);
  if (!perm.ok) return { success: false as const, error: perm.error };

  const supabase = await getServiceSupabase();
  const { error } = await supabase
    .from("salon_lounge_entries")
    .delete()
    .eq("id", params.entryId)
    .eq("church_id", params.churchId);

  if (error) {
    return { success: false as const, error: error.message || "Impossible de supprimer cette fiche." };
  }
  return { success: true as const };
}

export async function getPublicSalonLoungeChurchesAction() {
  const supabase = await getServiceSupabase();
  const { data, error } = await supabase
    .from("churches")
    .select("id, name, city")
    .order("name");

  if (error) {
    return { success: false as const, churches: [], error: "Impossible de charger les églises." };
  }
  return {
    success: true as const,
    churches: (data || []).map((c: any) => ({
      id: String(c.id),
      name: String(c.name || ""),
      city: c.city ? String(c.city) : null,
    })),
  };
}

export async function submitPublicSalonLoungeAction(params: {
  churchId: string;
  data: Partial<SalonLoungeFormData>;
}) {
  if (!isUuid(params.churchId)) {
    return { success: false as const, error: "Sélectionnez votre église." };
  }

  const issue = validateSalonLoungeForm(params.data);
  if (issue) {
    return { success: false as const, error: issue.message, field: issue.field };
  }

  const supabase = await getServiceSupabase();
  const { data: churchRow, error: churchErr } = await supabase
    .from("churches")
    .select("id, name")
    .eq("id", params.churchId)
    .maybeSingle();

  if (churchErr || !churchRow) {
    return { success: false as const, error: "Église introuvable." };
  }

  const clean = sanitizeSalonLoungeForm(params.data);
  const record = toSalonLoungeDbRecord(clean);

  const { error } = await supabase.from("salon_lounge_entries").insert({
    church_id: churchRow.id,
    ...record,
    created_by: null,
  });

  if (error) {
    return {
      success: false as const,
      error: isMissingSalonLoungeTableError(error)
        ? "Le formulaire Salon Lounge n’est pas encore activé côté base de données (migration 202612220003_salon_lounge.sql)."
        : "Impossible d’enregistrer la fiche. Réessayez dans un instant.",
    };
  }

  return {
    success: true as const,
    churchName: String(churchRow.name || ""),
    memberFullName: clean.memberFullName,
  };
}



