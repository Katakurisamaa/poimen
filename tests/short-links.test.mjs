import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadShortLinks() {
  const source = fs.readFileSync(new URL("../lib/short-links.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module,
    exports: module.exports,
    Buffer,
    URLSearchParams,
    btoa,
    atob,
  });
  return module.exports;
}

const sl = loadShortLinks();

test("encodeUuidShort and decodeUuidShort round-trip 128-bit UUIDs losslessly in 22 chars", () => {
  const samples = [
    "550e8400-e29b-41d4-a716-446655440000",
    "00000000-0000-0000-0000-000000000000",
    "ffffffff-ffff-ffff-ffff-ffffffffffff",
    "9a3f1e2c-84b7-4d05-9c1a-77b80e6257df",
  ];
  for (const uuid of samples) {
    const short = sl.encodeUuidShort(uuid);
    assert.equal(short.length, 22);
    assert.match(short, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(sl.decodeUuidShort(short), uuid);
    assert.equal(sl.decodeUuidShort(uuid.toUpperCase()), uuid);
  }
  assert.equal(sl.encodeUuidShort("guest-123"), "guest-123");
  assert.equal(sl.decodeUuidShort("guest-123"), "guest-123");
});

test("all Poimen share link builders produce minimal 1-letter paths", () => {
  const origin = "https://poimen.app";
  const uuid = "550e8400-e29b-41d4-a716-446655440000";
  const shortUuid = sl.encodeUuidShort(uuid);

  assert.equal(sl.shortInviteUrl(uuid, origin), `https://poimen.app/i/${shortUuid}`);
  assert.equal(sl.shortSalonLoungeUrl(uuid, origin), `https://poimen.app/l/${shortUuid}`);
  assert.equal(sl.shortCellulesUrl(origin), "https://poimen.app/c");
  assert.equal(sl.shortCellulesUrl(origin, "CHAR01"), "https://poimen.app/c/CHAR01");
  assert.equal(sl.shortCellulesLoginUrl(origin), "https://poimen.app/c/in");
  assert.equal(sl.shortChurchSetupUrl("abc123", origin), "https://poimen.app/e/abc123");
  assert.equal(sl.shortServicePortalUrl("tok", "planning", origin), "https://poimen.app/p#tok");
  assert.equal(sl.shortServicePortalUrl("tok", "positionnement", origin), "https://poimen.app/p?pos#tok");
  assert.equal(sl.shortServicePortalUrl("tok", "cr_culte", origin), "https://poimen.app/p?cr#tok");
  assert.equal(sl.shortFollowupPortalUrl("tok", origin), "https://poimen.app/s#tok");
  assert.equal(sl.shortGuestFollowupUrl(uuid, origin), `https://poimen.app/g/${shortUuid}`);
  assert.equal(sl.shortGuestFollowupUrl(undefined, origin), "https://poimen.app/g");
  assert.equal(sl.shortVisioUrl("salle-icc", { origin }), "https://poimen.app/v/salle-icc");
  assert.equal(sl.shortTrainingUrl("salle-icc", uuid, origin, true), `https://poimen.app/q/salle-icc/${shortUuid}?p=1`);
});
