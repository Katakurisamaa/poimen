import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../lib/counselor-whatsapp-notifications.ts', import.meta.url), 'utf8');
const fixture = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { module: fixture, exports: fixture.exports }
);

const {
  cleanCounselorPhone,
  buildCounselorWhatsAppUrl,
  formatNotificationDate,
  calculateDaysElapsed,
  generateAssignmentNotificationMessage,
  generateReminderNotificationMessage
} = fixture.exports;

test('cleanCounselorPhone formats French and international phone numbers correctly', () => {
  assert.equal(cleanCounselorPhone('06 12 34 56 78'), '33612345678');
  assert.equal(cleanCounselorPhone('+33 6 12 34 56 78'), '33612345678');
  assert.equal(cleanCounselorPhone('+33612345678'), '33612345678');
  assert.equal(cleanCounselorPhone('07.11.22.33.44'), '33711223344');
  assert.equal(cleanCounselorPhone('+225 07 08 09 10'), '22507080910');
  assert.equal(cleanCounselorPhone(''), '');
  assert.equal(cleanCounselorPhone(undefined), '');
});

test('buildCounselorWhatsAppUrl creates valid wa.me link with phone and encoded text', () => {
  const urlWithPhone = buildCounselorWhatsAppUrl('0612345678', 'Bonjour Marc !');
  assert.ok(urlWithPhone.startsWith('https://wa.me/33612345678?text=Bonjour%20Marc%20!'));

  const urlWithoutPhone = buildCounselorWhatsAppUrl('', 'Bonjour Marc !');
  assert.ok(urlWithoutPhone.startsWith('https://wa.me/?text=Bonjour%20Marc%20!'));
});

test('generateAssignmentNotificationMessage (Type 1) conforms exactly to single guest template', () => {
  const msg = generateAssignmentNotificationMessage({
    counselorName: 'David',
    guests: [
      { id: 'guest-123', name: 'Jean Dupont', arrivalDate: '2026-11-01' }
    ],
    baseUrl: 'https://poimen.app'
  });

  assert.ok(msg.includes('Bonjour David,'));
  assert.ok(msg.includes('Une personne t\'est confiée pour un premier contact'));
  assert.ok(msg.includes('• *Jean Dupont* — culte du 01/11/2026'));
  assert.ok(msg.includes('👉 Ouvrir la fiche : https://poimen.app/dashboard/affectation?guestId=guest-123'));
  assert.ok(msg.includes('*Ministère de l\'Intégration*'));
});

test('generateAssignmentNotificationMessage (Type 1) handles multiple guests gracefully', () => {
  const msg = generateAssignmentNotificationMessage({
    counselorName: 'Marie',
    guests: [
      { id: '1', name: 'Sarah Martin', arrivalDate: '2026-10-25' },
      { id: '2', name: 'Paul Bernard', arrivalDate: '2026-10-25' }
    ],
    baseUrl: 'https://poimen.app'
  });

  assert.ok(msg.includes('Bonjour Marie,'));
  assert.ok(msg.includes('2 personnes te sont confiées pour un premier contact'));
  assert.ok(msg.includes('• *Sarah Martin* — culte du 25/10/2026'));
  assert.ok(msg.includes('• *Paul Bernard* — culte du 25/10/2026'));
  assert.ok(msg.includes('👉 Ouvrir les fiches : https://poimen.app/dashboard/affectation'));
  assert.ok(msg.includes('*Ministère de l\'Intégration*'));
});

test('generateReminderNotificationMessage (Type 2) conforms exactly to single guest reminder template', () => {
  const msg = generateReminderNotificationMessage({
    counselorName: 'David',
    guests: [
      { id: 'guest-123', name: 'Jean Dupont', arrivalDate: '2026-10-30', daysElapsed: 3 }
    ],
    baseUrl: 'https://poimen.app'
  });

  assert.ok(msg.includes('*Petit rappel de suivi — Poimén*'));
  assert.ok(msg.includes('Bonjour David,'));
  assert.ok(msg.includes('• *Jean Dupont* (culte du 30/10/2026 — aucune tentative n\'est notée)'));
  assert.ok(msg.includes('Si le contact a été établi, merci de renseigner la fiche.'));
  assert.ok(msg.includes('👉 Ouvrir la fiche : https://poimen.app/dashboard/affectation?guestId=guest-123'));
  assert.ok(msg.includes('*Ministère de l\'Intégration*'));
});

test('generateReminderNotificationMessage (Type 2) handles multiple uncalled guests', () => {
  const msg = generateReminderNotificationMessage({
    counselorName: 'Marc',
    guests: [
      { id: '1', name: 'Sarah Martin', daysElapsed: 4 },
      { id: '2', name: 'Paul Bernard', daysElapsed: 2 }
    ],
    baseUrl: 'https://poimen.app'
  });

  assert.ok(msg.includes('*Petit rappel de suivi — Poimén*'));
  assert.ok(msg.includes('Bonjour Marc,'));
  assert.ok(msg.includes('• *Sarah Martin* (date d\'accueil non renseignée — aucune tentative n\'est notée)'));
  assert.ok(msg.includes('• *Paul Bernard* (date d\'accueil non renseignée — aucune tentative n\'est notée)'));
  assert.ok(msg.includes('Peux-tu faire un point sur ces personnes ?'));
  assert.ok(msg.includes('*Ministère de l\'Intégration*'));
});
