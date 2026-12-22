import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadTs(relPath) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, relPath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports }, { filename: relPath });
  return mod.exports;
}

const {
  CHOSEN_LOCAL_CHURCH_TAG,
  evaluateMonthlyLoyaltyGuest,
  formatChosenLocalChurchQuestion,
  formatChosenLocalChurchShort,
  hasChosenLocalChurch,
  hasReturnedToChurch,
  monthlyLoyalty,
  formatLoyaltyRate,
  isGuestFidelized,
  loyaltyWindow,
  stripChosenLocalChurchMarker,
} = loadTs("lib/guest-loyalty.ts");

test("formatChosenLocalChurchQuestion builds exact personalized church wording", () => {
  assert.equal(
    formatChosenLocalChurchQuestion("ICC Charleroi"),
    "A choisi de faire d’ICC Charleroi son église locale"
  );
  assert.equal(
    formatChosenLocalChurchQuestion("Charleroi"),
    "A choisi de faire de Charleroi son église locale"
  );
  assert.equal(
    formatChosenLocalChurchQuestion("  "),
    "A choisi de faire de notre église son église locale"
  );
  assert.equal(formatChosenLocalChurchShort("ICC Charleroi"), "A choisi ICC Charleroi");
});

test("hasChosenLocalChurch detects dedicated column and comment fallback marker cleanly", () => {
  assert.equal(hasChosenLocalChurch({ choisi_notre_eglise: true }), true);
  assert.equal(hasChosenLocalChurch({ choisiNotreEglise: true }), true);
  assert.equal(hasChosenLocalChurch({ commentaire_suivi: `${CHOSEN_LOCAL_CHURCH_TAG} Bon contact` }), true);
  assert.equal(hasChosenLocalChurch({ choisi_notre_eglise: false, commentaire_suivi: "RAS" }), false);
  assert.equal(stripChosenLocalChurchMarker(`${CHOSEN_LOCAL_CHURCH_TAG} Note`), "Note");
});

const period = loyaltyWindow("2026-03-29");
const attendance = (...days) => Object.fromEntries(days.map(day => [day, true]));

test("choosing the church does not close follow-up, and explicit validation is sufficient", () => {
  const active = { choisiNotreEglise: true, statutAffectation: "conserve" };
  assert.equal(isGuestFidelized(active, period), true);
  assert.equal(active.statutAffectation, "conserve");
  assert.equal(isGuestFidelized({ suiviTermine: true }, period), true);
  assert.equal(isGuestFidelized({ statutAffectation: "sans_suite", motifRetrait: "suivi_termine" }, period), true);
  assert.equal(isGuestFidelized({ statutAffectation: "sans_suite", motifRetrait: "faux_numero" }, period), false);
});

test("return and loyalty are separate, even when one return is 100% attendance", () => {
  const guest = { arrivalDate: "2026-03-22", localChurch: false, attendance: attendance("2026-03-22", "2026-03-29") };
  assert.equal(hasReturnedToChurch(guest, period), true);
  assert.equal(isGuestFidelized(guest, period), false);
  assert.equal(evaluateMonthlyLoyaltyGuest(guest, period).isFidelized, false);
  assert.equal(evaluateMonthlyLoyaltyGuest({ localChurch: false, estRevenuCulte: true }, period).isFidelized, false);
  assert.equal(hasReturnedToChurch({ ...guest, attendance: attendance("2026-03-22", "2026-03-26", "2026-04-05") }, period), false);
});

test("eight weeks are shared across reports, with no mixing activities or counting future visits", () => {
  assert.equal(period.sundays.length, 8);
  assert.equal(period.thursdays.length, 8);
  assert.equal(period.sundays.at(-1), "2026-02-08");
  const guest = { arrivalDate: "2026-01-01", localChurch: false };
  for (const dates of [period.sundays, period.thursdays]) {
    const regular = { ...guest, attendance: attendance(...dates.slice(0, 4)) };
    assert.equal(isGuestFidelized(regular, period), true);
    assert.equal(evaluateMonthlyLoyaltyGuest(regular, period).isFidelized, true);
    const few = attendance(...dates.slice(0, 3), "2026-02-01", "2026-04-05");
    assert.equal(isGuestFidelized({ ...guest, attendance: few }, period), false);
  }
  const mixed = attendance(...period.sundays.slice(0, 2), ...period.thursdays.slice(0, 2));
  assert.equal(isGuestFidelized({ ...guest, attendance: mixed }, period), false);
  assert.equal(isGuestFidelized({ ...guest, arrivalDate: "2026-03-01", attendance: mixed }, period), true);
  assert.equal(isGuestFidelized({ ...guest, arrivalDate: "2026-02-22", attendance: mixed }, period), false);
});

test("evaluateMonthlyLoyaltyGuest stays monotonic and bounded <= 100% including converts from other churches", () => {
  const noChurchChosen = evaluateMonthlyLoyaltyGuest({
    localChurch: false,
    choisiNotreEglise: true,
  }, period);
  assert.deepEqual({ ...noChurchChosen }, {
    inLoyaltyCohort: true,
    isFidelized: true,
    convertedFromOtherChurch: false,
  });

  const converted = evaluateMonthlyLoyaltyGuest({
    localChurch: true,
    choisiNotreEglise: true,
  }, period);
  assert.deepEqual({ ...converted }, {
    inLoyaltyCohort: true,
    isFidelized: true,
    convertedFromOtherChurch: true,
  });

  const otherChurchVisitor = evaluateMonthlyLoyaltyGuest({
    localChurch: true,
    choisiNotreEglise: false,
    estRevenuCulte: true,
  }, period);
  assert.deepEqual({ ...otherChurchVisitor }, {
    inLoyaltyCohort: false,
    isFidelized: false,
    convertedFromOtherChurch: false,
  });
});

test("the pastoral ratio uses one denominator and never counts a guest twice", () => {
  const rows = [
    ...Array(24).fill({ localChurch: false, suiviTermine: true, choisiNotreEglise: true }),
    ...Array(36).fill({ localChurch: false, estRevenuCulte: true }),
    ...Array(5).fill({ localChurch: true, choisiNotreEglise: true }),
    ...Array(35).fill({ localChurch: true, estRevenuCulte: true }),
  ].map(guest => evaluateMonthlyLoyaltyGuest(guest, period));
  assert.equal(rows.filter(row => row.inLoyaltyCohort).length, 65);
  assert.equal(rows.filter(row => row.isFidelized).length, 29);
  assert.ok(rows.every(row => !row.isFidelized || row.inLoyaltyCohort));
});

test("dashboard, export and slides share the eligible denominator and French decimal rounding", () => {
  const counts = monthlyLoyalty({ loyaltyEligible: 65, withoutLocalChurch: 60, fidelizedWithoutLocalChurch: 29 });
  assert.equal(counts.eligible, 65);
  assert.match(formatLoyaltyRate(counts.fidelized, counts.eligible), /^44,6\s%$/);
  assert.equal(formatLoyaltyRate(0, 0), "—");
  assert.equal(monthlyLoyalty({ withoutLocalChurch: 60, fidelizedWithoutLocalChurch: 0 }).eligible, 60);
});

test("PIN-protected counselor follow-up portal and migration wire up cleanly", () => {
  const migration = fs.readFileSync(
    new URL("../supabase/migrations/202612210001_followup_workspace_and_local_church_choice.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /ADD COLUMN IF NOT EXISTS choisi_notre_eglise BOOLEAN/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.counselor_followup_links/i);
  assert.match(migration, /create_counselor_followup_link/);
  assert.match(migration, /set_counselor_followup_link_access/);
  assert.match(migration, /get_counselor_followup_portal/);
  assert.match(migration, /update_counselor_followup_guest/);
  assert.doesNotMatch(migration, /expires_at\s+TIMESTAMPTZ|expires_at\s*>/);

  const portal = fs.readFileSync(
    new URL("../components/experience/PublicFollowupShare.tsx", import.meta.url),
    "utf8"
  );
  assert.match(portal, /\/api\/followup-portal/);
  assert.match(portal, /formatChosenLocalChurchQuestion/);
  assert.match(portal, /Suivi et accompagnement/);
  assert.match(portal, /Parcours et commentaires/);

  const apiRoute = fs.readFileSync(
    new URL("../app/api/followup-portal/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(apiRoute, /timingSafeEqual/);
  assert.match(apiRoute, /counselor_followup_links/);
  assert.match(apiRoute, /choisi_notre_eglise/);
});

test("pending contact counts never double-count guests whose call already succeeded", () => {
  const affectation = fs.readFileSync(new URL("../app/dashboard/affectation/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(affectation, /g\.statutAffectation === 'en_attente_contact' \|\| !g\.appelAbouti/);

  const dash = fs.readFileSync(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dash, /guest\.statut_affectation === "en_attente_contact" \|\| !guest\.appel_abouti/);

  const auth = fs.readFileSync(new URL("../app/actions/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /rawStatut === "en_attente_contact" \|\| !guest\.appel_abouti/);
});
