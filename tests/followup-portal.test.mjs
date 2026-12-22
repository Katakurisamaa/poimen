import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import ts from "typescript";

function load(source, imports = {}) {
  const script = ts.transpileModule(readFileSync(new URL("../" + source, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(script, {
    exports, Buffer, console,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "test" } },
    require(id) {
      assert.ok(Object.hasOwn(imports, id), "Unexpected import " + id);
      return imports[id];
    },
  }, { filename: source });
  return exports;
}

const queue = load("lib/followup-queue.ts");
const loyalty = load("lib/guest-loyalty.ts");

function portal() {
  const guest = {
    id: "guest", church_id: "church", assigned_to: "counselor",
    statut_affectation: "en_attente_contact", appel_abouti: false,
    commentaire_suivi: "[CHOISI_NOTRE_EGLISE] Première note",
  };
  const link = { id: "link", church_id: "church", pin_salt: "test",
    pin_hash: crypto.createHash("sha256").update("test:1234").digest("hex") };
  const rows = { invites: guest, counselor_followup_links: link, churches: { name: "Test" } };
  const client = {
    from(table) {
      const row = rows[table];
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle() { return { data: row }; },
        update(data) { Object.assign(row, data); return this; },
        order() { return this; },
        range() { return { data: [row] }; },
      };
    },
  };
  const { POST } = load("app/api/followup-portal/route.ts", {
    "node:crypto": crypto,
    "next/server": { NextResponse: { json: obj => obj } },
    "@supabase/supabase-js": { createClient: () => client },
    "@/lib/guest-loyalty": loyalty,
    "@/lib/followup-queue": queue,
  });
  const request = updates => POST({ json: async () => ({
    mode: updates ? "update" : "load", guestId: guest.id, counselorId: guest.assigned_to,
    token: "a".repeat(22), pinCode: "1234", updates,
  }) });
  return { request, guest };
}

test("Sans suite requires a reason, preserves the CR, and keeps the closed guest in history", async () => {
  const { request, guest } = portal();
  const rejected = await request({ action: "retire", motif_retrait: "", commentaire_suivi: "À ignorer" });
  assert.equal(rejected.ok, false);
  assert.match(guest.commentaire_suivi, /Première note/);
  const closed = await request({ action: "retire", motif_retrait: "demenagement", commentaire_suivi: "Déménage en mai" });
  assert.equal(closed.ok, true);
  assert.equal(closed.commentaireSuivi, "Déménage en mai");
  assert.equal(closed.choisiNotreEglise, true);
  const history = (await request()).guests;
  assert.equal(history.length, 1);
  assert.equal(queue.followupQueue(history[0]), "completed");
  assert.equal(history[0].motifRetrait, "demenagement");
  assert.equal((await request({ commentaire_suivi: "À ignorer" })).ok, false);
  const reopened = await request({ action: "reopen_followup" });
  assert.equal(queue.followupQueue(reopened), "pending");
  assert.equal(reopened.motifRetrait, null);
  assert.equal(reopened.commentaireSuivi, "Déménage en mai");
});

test("A completed follow-up retains the successful call and notes after reopening", async () => {
  const { request } = portal();
  const closed = await request({ action: "complete_followup", appel_abouti: true, commentaire_suivi: "Intégration terminée" });
  assert.equal(closed.motifRetrait, "suivi_termine");
  const reopened = await request({ action: "reopen_followup" });
  assert.equal(queue.followupQueue(reopened), "active");
  assert.equal(reopened.commentaireSuivi, "Intégration terminée");
});

test("Successful calls exclude failed-call outcomes but allow a requested callback or a refusal", async () => {
  const { request } = portal();
  assert.equal((await request({ appel_abouti: true, faux_numero: true })).ok, false);
  assert.equal((await request({ appel_abouti: true })).ok, true);
  for (const motif_retrait of ["ne_decroche_pas", "faux_numero", "pas_de_numero"]) {
    assert.equal((await request({ action: "retire", motif_retrait })).ok, false);
  }
  assert.equal((await request({ action: "attempt" })).ok, false);
  const retryOn = queue.defaultRetryDay(loyalty.loyaltyToday());
  assert.equal((await request({ action: "schedule", retryOn })).retryOn, retryOn);
  assert.equal((await request({ action: "retire", motif_retrait: "pas_interesse" })).ok, true);
});

test("An attempt keeps its custom date and a dismissed reminder stays dismissed after reload", async () => {
  const { request, guest } = portal();
  const day = queue.addCalendarDays(loyalty.loyaltyToday(), 7);
  const attempt = await request({ action: "attempt", retryOn: day });
  assert.equal(attempt.retryOn, day);
  assert.equal(queue.dueToday(attempt, loyalty.loyaltyToday()), false);
  await request({ action: "schedule", retryOn: null });
  await request({ commentaire_suivi: "Compte rendu" });
  assert.match(guest.commentaire_suivi, /\[TENTATIVE:/);
  assert.equal((await request()).guests[0].retryOn, null);
  assert.equal((await request({ action: "schedule", retryOn: day })).retryOn, day);
});

test("Placing an active En suivi guest into À contacter resets all follow-up fields for a fresh CR", async () => {
  const { request, guest } = portal();
  // Move guest into En suivi with rich follow-up data
  const initial = await request({
    appel_abouti: true,
    commentaire_suivi: "Premier suivi ok",
    pcnc: true,
    p101: true,
    integre_cdm: true,
    prenom_hote_cdm: "Paul",
    famille_disciple: "FAMILLE DE NOÉ",
    choisi_notre_eglise: true,
  });
  assert.equal(initial.ok, true);
  assert.equal(queue.followupQueue(initial), "active");

  // Place back into À contacter -> full reset
  const reset = await request({ action: "queue_to_contact" });
  assert.equal(reset.ok, true);
  assert.equal(reset.appelAbouti, false);
  assert.equal(reset.statutAffectation, "en_attente_contact");
  assert.equal(reset.commentaireSuivi, "");
  assert.equal(reset.choisiNotreEglise, false);
  assert.equal(reset.familleDisciple, "AUCUNE");
  assert.equal(reset.dansFamilleDisciple, false);
  assert.equal(reset.guest.pcnc, false);
  assert.equal(reset.guest.p101, false);
  assert.equal(reset.guest.integreCDM, false);
  assert.equal(reset.guest.cdmHostFirstName, "");
  assert.equal(queue.followupQueue(reset), "pending");
  assert.equal(queue.dueToday(reset, loyalty.loyaltyToday()), true);
  assert.equal(guest.commentaire_suivi, "");

  // Counselor can now make a brand-new CR from scratch
  const freshCr = await request({ appel_abouti: true, commentaire_suivi: "Nouveau CR complet", prevu_revenir: true });
  assert.equal(freshCr.ok, true);
  assert.equal(freshCr.appelAbouti, true);
  assert.equal(freshCr.commentaireSuivi, "Nouveau CR complet");
  assert.equal(queue.followupQueue(freshCr), "active");
});
