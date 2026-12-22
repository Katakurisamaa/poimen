import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = process.cwd();

function loadModule(relPath) {
  const fullPath = path.join(root, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fullPath,
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      throw new Error(`Unexpected import ${id}`);
    },
  });
  return mod.exports;
}

const queue = loadModule("lib/followup-queue.ts");

function baseGuest(overrides = {}) {
  return {
    statutAffectation: "en_attente_contact",
    motifRetrait: null,
    suiviTermine: false,
    appelAbouti: false,
    retryOn: null,
    neDecrochePas: false,
    fauxNumero: false,
    raisonEchec: "",
    ...overrides,
  };
}

test("followupQueue partitions guests into 4 strictly disjoint stages", () => {
  const today = "2026-12-21";
  const cases = [
    [baseGuest(), "pending"],
    [baseGuest({ neDecrochePas: true }), "retry"],
    [baseGuest({ fauxNumero: true }), "pending"], // faux numéro cannot be "À recontacter"; it belongs in Sans suite -> completed
    [baseGuest({ statutAffectation: "sans_suite", motifRetrait: "faux_numero", fauxNumero: true }), "completed"],
    [baseGuest({ raisonEchec: "Répondeur" }), "retry"],
    [baseGuest({ retryOn: "2026-12-24" }), "retry"], // uncontacted + future retry -> À relancer
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve" }), "active"],
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", toContactAgain: true }), "pending"], // En suivi explicitly queued back to "À contacter"
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", toContactAgain: true, retryOn: "2026-12-24" }), "pending"], // queued to contact takes precedence over future reminder
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", toContactAgain: true, retryOn: "2026-12-21" }), "retry"], // due retry still wins
    [baseGuest({ statutAffectation: "sans_suite", motifRetrait: "suivi_termine", suiviTermine: true, toContactAgain: true }), "completed"], // closed wins over toContactAgain
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", retryOn: "2026-12-24" }), "active"], // contacted + future reminder -> stays En suivi until due
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", retryOn: "2026-12-21" }), "retry"], // contacted + due today -> À relancer
    [baseGuest({ appelAbouti: true, statutAffectation: "conserve", retryOn: "2026-12-19" }), "retry"], // contacted + overdue -> À relancer
    [baseGuest({ statutAffectation: "sans_suite", motifRetrait: "suivi_termine", suiviTermine: true }), "completed"],
    [baseGuest({ statutAffectation: "sans_suite", motifRetrait: "autre_eglise" }), "completed"],
    [baseGuest({ statutAffectation: "sans_suite", motifRetrait: "demenagement", retryOn: "2026-12-19" }), "completed"], // closed wins over overdue reminder
  ];

  for (const [guest, expected] of cases) {
    assert.equal(queue.followupQueue(guest, today), expected);
  }
});

test("readRetryDay, setRetryDay, and replaceFollowupNote preserve technical tags safely", () => {
  const initial = "[CHOISI_NOTRE_EGLISE] [HOTE_CDM: Paul] Très bon premier échange.";
  const withAttempt = queue.setRetryDay(initial, "2026-12-24", new Date("2026-12-21T18:00:00Z"));
  assert.equal(queue.readRetryDay(withAttempt, false), "2026-12-24");
  assert.equal(queue.readRetryDay(withAttempt, true), "2026-12-24");

  const updatedNote = queue.replaceFollowupNote(withAttempt, "Nouveau commentaire propre.");
  assert.match(updatedNote, /\[RAPPEL:2026-12-24\]/);
  assert.match(updatedNote, /\[TENTATIVE:2026-12-21T18:00:00\.000Z\]/);
  assert.match(updatedNote, /\[CHOISI_NOTRE_EGLISE\]/);
  assert.match(updatedNote, /\[HOTE_CDM: Paul\]/);
  assert.match(updatedNote, /Nouveau commentaire propre\./);

  const cleared = queue.setRetryDay(updatedNote, null);
  assert.equal(queue.readRetryDay(cleared, true), null);
  // Still unreached with [TENTATIVE:2026-12-21T18:00:00Z] implies default +3 days
  assert.equal(queue.readRetryDay(cleared, false), "2026-12-24");
});

test("dueToday includes brand-new contacts and due retries, excluding future retries and closed dossiers", () => {
  const today = "2026-12-21";
  assert.equal(queue.dueToday(baseGuest(), today), true);
  assert.equal(queue.dueToday(baseGuest({ retryOn: "2026-12-21" }), today), true);
  assert.equal(queue.dueToday(baseGuest({ retryOn: "2026-12-24" }), today), false);
  assert.equal(queue.dueToday(baseGuest({ appelAbouti: true, retryOn: "2026-12-21" }), today), true);
  assert.equal(queue.dueToday(baseGuest({ appelAbouti: true, retryOn: "2026-12-24" }), today), false);
  assert.equal(queue.dueToday(baseGuest({ appelAbouti: true, statutAffectation: "conserve", toContactAgain: true }), today), true);
  assert.equal(queue.dueToday(baseGuest({ statutAffectation: "sans_suite", motifRetrait: "autre_eglise" }), today), false);
});

test("setToContactMarker, hasToContactMarker and replaceFollowupNote round-trip cleanly", () => {
  const base = "[CHOISI_NOTRE_EGLISE] Suivi mensuel ok.";
  const marked = queue.setToContactMarker(base, true);
  assert.equal(queue.hasToContactMarker(marked), true);
  const edited = queue.replaceFollowupNote(marked, "À rappeler cette semaine.");
  assert.equal(queue.hasToContactMarker(edited), true);
  assert.match(edited, /\[CHOISI_NOTRE_EGLISE\]/);
  assert.match(edited, /À rappeler cette semaine\./);
  const cleared = queue.setToContactMarker(edited, false);
  assert.equal(queue.hasToContactMarker(cleared), false);
  assert.match(cleared, /\[CHOISI_NOTRE_EGLISE\]/);
});
