import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scValToNative } from '@stellar/stellar-sdk';
import { daysFromCivil, duesAfter, periodOf, type PeriodKind } from '../periods.js';
import { listRulePacks, loadHolidays, loadRulePack, termsFromPack } from '../rulepacks.js';
import { duesFromNative, duesToScVal } from '../scval.js';
import { lockAt, nextOpen, payBy, registryHolidays, weekday, dayString } from '../workdays.js';

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '..', '..', '..', 'test-vectors', 'vectors.json'), 'utf8'));
const endOf = (y: number, m: number, d: number) => (daysFromCivil(BigInt(y), m, d) + 1n) * 86_400n;
const U = 10_000_000n;

test('due days move past closed days and holidays like the contract and an independent calendar', () => {
  const cases = vectors.workdays as { end: string; closed: number; holidays: number[]; want: string }[];
  assert.ok(cases.length >= 300);
  for (const c of cases) assert.equal(String(nextOpen(BigInt(c.end), c.closed, new Set(c.holidays))), c.want, JSON.stringify(c));
  assert.equal(weekday(0), 3);
});

test('reading a tax notice: the due date and the amount, in several languages', async () => {
  const { readNotice, parseNoticeAmount } = await import('../notice.js');
  const today = '2027-05-01';
  const de = readNotice(
    'Finanzamt Musterstadt. Bescheid für 2026 über Einkommensteuer vom 12.05.2027. Steuernummer 12/345/67890. ' +
      'Abrechnung: festgesetzt 9.870,00 €, abzüglich Vorauszahlungen 6.000,00 €. Nachzahlung 3.870,00 €. Bitte zahlen Sie den Betrag spätestens am 15.06.2027.',
    today,
  );
  assert.equal(de.date, '2027-06-15');
  assert.equal(de.amount, 3870);
  const nl = readNotice('Aanslag inkomstenbelasting 2026. Dagtekening 3 mei 2027. Te betalen bedrag € 1.234,56. Betaal uiterlijk 30 juni 2027.', today);
  assert.equal(nl.date, '2027-06-30');
  assert.equal(nl.amount, 1234.56);
  const en = readNotice('Notice of Assessment, Year of Assessment 2027, issued on 15 May 2027. Amount payable: S$2,150.40. Payment is due by 14 June 2027.', today);
  assert.equal(en.date, '2027-06-14');
  assert.equal(en.amount, 2150.4);
  const es = readNotice('Liquidación provisional. Fecha de emisión: 02/05/2027. Importe a ingresar: 845,20 euros. Plazo de ingreso: hasta el 20 de junio de 2027.', today);
  assert.equal(es.date, '2027-06-20');
  assert.equal(es.amount, 845.2);
  const fr = readNotice("Avis d'impôt 2027 sur les revenus 2026. Montant à payer : 1 520,00 €. Date limite de paiement : 15 septembre 2027.", today);
  assert.equal(fr.date, '2027-09-15');
  assert.equal(fr.amount, 1520);
  assert.equal(parseNoticeAmount('1,234.56'), 1234.56);
  assert.equal(parseNoticeAmount("12'345.00"), 12345);
});

