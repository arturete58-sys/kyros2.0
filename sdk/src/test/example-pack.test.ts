/**
 * The SDK's pack helpers on the fictional example pack (`examples/rule-packs/xx.json`):
 * what an integrator does with a pack to build a vault's terms. The real packs are
 * published apart from this repository (see `examples/rule-packs/README.md`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calendarOf, checkRuleVat, customRule, listRulePacks, loadRulePack, presetVatBps, termsFromPack, vatChanges, vatRatesOn, vatUpdatePlan } from '../rulepacks.js';
import { dueAt, periodOf } from '../periods.js';
import { shopOwnRates, shopRatesNeeded } from '../checkout.js';

const here = dirname(fileURLToPath(import.meta.url));
process.env.KYROS_RULE_PACKS = join(here, '..', '..', 'examples', 'rule-packs');
const xx = loadRulePack('xx');

test('example pack: KYROS_RULE_PACKS points the SDK at the data', () => {
  assert.deepEqual(listRulePacks(), ['xx']);
  assert.equal(xx.country, 'XX');
  assert.equal(calendarOf(xx, 'standard').period, 'Quarter');
});

test('example pack: VAT tables apply from their date, and a proposed rate never does', () => {
  assert.deepEqual(vatRatesOn(xx, '2027-06-30'), { standard: 2000, reduced: 1000 });
  assert.deepEqual(vatRatesOn(xx, '2027-07-01'), { standard: 2200, reduced: 1000 });
  assert.deepEqual(vatRatesOn(xx, '2028-06-01'), { standard: 2200, reduced: 1000 });
  assert.equal(presetVatBps(xx, 'standard', '2027-07-01'), 2200);
  assert.deepEqual(vatChanges(xx, '2027-01-01').map((t) => [t.from, !!t.proposed]), [['2027-07-01', false], ['2028-01-01', true]]);
});

test('example pack: a vault on the old rate is told about the change', () => {
  const now = checkRuleVat(xx, 'standard', 2000, '2027-03-01');
  assert.equal(now.upToDate, true);
  assert.deepEqual(now.next, { from: '2027-07-01', bps: 2200, proposed: false });
  const late = checkRuleVat(xx, 'standard', 2000, '2027-08-01');
  assert.equal(late.upToDate, false);
  assert.equal(late.inForceBps, 2200);
  const plan = vatUpdatePlan(xx, 'standard', { vatBps: 2000, buckets: [{ name: 'income', bps: 2000 }] }, 7 * 86_400, '2027-08-01');
  assert.equal(plan.rule?.vatBps, 2200);
  assert.deepEqual(plan.rule?.buckets, [{ name: 'income', bps: 2000 }]);
});

test('example pack: the vault terms follow the preset and the calendar', () => {
  const t = termsFromPack(xx, 'reduced', '2027-01-15');
  assert.equal(t.rule.vatBps, 1000);
  assert.deepEqual(t.rule.buckets, [{ name: 'income', bps: 1500 }, { name: 'social', bps: 500 }]);
  assert.equal(t.period.kind, 'Quarter');
  // Q1 2027: VAT due at the end of 20 April 2027 (UTC).
  const q1 = periodOf(t.period, BigInt(Date.UTC(2027, 1, 1) / 1000));
  assert.equal(dueAt(t.period, q1, t.dues.buckets.vat), BigInt(Date.UTC(2027, 3, 21) / 1000));
  // Q4 2027: the December exception moves it to 30 January 2028.
  const q4 = periodOf(t.period, BigInt(Date.UTC(2027, 10, 1) / 1000));
  assert.equal(dueAt(t.period, q4, t.dues.buckets.vat), BigInt(Date.UTC(2028, 0, 31) / 1000));
});

test('example pack: a custom rule takes the named rate in force', () => {
  assert.equal(customRule(xx, { vatRate: 'standard', reserves: [{ name: 'income', bps: 2500 }] }, '2027-07-01').vatBps, 2200);
  assert.throws(() => customRule(xx, { vatRate: 'super', reserves: [] }, '2027-07-01'));
});

test('example pack: a shop outside the EU needs its own rates and zero', () => {
  assert.deepEqual(shopOwnRates(xx, 'standard', '2027-01-01'), [1000, 2000]);
  assert.deepEqual(shopRatesNeeded(xx, { presetId: 'standard', date: '2027-01-01' }), [0, 1000, 2000]);
});

test('checkout: with two regional taxes in a country, each shop gets only the rates of its own', () => {
  const vatRates = [{ from: '2020-01-01', rates: { standard: 2000, regional_one_general: 700, regional_one_low: 300, regional_two_general: 400, regional_two_low: 50 } }];
  const preset = (id: string, vatRate: string) => ({ ...xx.presets[0], id, vatRate });
  const two = { ...xx, vatRates, presets: [preset('all', 'standard'), preset('one', 'regional_one_general'), preset('two', 'regional_two_general')] } as typeof xx;
  assert.deepEqual([shopOwnRates(two, 'all'), shopOwnRates(two, 'one'), shopOwnRates(two, 'two')], [[2000], [300, 700], [50, 400]]);
});
