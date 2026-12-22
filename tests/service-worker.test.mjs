import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
function worker(overrides = {}) {
  const handlers = {};
  vm.runInNewContext(source, {
    URL, console,
    self: {
      location: { origin: 'https://poimen.test' },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      ...overrides.self,
    },
    caches: overrides.caches,
    fetch: overrides.fetch,
  });
  return handlers;
}

test('refresh never serves application scripts, styles, pages or data from the PWA cache', () => {
  const handlers = worker();
  for (const path of ['/_next/static/chunks/app.js', '/_next/static/css/app.css', '/dashboard', '/dashboard?_rsc=123', '/api/session', '/api/version', '/manifest.webmanifest', 'https://example.com/brand/icon-192.png']) {
    handlers.fetch({
      request: { method: 'GET', mode: path === '/dashboard' ? 'navigate' : 'cors', url: new URL(path, 'https://poimen.test').href },
      respondWith() { assert.fail(`Unexpected interception: ${path}`); },
    });
  }
});

test('old icon URLs are revalidated online and use the newest saved copy offline', async () => {
  let online = true;
  const saved = new Map([['/brand/icon-192.png', new Response('old')]]);
  const handlers = worker({
    caches: { open: async () => ({
      match: key => saved.get(key)?.clone(),
      put: (key, response) => saved.set(key, response),
    }) },
    fetch: async (_request, options) => {
      assert.equal(options.cache, 'no-cache');
      if (!online) throw new Error('offline');
      return new Response('new');
    },
  });
  const read = async url => {
    let response;
    handlers.fetch({
      request: { method: 'GET', mode: 'cors', url: 'https://poimen.test/brand/icon-192.png' + url },
      respondWith(promise) { response = promise; },
    });
    return (await response).text();
  };
  assert.equal(await read('?v=celadon1'), 'new');
  online = false;
  assert.equal(await read(''), 'new');
  assert.equal(saved.size, 1);
});

test('the icon remains available even when caching is disabled', async () => {
  const handlers = worker({
    caches: { open: async () => { throw new Error('storage unavailable'); } },
    fetch: async () => new Response('online'),
  });
  let response;
  handlers.fetch({
    request: { method: 'GET', mode: 'cors', url: 'https://poimen.test/brand/icon-512.png' },
    respondWith(promise) { response = promise; },
  });
  assert.equal(await (await response).text(), 'online');
});

test('activation deletes obsolete Poimen caches and preserves unrelated caches', async () => {
  const deleted = [];
  let claimed = false;
  const handlers = worker({
    caches: { keys: async () => ['poimen-v1', 'poimen-v2', 'poimen-v3', 'poimen-brand', 'poimen-drafts', 'other-app'], delete: async key => deleted.push(key) },
    self: { clients: { claim: async () => { claimed = true; } } },
  });
  let done;
  handlers.activate({ waitUntil: promise => { done = promise; } });
  await done;
  assert.deepEqual(deleted, ['poimen-v1', 'poimen-v2', 'poimen-v3']);
  assert.equal(claimed, true);
});

test('a failed branding precache does not prevent the fixed worker from activating', async () => {
  let skipped = false;
  const handlers = worker({
    caches: { open: async () => ({ addAll: async () => { throw new Error('offline'); } }) },
    self: { skipWaiting: async () => { skipped = true; } },
  });
  let done;
  handlers.install({ waitUntil: promise => { done = promise; } });
  await done;
  assert.equal(skipped, true);
});
