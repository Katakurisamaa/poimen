import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, globals) {
  const { outputText } = ts.transpileModule(fs.readFileSync(new URL("../" + path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, Response, ...globals });
  return exports;
}

const process = { env: { POIMEN_BUILD_ID: "2vK1ciGi4MMm" } };
const updates = load("lib/pwa-updates.ts", { process });

test("independent compilations share the Next build id and revalidate the installation files", async () => {
  function compile(buildId) {
    const config = load("next.config.ts", {}).default;
    const webpack = { DefinePlugin: class {
      constructor(definitions) { this.version = JSON.parse(definitions["process.env.POIMEN_BUILD_ID"]); }
    } };
    return config.webpack({ plugins: [] }, { webpack, buildId, dev: false }).plugins[0].version;
  }
  const id = "2vK1ciGi4MMmWp8u61FKi";
  assert.equal(compile(id), compile(id));
  assert.equal(compile(id), updates.installedVersion);
  assert.notEqual(compile(id), compile("another-build-47e0"));
  const rules = await load("next.config.ts", {}).default.headers();
  for (const source of ["/sw.js", "/manifest.webmanifest", "/brand/:path*", "/apple-icon.png", "/icon.svg", "/favicon.ico"]) {
    const headers = rules.find(rule => rule.source === source).headers;
    assert.match(headers.find(h => h.key === "Cache-Control").value, /no-store|no-cache/);
  }
});

test("the public version endpoint returns only the client release and forbids caching", async () => {
  const { GET } = load("app/api/version/route.ts", {
    require(name) { assert.equal(name, "@/lib/pwa-updates"); return updates; },
  });
  const response = GET();
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), { version: process.env.POIMEN_BUILD_ID });
});

test("checking for a new build bypasses the HTTP cache and refuses invalid or offline responses", async () => {
  let response = Response.json({ version: "abc123456789" });
  const { fetchLatestVersion } = load("lib/pwa-updates.ts", {
    process,
    fetch: async (url, options) => {
      assert.equal(url, "/api/version");
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      if (!response) throw new Error("offline");
      return response;
    },
  });
  const signal = new AbortController().signal;
  assert.equal(await fetchLatestVersion(signal), "abc123456789");
  for (response of [Response.json({}), Response.json({ version: " " }), new Response("error", { status: 500 }), null]) {
    await assert.rejects(fetchLatestVersion(signal));
  }
});

test("postponing is temporary and limited to the version shown", () => {
  const deferred = { version: "v1", at: Date.now() };
  assert.ok(updates.isPostponed("v1", deferred));
  assert.equal(updates.isPostponed("v2", deferred), false);
  assert.equal(updates.isPostponed("v1", { ...deferred, at: Date.now() - 4 * 3600000 }), false);
  assert.equal(updates.isPostponed("v1", null), false);
});

test("the update prompt stays out of meetings and training sessions", () => {
  for (const path of ["/visio", "/dashboard/visio", "/formation", "/visio/"]) {
    assert.equal(updates.isCallPage(path), true);
  }
  assert.equal(updates.isCallPage("/dashboard/profil"), false);
});
