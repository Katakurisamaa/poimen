import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadUsefulLinks() {
  const source = fs.readFileSync(new URL("../lib/useful-links.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports });
  return module.exports;
}

const ul = loadUsefulLinks();

test("DEFAULT_CHURCH_USEFUL_LINKS provides the 5 tailored church slots", () => {
  const labels = [...ul.DEFAULT_CHURCH_USEFUL_LINKS].map(item => item.label);
  assert.deepEqual(labels, [
    "Salon Lounge",
    "Inscriptions au PCNC en ligne",
    "Rendez-vous pastoraux",
    "Baptême",
    "Je désire servir",
  ]);
});

test("normalizeUsefulUrl auto-prepends https and blocks unsafe protocols", () => {
  assert.equal(ul.normalizeUsefulUrl("https://poimen-seven.vercel.app/i/abc"), "https://poimen-seven.vercel.app/i/abc");
  assert.equal(ul.normalizeUsefulUrl("forms.gle/xyz123"), "https://forms.gle/xyz123");
  assert.equal(ul.normalizeUsefulUrl("  http://example.org/test  "), "http://example.org/test");
  assert.equal(ul.normalizeUsefulUrl("javascript:alert(1)"), "");
  assert.equal(ul.normalizeUsefulUrl("data:text/html,hi"), "");
  assert.equal(ul.normalizeUsefulUrl("not a url"), "");
  assert.equal(ul.normalizeUsefulUrl(""), "");
});

test("sanitizeCustomUsefulLinks trims, deduplicates ids and cleans invalid URLs", () => {
  const sanitized = [...ul.sanitizeCustomUsefulLinks([
    { id: "pcnc", label: "  PCNC  ", url: "forms.gle/pcnc", audience: "guests" },
    { id: "pcnc", label: "Service", url: "javascript:void(0)", audience: "team" },
    { id: "empty-label", label: "   ", url: "https://example.com", audience: "guests" },
  ])];
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].id, "pcnc");
  assert.equal(sanitized[0].label, "PCNC");
  assert.equal(sanitized[0].url, "https://forms.gle/pcnc");
  assert.equal(sanitized[0].audience, "guests");
  assert.equal(sanitized[1].id, "link-2");
  assert.equal(sanitized[1].url, "");
  assert.equal(sanitized[1].audience, "team");
});

test("buildUsefulLinksWhatsAppMessage formats clean WhatsApp bold headings and skips empty URLs", () => {
  const msg = ul.buildUsefulLinksWhatsAppMessage({
    churchName: "ICC Charleroi",
    items: [
      { id: "1", label: "Fichier invités", url: "https://poimen-seven.vercel.app/i/rMgogNY9TJmLMhxF_tSI4A", audience: "guests" },
      { id: "2", label: "Salon Lounge", url: "", audience: "guests" },
      { id: "3", label: "*Baptême*", url: "https://forms.gle/bapteme", audience: "guests", note: "Session mars" },
    ],
  });

  assert.equal(
    msg,
    [
      "📌 *LIENS UTILES — ICC CHARLEROI*",
      "",
      "🔹 *Fichier invités*\nhttps://poimen-seven.vercel.app/i/rMgogNY9TJmLMhxF_tSI4A",
      "",
      "🔹 *Baptême*\nhttps://forms.gle/bapteme\n_Session mars_",
      "",
      "_Demeurez abondamment bénis ✨_",
    ].join("\n")
  );

  assert.equal(ul.buildUsefulLinksWhatsAppMessage({ churchName: "ICC", items: [] }), "");
});
