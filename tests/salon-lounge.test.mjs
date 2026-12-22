import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadSalonLounge() {
  const source = fs.readFileSync(new URL("../lib/salon-lounge.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports });
  return module.exports;
}

const sl = loadSalonLounge();

const VALID_SAMPLE = {
  receptionDate: "2026-12-20",
  arrivalPeriod: "Novembre 2026",
  leaderFirstName: "Samuel",
  partnerCounselorFirstName: "Inès",
  memberFullName: "Marc Dupont",
  memberPhone: "+32 470 11 22 33",
  pcncStatus: "Souhaite s'inscrire",
  impactGroupsInterest: "Oui",
  pastoralAppointment: "Oui",
  lifeGroupVisit: "Pas pour l'instant",
  partnerAccompaniment: "Oui",
  desireToServe: "Oui",
  serviceDepartment: "Accueil",
  interests: "Musique et lecture",
  exchangeComment: "Très ouvert à l'intégration",
};

test("validateSalonLoungeForm validates all 12 required fields and normalizes apostrophes", () => {
  assert.equal(sl.validateSalonLoungeForm(VALID_SAMPLE), null);
  const clean = sl.sanitizeSalonLoungeForm(VALID_SAMPLE);
  assert.equal(clean.pcncStatus, "Souhaite s’inscrire");
  assert.equal(clean.lifeGroupVisit, "Pas pour l’instant");

  const missingMember = sl.validateSalonLoungeForm({ ...VALID_SAMPLE, memberFullName: "   " });
  assert.equal(missingMember?.field, "memberFullName");

  const invalidPcnc = sl.validateSalonLoungeForm({ ...VALID_SAMPLE, pcncStatus: "Option inconnue" });
  assert.equal(invalidPcnc?.field, "pcncStatus");
});

test("summarizeSalonLoungeEntries and filterSalonLoungeEntries aggregate accurately", () => {
  const entries = [
    { id: "1", churchId: "c1", createdAt: "2026-12-20T12:00:00Z", ...sl.sanitizeSalonLoungeForm(VALID_SAMPLE) },
    {
      id: "2",
      churchId: "c1",
      createdAt: "2026-11-10T12:00:00Z",
      ...sl.sanitizeSalonLoungeForm({
        ...VALID_SAMPLE,
        receptionDate: "2026-11-10",
        memberFullName: "Sarah Martin",
        pastoralAppointment: "Déjà reçu",
        desireToServe: "Non",
        serviceDepartment: "",
        lifeGroupVisit: "Oui",
        pcncStatus: "Déjà fait",
      }),
    },
  ];

  const stats = sl.summarizeSalonLoungeEntries(entries);
  assert.equal(stats.total, 2);
  assert.equal(stats.actionable, 2);
  assert.equal(stats.rdvPastoral, 1);
  assert.equal(stats.serve, 1);
  assert.equal(stats.vieVisit, 1);
  assert.equal(stats.pcncToEnroll, 1);

  assert.equal([...sl.filterSalonLoungeEntries(entries, { tag: "vie_visit" })].length, 1);
  assert.equal([...sl.filterSalonLoungeEntries(entries, { month: "2026-12" })].length, 1);
  assert.equal([...sl.filterSalonLoungeEntries(entries, { query: "accueil" })].length, 1);
  assert.equal([...sl.filterSalonLoungeEntries(entries, { leader: "Samuel", desireToServe: "Oui" })].length, 1);
  assert.equal([...sl.filterSalonLoungeEntries(entries, { sort: "name_asc" })][0].memberFullName, "Marc Dupont");

  const dist = [...sl.countDistribution(entries, e => e.desireToServe, sl.SALON_LOUNGE_SERVE_OPTIONS)];
  assert.equal(dist.find(d => d.label === "Oui")?.pct, 50);
  assert.equal(dist.find(d => d.label === "Non")?.pct, 50);

  const summaryText = sl.formatSalonLoungeSummaryText(entries[0], "ICC Charleroi");
  assert.ok(summaryText.includes("FICHE SALON LOUNGE — ICC CHARLEROI"));
  assert.ok(summaryText.includes("Marc Dupont"));
});

test("buildSalonLoungeCsv sanitizes spreadsheet formula prefixes and emits semicolon CSV", () => {
  const entry = {
    id: "1",
    churchId: "c1",
    createdAt: "2026-12-20T12:00:00Z",
    ...sl.sanitizeSalonLoungeForm({ ...VALID_SAMPLE, exchangeComment: "=HYPERLINK(1)" }),
  };
  const csv = sl.buildSalonLoungeCsv([entry]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("\"'=HYPERLINK(1)\""));
  assert.ok(csv.includes("\"Marc Dupont\""));
});
