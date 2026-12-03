// The European rule packs: known answers from the tax offices' own examples,
// and checks that every preset gives a sane estimate and a calendar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReserve, estimateTaxes, type Estimate } from '../estimate.js';
import { loadRulePack, upcomingDeadlines } from '../rulepacks.js';

export const EUROPE = ['ad', 'at', 'be', 'ch', 'cy', 'de', 'ee', 'es', 'fr', 'gb', 'ie', 'it', 'li', 'lu', 'mc', 'mt', 'nl', 'pl', 'pt', 'se'];
/** About EUR 1 in each pack's currency, to test comparable incomes. */
const PER_EUR: Record<string, number> = { EUR: 1, GBP: 0.86, CHF: 0.94, PLN: 4.25, SEK: 11 };

/** The tax of one item of a pack's own estimate on a taxable income, nothing else applied. */
function itemTax(id: string, name: string, taxable: number): number {
  const pack = loadRulePack(id);
  const items = [pack.estimate, ...pack.presets.map((p) => p.estimate)].flatMap((e) => e?.items ?? []);
  const it = items.find((x) => x.name === name);
  assert.ok(it, `${id}: no item ${name}`);
  const est: Estimate = { year: 2026, items: [{ ...it, credit: undefined, surchargeBps: undefined, min: undefined, max: undefined, zeroUpTo: undefined }] };
  return estimateTaxes(est, { revenue: taxable, expenses: 0 }).incomeTax + estimateTaxes(est, { revenue: taxable, expenses: 0 }).social;
}

test('known answers: the 2026 scales match the official worked examples', () => {
  // usp.gv.at, Tarifstufen 2026: EUR 40,000 of income -> EUR 7,447.20.
  assert.equal(Math.round(itemTax('at', 'einkommensteuer', 40_000) * 100) / 100, 7447.2);
  // Art. 36 DBG from 2026: CHF 33,200 -> 138.60; CHF 80,000 -> 1,152.50 + 38 x 5.94.
  // (The law rounds each step's base amount; the marginal rates land within a franc.)
  assert.ok(Math.abs(itemTax('ch', 'federal_tax', 33_200) - 138.6) < 0.01);
  assert.ok(Math.abs(itemTax('ch', 'federal_tax', 80_000) - 1378.22) < 1);
  assert.ok(Math.abs(itemTax('ch', 'federal_tax', 185_100) - 10_936.55) < 1);
  // Decreto-Lei 212/2026, art. 68 CIRS: average rate 20.136% at EUR 29,397 and 34.658% at EUR 86,634.
  assert.ok(Math.abs(itemTax('pt', 'irs', 29_397) - 29_397 * 0.20136) < 1);
  assert.ok(Math.abs(itemTax('pt', 'irs', 86_634) - 86_634 * 0.34658) < 1);
  // SPF Finances, income year 2026: 25% to 16,720, 40% to 29,510, 45% to 51,070.
  assert.equal(itemTax('be', 'impot_personnes_physiques', 51_070), 16_720 * 0.25 + 12_790 * 0.4 + 21_560 * 0.45);
  // Skatteverket 2026: state tax 20% above SEK 643,000.
  assert.equal(Math.round(itemTax('se', 'statlig_inkomstskatt', 700_000)), 11_400);
  // Polish tax scale: 12% to PLN 120,000, then 32%.
  assert.equal(Math.round(itemTax('pl', 'pit_skala', 150_000)), 14_400 + 9_600);
});

test('every European preset gives a sane, rising estimate and upcoming deadlines', () => {
  for (const id of EUROPE) {
    const pack = loadRulePack(id);
    for (const s of pack.sources ?? []) assert.match(s.url, /^https:\/\//, `${id}: ${s.url}`);
    for (const p of pack.presets) {
      const est = p.estimate ?? pack.estimate;
      if (est && est.items.length) assert.ok(est.year >= 2026, `${id}/${p.id}: estimate for ${est.year}`);
      let last = -1;
      for (const eur of [20_000, 50_000, 120_000]) {
        const revenue = eur * (PER_EUR[pack.currency] ?? 1);
        const c = checkReserve(pack, p.id, { revenue });
        if (c.status === 'unknown') continue;
        const owed = c.owed ?? 0;
        assert.ok(owed >= 0 && owed <= revenue * 0.65, `${id}/${p.id}: owes ${owed} on ${revenue}`);
        assert.ok(owed + 1e-6 >= last, `${id}/${p.id}: estimate falls from ${last} to ${owed} at ${revenue}`);
        last = owed;
      }
      const from = new Date('2026-12-03T00:00:00Z');
      const dl = upcomingDeadlines(pack, p.id, from, 400);
      assert.ok(dl.length > 0, `${id}/${p.id}: no deadlines`);
      if (p.vatBps > 0 && pack.calendar.vat) assert.ok(dl.some((d) => d.kind === 'vat'), `${id}/${p.id}: no VAT deadline`);
    }
  }
});

test('the 2026 corrections: Portugal, Ireland and the four new countries', () => {
  // Portugal cut the rates of the first six brackets for 2026 income (DL 212/2026).
  const pt = loadRulePack('pt');
  assert.equal(pt.estimate!.items.find((i) => i.name === 'irs')!.brackets[0][1], 1220);
  // Ireland: USC is 11% on self-employed income over EUR 100,000.
  const ie = loadRulePack('ie');
  assert.deepEqual(ie.estimate!.items.find((i) => i.name === 'usc')!.brackets.at(-1), [null, 1100]);
  for (const id of ['pl', 'be', 'at', 'se']) {
    const pack = loadRulePack(id);
    assert.ok(pack.presets.length >= 4, id);
    assert.ok(pack.residence && pack.enforcement && pack.calendar.workdays, id);
  }
});

test('the summary for the accountant adds up each quarter: base, VAT, reserve and what the vault paid', async () => {
  const { accountantSummary, accountantCsv, periodOfDate } = await import('../tax-exports.js');
  const U = 10_000_000n;
  const row = (closedAt: string, extra: object) => ({ ledger: 1, closedAt, txHash: 'h', token: 'C1', ...extra }) as never;
  const rows = [
    row('2026-07-02T10:00:00Z', { kind: 'received', gross: 1_210n * U, vat: 210n * U, reserve: 410n * U }),
    row('2026-08-15T10:00:00Z', { kind: 'received', gross: 605n * U, vat: 105n * U, reserve: 205n * U }),
    row('2026-10-20T10:00:00Z', { kind: 'tax_paid', amount: 315n * U, bucket: 'vat' }),
    row('2026-10-20T10:00:00Z', { kind: 'tax_paid', amount: 100n * U, bucket: 'irpf' }),
    row('2026-10-21T10:00:00Z', { kind: 'released', amount: 1n * U }),
  ];
  const s = accountantSummary(rows, 'Quarter', () => 'EURC');
  assert.deepEqual(s.map((x) => x.period), ['2026-Q4', '2026-Q3']);
  const q3 = s[1];
  assert.deepEqual([q3.payments, q3.base, q3.vat, q3.reserve], [2, 1_500n * U, 315n * U, 300n * U]);
  assert.deepEqual([s[0].vatPaid, s[0].otherPaid], [315n * U, 100n * U]);
  assert.match(accountantCsv(s, 'IVA'), /^Period,Currency,Payments,Taxable base,IVA collected/);
  assert.equal(periodOfDate('2026-05-03', 'Months6'), '2026-H1');
  assert.equal(periodOfDate('2026-05-03', 'Month'), '2026-05');
});

test('the assistant knows every country with a rule pack, the four new ones included', async () => {
  const { PACK_COUNTRIES, countriesIn } = await import('../agents/assistant.js');
  const { listRulePacks } = await import('../rulepacks.js');
  assert.deepEqual([...PACK_COUNTRIES].sort(), listRulePacks().map((x) => x.toUpperCase()).sort());
  assert.deepEqual(countriesIn('me mudo de España a Polonia, luego Suecia, Bélgica y Austria').map((x) => x.country), ['ES', 'PL', 'SE', 'BE', 'AT']);
});
