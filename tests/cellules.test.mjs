import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const churchId = '11111111-1111-4111-8111-111111111111';
const cellAId = '22222222-2222-4222-8222-222222222222';
const cellBId = '33333333-3333-4333-8333-333333333333';
const memberId = '44444444-4444-4444-8444-444444444444';
const meetingId = '55555555-5555-4555-8555-555555555555';
const staffId = '66666666-6666-4666-8666-666666666666';
const pilotUserId = '77777777-7777-4777-8777-777777777777';
const copilotUserId = '88888888-8888-4888-8888-888888888888';
const inviteId = '99999999-9999-4999-8999-999999999999';
const publicCode = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function loadTs(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    console,
    crypto: globalThis.crypto,
    URLSearchParams,
    Intl,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-only' } },
    require(name) {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected import ${name} in ${file}`);
    },
  }, { filename: file });
  return mod.exports;
}

const cellulesLogin = loadTs('lib/cellules-login.ts');
const cellulesProximity = loadTs('lib/cellules-proximity.ts');
const cellulesHelpers = loadTs('lib/cellules-helpers.ts');
const authContexts = loadTs('lib/auth-contexts.ts');

test('cell attendance reports keep Brussels dates, pending statuses and cancelled meetings distinct', () => {
  assert.equal(cellulesHelpers.currentCellThursday(new Date('2026-11-29T23:30:00Z')), '2026-12-03');
  const cells = [{ id: 'one', name: 'Oliviers' }, { id: 'two', name: 'Sources' }];
  const members = [
    { id: 'a', cell_id: 'one', status: 'active', joined_at: '2026-11-25T23:15:00Z' },
    { id: 'b', cell_id: 'one', status: 'active', joined_at: '2026-11-26T23:15:00Z' },
    { id: 'c', cell_id: 'one', status: 'inactive', joined_at: '2026-11-01T10:00:00Z', reviewed_at: '2026-11-27T10:00:00Z' },
    { id: 'd', cell_id: 'one', status: 'active', joined_at: '2026-11-01T10:00:00Z' },
    { id: 'e', cell_id: 'one', status: 'active', joined_at: '2026-11-01T10:00:00Z' },
    { id: 'f', cell_id: 'two', status: 'active', joined_at: '2026-11-01T10:00:00Z' },
  ];
  const meetings = [{ id: 'x', cell_id: 'one', meeting_date: '2026-11-26', held: true }, { id: 'y', cell_id: 'two', meeting_date: '2026-11-26', held: false }];
  const rows = [
    { meeting_id: 'x', member_id: 'a', status: 'present' },
    { meeting_id: 'x', member_id: 'b', status: 'not_reported' },
    { meeting_id: 'x', member_id: 'c', status: 'excused' },
    { meeting_id: 'x', member_id: 'e', status: 'absent' },
    { meeting_id: 'y', member_id: 'f', status: 'present' },
  ];
  const week = cellulesHelpers.computeCellAttendanceReport(cells, members, meetings, rows, 'week', '2026-11-26');
  assert.equal(week.totals.members, 5);
  assert.equal(week.totals.present, 1);
  assert.equal(week.totals.pending, 1);
  assert.equal(week.totals.excused, 1);
  assert.equal(week.totals.cancelled, 1);
  assert.equal(cellulesHelpers.cellPresenceRate(week.totals), 50);
  assert.equal(week.arrivals.find(entry => entry.id === 'a').date, '2026-11-26');
  assert.equal(week.arrivals.find(entry => entry.id === 'b').date, '2026-11-27');
  assert.equal(cellulesHelpers.computeCellAttendanceReport(cells, members, meetings, rows, 'year', '2026-12-01').trend[0].date, '2026-11');
});

function createActionsHarness({
  user = null,
  serviceResult = () => ({ data: null, error: null }),
  authUsersById = {},
  authListUsers = [],
  onUpdatePassword = null,
} = {}) {
  const calls = [];
  let privilegedClients = 0;

  function makeClient(kind, resolve) {
    return {
      auth: {
        getUser: async () => ({ data: { user }, error: null }),
        admin: {
          listUsers: async () => ({ data: { users: authListUsers }, error: null }),
          getUserById: async (id) => ({ data: { user: authUsersById[id] || null }, error: null }),
          createUser: async () => { throw new Error('Unexpected createUser'); },
          updateUserById: async (id, payload) => {
            if (onUpdatePassword) return onUpdatePassword(id, payload);
            calls.push({ kind, op: 'auth_update', id, payload });
            return { data: { user: authUsersById[id] || null }, error: null };
          },
          deleteUser: async () => ({ data: null, error: null }),
        },
      },
      from(table) {
        const query = { kind, table, op: 'select', filters: [] };
        const chain = {};
        for (const method of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'is', 'not', 'or', 'order', 'limit']) {
          chain[method] = (...args) => {
            if (['insert', 'update', 'upsert', 'delete'].includes(method)) {
              query.op = method;
              query.payload = args[0];
              query.options = args[1];
            } else if (method !== 'select') {
              query.filters.push([method, ...args]);
            }
            return chain;
          };
        }
        const finish = () => {
          calls.push(query);
          return resolve(query);
        };
        chain.single = chain.maybeSingle = async () => finish();
        chain.then = (yes, no) => Promise.resolve(finish()).then(yes, no);
        return chain;
      },
    };
  }

  const session = makeClient('session', () => ({ data: null, error: null }));
  const service = makeClient('service', serviceResult);

  const actions = loadTs('app/actions/cellules.ts', {
    '@supabase/supabase-js': {
      createClient: () => {
        privilegedClients++;
        return service;
      },
    },
    '@/lib/supabase-server': { createClient: async () => session },
    '@/lib/belgian-locality': { belgianLocality: () => null },
    '@/lib/cellules-login': cellulesLogin,
    '@/lib/auth-contexts': authContexts,
    '@/lib/cellules-helpers': cellulesHelpers,
  });

  return { actions, calls, privilegedClients: () => privilegedClients };
}

/* ─── 1. Unit tests for pure modules ─── */

test('cellulesAuthEmail generates stable isolated email normalized by case and spaces', () => {
  const a = cellulesLogin.cellulesAuthEmail('  Pilote.Test@Example.COM ');
  const b = cellulesLogin.cellulesAuthEmail('pilote.test@example.com');
  const c = cellulesLogin.cellulesAuthEmail('autre@example.com');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^cellules-[0-9a-z]+@auth\.poimen\.app$/);
});

test('rankedCells sorts by distance and places unknown coordinates last', () => {
  const brussels = { latitude: 50.85, longitude: 4.35 };
  const ranked = cellulesProximity.rankedCells([
    { name: 'Sans GPS', latitude: null, longitude: null },
    { name: 'Liège', latitude: 50.63, longitude: 5.57 },
    { name: 'Ixelles', latitude: 50.83, longitude: 4.37 },
    { name: 'Namur', latitude: 50.47, longitude: 4.87 },
  ], brussels);
  assert.deepEqual(ranked.map(c => c.name), ['Ixelles', 'Namur', 'Liège', 'Sans GPS']);
  assert.ok(ranked[0].distance < 5);
  assert.equal(ranked[3].distance, null);
});

test('addressMatches deduplicates points and ignores malformed GeoJSON', () => {
  const matches = cellulesProximity.addressMatches([
    null,
    { geometry: { type: 'LineString', coordinates: [4.35, 50.85] } },
    { geometry: { type: 'Point', coordinates: [4.35, 50.85] }, properties: { street: 'Rue Neuve', postcode: '1000', city: 'Bruxelles' } },
    { geometry: { type: 'Point', coordinates: [4.35, 50.85] }, properties: { street: 'Rue Neuve', postcode: '1000', city: 'Bruxelles' } },
  ]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].latitude, 50.85);
});

test('normalizeCellPhone handles Belgian, French and international formats', () => {
  assert.equal(cellulesHelpers.normalizeCellPhone('0470 12 34 56'), '32470123456');
  assert.equal(cellulesHelpers.normalizeCellPhone('+32 470-12-34-56'), '32470123456');
  assert.equal(cellulesHelpers.normalizeCellPhone('0032 470 12 34 56'), '32470123456');
  assert.equal(cellulesHelpers.normalizeCellPhone('06 12 34 56 78'), '33612345678');
  const wa = cellulesHelpers.buildCellWhatsAppUrl('0470 12 34 56', 'Bonjour!');
  assert.equal(wa, 'https://wa.me/32470123456?text=Bonjour!');
});

test('generateSecureCellPassword meets 12+ length and character diversity requirements', () => {
  const pwd = cellulesHelpers.generateSecureCellPassword(14);
  assert.equal(pwd.length, 14);
  assert.match(pwd, /[A-Z]/);
  assert.match(pwd, /[a-z]/);
  assert.match(pwd, /[0-9]/);
  assert.match(pwd, /[!@#$%&*\-_+?]/);
});

test('computeRollingAttendanceRate excludes unheld meetings and handles rolling window', () => {
  const meetings = [
    { id: 'm1', cell_id: cellAId, meeting_date: '2026-11-12', held: true },
    { id: 'm2', cell_id: cellAId, meeting_date: '2026-11-05', held: false }, // cancelled!
    { id: 'm3', cell_id: cellAId, meeting_date: '2026-10-29', held: true },
  ];
  const attendance = [
    { meeting_id: 'm1', member_id: 'p1', status: 'present' },
    { meeting_id: 'm1', member_id: 'p2', status: 'absent' },
    { meeting_id: 'm2', member_id: 'p1', status: 'absent' }, // ignored because held=false
    { meeting_id: 'm3', member_id: 'p1', status: 'present' },
    { meeting_id: 'm3', member_id: 'p2', status: 'present' },
  ];
  const res = cellulesHelpers.computeRollingAttendanceRate(meetings, attendance, { lastNHeld: 4 });
  assert.equal(res.meetingCount, 2);
  assert.equal(res.presentCount, 3);
  assert.equal(res.reportedCount, 4);
  assert.equal(res.rate, 75);
});

test('computeMembersToContact ignores cancelled Thursdays and tracks recent follow-ups', () => {
  const members = [
    { id: 'p1', cell_id: cellAId, first_name: 'Alice', last_name: 'A', status: 'active' },
    { id: 'p2', cell_id: cellAId, first_name: 'Bob', last_name: 'B', status: 'active', last_followup_at: '2026-11-14T10:00:00Z', last_followup_note: 'En déplacement' },
    { id: 'p3', cell_id: cellAId, first_name: 'Claire', last_name: 'C', status: 'active', comments: '[RELANCE:2026-11-15] Va mieux' },
  ];
  const meetings = [
    { id: 'm1', cell_id: cellAId, meeting_date: '2026-11-12', held: true },
    { id: 'm2', cell_id: cellAId, meeting_date: '2026-11-05', held: false },
    { id: 'm3', cell_id: cellAId, meeting_date: '2026-10-29', held: true },
  ];
  const attendance = [
    { meeting_id: 'm1', member_id: 'p1', status: 'absent' },
    { meeting_id: 'm3', member_id: 'p1', status: 'absent' },
    { meeting_id: 'm1', member_id: 'p2', status: 'absent' },
    { meeting_id: 'm3', member_id: 'p2', status: 'absent' },
    { meeting_id: 'm1', member_id: 'p3', status: 'absent' },
    { meeting_id: 'm3', member_id: 'p3', status: 'absent' },
  ];
  const list = cellulesHelpers.computeMembersToContact(members, meetings, attendance);
  assert.equal(list.length, 3);
  // Uncontacted member comes first
  assert.equal(list[0].member.id, 'p1');
  assert.equal(list[0].followedUpRecently, false);
  // Contacted via column & fallback comment
  assert.equal(list.find(x => x.member.id === 'p2').followedUpRecently, true);
  assert.equal(list.find(x => x.member.id === 'p3').followedUpRecently, true);
});

test('computeCellHealth detects multiplication readiness, overdue requests, missing pilot and missing GPS', () => {
  const now = new Date('2026-11-19T12:00:00Z');
  const cell = { id: cellAId, name: 'Espérance', city: 'Namur', latitude: null, longitude: null, target_capacity: 2 };
  const members = [
    { id: '1', cell_id: cellAId, status: 'active' },
    { id: '2', cell_id: cellAId, status: 'active' },
    { id: '3', cell_id: cellAId, status: 'pending', requested_at: '2026-11-10T10:00:00Z' },
  ];
  const health = cellulesHelpers.computeCellHealth(cell, members, [], [], [], now);
  assert.equal(health.readyToMultiply, true);
  assert.equal(health.hasPilot, false);
  assert.equal(health.hasCoordinates, false);
  assert.equal(health.overduePendingCount, 1);
  const keys = health.alerts.map(a => a.key);
  assert.ok(keys.includes('no_pilot'));
  assert.ok(keys.includes('overdue'));
  assert.ok(keys.includes('no_gps'));
  assert.ok(keys.includes('multiply'));
});

test('computeMonthlyReport and buildCsvReport aggregate visitors and prevent CSV formula injection', () => {
  const cells = [{ id: cellAId, name: '=HYPERLINK("bad")', city: 'Bruxelles', target_capacity: 12 }];
  const members = [
    { id: 'm1', cell_id: cellAId, status: 'active', requested_at: '2026-11-02T10:00:00Z', reviewed_at: '2026-11-03T10:00:00Z', joined_at: '2026-11-03T10:00:00Z' },
  ];
  const meetings = [
    { id: 'mt1', cell_id: cellAId, meeting_date: '2026-11-05', held: true, visitor_count: 3 },
    { id: 'mt2', cell_id: cellAId, meeting_date: '2026-11-12', held: false, visitor_count: 5 },
  ];
  const attendance = [{ meeting_id: 'mt1', member_id: 'm1', status: 'present' }];
  const report = cellulesHelpers.computeMonthlyReport(cells, members, meetings, attendance, '2026-11');
  assert.equal(report.totals.heldMeetings, 1);
  assert.equal(report.totals.cancelledMeetings, 1);
  assert.equal(report.totals.totalVisitors, 3);
  assert.equal(report.totals.conversionRate, 100);
  assert.equal(report.totals.avgResponseHours, 24);

  const csv = cellulesHelpers.buildCsvReport(['Cellule'], [['=HYPERLINK("bad")']]);
  assert.ok(csv.includes("'=HYPERLINK("));
});

/* ─── 2. Security & server-action behavioral tests ─── */

test('anonymous calls are rejected before creating a privileged service client', async () => {
  const h = createActionsHarness({ user: null });
  for (const res of [
    await h.actions.listCelluleWorkspace(churchId),
    await h.actions.removeHouseCellStaff(churchId, cellAId, staffId),
    await h.actions.resetHouseCellStaffPassword(churchId, cellAId, staffId, 'SuperSecurePass123!'),
    await h.actions.bulkUpdateHouseCellAttendance(churchId, cellAId, meetingId, [{ memberId, status: 'present' }]),
    await h.actions.referGuestToHouseCell(churchId, inviteId, cellAId),
  ]) {
    assert.equal(res.success, false);
  }
  assert.equal(h.privilegedClients(), 0);
});

test('updateHouseCellMember preserves existing comments when comments field is omitted', async () => {
  const h = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-abc@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') return { data: [{ cell_id: cellAId, role: 'pilote', active: true }], error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') {
        return {
          data: {
            id: memberId, church_id: churchId, cell_id: cellAId,
            first_name: 'Jean', last_name: 'Dupont', email: 'jean@example.com', phone: '0470112233',
            status: 'pending', comments: 'Note importante à garder !', source: 'added_by_pilot',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const res = await h.actions.updateHouseCellMember(churchId, cellAId, memberId, { status: 'active' });
  assert.equal(res.success, true);
  const updateCall = h.calls.find(c => c.table === 'house_cell_members' && c.op === 'update');
  assert.ok(updateCall);
  assert.equal('comments' in updateCall.payload, false, 'comments must NOT be overwritten when omitted');
});

test('updateHouseCellMember performs a real transfer to target cell and notifies its team', async () => {
  const h = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-abc@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') {
        const isTargetLookup = q.filters.some(f => f[0] === 'or');
        return { data: isTargetLookup ? [{ user_id: copilotUserId }] : [{ cell_id: cellAId, role: 'pilote', active: true }], error: null };
      }
      if (q.table === 'house_cells') return { data: { id: cellBId, name: 'Cellule Sud' }, error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') {
        const isDupCheck = q.filters.some(f => f[0] === 'in' && f[1] === 'status');
        if (isDupCheck) return { data: [], error: null };
        return {
          data: {
            id: memberId, church_id: churchId, cell_id: cellAId,
            first_name: 'Sarah', last_name: 'Martin', email: 'sarah@example.com', phone: null,
            status: 'pending', comments: 'Habite au sud', source: 'cell_qr',
          },
          error: null,
        };
      }
      if (q.table === 'house_cell_members' && q.op === 'insert') return { data: { id: 'new-member-id' }, error: null };
      return { data: null, error: null };
    },
  });

  const res = await h.actions.updateHouseCellMember(churchId, cellAId, memberId, {
    status: 'transferred',
    reason: 'Plus proche de Cellule Sud',
    targetCellId: cellBId,
  });
  assert.equal(res.success, true);
  assert.equal(res.transferredToName, 'Cellule Sud');
  const inserted = h.calls.find(c => c.table === 'house_cell_members' && c.op === 'insert');
  assert.ok(inserted);
  assert.equal(inserted.payload.cell_id, cellBId);
  assert.equal(inserted.payload.status, 'pending');
  const notif = h.calls.find(c => c.table === 'notifications' && c.op === 'insert');
  assert.ok(notif);
  assert.equal(notif.payload[0].user_id, copilotUserId);
});

test('createHouseCellRequest blocks duplicate phone numbers even without email', async () => {
  const h = createActionsHarness({
    serviceResult: q => {
      if (q.table === 'house_cells') return { data: { id: cellAId, church_id: churchId, name: 'Cellule Centre' }, error: null };
      if (q.table === 'house_cell_staff') return { data: [{ id: staffId }], error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') {
        return { data: [{ id: memberId, email: null, phone: '+32 470 12 34 56' }], error: null };
      }
      return { data: null, error: null };
    },
  });
  const res = await h.actions.createHouseCellRequest({
    publicCode,
    firstName: 'Marc',
    lastName: 'L',
    phone: '0470123456',
    consent: true,
  });
  assert.equal(res.success, false);
  assert.match(res.error, /téléphone/i);
  assert.ok(!h.calls.some(c => c.table === 'house_cell_members' && c.op === 'insert'));
});

test('resetHouseCellStaffPassword refuses non-cellules accounts and updates valid cellules accounts', async () => {
  // 1. Refuse primary Poimén account (isolation guarantee)
  const hBlocked = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-pilot@auth.poimen.app' },
    authUsersById: {
      [copilotUserId]: { id: copilotUserId, email: 'real.person@gmail.com', user_metadata: { context_type: 'integration' } },
    },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') {
        const isTarget = q.filters.some(f => f[0] === 'eq' && f[1] === 'id');
        return {
          data: isTarget
            ? { id: staffId, user_id: copilotUserId, role: 'copilote', cell_id: cellAId, church_id: churchId, active: true }
            : [{ cell_id: cellAId, role: 'pilote', active: true }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const blocked = await hBlocked.actions.resetHouseCellStaffPassword(churchId, cellAId, staffId, 'StrongPass1234!');
  assert.equal(blocked.success, false);
  assert.ok(!hBlocked.calls.some(c => c.op === 'auth_update'));

  // 2. Allow valid cellules account
  const hAllowed = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-pilot@auth.poimen.app' },
    authUsersById: {
      [copilotUserId]: { id: copilotUserId, email: 'cellules-xyz@auth.poimen.app', user_metadata: { context_type: 'cellules' } },
    },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') {
        const isTarget = q.filters.some(f => f[0] === 'eq' && f[1] === 'id');
        return {
          data: isTarget
            ? { id: staffId, user_id: copilotUserId, role: 'copilote', cell_id: cellAId, church_id: churchId, active: true }
            : [{ cell_id: cellAId, role: 'pilote', active: true }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const ok = await hAllowed.actions.resetHouseCellStaffPassword(churchId, cellAId, staffId, 'StrongPass1234!');
  assert.equal(ok.success, true);
  assert.ok(hAllowed.calls.some(c => c.op === 'auth_update' && c.id === copilotUserId));
});

test('removeHouseCellStaff forbids a copilot from removing a pilot', async () => {
  const h = createActionsHarness({
    user: { id: copilotUserId, email: 'cellules-cop@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') {
        const isTarget = q.filters.some(f => f[0] === 'eq' && f[1] === 'id');
        return {
          data: isTarget
            ? { id: staffId, user_id: pilotUserId, role: 'pilote', cell_id: cellAId, church_id: churchId, active: true }
            : [{ cell_id: cellAId, role: 'copilote', active: true }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const res = await h.actions.removeHouseCellStaff(churchId, cellAId, staffId);
  assert.equal(res.success, false);
  assert.ok(!h.calls.some(c => c.table === 'house_cell_staff' && c.op === 'update'));
});

test('bulkUpdateHouseCellAttendance validates cell ownership and performs a single batch upsert', async () => {
  const h = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-pilot@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') return { data: [{ cell_id: cellAId, role: 'pilote', active: true }], error: null };
      if (q.table === 'house_cell_meetings') return { data: { id: meetingId }, error: null };
      if (q.table === 'house_cell_members') return { data: [{ id: memberId }], error: null };
      return { data: null, error: null };
    },
  });
  const res = await h.actions.bulkUpdateHouseCellAttendance(churchId, cellAId, meetingId, [
    { memberId, status: 'present', comment: 'Arrivé à l’heure' },
  ]);
  assert.equal(res.success, true);
  const upserts = h.calls.filter(c => c.table === 'house_cell_attendance' && c.op === 'upsert');
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].payload.length, 1);
  assert.equal(upserts[0].payload[0].status, 'present');
});

test('referGuestToHouseCell bridges an Integration counselor to a House Cell pilot', async () => {
  const h = createActionsHarness({
    user: { id: copilotUserId, email: 'conseiller@example.com' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'integration_conseiller', church_id: churchId, active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'integration_conseiller', active: true }], error: null };
      if (q.table === 'invites' && q.op === 'select') {
        return {
          data: { id: inviteId, first_name: 'Lina', last_name: 'K', email: 'lina@example.com', phone: '0470998877', address: 'Ixelles', souhaite_etre_contacte: true },
          error: null,
        };
      }
      if (q.table === 'house_cells') return { data: { id: cellAId, name: 'Cellule Ixelles', church_id: churchId, active: true }, error: null };
      if (q.table === 'house_cell_staff') return { data: [{ id: staffId, user_id: pilotUserId }], error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') return { data: [], error: null };
      if (q.table === 'house_cell_members' && q.op === 'insert') return { data: { id: memberId }, error: null };
      return { data: null, error: null };
    },
  });

  const res = await h.actions.referGuestToHouseCell(churchId, inviteId, cellAId, 'Disponible jeudi soir');
  assert.equal(res.success, true);
  assert.equal(res.alreadyExists, false);
  assert.equal(res.cellName, 'Cellule Ixelles');
  const inserted = h.calls.find(c => c.table === 'house_cell_members' && c.op === 'insert');
  assert.ok(inserted);
  assert.equal(inserted.payload.source, 'integration');
  assert.equal(inserted.payload.source_invite_id, inviteId);
  const notif = h.calls.find(c => c.table === 'notifications' && c.op === 'insert');
  assert.ok(notif);
  assert.equal(notif.payload[0].user_id, pilotUserId);
});

test('referGuestToHouseCell optionally saves entered guest address onto invites and member comments', async () => {
  const h = createActionsHarness({
    user: { id: copilotUserId, email: 'conseiller@example.com' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'integration_conseiller', church_id: churchId, active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'integration_conseiller', active: true }], error: null };
      if (q.table === 'invites' && q.op === 'select') {
        return {
          data: { id: inviteId, first_name: 'Marie', last_name: 'M', email: 'marie@example.com', phone: '0470111222', address: '', souhaite_etre_contacte: true },
          error: null,
        };
      }
      if (q.table === 'house_cells') return { data: { id: cellAId, name: 'Cellule Anderlecht', church_id: churchId, active: true }, error: null };
      if (q.table === 'house_cell_staff') return { data: [{ id: staffId, user_id: pilotUserId }], error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') return { data: [], error: null };
      if (q.table === 'house_cell_members' && q.op === 'insert') return { data: { id: memberId }, error: null };
      return { data: null, error: null };
    },
  });

  const res = await h.actions.referGuestToHouseCell(churchId, inviteId, cellAId, '', {
    guestAddress: '1070 Anderlecht',
    saveAddressToGuest: true,
  });
  assert.equal(res.success, true);
  assert.equal(res.savedAddress, '1070 Anderlecht');
  const memberInsert = h.calls.find(c => c.table === 'house_cell_members' && c.op === 'insert');
  assert.match(memberInsert.payload.comments, /1070 Anderlecht/);
  const inviteUpdate = h.calls.find(c => c.table === 'invites' && c.op === 'update');
  assert.ok(inviteUpdate);
  assert.equal(inviteUpdate.payload.interet_cdm, true);
  assert.equal(inviteUpdate.payload.address, '1070 Anderlecht');
});

test('updateHouseCellAttendance automatically syncs CDM Thursday presence to Integration invites.attendance', async () => {
  const h = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-pilot@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') return { data: [{ cell_id: cellAId, role: 'pilote', active: true }], error: null };
      if (q.table === 'house_cell_meetings') return { data: { id: meetingId, meeting_date: '2026-11-19', held: true }, error: null };
      if (q.table === 'house_cell_members') {
        return { data: { id: memberId, email: 'lina@example.com', phone: '0470998877', source_invite_id: inviteId }, error: null };
      }
      if (q.table === 'invites' && q.op === 'select') {
        return {
          data: [{ id: inviteId, email: 'lina@example.com', phone: '0470998877', attendance: { '2026-11-15': true } }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const res = await h.actions.updateHouseCellAttendance(churchId, cellAId, meetingId, memberId, 'present', '');
  assert.equal(res.success, true);
  const invUpdate = h.calls.find(c => c.table === 'invites' && c.op === 'update');
  assert.ok(invUpdate, 'invites.attendance must be updated automatically');
  assert.deepEqual(JSON.parse(JSON.stringify(invUpdate.payload.attendance)), { '2026-11-15': true, '2026-11-19': true });
});

test('bulkUpdateHouseCellAttendance syncs phone-matched QR members and preserves untouched not_reported dates', async () => {
  const memberBId = '11111111-1111-4111-8111-111111111199';
  const inviteBId = '99999999-9999-4999-8999-999999999998';
  const h = createActionsHarness({
    user: { id: copilotUserId, email: 'cellules-cop@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') return { data: [{ cell_id: cellAId, role: 'copilote', active: true }], error: null };
      if (q.table === 'house_cell_meetings') return { data: { id: meetingId, meeting_date: '2026-11-19', held: true }, error: null };
      if (q.table === 'house_cell_members') {
        return {
          data: [
            { id: memberId, email: null, phone: '+32 470 99 88 77', source_invite_id: null },
            { id: memberBId, email: 'bob@example.com', phone: null, source_invite_id: inviteBId },
          ],
          error: null,
        };
      }
      if (q.table === 'house_cell_attendance' && q.op === 'select') {
        return { data: [{ member_id: memberBId, status: 'not_reported' }], error: null };
      }
      if (q.table === 'invites' && q.op === 'select') {
        return {
          data: [
            { id: inviteId, email: null, phone: '0470998877', attendance: {} },
            { id: inviteBId, email: 'bob@example.com', phone: null, attendance: { '2026-11-19': true } },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const res = await h.actions.bulkUpdateHouseCellAttendance(churchId, cellAId, meetingId, [
    { memberId, status: 'present' },
    { memberId: memberBId, status: 'not_reported' },
  ]);
  assert.equal(res.success, true);
  const invUpdates = h.calls.filter(c => c.table === 'invites' && c.op === 'update');
  assert.equal(invUpdates.length, 1, 'only the present member invite should be updated; untouched not_reported must be preserved');
  assert.deepEqual(JSON.parse(JSON.stringify(invUpdates[0].payload.attendance)), { '2026-11-19': true });
});

test('updateHouseCellMeeting clears synced Integration CDM attendance when a meeting is marked cancelled', async () => {
  const h = createActionsHarness({
    user: { id: pilotUserId, email: 'cellules-pilot@auth.poimen.app' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'pilote_cellules', active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'pilote_cellules', active: true }], error: null };
      if (q.table === 'house_cell_staff') return { data: [{ cell_id: cellAId, role: 'pilote', active: true }], error: null };
      if (q.table === 'house_cell_meetings' && q.op === 'update') {
        return { data: { id: meetingId, meeting_date: '2026-11-19', held: false }, error: null };
      }
      if (q.table === 'house_cell_attendance' && q.op === 'select') {
        return { data: [{ member_id: memberId }], error: null };
      }
      if (q.table === 'house_cell_members' && q.op === 'select') {
        return { data: [{ id: memberId, source_invite_id: inviteId, email: null, phone: null }], error: null };
      }
      if (q.table === 'invites' && q.op === 'select') {
        return { data: [{ id: inviteId, attendance: { '2026-11-19': true, '2026-11-15': true } }], error: null };
      }
      return { data: null, error: null };
    },
  });

  const res = await h.actions.updateHouseCellMeeting(churchId, cellAId, meetingId, { held: false });
  assert.equal(res.success, true);
  const invUpdate = h.calls.find(c => c.table === 'invites' && c.op === 'update');
  assert.ok(invUpdate);
  assert.deepEqual(JSON.parse(JSON.stringify(invUpdate.payload.attendance)), { '2026-11-19': false, '2026-11-15': true });
});

test('listGuestHouseCellReferrals matches by phone fallback, returns syncedAttendance and backfills invites.attendance', async () => {
  const h = createActionsHarness({
    user: { id: copilotUserId, email: 'conseiller@example.com' },
    serviceResult: q => {
      if (q.table === 'profiles') return { data: { role: 'integration_conseiller', church_id: churchId, active: true }, error: null };
      if (q.table === 'user_contexts') return { data: [{ role: 'integration_conseiller', active: true }], error: null };
      if (q.table === 'house_cell_members' && q.op === 'select') {
        return {
          data: [{
            id: memberId,
            source_invite_id: null,
            cell_id: cellAId,
            status: 'active',
            email: null,
            phone: '+32 470 99 88 77',
            house_cells: { name: 'Cellule Ixelles' },
          }],
          error: null,
        };
      }
      if (q.table === 'invites' && q.op === 'select') {
        return { data: [{ id: inviteId, email: null, phone: '0470 99 88 77', attendance: {} }], error: null };
      }
      if (q.table === 'house_cell_attendance' && q.op === 'select') {
        return { data: [{ member_id: memberId, meeting_id: meetingId }], error: null };
      }
      if (q.table === 'house_cell_meetings' && q.op === 'select') {
        return { data: [{ id: meetingId, meeting_date: '2026-11-19', held: true }], error: null };
      }
      return { data: null, error: null };
    },
  });

  const res = await h.actions.listGuestHouseCellReferrals(churchId);
  assert.equal(res.success, true);
  assert.equal(res.referrals[inviteId]?.cellName, 'Cellule Ixelles');
  assert.equal(res.referrals[inviteId]?.status, 'active');
  assert.deepEqual(JSON.parse(JSON.stringify(res.syncedAttendance[inviteId])), ['2026-11-19']);
  const backfill = h.calls.find(c => c.table === 'invites' && c.op === 'update');
  assert.ok(backfill);
  assert.deepEqual(JSON.parse(JSON.stringify(backfill.payload.attendance)), { '2026-11-19': true });
});
