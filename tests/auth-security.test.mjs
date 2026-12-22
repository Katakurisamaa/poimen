import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const churchId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const contextId = '33333333-3333-4333-8333-333333333333';

function load(file, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const fixtureModule = { exports: {} };
  vm.runInNewContext(code, {
    module: fixtureModule, exports: fixtureModule.exports, console,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-only' } },
    require(name) {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected import ${name}`);
    },
  }, { filename: file });
  return fixtureModule.exports;
}

function harness({ user = null, tokenUser = null, sessionResult = () => ({ data: null }), serviceResult = () => ({ data: null }), users = [] } = {}) {
  const calls = [];
  function client(kind, resolve, boundToken = null) {
    function buildQuery(query) {
      const chain = {};
      for (const method of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'is', 'ilike', 'order', 'limit', 'range']) {
        chain[method] = (...args) => {
          if (['insert', 'update', 'upsert', 'delete'].includes(method)) { query.op = method; query.payload = args[0]; }
          else if (method !== 'select') query.filters.push([method, ...args]);
          return chain;
        };
      }
      const finish = () => { calls.push(query); return resolve(query); };
      chain.single = chain.maybeSingle = async () => finish();
      chain.then = (yes, no) => Promise.resolve(finish()).then(yes, no);
      return chain;
    }
    return {
      auth: {
        getUser: async (jwt) => {
          if (jwt || boundToken) {
            return { data: { user: tokenUser }, error: tokenUser ? null : { message: 'invalid jwt' } };
          }
          return { data: { user }, error: null };
        },
        admin: {
          listUsers: async () => ({ data: { users }, error: null }),
          createUser: async () => { throw new Error('Unexpected account creation'); },
          updateUserById: async () => { throw new Error('Password reset forbidden'); },
        },
      },
      from(table) {
        return buildQuery({ kind, table, op: 'select', filters: [] });
      },
      rpc(table, payload) {
        return buildQuery({ kind, table, op: 'rpc', payload, filters: [] });
      },
    };
  }
  const session = client('session', sessionResult);
  const service = client('service', serviceResult);
  let privilegedClients = 0;
  const actions = load('app/actions/auth.ts', {
    'node:crypto': crypto,
    '@supabase/supabase-js': { createClient: () => { privilegedClients++; return service; } },
    '@/lib/supabase-server': { createClient: async (accessToken) => accessToken ? client('token-session', sessionResult, accessToken) : session },
    '@/lib/auth-contexts': load('lib/auth-contexts.ts'),
    '@/lib/security-validation': load('lib/security-validation.ts'),
    '@/lib/default-disciple-families': load('lib/default-disciple-families.ts'),
    '@/lib/assignment-history': load('lib/assignment-history.ts'),
    '@/lib/guest-loyalty': load('lib/guest-loyalty.ts'),
    '@/lib/useful-links': load('lib/useful-links.ts'),
    '@/lib/salon-lounge': load('lib/salon-lounge.ts'),
  });
  return { actions, calls, privilegedClients: () => privilegedClients };
}

test('anonymous calls cannot reach privileged data or create an account', async () => {
  const h = harness();
  for (const result of [
    await h.actions.listIntegrationTeam(churchId),
    await h.actions.adminSignUp('person@example.com', 'shared-code'),
    await h.actions.createFamilyUserContext({ userId, familyId: churchId }),
    await h.actions.listIntegrationAssignmentHistory({ churchId, scope: 'mine', fromDate: '2026-12-10', throughDate: '2026-12-10' }),
  ]) assert.equal(result.success, false);
  assert.equal(h.privilegedClients(), 0);
});

test('assignment history uses the signed-in actor and protects team access', async () => {
  const member = { role: 'integration_conseiller', active: true };
  const h = harness({
    user: { id: userId, email: 'person@example.com' },
    sessionResult: () => ({ data: [member] }),
    serviceResult: q => ({ data: q.op === 'rpc' ? [] : [member] }),
  });
  const params = { churchId, fromDate: '2026-12-09', throughDate: '2026-12-10' };
  assert.equal((await h.actions.listIntegrationAssignmentHistory({ ...params, scope: 'mine', actorId: contextId })).success, true);
  assert.equal(h.calls.find(q => q.op === 'rpc').payload.p_actor_id, userId);
  assert.equal((await h.actions.listIntegrationAssignmentHistory({ ...params, scope: 'team' })).success, false);
  assert.equal(h.calls.filter(q => q.op === 'rpc').length, 1);
  member.metadata = { can_dispatch_all: true };
  assert.equal((await h.actions.listIntegrationAssignmentHistory({ ...params, scope: 'team' })).success, true);
  assert.equal(h.calls.filter(q => q.op === 'rpc').at(-1).payload.p_actor_id, null);
});

test('saving an assignment passes the authenticated operator to the database', async () => {
  const member = { role: 'integration_responsable', active: true };
  const h = harness({
    user: { id: userId, email: 'manager@example.com' },
    sessionResult: () => ({ data: [member] }),
    serviceResult: q => ({ data: q.op === 'rpc' ? '2026-12-10T18:00:00Z' : q.table === 'user_contexts' ? [member] : null }),
  });
  const result = await h.actions.assignCounselorToGuest({ churchId, guestId: contextId, counselorId: userId });
  assert.equal(result.success, true);
  assert.equal(result.assignedAt, '2026-12-10T18:00:00Z');
  const call = h.calls.find(q => q.table === 'save_integration_assignment');
  assert.equal(call.payload.p_actor_id, userId);
  assert.equal(call.payload.p_guest_id, contextId);
  assert.equal(call.payload.p_church_id, churchId);
});

test('a legacy assignment update that changes no guest is not reported as saved', async () => {
  const member = { role: 'integration_responsable', active: true };
  const h = harness({
    user: { id: userId, email: 'manager@example.com' },
    sessionResult: () => ({ data: [member] }),
    serviceResult: q => q.op === 'rpc'
      ? { data: null, error: { code: 'PGRST202' } }
      : { data: q.table === 'user_contexts' ? [member] : null },
  });
  const result = await h.actions.assignCounselorToGuest({ churchId, guestId: contextId, counselorId: userId });
  assert.equal(result.success, false);
  assert.ok(h.calls.some(q => q.table === 'invites' && q.op === 'update'));
  assert.ok(!h.calls.some(q => q.table === 'notifications' && q.op === 'insert'));
});

test('getIntegrationDropdownList fetches integration team for login dropdown', async () => {
  const h = harness({
    serviceResult: q => ({
      data: q.table === 'churches'
        ? { id: churchId, name: 'Eglise Test', integration_email: 'head@example.com', integration_first_name: 'Head', integration_last_name: 'Leader', archived: false }
        : q.table === 'user_contexts'
        ? [{ email: 'counselor@example.com', display_name: 'Counselor Name', role: 'integration_conseiller' }]
        : []
    })
  });
  const res = await h.actions.getIntegrationDropdownList(churchId);
  assert.equal(res.success, true);
  assert.equal(res.list.length, 2);
  assert.equal(res.list[0].role, 'integration_responsable');
  assert.equal(res.list[1].role, 'integration_conseiller');
});

test('getFamilyLeadersList fetches family leaders for login dropdown', async () => {
  const h = harness({
    serviceResult: q => ({
      data: q.table === 'bergeries'
        ? { id: churchId, name: 'Famille Test', creator_email: 'leader@example.com', creator_first_name: 'Test', creator_last_name: 'Leader', creator_role: 'Berger', archived: false }
        : q.table === 'members'
        ? [{ id: userId, email: 'second@example.com', civility: 'M.', first_name: 'Second', last_name: 'Leader', status: 'Second du berger' }]
        : null
    })
  });
  const res = await h.actions.getFamilyLeadersList(churchId);
  assert.equal(res.success, true);
  assert.equal(res.leaders.length, 2);
  assert.equal(res.leaders[0].status, 'Berger');
  assert.equal(res.leaders[1].status, 'Second du berger');
});

test('a revoked context overrides a stale manager profile', async () => {
  const h = harness({ user: { id: userId, email: 'manager@example.com' }, sessionResult: q => ({
    data: q.table === 'user_contexts' ? [{ role: 'integration_responsable', active: false }]
      : { role: 'integration_responsable', church_id: churchId, active: true },
  }) });
  const result = await h.actions.deactivateIntegrationTeamMember({ churchId, userId });
  assert.equal(result.success, false);
  assert.equal(h.privilegedClients(), 0);
});

test('adding an existing account preserves its password', async () => {
  const h = harness({
    user: { id: userId, email: 'minkojunior400@gmail.com' },
    users: [{ id: userId, email: 'member@example.com' }],
    serviceResult: q => ({ data: q.table === 'profiles' ? { active: true } : null, error: null }),
  });
  const result = await h.actions.createIntegrationTeamMember({ churchId, firstName: 'Test', lastName: 'Member', email: 'member@example.com', accessCode: 'ignored', role: 'integration_conseiller' });
  assert.equal(result.success, true);
  assert.equal(result.requiresPrimaryPassword, true);
  assert.ok(h.calls.some(q => q.table === 'user_contexts' && q.op === 'insert'));
});

test('editing a foreign context is rejected before mutation', async () => {
  const h = harness({ user: { id: userId, email: 'minkojunior400@gmail.com' } });
  const result = await h.actions.updateIntegrationTeamMember({ churchId, userId, contextId, firstName: 'Test', lastName: 'Member', email: 'member@example.com', role: 'integration_second' });
  assert.equal(result.success, false);
  assert.ok(h.calls.every(q => q.op === 'select'));
  const lookup = h.calls.find(q => q.table === 'user_contexts');
  for (const [field, value] of [['id', contextId], ['user_id', userId], ['church_id', churchId], ['context_type', 'integration']]) {
    assert.ok(lookup.filters.some(f => f[0] === 'eq' && f[1] === field && f[2] === value));
  }
});

test('family context cannot be granted to another identity', async () => {
  const h = harness({ user: { id: userId, email: 'person@example.com' } });
  const result = await h.actions.createFamilyUserContext({ userId: contextId, familyId: churchId, role: 'super_admin' });
  assert.equal(result.success, false);
  assert.equal(h.privilegedClients(), 0);
});

test('leader status is an allowlist, not a substring match', () => {
  const { isFamilyLeader, isUuid } = load('lib/security-validation.ts');
  assert.equal(isFamilyLeader('second du berger'), true);
  assert.equal(isFamilyLeader('not-a-berger'), false);
  assert.equal(isFamilyLeader('super_admin'), false);
  assert.equal(isUuid('../other-tenant'), false);
});

test('central administrator identity cannot be provisioned through team management', async () => {
  const h = harness({ user: { id: userId, email: 'manager@example.com' }, sessionResult: () => ({ data: [{ role: 'integration_responsable', active: true }] }) });
  const result = await h.actions.createIntegrationTeamMember({ churchId, firstName: 'Test', lastName: 'Admin', email: 'minkojunior400@gmail.com', accessCode: 'not-a-real-password', role: 'integration_second' });
  assert.equal(result.success, false);
  assert.ok(h.calls.every(q => q.op === 'select'));
});

test('missing authorization table fails closed', async () => {
  const h = harness({ user: { id: userId, email: 'manager@example.com' }, sessionResult: () => ({ data: null, error: { message: 'table missing' } }) });
  assert.equal((await h.actions.listIntegrationTeam(churchId)).success, false);
  assert.equal(h.privilegedClients(), 0);
});

test('verified accessToken fallback works when SSR cookies are absent and rejects forged tokens', async () => {
  const rejected = harness({ user: null, tokenUser: null });
  assert.equal((await rejected.actions.listIntegrationTeam(churchId, 'forged-token-12345678901234567890')).success, false);
  assert.equal((await rejected.actions.getIntegrationMonthlySummary(churchId, 'forged-token-12345678901234567890')).success, false);
  assert.equal(rejected.privilegedClients(), 0);

  const member = { role: 'integration_responsable', active: true };
  const verified = harness({
    user: null,
    tokenUser: { id: userId, email: 'manager@example.com' },
    sessionResult: () => ({ data: [member] }),
    serviceResult: q => ({ data: q.table === 'user_contexts' ? [{ id: contextId, user_id: userId, email: 'manager@example.com', role: 'integration_responsable', display_name: 'Manager Test', active: true }] : [] }),
  });
  const res = await verified.actions.listIntegrationTeam(churchId, 'verified-jwt-12345678901234567890');
  assert.equal(res.success, true);
  assert.equal(res.team.length, 1);
});

test('monthly summary separates returns from loyalty and includes eligible transfers once', async () => {
  const { loyaltyWindow } = load('lib/guest-loyalty.ts');
  const attendance = Object.fromEntries(loyaltyWindow().sundays.slice(0, 4).map(day => [day, true]));
  const rows = [
    { est_revenu_culte: true },
    { attendance },
    { local_church: true, choisi_notre_eglise: true, attendance },
    { local_church: true, est_revenu_culte: true },
    { commentaire_suivi: '[MOTIF_RETRAIT:suivi_termine]', statut_affectation: 'sans_suite' },
    { commentaire_suivi: '[CHOISI_NOTRE_EGLISE]' },
  ].map(row => ({ arrival_date: '2020-01-05', local_church: false, ...row }));
  const h = harness({
    user: { id: userId, email: 'manager@example.com' },
    sessionResult: () => ({ data: [{ role: 'integration_responsable', active: true }] }),
    serviceResult: q => ({ data: q.table === 'invites' ? rows : [] }),
  });
  const report = await h.actions.getIntegrationMonthlySummary(churchId);
  assert.equal(report.success, true, report.error);
  const [month] = report.months;
  assert.equal(month.month, '2020-01');
  assert.equal(month.guestsReceived, 6);
  assert.equal(month.withoutLocalChurch, 4);
  assert.equal(month.chosenLocalChurch, 2);
  assert.equal(month.loyaltyEligible, 5);
  assert.equal(month.returnedToChurch, 4);
  assert.equal(month.fidelizedWithoutLocalChurch, 4);
});

test('rotating PIN updates only pin_salt and pin_hash while preserving permanent share_token', async () => {
  const existingFollowup = {
    id: 'row-followup-1',
    created_at: '2026-12-20T10:00:00Z',
    revoked_at: null,
    last_used_at: null,
    token_hash: 'existing-hash',
    share_token: 'PERMANENT_FOLLOWUP_TOK',
  };
  const existingService = {
    id: 'row-service-1',
    created_at: '2026-12-20T10:00:00Z',
    revoked_at: null,
    last_used_at: null,
    pin_hash: 'old-pin-hash',
    token_hash: 'existing-service-hash',
    share_token: 'PERMANENT_SERVICE_TOK',
  };

  const h = harness({
    user: { id: userId, email: 'manager@example.com' },
    sessionResult: () => ({ data: [{ role: 'integration_responsable', active: true }] }),
    serviceResult: q => {
      if (q.op === 'select' && q.table === 'counselor_followup_links') return { data: existingFollowup, error: null };
      if (q.op === 'select' && q.table === 'integration_service_links') return { data: existingService, error: null };
      return { data: null, error: null };
    },
  });

  const fRes = await h.actions.updateCounselorFollowupPinAction({ churchId, pinCode: '4829' });
  assert.equal(fRes.success, true);
  assert.equal(fRes.token, 'PERMANENT_FOLLOWUP_TOK');
  assert.equal(fRes.updatedPinOnly, true);

  const sRes = await h.actions.updateServiceSharePinAction({ churchId, pinCode: '7391' });
  assert.equal(sRes.success, true);
  assert.equal(sRes.token, 'PERMANENT_SERVICE_TOK');
  assert.equal(sRes.updatedPinOnly, true);

  const updates = h.calls.filter(c => c.op === 'update');
  assert.equal(updates.length, 2);
  for (const u of updates) {
    assert.ok('pin_salt' in u.payload && 'pin_hash' in u.payload);
    assert.equal('token_hash' in u.payload, false);
    assert.equal('share_token' in u.payload, false);
  }
});

test('anonymous calls cannot access useful links hub or rotate PINs', async () => {
  const h = harness();
  for (const res of [
    await h.actions.getUsefulLinksHubDataAction(churchId),
    await h.actions.saveChurchUsefulLinksAction({ churchId, items: [] }),
    await h.actions.updateCounselorFollowupPinAction({ churchId, pinCode: '1234' }),
    await h.actions.updateServiceSharePinAction({ churchId, pinCode: '1234' }),
    await h.actions.listSalonLoungeEntriesAction(churchId),
    await h.actions.saveSalonLoungeEntryAction({ churchId, data: {} }),
    await h.actions.deleteSalonLoungeEntryAction({ churchId, entryId: contextId }),
  ]) {
    assert.equal(res.success, false);
  }
  assert.equal(h.privilegedClients(), 0);
});
