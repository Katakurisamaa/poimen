import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { applyCallCommand, CallError, callSnapshot, newCall, type CallState } from "@/lib/visio-call-engine";
import { buildRoomName, sanitizeRoomName } from "@/lib/visio";
import { TRAINING_ROOM_PATTERN } from "@/lib/visio-training";
import type { CallCommand } from "@/types/visio-call";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookie = "poimen_call_guest";
const headers = { "Cache-Control": "no-store, private", Vary: "Cookie, X-Visio-Call" };
const staffRoles = {
  integration: ["integration_responsable", "integration_second", "integration_conseiller"],
  family: ["berger", "second du berger", "second_du_berger", "responsable de brebi", "responsable"],
};
type RecordRow = { owner_id: string; version: number; state: { polls: []; call: CallState } };

async function getContext(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !serviceKey) throw new CallError("Les outils d’appel sont indisponibles.", 503);
  const room = request.nextUrl.searchParams.get("room") ?? "";
  if (!TRAINING_ROOM_PATTERN.test(room)) throw new CallError("Salle invalide.");
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const auth = createServerClient(url, anon, { cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} } });
  const { data: { user } } = await auth.auth.getUser();
  const sign = (value: string) => createHmac("sha256", serviceKey).update(value).digest("hex");
  const [storedId, signature] = (request.cookies.get(cookie)?.value ?? "").split(".");
  const hasCookie = /^[a-f0-9-]{36}$/.test(storedId) && /^[a-f0-9]{64}$/.test(signature ?? "") && timingSafeEqual(Buffer.from(signature), Buffer.from(sign(`call-cookie:${storedId}`)));
  const guestId = hasCookie ? storedId : randomUUID();
  const actor = sign(`call:${room}:${user ? `user:${user.id}` : `guest:${guestId}`}`);
  // Keep the live call in the versioned server-only store, isolated from poll records.
  const recordId = `__call__${createHash("sha256").update(room).digest("hex")}`;
  const token = request.headers.get("x-visio-call");
  const reply = (value: unknown, status = 200) => {
    const response = NextResponse.json(value, { status, headers });
    if (!user && !hasCookie) response.cookies.set(cookie, `${guestId}.${sign(`call-cookie:${guestId}`)}`, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/visio/call", maxAge: 86400 });
    return response;
  };
  return { db, room, user, actor, recordId, token, reply, hasCookie };
}

type Context = Awaited<ReturnType<typeof getContext>>;

async function readCall(ctx: Context) {
  const { data, error } = await ctx.db.from("visio_poll_rooms").select("owner_id,version,state").eq("room_name", ctx.recordId).maybeSingle();
  if (error) throw new CallError("Les outils d’appel sont temporairement indisponibles.", 503);
  return data as RecordRow | null;
}

async function canOpen({ room, user, db }: Context) {
  if (!user) return false;
  if (room.startsWith("poimen-prive-")) {
    const { data, error } = await db.from("visio_custom_rooms").select("owner_id,is_active").eq("room_name", room).maybeSingle();
    if (error) throw new CallError("Vérification de la salle indisponible.", 503);
    return Boolean(data?.is_active && data.owner_id === user.id);
  }
  const { data, error } = await db.from("user_contexts").select("church_id,bergerie_id,role,context_type").eq("user_id", user.id).eq("active", true);
  if (error) throw new CallError("Vérification des droits indisponible.", 503);
  const eligible = (data ?? []).filter(({ church_id, role, context_type }) => Boolean(church_id) &&
    ((context_type === "integration" && staffRoles.integration.includes(role)) || (context_type === "family" && staffRoles.family.includes(role))));
  if (!eligible.length) return false;
  const familyIds = [...new Set(eligible.flatMap(entry => entry.context_type === "family" && entry.bergerie_id ? [entry.bergerie_id] : []))];
  const [churches, families] = await Promise.all([
    db.from("churches").select("id,name").in("id", [...new Set(eligible.map(entry => entry.church_id))]),
    familyIds.length ? db.from("bergeries").select("id,name,church_id").in("id", familyIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (churches.error || families.error) throw new CallError("Vérification des droits de la salle indisponible.", 503);
  return (churches.data ?? []).some(church => {
    const prefix = `poimen-${sanitizeRoomName(church.name)}-`;
    if (!room.startsWith(prefix)) return false;
    const scope = room.slice(prefix.length);
    if (scope.startsWith("entretien-")) return eligible.some(entry => entry.church_id === church.id);
    if (scope === "integration-equipe") return eligible.some(entry => entry.church_id === church.id && entry.context_type === "integration");
    return (families.data ?? []).some(family => family.church_id === church.id && room === buildRoomName({ churchName: church.name, spaceType: "family", familyOrContextName: family.name }));
  });
}

function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof CallError ? error.message : "Les outils d’appel sont temporairement indisponibles." }, { status: error instanceof CallError ? error.status : 503, headers });
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await getContext(request);
    const row = await readCall(ctx);
    const now = Date.now();
    const call = row?.state.call;
    if (!call || call.expiresAt <= now || (call.key !== ctx.token && call.organizer !== ctx.actor)) return ctx.reply(null);
    return ctx.reply(callSnapshot(call, ctx.actor, row.version, now));
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin || !request.headers.get("content-type")?.startsWith("application/json")) throw new CallError("Requête d’appel refusée.", 403);
    const raw = await request.text();
    if (raw.length > 2500) throw new CallError("Requête trop volumineuse.", 413);
    let command: CallCommand;
    try { command = JSON.parse(raw); } catch { throw new CallError("Requête invalide."); }
    if (!command || typeof command.action !== "string") throw new CallError("Action invalide.");
    const ctx = await getContext(request);
    if (!ctx.user && !ctx.hasCookie) return ctx.reply({ error: "Initialisation des outils d’appel. Réessayez." }, 409);
    let mayOpen: boolean | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
      const row = await readCall(ctx);
      const now = Date.now();
      let call = row?.state.call;
      let ownerId = row?.owner_id;
      if (!call || call.expiresAt <= now) {
        if (command.action !== "open") throw new CallError("La séance d’animation a expiré.", 404);
        mayOpen ??= await canOpen(ctx);
        if (!ctx.user || !mayOpen) throw new CallError("Ce compte ne peut pas ouvrir l’animation de cette salle.", 403);
        call = newCall(randomUUID(), ctx.actor, now);
        ownerId = ctx.user.id;
      } else if (command.action === "open" && call.organizer !== ctx.actor) {
        throw new CallError("Cette salle a déjà un organisateur.", 409);
      } else if (call.organizer !== ctx.actor && call.key !== ctx.token) {
        throw new CallError("Vous devez être admis à la séance.", 403);
      }
      applyCallCommand(call, command, ctx.actor, now);
      const record = { owner_id: ownerId, state: { polls: [], call }, updated_at: new Date(now).toISOString() };
      if (!row) {
        const { error } = await ctx.db.from("visio_poll_rooms").insert({ room_name: ctx.recordId, ...record });
        if (error?.code === "23505") continue;
        if (error) throw new CallError("Ouverture des outils indisponible.", 503);
        return ctx.reply(callSnapshot(call, ctx.actor, 0, now));
      }
      const version = row.version + 1;
      const { data, error } = await ctx.db.from("visio_poll_rooms").update({ ...record, version }).eq("room_name", ctx.recordId).eq("version", row.version).select("version");
      if (error) throw new CallError("Enregistrement des outils indisponible.", 503);
      if (data?.length) return ctx.reply(callSnapshot(call, ctx.actor, version, now));
    }
    throw new CallError("Plusieurs actions arrivent en même temps. Réessayez.", 409);
  } catch (error) { return failure(error); }
}
