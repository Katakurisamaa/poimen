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
const { getAssignmentPeriod, isAssignmentDate } = load('assignment-history');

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

test('role navigation keeps room for Plus and limits management links', () => {
  for (const role of ['berger', 'second_du_berger', 'responsable', 'brebi', 'conseiller', 'integration_responsable', 'integration_second', 'integration_conseiller']) {
    const nav = getNavigation({ role, hasFamily: !role.startsWith('integration_') });
    assert.ok(nav.primary.length <= 4, role);
    assert.ok([...nav.primary, ...nav.secondary].every(item => !item.href.includes('/admin')));
    const team = nav.secondary.some(item => item.href === '/dashboard/equipe');
    assert.equal(team, ['integration_responsable', 'integration_second'].includes(role));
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

test('integration navigation highlights the section while viewing a room or a seating plan', () => {
  const { primary, secondary } = getNavigation({ role: 'integration_second', hasFamily: false });
  const links = [...primary, ...secondary];
  assert.equal(links.find(item => isNavigationActive(item, '/dashboard/visio', null))?.label, 'Visio & Entretiens');
  assert.equal(links.find(item => isNavigationActive(item, '/dashboard/positionnement-integration', null))?.label, 'Planning');
  assert.equal(links.filter(item => isNavigationActive(item, '/dashboard/bilan-integration', null)).length, 1);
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

