import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(name) {
  const source = fs.readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, URLSearchParams, require: name => load(name.replace('./', '')) });
  return module.exports;
}
const { getNavigation, isNavigationActive } = load('navigation');
const { summarizePerson } = load('person-summary');
const { buildAttendanceUpdate } = load('attendance');
const { getAssignmentPeriod, isAssignmentDate, markCurrentAssignments, sameAssignmentTimestamp } = load('assignment-history');
const { assignedCounselorId, resolveAssignedCounselor } = load('counselor-assignment');

test('assignment periods follow Brussels calendar days across midnight and year boundaries', () => {
  const localNewYear = new Date('2026-12-31T23:15:00Z');
  const windowFor = period => Object.values(getAssignmentPeriod(period, localNewYear));
  assert.deepEqual(windowFor('today'), ['2027-01-01', '2027-01-01']);
  assert.deepEqual(windowFor('yesterday'), ['2026-12-31', '2026-12-31']);
  assert.deepEqual(windowFor('fortnight'), ['2026-12-19', '2027-01-01']);
  assert.deepEqual(windowFor('month'), ['2026-12-03', '2027-01-01']);
  assert.equal(getAssignmentPeriod('today', new Date('2026-06-01T22:15:00Z')).fromDate, '2026-06-02');
  assert.equal(isAssignmentDate('2026-02-29'), false);
  assert.equal(isAssignmentDate('2028-02-29'), true);
});

test('a reassignment changes both counselor totals while retaining the old history entry', () => {
  const counselors = [
    { id: 'initial', display_name: 'Conseiller initial', email: '' },
    { id: 'ines', display_name: 'Inès', email: '' },
  ];
  const originalDate = '2026-12-10T09:00:00.001001+00:00';
  const reassignmentDate = '2026-12-10T09:00:00.001002+00:00';
  const guests = counselors.flatMap(counselor => Array.from({ length: counselor.id === 'initial' ? 17 : 12 }, (_, number) => ({
    id: `${counselor.id}-${number}`,
    assigned_to: counselor.id,
    responsible: counselor.display_name,
    assigned_at: originalDate,
    archived: false,
  })));
  const countGuests = rows => counselors.map(counselor => rows.filter(guest => assignedCounselorId(guest, counselors) === counselor.id).length);
  const history = guests.map(guest => ({ id: guest.id, guest_id: guest.id, counselor_id: guest.assigned_to, assigned_at: guest.assigned_at }));
  const transferred = { ...guests[0], assigned_to: 'ines', assigned_at: reassignmentDate };
  const after = [transferred, ...guests.slice(1)];

  assert.deepEqual(countGuests(guests), [17, 12]);
  assert.deepEqual(countGuests(after), [16, 13]);
  assert.equal(resolveAssignedCounselor(transferred, counselors).display_name, 'Inès');

  const transfer = { id: 'transfer', guest_id: transferred.id, counselor_id: 'ines', assigned_at: reassignmentDate };
  const journal = markCurrentAssignments([transfer, ...history], after);
  assert.equal(journal.length, 30);
  assert.equal(journal.find(entry => entry.id === transferred.id).is_current, false);
  const currentEntries = journal.filter(entry => entry.is_current);
  assert.equal(currentEntries.length, 29);
  assert.deepEqual(counselors.map(counselor => currentEntries.filter(entry => entry.counselor_id === counselor.id).length), [16, 13]);
});

test('assignment timestamp matching normalizes UTC formats and handles missing invite assigned_at', () => {
  assert.equal(sameAssignmentTimestamp('2026-12-10T09:00:00.123000+00:00', '2026-12-10T09:00:00.123Z'), true);
  assert.equal(sameAssignmentTimestamp('2026-12-10T10:00:00.123456+01:00', '2026-12-10T09:00:00.123456+00:00'), true);
  assert.equal(sameAssignmentTimestamp('2026-12-10T09:00:00.123456+00:00', '2026-12-10T09:00:00.123457+00:00'), false);

  const formatted = markCurrentAssignments(
    [
      { id: 'new', guest_id: 'g1', counselor_id: 'ines', assigned_at: '2026-12-10T09:00:00.123Z' },
      { id: 'old', guest_id: 'g1', counselor_id: 'initial', assigned_at: '2026-12-10T08:00:00.000Z' },
    ],
    [{ id: 'g1', assigned_to: 'ines', assigned_at: '2026-12-10T09:00:00.123000+00:00', archived: false }],
  );
  assert.deepEqual(formatted.map(e => [e.id, e.is_current]), [['new', true], ['old', false]]);

  const withoutInviteTimestamp = markCurrentAssignments(
    [
      { id: 'latest', guest_id: 'g2', counselor_id: 'ines', assigned_at: '2026-12-10T09:05:00+00:00' },
      { id: 'earlier-same', guest_id: 'g2', counselor_id: 'ines', assigned_at: '2026-12-10T08:05:00+00:00' },
    ],
    [{ id: 'g2', assigned_to: 'ines', assigned_at: null, archived: false }],
  );
  assert.deepEqual(withoutInviteTimestamp.map(e => [e.id, e.is_current]), [['latest', true], ['earlier-same', false]]);
});

test('legacy counselor names only identify an assignment when there is no profile ID and the name is unique', () => {
  const counselors = [{ id: 'a', display_name: 'Inès', email: '' }];
  assert.equal(assignedCounselorId({ assigned_to: 'missing-profile', responsible: 'Inès' }, counselors), 'missing-profile');
  assert.equal(resolveAssignedCounselor({ assigned_to: 'missing-profile', responsible: 'Inès' }, counselors).id, 'missing-profile');
  assert.equal(assignedCounselorId({ responsible: ' INÈS ' }, counselors), 'a');
  assert.equal(assignedCounselorId({ responsible: 'Inès' }, [...counselors, { id: 'b', display_name: 'Inès' }]), null);
});

test('role navigation keeps room for Plus and partitions integration into 5 drawers', () => {
  for (const role of ['berger', 'second_du_berger', 'responsable', 'brebi', 'conseiller', 'integration_responsable', 'integration_second', 'integration_conseiller']) {
    const nav = getNavigation({ role, hasFamily: !role.startsWith('integration_') });
    assert.ok(nav.primary.length <= 4, role);
    assert.ok([...nav.primary, ...nav.secondary].every(item => !item.href.includes('/admin')));
    if (role.startsWith('integration_')) {
      assert.equal(nav.primary.length + nav.secondary.length, 7, role);
      const reports = nav.primary.find(item => item.label === 'Rapports');
      assert.equal(reports?.href, ['integration_responsable', 'integration_second'].includes(role) ? '/dashboard/bilan-integration' : '/dashboard/cr-culte');
    }
  }
  assert.equal(getNavigation({ role: 'berger', hasFamily: false }).primary.length, 0);
});

test('active navigation distinguishes admin tabs and grouped people routes', () => {
  const admin = getNavigation({ role: 'super_admin', hasFamily: false, isSuperAdmin: true });
  assert.equal(admin.primary.filter(item => isNavigationActive(item, '/dashboard/admin', 'churches')).length, 1);
  const family = getNavigation({ role: 'berger', hasFamily: true });
  assert.equal(family.primary.filter(item => isNavigationActive(item, '/dashboard/invites', null)).length, 1);
  assert.equal(isNavigationActive(family.primary[0], '/dashboard/activities', null), false);
});

test('integration navigation maps every sub-route to one and only one drawer', () => {
  const { primary, secondary } = getNavigation({ role: 'integration_second', hasFamily: false });
  const links = [...primary, ...secondary];
  const expectDrawer = (route, label) => {
    const active = links.filter(item => isNavigationActive(item, route, null));
    assert.equal(active.length, 1, `expected single active drawer for ${route}`);
    assert.equal(active[0].label, label);
  };
  expectDrawer('/dashboard', 'Accueil');
  expectDrawer('/dashboard/affectation', 'Invités & Suivi');
  expectDrawer('/dashboard/invites', 'Invités & Suivi');
  expectDrawer('/dashboard/planning-integration', 'Culte & Équipe');
  expectDrawer('/dashboard/positionnement-integration', 'Culte & Équipe');
  expectDrawer('/dashboard/salon-lounge', 'Salon Lounge');
  expectDrawer('/dashboard/liens', 'Liens utiles');
  expectDrawer('/dashboard/equipe', 'Culte & Équipe');
  expectDrawer('/dashboard/visio', 'Culte & Équipe');
  expectDrawer('/dashboard/bilan-integration', 'Rapports');
  expectDrawer('/dashboard/cr-culte', 'Rapports');
  expectDrawer('/dashboard/rapports-integration', 'Rapports');
  expectDrawer('/dashboard/evangelisation', 'Évangélisation');
});

test('cellules navigation partitions workspace into 5 disjoint sidebar drawers', () => {
  for (const role of ['responsable_cellules', 'pilote_cellules']) {
    const nav = getNavigation({ role, hasFamily: false, isCellules: true });
    assert.equal(nav.primary.length, 4, role);
    assert.equal(nav.secondary.length, 1, role);
    const links = [...nav.primary, ...nav.secondary];
    const expectTab = (tab, label) => {
      const active = links.filter(item => isNavigationActive(item, '/dashboard/cellules', tab));
      assert.equal(active.length, 1, `expected single active drawer for tab=${tab}`);
      assert.equal(active[0].label, label);
    };
    expectTab(null, 'Accueil');
    expectTab('overview', 'Accueil');
    expectTab('cells', role === 'pilote_cellules' ? 'Ma cellule' : 'Cellules');
    expectTab('requests', 'Demandes');
    expectTab('attendance', role === 'pilote_cellules' ? 'Pointage' : 'Présences');
    expectTab('reports', 'Rapports');
    expectTab('report', 'Rapports');
  }
});

test('person summary preserves explicit absences, services and unknown statuses', () => {
  let attendance = buildAttendanceUpdate({}, 'culte', '2026-09-20', 'present', '', 'culte_1_2');
  attendance = buildAttendanceUpdate(attendance, 'culte', '2026-09-13', 'present', '', 'culte_2');
  attendance = buildAttendanceUpdate(attendance, 'culte', '2026-09-06', 'justified', 'Maladie');
  attendance = buildAttendanceUpdate(attendance, 'cdm', '2026-09-10', 'unjustified');
  attendance.culte['2026-08-30'] = false;
  const summary = summarizePerson({ attendance }, 'member');
  assert.equal(summary.events[0].status, 'Présent · Culte 1 & 2');
  assert.equal(summary.events[1].status, 'Présent · Culte 2');
  assert.equal(summary.events[2].status, 'Absence non justifiée');
  assert.equal(summary.events[3].reason, 'Maladie');
  assert.equal(summary.events[4].status, 'Non pointé');
  assert.equal(summary.eventCount, 5);
});

test('contact opt-out overrides suggested outreach and no history is invented', () => {
  const summary = summarizePerson({ souhaiteEtreContacte: false, phone: '+32 470 000 000' }, 'guest');
  assert.equal(summary.contactAllowed, false);
  assert.match(summary.nextAction, /ne souhaite pas/);
  assert.equal(summary.eventCount, 0);
  assert.equal(summary.steps.some(step => step.done), false);
});

test('fast check-in preserves mobile responsiveness without letter-wrapping names', () => {
  const css = fs.readFileSync(new URL('../components/activities/FastCheckIn.module.css', import.meta.url), 'utf8');
  const tsx = fs.readFileSync(new URL('../components/activities/FastCheckIn.tsx', import.meta.url), 'utf8');

  // Verify member name does not use 'overflow-wrap: anywhere' which breaks names letter-by-letter
  assert.ok(!css.includes('.memberInfo h3 { font-size: 14px; font-weight: 550; line-height: 1.35; overflow-wrap: anywhere; }'));
  assert.match(css, /\.memberInfo h3\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /\.memberInfo h3\s*\{[^}]*white-space:\s*nowrap/);

  // Verify Culte services include dual-service option 'culte_1_2'
  assert.match(tsx, /id:\s*"culte_1_2"/);
  assert.match(tsx, /short:\s*"C1\+2"/);

  // Verify mobile styles use structured memberHeader and memberActions
  assert.match(css, /\.memberHeader\s*\{/);
  assert.match(css, /\.absentButtonHeader\s*\{/);
  assert.match(css, /\.culteGroup\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*1fr\)/);
});

test('mobile footbar labels remain concise and dedicated across all workspaces', () => {
  const cases = [
    { role: 'super_admin', hasFamily: false, isSuperAdmin: true },
    { role: 'integration_responsable', hasFamily: false },
    { role: 'integration_second', hasFamily: false },
    { role: 'integration_conseiller', hasFamily: false },
    { role: 'responsable_cellules', hasFamily: false, isCellules: true },
    { role: 'pilote_cellules', hasFamily: false, isCellules: true },
    { role: 'berger', hasFamily: true, familyName: 'Famille de Noé' },
  ];
  for (const access of cases) {
    const { primary } = getNavigation(access);
    for (const item of primary) {
      const mobileLabel = item.shortLabel || item.label;
      assert.ok(mobileLabel.length <= 12, `mobile label "${mobileLabel}" too long for ${access.role}`);
    }
  }
  const sidebarTsx = fs.readFileSync(new URL('../components/layout/Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(sidebarTsx, /styles\.bottomNavLabel/);
});

test('downloadable PDF/PNG documents stay isolated from app dark mode', () => {
  const posCss = fs.readFileSync(new URL('../components/integration/Positionnement.module.css', import.meta.url), 'utf8');
  assert.doesNotMatch(posCss, /\.positionnement-print-document\)\s*\{[^}]*color:\s*var\(--cream\)/);

  const crCss = fs.readFileSync(new URL('../components/experience/CrCallCenterModal.module.css', import.meta.url), 'utf8');
  assert.match(crCss, /\.exportSheet[\s\S]*--cr-paper:\s*#ffffff/);
  assert.match(crCss, /\.exportSheet[\s\S]*--cr-ink:\s*#122422/);

  const crFddCss = fs.readFileSync(new URL('../components/experience/CrCallCenterFddModal.module.css', import.meta.url), 'utf8');
  assert.match(crFddCss, /\.exportSheet[\s\S]*--cr-paper:\s*#ffffff/);

  const crTsx = fs.readFileSync(new URL('../components/experience/CrCallCenterModal.tsx', import.meta.url), 'utf8');
  assert.ok(!crTsx.includes('#261c21'));
  const crFddTsx = fs.readFileSync(new URL('../components/experience/CrCallCenterFddModal.tsx', import.meta.url), 'utf8');
  assert.ok(!crFddTsx.includes('#261c21'));

  const globalsCss = fs.readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.match(globalsCss, /\.planning-print-document \*[\s\S]*-webkit-text-fill-color:\s*currentColor/);

  const equipeTsx = fs.readFileSync(new URL('../app/dashboard/equipe/page.tsx', import.meta.url), 'utf8');
  assert.match(equipeTsx, /getSafeSession/);
  assert.match(equipeTsx, /getFreshAccessToken/);
  assert.ok((equipeTsx.match(/<IntegrationSubNav/g) || []).length >= 3);

  const bilanTsx = fs.readFileSync(new URL('../app/dashboard/bilan-integration/page.tsx', import.meta.url), 'utf8');
  assert.match(bilanTsx, /import IntegrationPresentation from "\.\/IntegrationPresentation"/);
  assert.match(bilanTsx, /getFreshAccessToken/);
  assert.ok(!bilanTsx.includes('document.documentElement.requestFullscreen'));

  const presTsx = fs.readFileSync(new URL('../app/dashboard/bilan-integration/IntegrationPresentation.tsx', import.meta.url), 'utf8');
  assert.ok(!presTsx.includes('dialog.showModal()'));
  assert.match(presTsx, /role="dialog"/);

  const presCss = fs.readFileSync(new URL('../app/dashboard/bilan-integration/IntegrationPresentation.module.css', import.meta.url), 'utf8');
  assert.match(presCss, /z-index:\s*200000/);
  assert.ok(!presCss.includes('#c94b66'));
});

test('persistent adaptive CommunityGlobe mounts once in root layout with motion and print guards', () => {
  const rootLayout = fs.readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
  assert.match(rootLayout, /<CommunityGlobe\s*\/>/);
  assert.match(rootLayout, /poimenIntro/);

  const homePage = fs.readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.ok(!homePage.includes('<CommunityGlobe'));
  assert.match(homePage, /data-poimen-reveal/);

  const globeTsx = fs.readFileSync(new URL('../app/CommunityGlobe.tsx', import.meta.url), 'utf8');
  assert.match(globeTsx, /prefers-reduced-motion:\s*reduce/);
  assert.match(globeTsx, /visibilitychange/);
  assert.match(globeTsx, /"ambient"/);
  assert.match(globeTsx, /"off"/);

  const globeCss = fs.readFileSync(new URL('../app/CommunityGlobe.module.css', import.meta.url), 'utf8');
  assert.match(globeCss, /@media print[\s\S]*display:\s*none/);
});

test('custom PoimenLoader replaces generic half-circle page loaders with brand P emblem', () => {
  const loaderTsx = fs.readFileSync(new URL('../components/brand/PoimenLoader.tsx', import.meta.url), 'utf8');
  assert.match(loaderTsx, /POIMEN_P_MARK/);
  assert.match(loaderTsx, /role="status"/);

  const loaderCss = fs.readFileSync(new URL('../components/brand/PoimenLoader.module.css', import.meta.url), 'utf8');
  assert.match(loaderCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(loaderCss, /poimenDrawMark/);

  const appLoading = fs.readFileSync(new URL('../app/loading.tsx', import.meta.url), 'utf8');
  assert.match(appLoading, /<PoimenLoader/);

  const dashLoading = fs.readFileSync(new URL('../app/dashboard/loading.tsx', import.meta.url), 'utf8');
  assert.match(dashLoading, /<PoimenLoader/);

  const checkedPages = [
    '../app/dashboard/page.tsx',
    '../app/dashboard/bergerie/page.tsx',
    '../app/dashboard/invites/page.tsx',
    '../app/dashboard/affectation/page.tsx',
    '../app/dashboard/activities/page.tsx',
    '../app/dashboard/bilan-integration/page.tsx',
    '../app/dashboard/equipe/page.tsx',
    '../app/dashboard/profil/page.tsx',
    '../components/integration/IntegrationLoadState.tsx',
  ];
  for (const rel of checkedPages) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /PoimenLoader/, `expected PoimenLoader in ${rel}`);
  }
});

