import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTs(relPath, mocks = {}) {
  const source = fs.readFileSync(new URL("../" + relPath, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const module = { exports };
  const require = (spec) => {
    if (mocks[spec]) return mocks[spec];
    if (spec === "@/types/positionnement-integration") return loadTs("types/positionnement-integration.ts");
    throw new Error(`Unexpected require: ${spec}`);
  };
  vm.runInNewContext(outputText, { exports, module, require });
  return module.exports;
}

const sp = loadTs("lib/service-portal.ts");

test("memberMatchesText matches accent-insensitively on strict word boundaries", () => {
  assert.equal(sp.memberMatchesText("NADÈGE (Conseiller mobile)", "Nadege"), true);
  assert.equal(sp.memberMatchesText("BERTILLE + CHRISTIAN", "Christian"), true);
  assert.equal(sp.memberMatchesText("LÉANDRE (Accueil)", "Léa"), false);
  assert.equal(sp.memberMatchesText("/", "Inès"), false);
  assert.equal(sp.memberMatchesText("INÈS", "Ines"), true);
});

test("pickDefaultPlanningMonth selects current month, else earliest upcoming, else latest past", () => {
  assert.equal(
    sp.pickDefaultPlanningMonth([{ month_key: "2026-11" }, { month_key: "2026-12" }, { month_key: "2027-01" }], "2026-12-22"),
    "2026-12"
  );
  assert.equal(
    sp.pickDefaultPlanningMonth([{ month_key: "2026-11" }, { month_key: "2027-01" }, { month_key: "2027-02" }], "2026-12-22"),
    "2027-01"
  );
  assert.equal(
    sp.pickDefaultPlanningMonth([{ month_key: "2026-09" }, { month_key: "2026-11" }], "2026-12-22"),
    "2026-11"
  );
  assert.equal(
    sp.pickDefaultPlanningMonth([{ month_key: "__service_share_link__" }], "2026-12-22"),
    ""
  );
});

test("pickDefaultPositionnementDate selects nearest upcoming Sunday, else latest past Sunday", () => {
  assert.equal(
    sp.pickDefaultPositionnementDate([{ date_culte: "2026-12-20" }, { date_culte: "2026-12-27" }, { date_culte: "2027-01-03" }], "2026-12-22"),
    "2026-12-27"
  );
  assert.equal(
    sp.pickDefaultPositionnementDate([{ date_culte: "2026-12-13" }, { date_culte: "2026-12-20" }], "2026-12-22"),
    "2026-12-20"
  );
});

test("extractCounselorPlanningSlots finds all roles across weeks and flags observation members", () => {
  const planning = {
    church_id: "c1",
    month_key: "2026-12",
    globalObservationMembers: ["LAURISSA"],
    key_dates: { formationDate: "", reunionMensuelleDate: "", reunionMensuelleDetails: "" },
    guidelines: { backupNotice: "", cleaningNotice: "" },
    weeks: [
      {
        id: "w1",
        periode: "DU 07/12/26 AU 13/12/26",
        jeuneEtPriere: { lead: "LAURISSA", adjoint: "CHRISTIAN" },
        priereSamedi: { lead: "PHALONE", adjoint: "/" },
        priereMinisteres: { participants: "Tous", conducteur: "En Attente du PD", sousReserve: "" },
        serviceDimanche: {
          coordination: "PHALONE (Coordination)",
          fanionStatsAccueil: "CHRISTIAN",
          salonLoungeRestauration: "INGRID",
          conseillerMobile: "NADÈGE",
          accueil: "LAURISSA (ACCUEIL)",
        },
      },
    ],
  };

  const slots = sp.extractCounselorPlanningSlots(planning, "Laurissa");
  assert.equal(slots.length, 1);
  assert.equal(slots[0].roles.length, 2);
  assert.equal(slots[0].roles[0].label, "Jeûne & Prière · Lead");
  assert.equal(slots[0].roles[0].isObservation, false);
  assert.equal(slots[0].roles[1].label, "Culte · Accueil");
  assert.equal(slots[0].roles[1].isObservation, true);
});

test("extractCounselorPositionnementSlots detects coordinator and exact sanctuary seat", () => {
  const plan = {
    church_id: "c1",
    date_culte: "2026-12-27",
    coordination_generale: "PHALONE",
    cleaning_notice: "Nettoyage",
    seats: [
      { seatId: "C3", role: "Accueil", member: "PHALONE", isObservation: false },
      { seatId: "C3'", role: "Accueil", member: "LAURISSA", isObservation: true, mentorName: "Phalone" },
    ],
  };

  const phalone = sp.extractCounselorPositionnementSlots(plan, "Phalone");
  assert.equal(phalone.isCoordinator, true);
  assert.equal(phalone.seats.length, 1);
  assert.equal(phalone.seats[0].seatId, "C3");
  assert.match(phalone.seats[0].location.label, /Rangée B/i);

  const laurissa = sp.extractCounselorPositionnementSlots(plan, "Laurissa");
  assert.equal(laurissa.isCoordinator, false);
  assert.equal(laurissa.seats.length, 1);
  assert.equal(laurissa.seats[0].seatId, "C3'");
  assert.equal(laurissa.seats[0].isObservation, true);
});

test("collectUniqueCounselorNames deduplicates cleanly and excludes role keywords", () => {
  const names = sp.collectUniqueCounselorNames(
    [],
    [{
      church_id: "c1",
      date_culte: "2026-12-27",
      coordination_generale: "PHALONE (Coordination)",
      cleaning_notice: "",
      seats: [
        { seatId: "C1", role: "Accueil", member: "CHRISTIAN + Nadège" },
        { seatId: "C2", role: "Accueil", member: "NADEGE" },
      ],
    }],
    ["Inès", "Tous"]
  );
  assert.deepEqual([...names], ["Christian", "Inès", "Nadège", "Phalone"]);
});

test("formatCrCulteWhatsApp formats Sunday report totals and fallback slashes accurately", () => {
  const cr = {
    ...sp.emptyCrCulte("2026-12-27"),
    salle_reception: "Salle Principale",
    effectif_global: 12,
    avec_coordonnees: 9,
    adultes_hommes: 4,
    adultes_femmes: 6,
    ados: 2,
    enfants: 0,
    aps: 3,
    piliers_12: "2",
    sans_eglise_locale: 7,
    avec_eglise_locale: 5,
    autre_eglise_icc: "0",
    cadeaux_offerts: 10,
    salon_lounge_effectif: 8,
    bibles_distribuees: 3,
    cadeaux_recus: 8,
    souhait_pcnc: 4,
    souhait_suivi: 6,
    desir_servir: 2,
    rdv_pastoral: 1,
    cdm_souhait: 5,
  };
  const msg = sp.formatCrCulteWhatsApp(cr);
  assert.match(msg, /Dimanche 27\/12\/2026/);
  assert.match(msg, /Salle Principale/);
  assert.match(msg, /Adultes: \*10\*/);
  assert.match(msg, /Enfants : \*\/\*/);
  assert.match(msg, /Autre église ICC: \//);
  assert.match(msg, /CDM: \*5\*/);
});
