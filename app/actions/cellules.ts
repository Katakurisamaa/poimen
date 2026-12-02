"use server";

import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase-server";
import { belgianLocality } from "@/lib/belgian-locality";
import { cellulesAuthEmail } from "@/lib/cellules-login";
import { SUPER_ADMIN_EMAIL } from "@/lib/auth-contexts";
import { isMemberOnCellSheet, localDateString, normalizeCellPhone } from "@/lib/cellules-helpers";

type StaffRole = "responsable" | "pilote" | "copilote";
type MemberStatus = "pending" | "contacting" | "active" | "not_joined" | "declined" | "transferred" | "inactive";
type AttendanceStatus = "present" | "absent" | "excused" | "not_reported";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isSchemaFallbackError(error: any): boolean {
  const code = String(error?.code || "");
  const msg = String(error?.message || "");
  return code === "42703" || code === "PGRST204" || code === "23514" || /column .* does not exist/i.test(msg);
}

type SyncableMember = {
  id: string;
  email?: string | null;
  phone?: string | null;
  source_invite_id?: string | null;
};

type SyncableInvite = {
  id: string;
  email?: string | null;
  phone?: string | null;
  attendance?: Record<string, boolean> | null;
};

function normInviteEmail(raw?: string | null): string {
  return String(raw || "").trim().toLowerCase();
}

function normInvitePhone(raw?: string | null): string {
  const digits = normalizeCellPhone(raw);
  return digits.length >= 8 ? digits : "";
}

async function resolveLinkedInvitesForMembers(
  db: any,
  churchId: string,
  members: SyncableMember[],
): Promise<Map<string, SyncableInvite[]>> {
  const result = new Map<string, SyncableInvite[]>();
  if (!members.length) return result;

  const sourceInviteIds = [...new Set(
    members.map(m => m.source_invite_id).filter((id): id is string => Boolean(id && UUID_RE.test(id))),
  )];
  const needsContactFallback = members.some(
    m => !m.source_invite_id && (normInviteEmail(m.email) || normInvitePhone(m.phone)),
  );
  if (!sourceInviteIds.length && !needsContactFallback) return result;

  let invitesQuery = db.from("invites").select("id,email,phone,attendance").eq("church_id", churchId);
  if (!needsContactFallback && sourceInviteIds.length) {
    invitesQuery = invitesQuery.in("id", sourceInviteIds);
  }
  const { data: invites, error } = await invitesQuery;
  if (error || !Array.isArray(invites) || !invites.length) return result;

  const byId = new Map<string, SyncableInvite>();
  const byEmail = new Map<string, SyncableInvite[]>();
  const byPhone = new Map<string, SyncableInvite[]>();
  for (const inv of invites as SyncableInvite[]) {
    byId.set(inv.id, inv);
    const em = normInviteEmail(inv.email);
    if (em) {
      const list = byEmail.get(em) || [];
      list.push(inv);
      byEmail.set(em, list);
    }
    const ph = normInvitePhone(inv.phone);
    if (ph) {
      const list = byPhone.get(ph) || [];
      list.push(inv);
      byPhone.set(ph, list);
    }
  }

  for (const member of members) {
    const matched = new Map<string, SyncableInvite>();
    if (member.source_invite_id && byId.has(member.source_invite_id)) {
      const inv = byId.get(member.source_invite_id)!;
      matched.set(inv.id, inv);
    } else {
      const em = normInviteEmail(member.email);
      if (em && byEmail.has(em)) {
        for (const inv of byEmail.get(em)!) matched.set(inv.id, inv);
      }
      const ph = normInvitePhone(member.phone);
      if (ph && byPhone.has(ph)) {
        for (const inv of byPhone.get(ph)!) matched.set(inv.id, inv);
      }
    }
    if (matched.size) result.set(member.id, [...matched.values()]);
  }
  return result;
}

async function fetchSyncableCellMembers(db: any, churchId: string, cellId: string, memberIds: string[]): Promise<SyncableMember[]> {
  if (!memberIds.length) return [];
  let res = await db.from("house_cell_members")
    .select("id,email,phone,source_invite_id")
    .eq("cell_id", cellId).eq("church_id", churchId).in("id", memberIds);
  if (res.error && isSchemaFallbackError(res.error)) {
    res = await db.from("house_cell_members")
      .select("id,email,phone")
      .eq("cell_id", cellId).eq("church_id", churchId).in("id", memberIds);
  }
  return Array.isArray(res.data) ? res.data : [];
}

/** Propagates House Cell Thursday attendance changes onto linked Integration invites.attendance. */
async function syncHouseCellAttendanceToInvites(
  db: any,
  churchId: string,
  meetingDate: string | null | undefined,
  members: SyncableMember[],
  updates: Array<{ memberId: string; present: boolean }>,
): Promise<number> {
  if (!meetingDate || !/^\d{4}-\d{2}-\d{2}$/.test(meetingDate) || !updates.length || !members.length) return 0;
  try {
    const memberById = new Map(members.map(m => [m.id, m]));
    const touchedMembers = [...new Set(updates.map(u => u.memberId))]
      .map(id => memberById.get(id))
      .filter((m): m is SyncableMember => Boolean(m));
    const linked = await resolveLinkedInvitesForMembers(db, churchId, touchedMembers);
    if (!linked.size) return 0;

    const desiredByInviteId = new Map<string, { invite: SyncableInvite; present: boolean }>();
    for (const upd of updates) {
      const invs = linked.get(upd.memberId);
      if (!invs?.length) continue;
      for (const inv of invs) {
        const prev = desiredByInviteId.get(inv.id);
        desiredByInviteId.set(inv.id, {
          invite: inv,
          present: prev ? (prev.present || upd.present) : upd.present,
        });
      }
    }

    let synced = 0;
    for (const { invite, present } of desiredByInviteId.values()) {
      const currentAtt = invite.attendance && typeof invite.attendance === "object" && !Array.isArray(invite.attendance)
        ? invite.attendance
        : {};
      if (Boolean(currentAtt[meetingDate]) === present) continue;
      const nextAtt = { ...currentAtt, [meetingDate]: present };
      const { error } = await db.from("invites")
        .update({ attendance: nextAtt })
        .eq("id", invite.id)
        .eq("church_id", churchId);
      if (!error) synced += 1;
    }
    return synced;
  } catch {
    // Non-blocking sync: never prevent cell attendance save from succeeding
    return 0;
  }
}

async function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Configuration Supabase manquante sur le serveur.");
  return createServiceClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function currentUser() {
  const client = await createServerClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return { client, user: null };
  return { client, user: data.user };
}

async function isPlatformAdmin(userId: string, email?: string) {
  if (email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL) return true;
  const db = await serviceClient();
  const { data } = await db.from("profiles").select("role,active").eq("id", userId).maybeSingle();
  return data?.active === true && data?.role === "super_admin";
}

async function celluleAccess(churchId: string, requestedCellId?: string) {
  if (!UUID_RE.test(churchId)) return { ok: false as const, error: "Église invalide." };
  const { user } = await currentUser();
  if (!user) return { ok: false as const, error: "Connectez-vous pour continuer." };
  const db = await serviceClient();
  const platformAdmin = await isPlatformAdmin(user.id, user.email);
  if (!platformAdmin) {
    const { data: contexts, error: contextError } = await db.from("user_contexts")
      .select("role,active")
      .eq("user_id", user.id)
      .eq("context_type", "cellules")
      .eq("church_id", churchId)
      .eq("active", true);
    if (contextError) return { ok: false as const, error: "Vérification de vos droits impossible." };
    if (!contexts?.length) return { ok: false as const, error: "Cet espace Cellules de maison ne vous est pas attribué." };
  }

  const { data: staff, error: staffError } = await db.from("house_cell_staff")
    .select("cell_id,role,active")
    .eq("user_id", user.id)
    .eq("church_id", churchId)
    .eq("active", true);
  if (staffError) return { ok: false as const, error: "Vérification de votre équipe impossible." };
  const roles = [...new Set((staff || []).map((entry: any) => entry.role))] as StaffRole[];
  const manager = platformAdmin || roles.includes("responsable");
  if (!manager && !roles.some(role => role === "pilote" || role === "copilote")) {
    return { ok: false as const, error: "Votre accès Cellules de maison a été désactivé." };
  }
  const cellIds = (staff || []).filter((entry: any) => entry.cell_id).map((entry: any) => entry.cell_id as string);
  const pilotCellIds = (staff || []).filter((entry: any) => entry.role === "pilote" && entry.cell_id).map((entry: any) => entry.cell_id as string);
  const cellRoles = requestedCellId ? (staff || []).filter((entry: any) => entry.cell_id === requestedCellId).map((entry: any) => entry.role as StaffRole) : [];
  if (requestedCellId && !manager && cellRoles.length === 0) {
    return { ok: false as const, error: "Vous n’avez pas accès à cette cellule." };
  }
  return { ok: true as const, db, user, churchId, manager, roles, cellIds, pilotCellIds, cellRoles };
}

async function integrationAccess(churchId: string) {
  if (!UUID_RE.test(churchId)) return { ok: false as const, error: "Église invalide." };
  const { user } = await currentUser();
  if (!user) return { ok: false as const, error: "Connectez-vous pour continuer." };
  const db = await serviceClient();
  const platformAdmin = await isPlatformAdmin(user.id, user.email);
  if (!platformAdmin) {
    const { data: contexts, error } = await db.from("user_contexts")
      .select("role,active")
      .eq("user_id", user.id)
      .eq("context_type", "integration")
      .eq("church_id", churchId)
      .eq("active", true);
    if (error) return { ok: false as const, error: "Vérification de vos droits Intégration impossible." };
    if (!contexts?.length) {
      // Fallback for legacy integration profiles without user_contexts row
      const { data: profile } = await db.from("profiles")
        .select("role,church_id,active")
        .eq("id", user.id)
        .maybeSingle();
      const isLegacyIntegration = profile?.active === true
        && profile?.church_id === churchId
        && typeof profile?.role === "string"
        && profile.role.toLowerCase().startsWith("integration_");
      if (!isLegacyIntegration) {
        return { ok: false as const, error: "Accès réservé à l’équipe Intégration de cette église." };
      }
    }
  }
  return { ok: true as const, db, user, churchId };
}

function cellOperationError(access: { manager: boolean; cellRoles: StaffRole[] }) {
  const canOperate = access.manager
    ? access.cellRoles.includes("pilote")
    : access.cellRoles.some(role => role === "pilote" || role === "copilote");
  return canOperate ? null : "Le pilote ou le copilote autorisé de cette cellule peut gérer les membres et les présences.";
}

function cellAttendanceError(access: { cellRoles: StaffRole[] }) {
  return access.cellRoles.includes("pilote") || access.cellRoles.includes("copilote") ? null : "Le pilote ou le copilote de cette cellule peut modifier la feuille de présence.";
}

async function loadCellPages<T>(loadPage: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  const size = 500;
  for (let start = 0; ; start += size) {
    const { data, error } = await loadPage(start, start + size - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if (!data || data.length < size) return { data: rows, error: null };
  }
}

async function grantCellContext(db: any, userId: string, email: string, name: string, churchId: string, role: "responsable_cellules" | "pilote_cellules") {
  const { data: existing, error: lookupError } = await db.from("user_contexts")
    .select("id,active")
    .eq("user_id", userId)
    .eq("context_type", "cellules")
    .eq("role", role)
    .eq("church_id", churchId)
    .is("bergerie_id", null)
    .maybeSingle();
  if (lookupError) throw new Error("Impossible de vérifier l’accès de la personne.");
  const payload = { user_id: userId, email: email.toLowerCase().trim(), context_type: "cellules", role, church_id: churchId, bergerie_id: null, display_name: name, active: true };
  if (existing?.id) {
    const { error } = await db.from("user_contexts").update(payload).eq("id", existing.id);
    if (error) throw new Error("Impossible d’activer l’espace de cette personne.");
  } else {
    const { error } = await db.from("user_contexts").insert(payload);
    if (error) throw new Error("Impossible de créer l’espace de cette personne.");
  }
}

async function cleanupPilotContextIfOrphan(db: any, churchId: string, userIds: string[]) {
  for (const userId of [...new Set(userIds)]) {
    const { data: remaining, error: remainingError } = await db.from("house_cell_staff").select("id")
      .eq("church_id", churchId).eq("user_id", userId).eq("active", true)
      .in("role", ["pilote", "copilote"]);
    if (!remainingError && !remaining?.length) {
      await db.from("user_contexts").update({ active: false })
        .eq("user_id", userId).eq("context_type", "cellules")
        .eq("church_id", churchId).eq("role", "pilote_cellules");
    }
  }
}

async function findAuthUserByEmail(db: any, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error("Impossible de vérifier si cette adresse possède déjà un compte.");
    const match = data?.users?.find((user: any) => user.email?.toLowerCase().trim() === email);
    if (match) return match;
    if (!data?.users?.length || data.users.length < 100) break;
  }
  return null;
}

async function hasDuplicateCellMember(
  db: any,
  cellId: string,
  email: string | null,
  phone: string | null,
  excludeMemberId?: string,
): Promise<{ duplicate: boolean; reason?: string }> {
  const normalizedPhone = normalizeCellPhone(phone);
  if (!email && !normalizedPhone) return { duplicate: false };
  const { data: existingRows } = await db.from("house_cell_members")
    .select("id,email,phone")
    .eq("cell_id", cellId)
    .in("status", ["pending", "contacting", "active"]);
  for (const row of existingRows || []) {
    if (excludeMemberId && row.id === excludeMemberId) continue;
    if (email && row.email && String(row.email).toLowerCase().trim() === email) {
      return { duplicate: true, reason: "Une demande ou une inscription existe déjà pour cette adresse email." };
    }
    if (normalizedPhone && normalizedPhone.length >= 8 && row.phone && normalizeCellPhone(row.phone) === normalizedPhone) {
      return { duplicate: true, reason: "Une demande ou une inscription existe déjà pour ce numéro de téléphone." };
    }
  }
  return { duplicate: false };
}

async function createOrAttachCellStaff(db: any, churchId: string, user: { firstName: string; lastName: string; email: string }, role: StaffRole, cellId: string | null, createdBy: string, initialPassword: string, knownAuthUser?: any) {
  const displayName = `${user.firstName} ${user.lastName}`.trim();
  const loginEmail = cellulesAuthEmail(user.email);
  let authUser: any;
  let recoveredAuthUser = false;
  try {
    authUser = knownAuthUser === undefined ? await findAuthUserByEmail(db, loginEmail) : knownAuthUser;
  } catch (error: any) {
    return { success: false as const, error: error?.message || "Vérification du compte impossible." };
  }
  if (authUser && authUser.user_metadata?.context_type !== "cellules") {
    return { success: false as const, error: "L’identifiant interne Cellules est déjà rattaché à un autre type de compte." };
  }

  let createdAuthUser = false;
  if (!authUser) {
    if (initialPassword.length < 12 || initialPassword.length > 128) {
      return { success: false as const, error: "Le mot de passe initial doit comporter entre 12 et 128 caractères." };
    }
    const { data, error } = await db.auth.admin.createUser({
      email: loginEmail,
      password: initialPassword,
      email_confirm: true,
      user_metadata: { display_name: displayName, context_type: "cellules", contact_email: user.email },
    });
    if (error) return { success: false as const, error: error.message };
    authUser = data?.user;
    createdAuthUser = true;
  }
  if (!authUser?.id) return { success: false as const, error: "Le compte n’a pas pu être créé ou retrouvé." };

  const { data: profile, error: profileLookupError } = await db.from("profiles")
    .select("id,active,display_name,email")
    .eq("id", authUser.id)
    .maybeSingle();
  if (profileLookupError) return { success: false as const, error: "Impossible de préparer le profil Poimén." };
  if (profile?.active === false) return { success: false as const, error: "Ce compte est désactivé. Réactivez-le avant de lui attribuer un espace Cellules." };
  if (!profile) {
    if (!createdAuthUser) {
      if (initialPassword.length < 12 || initialPassword.length > 128) {
        return { success: false as const, error: "Le mot de passe initial doit comporter entre 12 et 128 caractères." };
      }
      const { error: passwordError } = await db.auth.admin.updateUserById(authUser.id, { password: initialPassword });
      if (passwordError) return { success: false as const, error: `Le compte Auth incomplet n’a pas pu être rétabli : ${passwordError.message}` };
      recoveredAuthUser = true;
    }
    const profileRole = role === "responsable" ? "responsable_cellules" : "pilote_cellules";
    const { error } = await db.from("profiles").insert({
      id: authUser.id, email: user.email, display_name: displayName, role: profileRole, church_id: churchId, active: true,
    });
    if (error) return { success: false as const, error: `Le compte Cellules Auth a été créé, mais son profil Poimén n’a pas pu être préparé : ${error.message}` };
  }

  const contextRole = role === "responsable" ? "responsable_cellules" : "pilote_cellules";
  try {
    await grantCellContext(db, authUser.id, user.email, displayName, churchId, contextRole);
  } catch (error: any) {
    return { success: false as const, error: error?.message || "Le compte existe, mais son espace Cellules n’a pas pu être activé." };
  }

  const staffQuery = db.from("house_cell_staff").select("id")
    .eq("church_id", churchId).eq("user_id", authUser.id).eq("role", role);
  const { data: existingStaff, error: staffLookupError } = role === "responsable"
    ? await staffQuery.is("cell_id", null).maybeSingle()
    : await staffQuery.eq("cell_id", cellId).maybeSingle();
  if (staffLookupError) return { success: false as const, error: "Le compte existe, mais l’affectation Cellules n’a pas pu être vérifiée." };
  let previousPilotIds: string[] = [];
  let previousPilotUserIds: string[] = [];
  if (role === "pilote" && cellId) {
    const { data: currentPilots, error: pilotsError } = await db.from("house_cell_staff")
      .select("id,user_id").eq("cell_id", cellId).eq("role", "pilote").eq("active", true);
    if (pilotsError) return { success: false as const, error: "Impossible de vérifier le pilote actuel de cette cellule." };
    const replaced = (currentPilots || []).filter((pilot: any) => pilot.user_id !== authUser.id);
    previousPilotIds = replaced.map((pilot: any) => pilot.id);
    previousPilotUserIds = replaced.map((pilot: any) => pilot.user_id as string);
    if (previousPilotIds.length) {
      const { error } = await db.from("house_cell_staff").update({ active: false }).in("id", previousPilotIds);
      if (error) return { success: false as const, error: "Le pilote actuel n’a pas pu être remplacé." };
    }
  }
  const staffPayload = { church_id: churchId, cell_id: cellId, user_id: authUser.id, role, active: true, created_by: createdBy };
  const staffWrite = existingStaff?.id
    ? await db.from("house_cell_staff").update({ active: true, created_by: createdBy }).eq("id", existingStaff.id)
    : await db.from("house_cell_staff").insert(staffPayload);
  if (staffWrite.error) {
    if (previousPilotIds.length) await db.from("house_cell_staff").update({ active: true }).in("id", previousPilotIds);
    if (role === "responsable" && staffWrite.error.code === "23505") {
      await db.from("user_contexts").update({ active: false })
        .eq("user_id", authUser.id).eq("church_id", churchId).eq("context_type", "cellules")
        .eq("role", "responsable_cellules");
      if (createdAuthUser) await db.auth.admin.deleteUser(authUser.id);
      return { success: false as const, error: "Cette église possède déjà son département Cellules de maison. Un seul département peut être créé par église." };
    }
    return { success: false as const, error: "Le compte existe, mais l’affectation Cellules n’a pas pu être enregistrée." };
  }

  if (previousPilotUserIds.length) {
    await cleanupPilotContextIfOrphan(db, churchId, previousPilotUserIds);
  }

  const title = role === "responsable" ? "Accès responsable Cellules activé" : role === "pilote" ? "Vous êtes pilote d’une cellule" : "Vous êtes copilote d’une cellule";
  const message = role === "responsable"
    ? "Votre espace Cellules de maison est prêt. Vous pouvez créer les cellules de votre église."
    : `Votre accès ${role} à la cellule a été activé.`;
  await db.from("notifications").insert({
    church_id: churchId, user_id: authUser.id, type: "house_cell_assignment", title, message,
    is_read: false, metadata: { cell_id: cellId, role, context_type: "cellules" },
  });

  return { success: true as const, createdAuthUser, recoveredAuthUser, requiresPrimaryPassword: !createdAuthUser && !recoveredAuthUser, displayName, email: user.email };
}

export async function listCelluleWorkspace(churchId: string) {
  const access = await celluleAccess(churchId);
  if (!access.ok) return { success: false as const, error: access.error };
  const { db, user, manager, cellIds } = access;
  let cellsQuery = db.from("house_cells").select("*").eq("church_id", churchId).order("name");
  if (!manager) {
    cellsQuery = cellsQuery.eq("active", true).in("id", cellIds.length ? cellIds : ["00000000-0000-0000-0000-000000000000"]);
  }
  const { data: allCells, error: cellsError } = await cellsQuery;
  if (cellsError) return { success: false as const, error: "Impossible de charger les cellules. Appliquez la migration Cellules de maison puis réessayez." };

  const activeCells = (allCells || []).filter((cell: any) => cell.active !== false);
  const archivedCells = manager ? (allCells || []).filter((cell: any) => cell.active === false) : [];
  const { data: church } = await db.from("churches").select("name,country").eq("id", churchId).maybeSingle();

  const ids = activeCells.map((cell: any) => cell.id);
  if (!ids.length) {
    return {
      success: true as const,
      role: manager ? "responsable" : (access.roles.includes("pilote") ? "pilote" : "copilote"),
      userId: user.id,
      churchName: church?.name || "Église",
      churchCountry: church?.country || "",
      cells: [],
      archivedCells,
      members: [],
      meetings: [],
      attendance: [],
      staff: [],
    };
  }

  const [membersResult, meetingsResult, staffResult] = await Promise.all([
    loadCellPages((start, end) => db.from("house_cell_members").select("*").in("cell_id", ids).order("created_at", { ascending: false }).order("id").range(start, end)),
    loadCellPages((start, end) => db.from("house_cell_meetings").select("*").in("cell_id", ids).order("meeting_date", { ascending: false }).order("id").range(start, end)),
    loadCellPages((start, end) => db.from("house_cell_staff").select("id,cell_id,user_id,role,active,profiles(id,display_name,email)").in("cell_id", ids).eq("active", true).order("id").range(start, end)),
  ]);
  if (membersResult.error || meetingsResult.error || staffResult.error) {
    return { success: false as const, error: "Certaines données des cellules n’ont pas pu être chargées." };
  }

  // Chunk meeting IDs when loading attendance to stay well below PostgREST URL limits.
  const meetingIds = (meetingsResult.data || []).map((meeting: any) => meeting.id);
  const attendanceRows: any[] = [];
  const CHUNK_SIZE = 100;
  for (let i = 0; i < meetingIds.length; i += CHUNK_SIZE) {
    const chunk = meetingIds.slice(i, i + CHUNK_SIZE);
    const { data: chunkData, error: chunkError } = await loadCellPages((start, end) => db.from("house_cell_attendance").select("*").in("meeting_id", chunk).order("id").range(start, end));
    if (chunkError) return { success: false as const, error: "Impossible de charger les présences." };
    if (chunkData?.length) attendanceRows.push(...chunkData);
  }

  return {
    success: true as const,
    role: manager ? "responsable" : (access.roles.includes("pilote") ? "pilote" : "copilote"),
    userId: user.id,
    churchName: church?.name || "Église",
    churchCountry: church?.country || "",
    cells: activeCells,
    archivedCells,
    members: membersResult.data || [],
    meetings: meetingsResult.data || [],
    attendance: attendanceRows,
    staff: staffResult.data || [],
  };
}

export async function createHouseCell(
  churchId: string,
  input: {
    name: string;
    description?: string;
    city: string;
    meetingArea: string;
    meetingAddress?: string;
    meetingDay?: string;
    meetingTime?: string;
    latitude?: number | null;
    longitude?: number | null;
    targetCapacity?: number | null;
    hostName?: string;
  },
) {
  const access = await celluleAccess(churchId);
  if (!access.ok) return { success: false as const, error: access.error };
  if (!access.manager) return { success: false as const, error: "Seul le responsable des cellules peut créer une cellule." };
  const name = String(input.name || "").trim().slice(0, 100);
  const city = String(input.city || "").trim().slice(0, 100);
  if (!name || !city) return { success: false as const, error: "Indiquez au minimum le nom et la commune." };
  const latitude = typeof input.latitude === "number" && Number.isFinite(input.latitude) ? Math.round(input.latitude * 100) / 100 : null;
  const longitude = typeof input.longitude === "number" && Number.isFinite(input.longitude) ? Math.round(input.longitude * 100) / 100 : null;
  if ((latitude === null) !== (longitude === null)) return { success: false as const, error: "La latitude et la longitude doivent être renseignées ensemble." };
  const rawCapacity = input.targetCapacity;
  const targetCapacity = typeof rawCapacity === "number" && Number.isFinite(rawCapacity)
    ? Math.max(2, Math.min(200, Math.round(rawCapacity)))
    : 12;
  const hostName = String(input.hostName || "").trim().slice(0, 120) || null;

  const basePayload = {
    church_id: churchId,
    name,
    description: String(input.description || "").trim().slice(0, 1000) || null,
    city,
    meeting_area: String(input.meetingArea || "").trim().slice(0, 160),
    meeting_address: String(input.meetingAddress || "").trim().slice(0, 300) || null,
    meeting_day: "Jeudi",
    meeting_time: "19:00",
    latitude,
    longitude,
    created_by: access.user.id,
  };

  let { data, error } = await access.db.from("house_cells")
    .insert({ ...basePayload, target_capacity: targetCapacity, host_name: hostName })
    .select("*").single();
  if (error && isSchemaFallbackError(error)) {
    ({ data, error } = await access.db.from("house_cells").insert(basePayload).select("*").single());
  }
  if (error) return { success: false as const, error: "La cellule n’a pas pu être créée." };
  return { success: true as const, cell: data };
}

export async function updateHouseCell(
  churchId: string,
  cellId: string,
  input: {
    name: string;
    description?: string;
    city: string;
    meetingArea: string;
    meetingAddress?: string;
    meetingDay?: string;
    meetingTime?: string;
    latitude?: number | null;
    longitude?: number | null;
    active?: boolean;
    targetCapacity?: number | null;
    hostName?: string;
  },
) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  if (!access.manager) return { success: false as const, error: "Seul le responsable des cellules peut modifier les cellules." };
  const name = String(input.name || "").trim().slice(0, 100);
  const city = String(input.city || "").trim().slice(0, 100);
  if (!name || !city) return { success: false as const, error: "Indiquez au minimum le nom et la commune." };
  const latitude = typeof input.latitude === "number" && Number.isFinite(input.latitude) ? Math.round(input.latitude * 100) / 100 : null;
  const longitude = typeof input.longitude === "number" && Number.isFinite(input.longitude) ? Math.round(input.longitude * 100) / 100 : null;
  if ((latitude === null) !== (longitude === null)) return { success: false as const, error: "La latitude et la longitude doivent être renseignées ensemble." };
  const rawCapacity = input.targetCapacity;
  const targetCapacity = typeof rawCapacity === "number" && Number.isFinite(rawCapacity)
    ? Math.max(2, Math.min(200, Math.round(rawCapacity)))
    : 12;
  const hostName = String(input.hostName || "").trim().slice(0, 120) || null;

  const basePayload = {
    name,
    description: String(input.description || "").trim().slice(0, 1000) || null,
    city,
    meeting_area: String(input.meetingArea || "").trim().slice(0, 160),
    meeting_address: String(input.meetingAddress || "").trim().slice(0, 300) || null,
    meeting_day: "Jeudi",
    meeting_time: "19:00",
    latitude,
    longitude,
    active: input.active !== false,
  };

  let { data, error } = await access.db.from("house_cells")
    .update({ ...basePayload, target_capacity: targetCapacity, host_name: hostName })
    .eq("id", cellId).eq("church_id", churchId).select("*").single();
  if (error && isSchemaFallbackError(error)) {
    ({ data, error } = await access.db.from("house_cells")
      .update(basePayload)
      .eq("id", cellId).eq("church_id", churchId).select("*").single());
  }
  if (error) return { success: false as const, error: "La cellule n’a pas pu être modifiée." };
  return { success: true as const, cell: data };
}

export async function archiveHouseCell(churchId: string, cellId: string, archived: boolean) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  if (!access.manager) return { success: false as const, error: "Seul le responsable des cellules peut archiver ou réactiver une cellule." };
  const { data, error } = await access.db.from("house_cells")
    .update({ active: !archived })
    .eq("id", cellId).eq("church_id", churchId)
    .select("id,name,active").maybeSingle();
  if (error || !data) return { success: false as const, error: archived ? "La cellule n’a pas pu être archivée." : "La cellule n’a pas pu être réactivée." };
  return { success: true as const, cell: data };
}

export async function deleteHouseCell(churchId: string, cellId: string) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  if (!access.manager) return { success: false as const, error: "Seul le responsable des cellules peut supprimer une cellule." };
  const { data: cell, error: lookupError } = await access.db.from("house_cells")
    .select("id").eq("id", cellId).eq("church_id", churchId).maybeSingle();
  if (lookupError || !cell) return { success: false as const, error: "Cette cellule est introuvable." };

  const { data: staff, error: staffError } = await access.db.from("house_cell_staff")
    .select("user_id,role").eq("church_id", churchId).eq("cell_id", cellId);
  if (staffError) return { success: false as const, error: "Impossible de vérifier les accès de cette cellule." };
  const { error: deleteError } = await access.db.from("house_cells")
    .delete().eq("id", cellId).eq("church_id", churchId);
  if (deleteError) return { success: false as const, error: "La cellule n’a pas pu être supprimée." };

  const formerStaffUsers = [...new Set((staff || [])
    .filter((person: any) => person.role === "pilote" || person.role === "copilote")
    .map((person: any) => person.user_id as string))];
  await cleanupPilotContextIfOrphan(access.db, churchId, formerStaffUsers);
  return { success: true as const };
}

export async function removeHouseCellStaff(churchId: string, cellId: string, staffId: string) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(staffId)) return { success: false as const, error: "Affectation invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };

  const { data: target, error: targetError } = await access.db.from("house_cell_staff")
    .select("id,user_id,role,cell_id,church_id,active")
    .eq("id", staffId).eq("cell_id", cellId).eq("church_id", churchId).eq("active", true)
    .maybeSingle();
  if (targetError || !target) return { success: false as const, error: "Affectation introuvable ou déjà retirée." };

  if (target.role === "responsable") {
    return { success: false as const, error: "Le responsable du département ne peut pas être retiré depuis une cellule." };
  }
  const canRemove = access.manager || (access.cellRoles.includes("pilote") && target.role === "copilote");
  if (!canRemove) {
    return { success: false as const, error: "Vous n’avez pas l’autorisation de retirer ce membre de l’équipe." };
  }

  const { error: updateError } = await access.db.from("house_cell_staff")
    .update({ active: false })
    .eq("id", staffId).eq("cell_id", cellId).eq("church_id", churchId);
  if (updateError) return { success: false as const, error: "Impossible de retirer cette affectation." };

  await cleanupPilotContextIfOrphan(access.db, churchId, [target.user_id]);
  return { success: true as const };
}

export async function resetHouseCellStaffPassword(churchId: string, cellId: string, staffId: string, newPassword: string) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(staffId)) return { success: false as const, error: "Affectation invalide." };
  const password = typeof newPassword === "string" ? newPassword : "";
  if (password.length < 12 || password.length > 128) {
    return { success: false as const, error: "Le nouveau mot de passe doit comporter entre 12 et 128 caractères." };
  }

  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };

  const { data: target, error: targetError } = await access.db.from("house_cell_staff")
    .select("id,user_id,role,cell_id,church_id,active")
    .eq("id", staffId).eq("cell_id", cellId).eq("church_id", churchId).eq("active", true)
    .maybeSingle();
  if (targetError || !target) return { success: false as const, error: "Compte d’équipe introuvable." };

  const canReset = access.manager || (access.cellRoles.includes("pilote") && target.role === "copilote");
  if (!canReset) {
    return { success: false as const, error: "Seul le responsable (ou le pilote pour son copilote) peut réinitialiser ce mot de passe." };
  }

  const { data: authLookup, error: authLookupError } = await access.db.auth.admin.getUserById(target.user_id);
  const authUser = authLookup?.user;
  if (authLookupError || !authUser) {
    return { success: false as const, error: "Compte d’authentification introuvable." };
  }
  if (authUser.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL || authUser.user_metadata?.context_type !== "cellules") {
    return { success: false as const, error: "Par sécurité, seuls les identifiants dédiés à l’espace Cellules peuvent être réinitialisés ici." };
  }

  const { error: resetError } = await access.db.auth.admin.updateUserById(target.user_id, { password });
  if (resetError) return { success: false as const, error: "La réinitialisation du mot de passe a échoué." };

  return { success: true as const };
}

export async function addHouseCellMember(churchId: string, cellId: string, input: { firstName: string; lastName: string; email?: string; phone?: string; comments?: string }) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellOperationError(access);
  if (operationError) return { success: false as const, error: operationError };
  const firstName = String(input.firstName || "").trim().slice(0, 80);
  const lastName = String(input.lastName || "").trim().slice(0, 100);
  const email = String(input.email || "").trim().toLowerCase().slice(0, 254) || null;
  const phone = String(input.phone || "").trim().slice(0, 50) || null;
  if (!firstName || !lastName) return { success: false as const, error: "Indiquez le prénom et le nom." };
  if (!email && !phone) return { success: false as const, error: "Ajoutez un email ou un numéro de téléphone pour le suivi." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false as const, error: "Adresse email invalide." };

  const dup = await hasDuplicateCellMember(access.db, cellId, email, phone);
  if (dup.duplicate) return { success: false as const, error: dup.reason || "Cette personne figure déjà dans cette cellule." };

  const { data, error } = await access.db.from("house_cell_members").insert({
    church_id: churchId, cell_id: cellId, first_name: firstName, last_name: lastName, email, phone,
    status: "pending", comments: String(input.comments || "").trim().slice(0, 2000) || null,
    source: access.manager && !access.cellRoles.includes("pilote") ? "added_by_manager" : "added_by_pilot", created_by: access.user.id,
  }).select("id").single();
  if (error) return { success: false as const, error: "La personne n’a pas pu être ajoutée." };
  const { data: team } = await access.db.from("house_cell_staff").select("user_id").eq("church_id", churchId).eq("active", true).or(`cell_id.eq.${cellId},role.eq.responsable`);
  const notifications = [...new Set((team || []).map((person: any) => person.user_id).filter((userId: string) => userId !== access.user.id))].map((userId: string) => ({
    church_id: churchId, user_id: userId, type: "house_cell_request", title: "Personne à confirmer",
    message: `${firstName} ${lastName} a été ajouté(e) à suivre dans une cellule.`, is_read: false, metadata: { cell_id: cellId, member_id: data.id },
  }));
  if (notifications.length) await access.db.from("notifications").insert(notifications);
  return { success: true as const, memberId: data.id };
}

export async function updateHouseCellMember(
  churchId: string,
  cellId: string,
  memberId: string,
  input: {
    status?: MemberStatus;
    reason?: string;
    comments?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    targetCellId?: string;
  },
) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(memberId)) return { success: false as const, error: "Membre invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellOperationError(access);
  if (operationError) return { success: false as const, error: operationError };

  const { data: currentMember, error: lookupError } = await access.db.from("house_cell_members")
    .select("*")
    .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId)
    .maybeSingle();
  if (lookupError || !currentMember) return { success: false as const, error: "Cette personne est introuvable dans cette cellule." };

  const allowedStatuses: MemberStatus[] = ["pending", "contacting", "active", "not_joined", "declined", "transferred", "inactive"];
  const nextStatus = input.status ?? (currentMember.status as MemberStatus);
  if (!allowedStatuses.includes(nextStatus)) return { success: false as const, error: "Choisissez une issue valide." };

  const statusChanged = input.status !== undefined && input.status !== currentMember.status;
  const reason = input.reason !== undefined ? String(input.reason || "").trim().slice(0, 500) : String(currentMember.status_reason || "").trim().slice(0, 500);
  if (input.status !== undefined && ["not_joined", "declined", "transferred", "inactive"].includes(nextStatus) && !reason) {
    return { success: false as const, error: "Précisez obligatoirement le motif de cette décision." };
  }

  const nextFirstName = input.firstName !== undefined ? String(input.firstName || "").trim().slice(0, 80) : currentMember.first_name;
  const nextLastName = input.lastName !== undefined ? String(input.lastName || "").trim().slice(0, 100) : currentMember.last_name;
  const nextEmail = input.email !== undefined ? (String(input.email || "").trim().toLowerCase().slice(0, 254) || null) : currentMember.email;
  const nextPhone = input.phone !== undefined ? (String(input.phone || "").trim().slice(0, 50) || null) : currentMember.phone;

  if (!nextFirstName || !nextLastName) return { success: false as const, error: "Indiquez le prénom et le nom." };
  if (!nextEmail && !nextPhone) return { success: false as const, error: "Conservez au moins un email ou un numéro de téléphone." };
  if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) return { success: false as const, error: "Adresse email invalide." };

  // Validate transfer destination if provided
  let targetCell: any = null;
  if (nextStatus === "transferred" && input.targetCellId) {
    if (!UUID_RE.test(input.targetCellId) || input.targetCellId === cellId) {
      return { success: false as const, error: "Choisissez une autre cellule de destination." };
    }
    const { data: dest } = await access.db.from("house_cells")
      .select("id,name").eq("id", input.targetCellId).eq("church_id", churchId).eq("active", true).maybeSingle();
    if (!dest) return { success: false as const, error: "La cellule de destination est introuvable ou archivée." };
    targetCell = dest;
  }

  const payload: Record<string, any> = {
    first_name: nextFirstName,
    last_name: nextLastName,
    email: nextEmail,
    phone: nextPhone,
    status: nextStatus,
  };
  if (input.status !== undefined || input.reason !== undefined) {
    payload.status_reason = reason || null;
    payload.reviewed_by = access.user.id;
    payload.reviewed_at = new Date().toISOString();
  }
  // Preserve existing internal comments unless caller explicitly supplied comments!
  if (input.comments !== undefined) {
    payload.comments = String(input.comments || "").trim().slice(0, 2000) || null;
  }
  if (nextStatus === "active" && (!currentMember.joined_at || statusChanged)) {
    payload.joined_at = currentMember.joined_at || new Date().toISOString();
  }

  let writeError: any = null;
  if (targetCell) {
    const res = await access.db.from("house_cell_members")
      .update({ ...payload, transferred_to_cell_id: targetCell.id })
      .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId);
    writeError = res.error;
    if (writeError && isSchemaFallbackError(writeError)) {
      const fallbackRes = await access.db.from("house_cell_members")
        .update(payload).eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId);
      writeError = fallbackRes.error;
    }
  } else {
    const res = await access.db.from("house_cell_members")
      .update(payload).eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId);
    writeError = res.error;
  }
  if (writeError) return { success: false as const, error: "La mise à jour n’a pas pu être enregistrée." };

  // Real cell transfer: create pending request in destination cell & notify its team
  let transferredToName: string | null = null;
  if (targetCell) {
    transferredToName = targetCell.name;
    const dup = await hasDuplicateCellMember(access.db, targetCell.id, nextEmail, nextPhone);
    if (!dup.duplicate) {
      const transferComment = [
        input.comments !== undefined ? String(input.comments || "").trim() : currentMember.comments,
        reason ? `Orienté(e) depuis une autre cellule : ${reason}` : "Orienté(e) depuis une autre cellule.",
      ].filter(Boolean).join("\n").slice(0, 2000);

      const baseInsert: Record<string, any> = {
        church_id: churchId,
        cell_id: targetCell.id,
        first_name: nextFirstName,
        last_name: nextLastName,
        email: nextEmail,
        phone: nextPhone,
        status: "pending",
        source: currentMember.source || "added_by_pilot",
        request_message: currentMember.request_message || null,
        comments: transferComment || null,
        consent_to_contact: currentMember.consent_to_contact ?? true,
        created_by: access.user.id,
      };
      let ins = await access.db.from("house_cell_members")
        .insert(currentMember.source_invite_id ? { ...baseInsert, source_invite_id: currentMember.source_invite_id } : baseInsert)
        .select("id").maybeSingle();
      if (ins.error && isSchemaFallbackError(ins.error)) {
        ins = await access.db.from("house_cell_members").insert(baseInsert).select("id").maybeSingle();
      }
      const { data: destStaff } = await access.db.from("house_cell_staff")
        .select("user_id").eq("church_id", churchId).eq("active", true)
        .or(`cell_id.eq.${targetCell.id},role.eq.responsable`);
      const notifs = [...new Set((destStaff || []).map((p: any) => p.user_id).filter((uid: string) => uid !== access.user.id))].map((uid: string) => ({
        church_id: churchId,
        user_id: uid,
        type: "house_cell_request",
        title: "Personne orientée vers votre cellule",
        message: `${nextFirstName} ${nextLastName} a été orienté(e) vers « ${targetCell.name} ».`,
        is_read: false,
        metadata: { cell_id: targetCell.id, member_id: ins.data?.id || null },
      }));
      if (notifs.length) await access.db.from("notifications").insert(notifs);
    }
  }

  // Two-way Integration sync: mark guest as integrated in CDM when confirmed active
  if (nextStatus === "active") {
    try {
      const linkedMap = await resolveLinkedInvitesForMembers(access.db, churchId, [{
        id: currentMember.id,
        source_invite_id: currentMember.source_invite_id || null,
        email: nextEmail,
        phone: nextPhone,
      }]);
      const linkedInvites = linkedMap.get(currentMember.id) || [];
      if (linkedInvites.length) {
        const [{ data: cellInfo }, { data: pilotStaff }] = await Promise.all([
          access.db.from("house_cells").select("name,host_name").eq("id", cellId).maybeSingle(),
          access.db.from("house_cell_staff").select("profiles(display_name)").eq("cell_id", cellId).eq("role", "pilote").eq("active", true).maybeSingle(),
        ]);
        const pilotProfile = Array.isArray(pilotStaff?.profiles) ? pilotStaff?.profiles[0] : pilotStaff?.profiles;
        const hostFirst = String(cellInfo?.host_name || pilotProfile?.display_name || "").trim().split(/\s+/)[0] || null;
        const inviteUpdate: Record<string, any> = { integre_cdm: true };
        if (hostFirst) inviteUpdate.prenom_hote_cdm = hostFirst;
        for (const inv of linkedInvites) {
          const { error: invErr } = await access.db.from("invites")
            .update(inviteUpdate).eq("id", inv.id).eq("church_id", churchId);
          if (invErr && isSchemaFallbackError(invErr)) {
            await access.db.from("invites").update({ integre_cdm: true }).eq("id", inv.id).eq("church_id", churchId);
          }
        }
      }
    } catch {
      // Non-blocking sync
    }
  }

  return { success: true as const, transferredToName };
}

export async function recordHouseCellFollowup(churchId: string, cellId: string, memberId: string, note: string) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(memberId)) return { success: false as const, error: "Membre invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellOperationError(access);
  if (operationError) return { success: false as const, error: operationError };

  const cleanNote = String(note || "").trim().slice(0, 500) || "Prise de nouvelles effectuée.";
  const nowIso = new Date().toISOString();
  const { data: current } = await access.db.from("house_cell_members")
    .select("id,comments").eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle();
  if (!current) return { success: false as const, error: "Membre introuvable." };

  const { error } = await access.db.from("house_cell_members")
    .update({ last_followup_at: nowIso, last_followup_note: cleanNote })
    .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId);

  if (error && isSchemaFallbackError(error)) {
    const stamp = `[RELANCE:${localDateString()}] ${cleanNote}`;
    const mergedComments = [current.comments, stamp].filter(Boolean).join("\n").slice(0, 2000);
    const fallback = await access.db.from("house_cell_members")
      .update({ comments: mergedComments })
      .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId);
    if (fallback.error) return { success: false as const, error: "Impossible d’enregistrer la prise de nouvelles." };
    return { success: true as const, followupAt: nowIso, followupNote: cleanNote };
  }
  if (error) return { success: false as const, error: "Impossible d’enregistrer la prise de nouvelles." };
  return { success: true as const, followupAt: nowIso, followupNote: cleanNote };
}

export async function createHouseCellMeeting(
  churchId: string,
  cellId: string,
  input: { date: string; title?: string; notes?: string; held?: boolean; visitorCount?: number },
) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellAttendanceError(access);
  if (operationError) return { success: false as const, error: operationError };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { success: false as const, error: "Date de rencontre invalide." };
  if (new Date(`${input.date}T12:00:00Z`).getUTCDay() !== 4) return { success: false as const, error: "Les rencontres de cellule ont lieu le jeudi." };

  const visitorCount = typeof input.visitorCount === "number" && Number.isFinite(input.visitorCount)
    ? Math.max(0, Math.min(500, Math.round(input.visitorCount)))
    : 0;
  const baseMeeting = {
    church_id: churchId,
    cell_id: cellId,
    meeting_date: input.date,
    title: String(input.title || "Rencontre de cellule").trim().slice(0, 120) || "Rencontre de cellule",
    notes: String(input.notes || "").trim().slice(0, 2000) || null,
    held: input.held !== false,
    created_by: access.user.id,
  };

  let { data: meeting, error } = await access.db.from("house_cell_meetings")
    .upsert({ ...baseMeeting, visitor_count: visitorCount }, { onConflict: "cell_id,meeting_date", ignoreDuplicates: true })
    .select("*").maybeSingle();
  if (error && isSchemaFallbackError(error)) {
    ({ data: meeting, error } = await access.db.from("house_cell_meetings")
      .upsert(baseMeeting, { onConflict: "cell_id,meeting_date", ignoreDuplicates: true })
      .select("*").maybeSingle());
  }
  if (!error && !meeting) {
    ({ data: meeting, error } = await access.db.from("house_cell_meetings").select("*")
      .eq("church_id", churchId).eq("cell_id", cellId).eq("meeting_date", input.date).maybeSingle());
    if (!error && meeting) return { success: true as const, meeting };
  }
  if (error || !meeting) return { success: false as const, error: "La rencontre n’a pas pu être créée." };

  const { data: members } = await access.db.from("house_cell_members").select("id,status,joined_at,created_at").eq("cell_id", cellId).eq("status", "active");
  const roster = (members ?? []).filter(member => isMemberOnCellSheet(member, input.date));
  if (roster.length) {
    const attendance = roster.map(member => ({ meeting_id: meeting.id, member_id: member.id, status: "not_reported", updated_by: access.user.id }));
    const result = await access.db.from("house_cell_attendance").upsert(attendance, { onConflict: "meeting_id,member_id", ignoreDuplicates: true });
    if (result.error) return { success: false as const, error: "Rencontre créée, mais la feuille de présence n’a pas pu être préparée." };
  }
  return { success: true as const, meeting };
}

export async function updateHouseCellMeeting(
  churchId: string,
  cellId: string,
  meetingId: string,
  input: { title?: string; notes?: string; held?: boolean; visitorCount?: number },
) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(meetingId)) return { success: false as const, error: "Rencontre invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellAttendanceError(access);
  if (operationError) return { success: false as const, error: operationError };

  const basePayload: Record<string, any> = {};
  if (input.title !== undefined) {
    basePayload.title = String(input.title || "").trim().slice(0, 120) || "Rencontre de cellule";
  }
  if (input.notes !== undefined) {
    basePayload.notes = String(input.notes || "").trim().slice(0, 2000) || null;
  }
  if (input.held !== undefined) {
    basePayload.held = Boolean(input.held);
  }

  const fullPayload = { ...basePayload };
  if (input.visitorCount !== undefined && Number.isFinite(input.visitorCount)) {
    fullPayload.visitor_count = Math.max(0, Math.min(500, Math.round(input.visitorCount)));
  }

  let { data: meeting, error } = await access.db.from("house_cell_meetings")
    .update(fullPayload).eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId)
    .select("*").maybeSingle();
  if (error && isSchemaFallbackError(error)) {
    if (Object.keys(basePayload).length === 0) {
      return { success: false as const, error: "Appliquez la dernière migration SQL pour enregistrer le nombre de visiteurs." };
    }
    ({ data: meeting, error } = await access.db.from("house_cell_meetings")
      .update(basePayload).eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId)
      .select("*").maybeSingle());
  }
  if (error || !meeting) return { success: false as const, error: "La rencontre n’a pas pu être mise à jour." };

  if (input.held !== undefined && meeting.meeting_date) {
    const { data: presentRows } = await access.db.from("house_cell_attendance")
      .select("member_id")
      .eq("meeting_id", meetingId)
      .eq("status", "present");
    const presentIds = [...new Set((presentRows || []).map((r: any) => r.member_id).filter(Boolean))] as string[];
    if (presentIds.length) {
      const members = await fetchSyncableCellMembers(access.db, churchId, cellId, presentIds);
      await syncHouseCellAttendanceToInvites(
        access.db,
        churchId,
        meeting.meeting_date,
        members,
        presentIds.map(id => ({ memberId: id, present: Boolean(meeting.held) })),
      );
    }
  }
  return { success: true as const, meeting };
}

export async function deleteHouseCellMeeting(churchId: string, cellId: string, meetingId: string) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(meetingId)) return { success: false as const, error: "Rencontre invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellAttendanceError(access);
  if (operationError) return { success: false as const, error: operationError };

  const [{ data: meeting }, { data: presentRows }] = await Promise.all([
    access.db.from("house_cell_meetings").select("id,meeting_date").eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle(),
    access.db.from("house_cell_attendance").select("member_id").eq("meeting_id", meetingId).eq("status", "present"),
  ]);
  const presentIds = [...new Set((presentRows || []).map((r: any) => r.member_id).filter(Boolean))] as string[];
  const membersToClear = meeting?.meeting_date && presentIds.length
    ? await fetchSyncableCellMembers(access.db, churchId, cellId, presentIds)
    : [];

  const { error } = await access.db.from("house_cell_meetings")
    .delete().eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId);
  if (error) return { success: false as const, error: "La feuille de rencontre n’a pas pu être supprimée." };

  if (meeting?.meeting_date && membersToClear.length) {
    await syncHouseCellAttendanceToInvites(
      access.db,
      churchId,
      meeting.meeting_date,
      membersToClear,
      presentIds.map(id => ({ memberId: id, present: false })),
    );
  }
  return { success: true as const };
}

export async function updateHouseCellAttendance(churchId: string, cellId: string, meetingId: string, memberId: string, status: AttendanceStatus | null, comment?: string) {
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellAttendanceError(access);
  if (operationError) return { success: false as const, error: operationError };
  if (status === null ? typeof comment !== "string" : !["present", "absent", "excused", "not_reported"].includes(status)) return { success: false as const, error: "Présence invalide." };

  let memberRes: any = await access.db.from("house_cell_members")
    .select("id,email,phone,source_invite_id")
    .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle();
  if (memberRes.error && isSchemaFallbackError(memberRes.error)) {
    memberRes = await access.db.from("house_cell_members")
      .select("id,email,phone")
      .eq("id", memberId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle();
  }
  const [{ data: meeting }, prevRowRes] = await Promise.all([
    access.db.from("house_cell_meetings").select("id,meeting_date,held").eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle(),
    status === "not_reported"
      ? access.db.from("house_cell_attendance").select("status").eq("meeting_id", meetingId).eq("member_id", memberId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const member = memberRes.data;
  if (!meeting || !member) return { success: false as const, error: "La rencontre ou le membre n’appartient pas à cette cellule." };

  const { error } = await access.db.from("house_cell_attendance").upsert({
    meeting_id: meetingId, member_id: memberId,
    ...(status !== null ? { status } : {}),
    ...(comment !== undefined ? { comment: String(comment || "").trim().slice(0, 500) || null } : {}),
    updated_by: access.user.id,
  }, { onConflict: "meeting_id,member_id", defaultToNull: false });
  if (error) return { success: false as const, error: "La présence n’a pas pu être enregistrée." };

  if (meeting.meeting_date) {
    const wasPresent = prevRowRes?.data?.status === "present";
    const shouldSync = status === "present" || status === "absent" || status === "excused" || (status === "not_reported" && wasPresent);
    if (shouldSync) {
      await syncHouseCellAttendanceToInvites(
        access.db,
        churchId,
        meeting.meeting_date,
        [member],
        [{ memberId, present: status === "present" && meeting.held !== false }],
      );
    }
  }
  return { success: true as const };
}

export async function bulkUpdateHouseCellAttendance(
  churchId: string,
  cellId: string,
  meetingId: string,
  entries: { memberId: string; status: AttendanceStatus; comment?: string }[],
  onlyUnreported = false,
) {
  if (!UUID_RE.test(cellId) || !UUID_RE.test(meetingId)) return { success: false as const, error: "Feuille invalide." };
  if (!Array.isArray(entries) || entries.length === 0) return { success: true as const };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  const operationError = cellAttendanceError(access);
  if (operationError) return { success: false as const, error: operationError };

  for (const entry of entries) {
    if (!UUID_RE.test(entry.memberId) || !["present", "absent", "excused", "not_reported"].includes(entry.status) || (onlyUnreported && entry.status !== "absent")) {
      return { success: false as const, error: "Données de présence invalides." };
    }
  }

  const uniqueMemberIds = [...new Set(entries.map(e => e.memberId))];
  const hasNotReported = entries.some(e => e.status === "not_reported");
  const [{ data: meeting }, validMembers, prevRowsRes] = await Promise.all([
    access.db.from("house_cell_meetings").select("id,meeting_date,held").eq("id", meetingId).eq("cell_id", cellId).eq("church_id", churchId).maybeSingle(),
    fetchSyncableCellMembers(access.db, churchId, cellId, uniqueMemberIds),
    hasNotReported
      ? access.db.from("house_cell_attendance").select("member_id,status").eq("meeting_id", meetingId).in("member_id", uniqueMemberIds)
      : Promise.resolve({ data: [] }),
  ]);
  if (!meeting) return { success: false as const, error: "Cette rencontre n’appartient pas à cette cellule." };
  const validSet = new Set((validMembers || []).map((m: any) => m.id));
  if (validSet.size !== uniqueMemberIds.length) {
    return { success: false as const, error: "Un ou plusieurs membres n’appartiennent pas à cette cellule." };
  }

  if (onlyUnreported) {
    if (meeting.held === false) return { success: false as const, error: "Cette rencontre est annulée." };
    const updated = await access.db.from("house_cell_attendance")
      .update({ status: "absent", updated_by: access.user.id })
      .eq("meeting_id", meetingId).eq("status", "not_reported").in("member_id", uniqueMemberIds).select("member_id");
    if (updated.error) return { success: false as const, error: "Le pointage n’a pas pu être terminé." };
    const inserted = await access.db.from("house_cell_attendance").upsert(uniqueMemberIds.map(memberId => ({
      meeting_id: meetingId, member_id: memberId, status: "absent", updated_by: access.user.id,
    })), { onConflict: "meeting_id,member_id", ignoreDuplicates: true }).select("member_id");
    const changed = [...(updated.data ?? []), ...(inserted.data ?? [])];
    if (changed.length) await syncHouseCellAttendanceToInvites(access.db, churchId, meeting.meeting_date, validMembers, changed.map(row => ({ memberId: row.member_id, present: false })));
    if (inserted.error) return { success: false as const, error: "Une partie du pointage a été enregistrée. Réessayez pour terminer." };
    return { success: true as const, updatedMemberIds: changed.map(row => row.member_id as string) };
  }

  const rows = entries.map(entry => ({
    meeting_id: meetingId,
    member_id: entry.memberId,
    status: entry.status,
    comment: String(entry.comment || "").trim().slice(0, 500) || null,
    updated_by: access.user.id,
  }));
  const { error } = await access.db.from("house_cell_attendance").upsert(rows, { onConflict: "meeting_id,member_id" });
  if (error) return { success: false as const, error: "La feuille de présence n’a pas pu être enregistrée." };

  if (meeting.meeting_date) {
    const previouslyPresent = new Set(
      (prevRowsRes?.data || []).filter((r: any) => r.status === "present").map((r: any) => r.member_id),
    );
    const syncUpdates: Array<{ memberId: string; present: boolean }> = [];
    for (const entry of entries) {
      if (entry.status === "present") {
        syncUpdates.push({ memberId: entry.memberId, present: meeting.held !== false });
      } else if (entry.status === "absent" || entry.status === "excused") {
        syncUpdates.push({ memberId: entry.memberId, present: false });
      } else if (entry.status === "not_reported" && previouslyPresent.has(entry.memberId)) {
        syncUpdates.push({ memberId: entry.memberId, present: false });
      }
    }
    if (syncUpdates.length) {
      await syncHouseCellAttendanceToInvites(access.db, churchId, meeting.meeting_date, validMembers, syncUpdates);
    }
  }
  return { success: true as const };
}

export async function markCelluleNotificationsRead(notificationIds: string[]) {
  const { user } = await currentUser();
  if (!user) return { success: false as const, error: "Session requise." };
  const validIds = [...new Set((notificationIds || []).filter(id => UUID_RE.test(String(id))))].slice(0, 100);
  if (!validIds.length) return { success: true as const };
  const db = await serviceClient();
  const { error } = await db.from("notifications")
    .update({ is_read: true })
    .eq("user_id", user.id)
    .in("id", validIds);
  if (error) return { success: false as const, error: "Mise à jour des notifications impossible." };
  return { success: true as const };
}

async function hasActiveCellTeam(db: any, cellId: string) {
  const { data, error } = await db.from("house_cell_staff").select("id")
    .eq("cell_id", cellId).eq("active", true).in("role", ["pilote", "copilote"]).limit(1);
  return !error && !!data?.length;
}

export async function listPublicHouseCells() {
  const db = await serviceClient();
  const { data, error } = await db.from("house_cells")
    .select("id,public_code,name,description,city,meeting_area,meeting_day,meeting_time,latitude,longitude,churches(name,country)")
    .eq("active", true).order("name");
  if (error) return { success: false as const, cells: [] as any[] };
  const rows = data || [];
  if (!rows.length) return { success: true as const, cells: [] as any[] };
  const { data: staff, error: staffError } = await db.from("house_cell_staff").select("cell_id")
    .in("cell_id", rows.map((cell: any) => cell.id)).eq("active", true).in("role", ["pilote", "copilote"]);
  if (staffError) return { success: false as const, cells: [] as any[] };
  const staffedCellIds = new Set((staff || []).map((person: any) => person.cell_id));
  const safeCells = rows.filter((cell: any) => staffedCellIds.has(cell.id)).map((cell: any) => {
    const hasPoint = cell.latitude != null && cell.longitude != null;
    const church = Array.isArray(cell.churches) ? cell.churches[0] : cell.churches;
    const area = (cell.meeting_area || "").split(",").map((part: string) => part.trim()).filter(Boolean);
    const fallback = !hasPoint && /^(belgique|belgium|belgië|be)$/i.test(church?.country?.trim() || "")
      ? [...area.filter((part: string) => part !== cell.city), cell.city].map(part => belgianLocality(part || "")).find(Boolean) : null;
    return {
      ...cell,
      localityEstimate: fallback?.label || null,
      latitude: !hasPoint ? fallback?.latitude ?? null : Math.round(cell.latitude * 100) / 100,
      longitude: !hasPoint ? fallback?.longitude ?? null : Math.round(cell.longitude * 100) / 100,
    };
  });
  return { success: true as const, cells: safeCells };
}

export async function getPublicHouseCell(publicCode: string) {
  if (!UUID_RE.test(publicCode)) return { success: false as const, cell: null };
  const db = await serviceClient();
  const { data, error } = await db.from("house_cells")
    .select("id,public_code,name,description,city,meeting_area,meeting_day,meeting_time,churches(name)")
    .eq("public_code", publicCode).eq("active", true).maybeSingle();
  if (error || !data) return { success: false as const, cell: null };
  if (!(await hasActiveCellTeam(db, data.id))) return { success: false as const, cell: null };
  return { success: true as const, cell: data };
}

export async function createHouseCellRequest(input: { publicCode: string; firstName: string; lastName: string; email?: string; phone?: string; message?: string; consent?: boolean; website?: string; source?: "cell_qr" | "general_qr" }) {
  if (String(input.website || "").trim()) return { success: true as const };
  if (!UUID_RE.test(input.publicCode)) return { success: false as const, error: "Lien de cellule invalide." };
  const firstName = String(input.firstName || "").trim().slice(0, 80);
  const lastName = String(input.lastName || "").trim().slice(0, 100);
  const email = String(input.email || "").trim().toLowerCase().slice(0, 254) || null;
  const phone = String(input.phone || "").trim().slice(0, 50) || null;
  if (!firstName || !lastName || (!email && !phone)) return { success: false as const, error: "Indiquez votre nom et un moyen de vous contacter." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false as const, error: "Adresse email invalide." };
  if (input.consent !== true) return { success: false as const, error: "Votre accord est nécessaire pour transmettre votre demande au pilote." };
  const db = await serviceClient();
  const { data: cell } = await db.from("house_cells").select("id,church_id,name").eq("public_code", input.publicCode).eq("active", true).maybeSingle();
  if (!cell) return { success: false as const, error: "Cette cellule n’est plus disponible." };
  if (!(await hasActiveCellTeam(db, cell.id))) return { success: false as const, error: "Cette cellule n’est pas encore ouverte aux demandes." };

  const dup = await hasDuplicateCellMember(db, cell.id, email, phone);
  if (dup.duplicate) return { success: false as const, error: dup.reason || "Une demande ou une inscription existe déjà pour ces coordonnées." };

  const { error } = await db.from("house_cell_members").insert({
    church_id: cell.church_id, cell_id: cell.id, first_name: firstName, last_name: lastName,
    email, phone, status: "pending", source: input.source === "general_qr" ? "general_qr" : "cell_qr", request_message: String(input.message || "").trim().slice(0, 1200) || null,
    consent_to_contact: true,
  });
  if (error) return { success: false as const, error: "La demande n’a pas pu être envoyée. Réessayez dans quelques instants." };
  const { data: staff } = await db.from("house_cell_staff").select("user_id").eq("church_id", cell.church_id).eq("active", true).or(`cell_id.eq.${cell.id},role.eq.responsable`);
  const notifications = [...new Set((staff || []).map((item: any) => item.user_id))].map((userId: string) => ({
    church_id: cell.church_id, user_id: userId, type: "house_cell_request", title: "Nouvelle demande de cellule",
    message: `${firstName} ${lastName} souhaite rejoindre « ${cell.name} ».`, is_read: false, metadata: { cell_id: cell.id },
  }));
  if (notifications.length) await db.from("notifications").insert(notifications);
  return { success: true as const };
}

/** Bridge for Integration counselors: list active staffed cells in their church (no private home address). */
export async function listCellsForIntegrationReferral(churchId: string) {
  const access = await integrationAccess(churchId);
  if (!access.ok) return { success: false as const, error: access.error, cells: [] as any[] };

  const [{ data: cells, error }, { data: church }] = await Promise.all([
    access.db.from("house_cells")
      .select("id,name,description,city,meeting_area,meeting_day,meeting_time,latitude,longitude")
      .eq("church_id", churchId).eq("active", true).order("name"),
    access.db.from("churches").select("country").eq("id", churchId).maybeSingle(),
  ]);
  if (error) return { success: false as const, error: "Impossible de charger les cellules de l’église.", cells: [] as any[] };
  if (!cells?.length) return { success: true as const, cells: [] as any[] };

  const { data: staff } = await access.db.from("house_cell_staff")
    .select("cell_id,role,profiles(display_name)")
    .in("cell_id", cells.map((c: any) => c.id)).eq("active", true).in("role", ["pilote", "copilote"]);

  const staffedIds = new Set((staff || []).map((s: any) => s.cell_id));
  const pilotByCell = new Map<string, string>();
  for (const s of staff || []) {
    if (s.role === "pilote") {
      const p = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
      if (p?.display_name) pilotByCell.set(s.cell_id, p.display_name);
    }
  }

  const safeCells = cells.filter((c: any) => staffedIds.has(c.id)).map((cell: any) => {
    const hasPoint = cell.latitude != null && cell.longitude != null;
    const area = (cell.meeting_area || "").split(",").map((part: string) => part.trim()).filter(Boolean);
    const fallback = !hasPoint && /^(belgique|belgium|belgië|be)$/i.test(church?.country?.trim() || "")
      ? [...area.filter((part: string) => part !== cell.city), cell.city].map(part => belgianLocality(part || "")).find(Boolean)
      : null;
    return {
      ...cell,
      pilotName: pilotByCell.get(cell.id) || null,
      latitude: !hasPoint ? fallback?.latitude ?? null : Math.round(cell.latitude * 100) / 100,
      longitude: !hasPoint ? fallback?.longitude ?? null : Math.round(cell.longitude * 100) / 100,
    };
  });
  return { success: true as const, cells: safeCells };
}

/** Bridge for Integration counselors: refer an interested guest directly to a House Cell pilot. */
export async function referGuestToHouseCell(
  churchId: string,
  inviteId: string,
  cellId: string,
  note = "",
  options?: { guestAddress?: string; saveAddressToGuest?: boolean },
) {
  if (!UUID_RE.test(inviteId) || !UUID_RE.test(cellId)) return { success: false as const, error: "Paramètres d’orientation invalides." };
  const access = await integrationAccess(churchId);
  if (!access.ok) return { success: false as const, error: access.error };

  const [{ data: invite }, { data: cell }] = await Promise.all([
    access.db.from("invites")
      .select("id,first_name,last_name,email,phone,address,souhaite_etre_contacte")
      .eq("id", inviteId).eq("church_id", churchId).maybeSingle(),
    access.db.from("house_cells")
      .select("id,name,church_id,active").eq("id", cellId).eq("church_id", churchId).eq("active", true).maybeSingle(),
  ]);
  if (!invite) return { success: false as const, error: "Invité introuvable dans cette église." };
  if (!cell) return { success: false as const, error: "Cette cellule n’est plus active." };
  if (!(await hasActiveCellTeam(access.db, cell.id))) {
    return { success: false as const, error: "Aucun pilote ou copilote n’est encore affecté à cette cellule." };
  }

  const firstName = String(invite.first_name || "").trim().slice(0, 80);
  const lastName = String(invite.last_name || "").trim().slice(0, 100);
  const email = String(invite.email || "").trim().toLowerCase().slice(0, 254) || null;
  const phone = String(invite.phone || "").trim().slice(0, 50) || null;
  if (!firstName || !lastName || (!email && !phone)) {
    return { success: false as const, error: "La fiche invité doit contenir un nom et un téléphone ou email." };
  }

  const enteredAddress = String(options?.guestAddress || "").trim().slice(0, 300);
  const effectiveAddress = enteredAddress || String(invite.address || "").trim();
  const shouldSaveAddress = Boolean(options?.saveAddressToGuest && enteredAddress);

  const dup = await hasDuplicateCellMember(access.db, cell.id, email, phone);
  if (dup.duplicate) {
    if (shouldSaveAddress) {
      await access.db.from("invites")
        .update({ interet_cdm: true, address: enteredAddress })
        .eq("id", invite.id).eq("church_id", churchId);
    }
    return {
      success: true as const,
      alreadyExists: true,
      cellName: cell.name,
      savedAddress: shouldSaveAddress ? enteredAddress : undefined,
    };
  }

  const cleanNote = String(note || "").trim().slice(0, 1200);
  const comments = [
    "Orienté(e) par le département Intégration.",
    effectiveAddress ? `Secteur indiqué : ${effectiveAddress}` : "",
    cleanNote,
  ].filter(Boolean).join("\n").slice(0, 2000);

  const fullPayload = {
    church_id: churchId,
    cell_id: cell.id,
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    status: "pending",
    source: "integration",
    source_invite_id: invite.id,
    request_message: cleanNote || null,
    comments,
    consent_to_contact: invite.souhaite_etre_contacte !== false,
    created_by: access.user.id,
  };

  let ins = await access.db.from("house_cell_members").insert(fullPayload).select("id").single();
  if (ins.error && isSchemaFallbackError(ins.error)) {
    const fallbackPayload = {
      church_id: churchId,
      cell_id: cell.id,
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      status: "pending",
      source: "added_by_manager",
      request_message: cleanNote || null,
      comments,
      consent_to_contact: invite.souhaite_etre_contacte !== false,
      created_by: access.user.id,
    };
    ins = await access.db.from("house_cell_members").insert(fallbackPayload).select("id").single();
  }
  if (ins.error) return { success: false as const, error: "Impossible de transmettre l’orientation à la cellule." };

  // Ensure interet_cdm is marked true on the invite (and persist guest address if requested)
  const inviteUpdate: Record<string, any> = { interet_cdm: true };
  if (shouldSaveAddress) inviteUpdate.address = enteredAddress;
  await access.db.from("invites").update(inviteUpdate).eq("id", invite.id).eq("church_id", churchId);

  const { data: staff } = await access.db.from("house_cell_staff")
    .select("user_id").eq("church_id", churchId).eq("active", true)
    .or(`cell_id.eq.${cell.id},role.eq.responsable`);
  const notifications = [...new Set((staff || []).map((item: any) => item.user_id))].map((userId: string) => ({
    church_id: churchId,
    user_id: userId,
    type: "house_cell_request",
    title: "Invité orienté par l’Intégration",
    message: `${firstName} ${lastName} a été orienté(e) vers « ${cell.name} ».`,
    is_read: false,
    metadata: { cell_id: cell.id, member_id: ins.data?.id || null, source_invite_id: invite.id },
  }));
  if (notifications.length) await access.db.from("notifications").insert(notifications);

  return {
    success: true as const,
    alreadyExists: false,
    cellName: cell.name,
    memberId: ins.data?.id,
    savedAddress: shouldSaveAddress ? enteredAddress : undefined,
  };
}

export async function listGuestHouseCellReferrals(churchId: string) {
  const empty = {
    referrals: {} as Record<string, { cellId: string; cellName: string; status: string }>,
    syncedAttendance: {} as Record<string, string[]>,
  };
  const access = await integrationAccess(churchId);
  if (!access.ok) return { success: false as const, ...empty };

  let membersRes: any = await access.db.from("house_cell_members")
    .select("id,source_invite_id,cell_id,status,email,phone,created_at,house_cells(name)")
    .eq("church_id", churchId)
    .order("created_at", { ascending: false });
  if (membersRes.error && isSchemaFallbackError(membersRes.error)) {
    membersRes = await access.db.from("house_cell_members")
      .select("id,cell_id,status,email,phone,created_at,house_cells(name)")
      .eq("church_id", churchId)
      .order("created_at", { ascending: false });
  }
  const members = Array.isArray(membersRes.data) ? membersRes.data : [];
  if (membersRes.error || !members.length) return { success: true as const, ...empty };

  const linkedMap = await resolveLinkedInvitesForMembers(access.db, churchId, members);
  if (!linkedMap.size) return { success: true as const, ...empty };

  const statusRank: Record<string, number> = {
    active: 4,
    contacting: 3,
    pending: 2,
    not_joined: 1,
    inactive: 1,
    transferred: 0,
    declined: 0,
  };

  const referrals: Record<string, { cellId: string; cellName: string; status: string }> = {};
  const inviteById = new Map<string, SyncableInvite>();
  const matchedMemberIds: string[] = [];

  for (const row of members) {
    const linkedInvites = linkedMap.get(row.id);
    if (!linkedInvites?.length) continue;
    matchedMemberIds.push(row.id);
    const cellRel = Array.isArray(row.house_cells) ? row.house_cells[0] : row.house_cells;
    const cellName = cellRel?.name || "Cellule";
    const nextRank = statusRank[row.status] ?? 0;

    for (const inv of linkedInvites) {
      inviteById.set(inv.id, inv);
      const current = referrals[inv.id];
      const currentRank = current ? (statusRank[current.status] ?? -1) : -1;
      if (!current || nextRank > currentRank) {
        referrals[inv.id] = { cellId: row.cell_id, cellName, status: row.status };
      }
    }
  }

  const syncedAttendance: Record<string, string[]> = {};
  try {
    const presentRows: Array<{ member_id: string; meeting_id: string }> = [];
    for (let i = 0; i < matchedMemberIds.length; i += 200) {
      const chunk = matchedMemberIds.slice(i, i + 200);
      const { data: attRows } = await access.db.from("house_cell_attendance")
        .select("member_id,meeting_id")
        .in("member_id", chunk)
        .eq("status", "present");
      if (Array.isArray(attRows)) presentRows.push(...attRows);
    }

    if (presentRows.length) {
      const meetingIds = [...new Set(presentRows.map(r => r.meeting_id).filter(Boolean))];
      const heldDateByMeetingId = new Map<string, string>();
      for (let i = 0; i < meetingIds.length; i += 200) {
        const chunk = meetingIds.slice(i, i + 200);
        const { data: mtRows } = await access.db.from("house_cell_meetings")
          .select("id,meeting_date,held")
          .eq("church_id", churchId)
          .in("id", chunk);
        for (const m of mtRows || []) {
          if (m.held !== false && m.meeting_date && /^\d{4}-\d{2}-\d{2}$/.test(m.meeting_date)) {
            heldDateByMeetingId.set(m.id, m.meeting_date);
          }
        }
      }

      const datesByInvite = new Map<string, Set<string>>();
      for (const row of presentRows) {
        const date = heldDateByMeetingId.get(row.meeting_id);
        if (!date) continue;
        const invs = linkedMap.get(row.member_id) || [];
        for (const inv of invs) {
          const set = datesByInvite.get(inv.id) || new Set<string>();
          set.add(date);
          datesByInvite.set(inv.id, set);
        }
      }

      for (const [invId, dateSet] of datesByInvite.entries()) {
        const sortedDates = [...dateSet].sort();
        syncedAttendance[invId] = sortedDates;
        // Backfill any historical cell presences missing on invites.attendance
        const inv = inviteById.get(invId);
        if (inv) {
          const currentAtt = inv.attendance && typeof inv.attendance === "object" && !Array.isArray(inv.attendance)
            ? inv.attendance
            : {};
          const missing = sortedDates.filter(d => currentAtt[d] !== true);
          if (missing.length) {
            const nextAtt = { ...currentAtt };
            for (const d of missing) nextAtt[d] = true;
            await access.db.from("invites")
              .update({ attendance: nextAtt })
              .eq("id", invId)
              .eq("church_id", churchId);
          }
        }
      }
    }
  } catch {
    // Non-blocking enrichment
  }

  return { success: true as const, referrals, syncedAttendance };
}

async function assertPlatformAdmin() {
  const { user } = await currentUser();
  if (!user || !(await isPlatformAdmin(user.id, user.email))) return { ok: false as const, error: "Accès réservé à l’administration centrale." };
  return { ok: true as const, db: await serviceClient(), user };
}

export async function listHouseCellAdminOptions() {
  const access = await assertPlatformAdmin();
  if (!access.ok) return { success: false as const, error: access.error, churches: [] };
  const { data: churches, error } = await access.db.from("churches").select("id,name,city").eq("archived", false).order("name");
  if (error) return { success: false as const, error: "Impossible de charger les églises.", churches: [] };
  const { data: departmentLeaders, error: leadersError } = await access.db.from("house_cell_staff")
    .select("church_id,user_id,profiles(display_name,email)")
    .eq("role", "responsable").eq("active", true);
  if (leadersError) return { success: false as const, error: "Impossible de vérifier les départements Cellules déjà créés.", churches: [] };
  const leaderByChurch = new Map<string, any>();
  for (const leader of departmentLeaders || []) {
    if (!leaderByChurch.has(leader.church_id)) leaderByChurch.set(leader.church_id, leader.profiles || null);
  }
  return { success: true as const, churches: (churches || []).map((church: any) => ({
    ...church,
    houseCellsManager: leaderByChurch.get(church.id) || null,
  })) };
}

export async function createHouseCellStaffAccount(churchId: string, cellId: string | null, role: StaffRole, input: { firstName: string; lastName: string; email: string; password: string }) {
  if (!UUID_RE.test(churchId)) return { success: false as const, error: "Église invalide." };
  if (!["responsable", "pilote", "copilote"].includes(role)) return { success: false as const, error: "Rôle Cellules invalide." };
  const firstName = String(input?.firstName || "").trim().slice(0, 80);
  const lastName = String(input?.lastName || "").trim().slice(0, 100);
  const email = String(input?.email || "").trim().toLowerCase().slice(0, 254);
  const password = typeof input?.password === "string" ? input.password : "";
  if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    return { success: false as const, error: "Indiquez le prénom, le nom, un email valide et le mot de passe initial." };
  }
  if (role === "responsable") {
    if (cellId) return { success: false as const, error: "Le responsable des cellules est désigné au niveau de l’église." };
    const access = await assertPlatformAdmin();
    if (!access.ok) return { success: false as const, error: access.error };
    const { data: church, error: churchError } = await access.db.from("churches")
      .select("id").eq("id", churchId).eq("archived", false).maybeSingle();
    if (churchError || !church) return { success: false as const, error: "Cette église n’existe pas ou est archivée." };
    const { data: existingDepartment, error: departmentError } = await access.db.from("house_cell_staff")
      .select("id").eq("church_id", churchId).eq("role", "responsable").eq("active", true).limit(1).maybeSingle();
    if (departmentError) return { success: false as const, error: "Impossible de vérifier si cette église possède déjà un département Cellules." };
    if (existingDepartment) return { success: false as const, error: "Cette église possède déjà son département Cellules de maison. Un seul département peut être créé par église." };
    return createOrAttachCellStaff(access.db, churchId, { firstName, lastName, email }, role, null, access.user.id, password);
  }

  if (!cellId || !UUID_RE.test(cellId)) return { success: false as const, error: "Cellule invalide." };
  const access = await celluleAccess(churchId, cellId);
  if (!access.ok) return { success: false as const, error: access.error };
  if (role === "pilote" && !access.manager) return { success: false as const, error: "Seul le responsable peut affecter un pilote." };
  if (role === "copilote" && !access.manager && !access.cellRoles.includes("pilote")) return { success: false as const, error: "Le responsable ou le pilote de cette cellule peut ajouter un copilote." };
  const { data: cell } = await access.db.from("house_cells").select("id").eq("id", cellId).eq("church_id", churchId).maybeSingle();
  if (!cell) return { success: false as const, error: "Cette cellule n’existe plus." };
  let existingAuthUser: any = null;
  try {
    existingAuthUser = await findAuthUserByEmail(access.db, cellulesAuthEmail(email));
  } catch (error: any) {
    return { success: false as const, error: error?.message || "Vérification des affectations impossible." };
  }
  if (existingAuthUser?.id) {
    const { data: assignments, error: assignmentError } = await access.db.from("house_cell_staff")
      .select("cell_id,role,church_id").eq("user_id", existingAuthUser.id).eq("active", true)
      .in("role", ["pilote", "copilote"]);
    if (assignmentError) return { success: false as const, error: "Impossible de vérifier les affectations Cellules existantes." };
    const activeAssignments = assignments || [];
    const activePilots = activeAssignments.filter((assignment: any) => assignment.role === "pilote");
    const activeCopilots = activeAssignments.filter((assignment: any) => assignment.role === "copilote");
    if (role === "pilote" && activeCopilots.length) {
      return { success: false as const, error: "Cette personne est déjà copilote d’une cellule et ne peut pas aussi être pilote." };
    }
    if (role === "pilote" && activePilots.some((assignment: any) => assignment.cell_id !== cellId)) {
      return { success: false as const, error: "Un pilote ne peut être affecté qu’à une seule cellule. Retirez d’abord son affectation actuelle." };
    }
    if (role === "copilote" && activePilots.length) {
      return { success: false as const, error: "Cette personne est déjà pilote d’une cellule et ne peut pas aussi être copilote." };
    }
  }
  return createOrAttachCellStaff(access.db, churchId, { firstName, lastName, email }, role, cellId, access.user.id, password, existingAuthUser);
}
