import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ONDO_USDY, usdyApyBps, yieldPlan } from '../agents/ondo.js';
import { mixedPayers, type AddressPayment } from '../clients.js';
import { outsideDeposits, type WalletPayment } from '../wallets.js';
import { fixedPerPeriod } from '../periods.js';
import { loadRulePack, presetVatBps, termsFromPack } from '../rulepacks.js';
import { assetContract, flagsFromHorizon, holdersToAuthorize, issuerControls, SOVEREIGN_MONEY, sovereignFor } from '../sovereign.js';
import { dueAt, periodOf } from '../periods.js';
import { split, withFixed } from '../split.js';
import { fixedToScVal, fixedFromNative, splitFromScVal } from '../scval.js';
import { scValToNative, nativeToScVal, xdr } from '@stellar/stellar-sdk';

const U = 10_000_000n;
const Q = { kind: 'Quarter' } as const;
const q = (d: string) => periodOf(Q, BigInt(Date.parse(`${d}T12:00:00Z`) / 1000));


const pay = (id: string, from: string, vatBps: number, amount: bigint): AddressPayment => ({ id, from, to: vatBps ? 'CGEN' : 'CABROAD', token: 'USDC', amount, at: '2027-02-10T10:00:00Z', vatBps });

test('a wallet that pays an address with VAT and one without is flagged, with the VAT on each side', () => {
  const list = [pay('a', 'GCLIENT', 2100, 1210n * U), pay('b', 'GCLIENT', 0, 1210n * U), pay('c', 'GHOME', 2100, 121n * U), pay('d', 'GABROAD', 0, 500n * U)];
  const m = mixedPayers(list, 2100);
  assert.equal(m.length, 1);
  assert.equal(m[0].from, 'GCLIENT');
  // Paid without VAT: if it owed VAT, 210 are missing. Paid with VAT: if it did not, 210 were set aside too many.
  assert.equal(m[0].missingVat, 210n * U);
  assert.equal(m[0].extraVat, 210n * U);
  // Once answered, the payments are settled and the wallet is no longer flagged.
  assert.deepEqual(mixedPayers(list, 2100, ['b']), []);
});

test('reserve for income received in another wallet: VAT and income-tax parts, by period and token', () => {
  const rule = { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] };
  const p = (id: string, at: string, code: string, amount: bigint): WalletPayment => ({ id, wallet: 'GOTHER', from: 'GX', amount, code, at, hash: id });
  const deps = outsideDeposits(rule, [p('1', '2027-02-10T00:00:00Z', 'USDC', 1210n * U), p('2', '2027-02-11T00:00:00Z', 'USDC', 121n * U), p('3', '2027-05-01T00:00:00Z', 'EURC', 1210n * U), p('4', '2027-05-01T00:00:00Z', 'XYZ', U)], (at) => q(at.slice(0, 10)), (c) => (c === 'XYZ' ? undefined : `C_${c}`));
  const q1 = q('2027-02-10');
  assert.deepEqual(deps, [
    { period: q1, token: 'C_USDC', bucket: 'irpf', amount: 220n * U },
    { period: q1, token: 'C_USDC', bucket: 'vat', amount: 231n * U },
    { period: q1 + 1, token: 'C_EURC', bucket: 'irpf', amount: 200n * U },
    { period: q1 + 1, token: 'C_EURC', bucket: 'vat', amount: 210n * U },
  ]);
});

test('a fixed amount per period comes out of the net, as the vault does', () => {
  const rule = { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] };
  const fixed = [{ bucket: 'social', token: 'T', amount: 300n * U }];
  const s = withFixed(split(rule, 1210n * U), fixed, 'T', {});
  assert.deepEqual([s.fixed, s.net, s.reserve], [300n * U, 500n * U, 710n * U]);
  // Partly filled already: only the rest; another token: nothing.
  assert.equal(withFixed(split(rule, 1210n * U), fixed, 'T', { social: 250n * U }).fixed, 50n * U);
  assert.equal(withFixed(split(rule, 1210n * U), fixed, 'OTHER', {}).fixed, 0n);
  // A month of 293.10 is 879.30 a quarter.
  assert.equal(fixedPerPeriod(293.1, Q), 8_793_000_000n);
  assert.equal(fixedPerPeriod(100, { kind: 'Month' }), 100n * U);
  // Encoding round trip, and a split from a vault that took a fixed amount.
  const f = fixedFromNative(scValToNative(fixedToScVal([{ bucket: 'social', token: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', amount: 5n }])));
  assert.deepEqual(f, [{ bucket: 'social', token: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', amount: 5n }]);
  const sv = xdr.ScVal.scvMap(
    (['base', 'fixed', 'gross', 'net', 'parts', 'reserve', 'vat'] as const).map(
      (k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: k === 'parts' ? xdr.ScVal.scvVec([nativeToScVal(1n, { type: 'i128' })]) : nativeToScVal({ base: 8n, fixed: 4n, gross: 10n, net: 3n, reserve: 7n, vat: 2n }[k], { type: 'i128' }) }),
    ),
  );
  assert.equal(splitFromScVal(sv).fixed, 4n);
});

test('public money on Stellar: what exists, and what the issuer can do with it in a vault', () => {
  assert.deepEqual(sovereignFor('bm').map((m) => [m.name, m.status]), [['Bermuda Digital Dollar', 'announced']]);
  assert.deepEqual(sovereignFor('MH').map((m) => m.kind), ['sovereign-bond']);
  assert.deepEqual(sovereignFor('ES'), []);
  for (const m of SOVEREIGN_MONEY) assert.ok(m.sources.length > 0, m.id);
  // A typical central bank asset: holders need authorization, and the issuer can freeze and claw back.
  const f = flagsFromHorizon({ asset_code: 'CBDC', asset_issuer: 'G', flags: { auth_required: true, auth_revocable: true, auth_clawback_enabled: true } });
  assert.deepEqual(issuerControls(f), ['authorization', 'freeze', 'clawback']);
  assert.deepEqual(issuerControls(flagsFromHorizon({ asset_code: 'USDC', asset_issuer: 'G', flags: {} })), []);
  assert.deepEqual(holdersToAuthorize({ vault: 'CV', owner: 'GO', inboxes: ['CI', 'CV'] }), ['CV', 'CI', 'GO']);
  const kusd = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
  assert.match(assetContract('USDC', kusd, 'Test SDF Network ; September 2015'), /^C[A-Z2-7]{55}$/);
});

test('yield with Blend and Ondo together: USDY waits until it is active, and only for reserve that waits', () => {
  const now = 1_800_000_000n;
  const day = 86_400n;
  const blend = { utilizationBps: 6_000, borrowAprBps: 900, supplyAprBps: 500, liquidity: 1_000_000n * U, supplied: 2_500_000n * U };
  // Not active yet: everything Blend can take goes there, and the plan says why USDY is out.
  const off = yieldPlan({ amount: 1_000n * U, dueAt: now + 120n * day, now, blend, usdyApyBps: 450 });
  assert.deepEqual([off.blend, off.ondo, off.keep], [1_000n * U, 0n, 0n]);
  assert.ok(off.reasons.includes('ondo-not-active'));
  assert.equal(ONDO_USDY.active, false);
  // Once active, reserve waiting four months is split between both.
  const on = yieldPlan({ amount: 1_000n * U, dueAt: now + 120n * day, now, blend, usdyApyBps: 450, ondoActive: true });
  assert.deepEqual([on.blend, on.ondo], [500n * U, 500n * U]);
  assert.ok(on.untilDue > 0n);
  // Due in three weeks: USDY's round trip does not pay; Blend only.
  const soon = yieldPlan({ amount: 1_000n * U, dueAt: now + 21n * day, now, blend, usdyApyBps: 450, ondoActive: true });
  assert.deepEqual([soon.blend, soon.ondo], [1_000n * U, 0n]);
  assert.ok(soon.reasons.includes('too-soon-for-ondo'));
  // A full Blend pool and an active USDY: all to USDY.
  const full = yieldPlan({ amount: 1_000n * U, dueAt: now + 120n * day, now, blend: { ...blend, utilizationBps: 9_500 }, usdyApyBps: 450, ondoActive: true });
  assert.deepEqual([full.blend, full.ondo], [0n, 1_000n * U]);
  // USDY's yield from two prices a year apart: 1.10 to 1.1495 is 4.5%.
  assert.equal(usdyApyBps({ price: 110_000n, at: now }, { price: 114_950n, at: now + 365n * day }), 450);
});

test('the keeper calls invest only when it would move something', async () => {
  const { Keeper } = await import('../keeper.js');
  const { Keypair } = await import('@stellar/stellar-sdk');
  const moves: Record<string, bigint> = { a: -410n, b: 0n, c: 205n, d: 0n };
  const sent: string[] = [];
  const client = {
    strategy: async (v: string) => (v === 'none' ? null : { adapter: 'X', token: 'T', maxBps: 5000 }),
    investPreview: async (v: string) => moves[v],
    stopping: async (v: string) => v === 'd',
    investOp: (v: string) => v,
    send: async (_k: unknown, op: string) => (sent.push(op), { hash: `h-${op}` }),
  } as unknown as ConstructorParameters<typeof Keeper>[0];
  const k = new Keeper(client, Keypair.random(), [], () => {}, ['a', 'b', 'c', 'd', 'none']);
  const out = await k.rebalance();
  // 'd' moves nothing but is stopping: the call removes its strategy.
  assert.deepEqual(sent, ['a', 'c', 'd']);
  assert.deepEqual(out.map((r) => [r.vault, r.moved, r.hash]), [['a', -410n, 'h-a'], ['c', 205n, 'h-c'], ['d', 0n, 'h-d']]);
});

test('a payment link is read only when every part is well formed', async () => {
  const { parsePayLink, payLinkHash } = await import('../payment-request.js');
  const { StrKey } = await import('@stellar/stellar-sdk');
  const vault = StrKey.encodeContract(Buffer.alloc(32, 7));
  const ref = 'ab'.repeat(32);
  const ok = { vault, refHex: ref, amount: 1_210_0000000n };
  assert.deepEqual(parsePayLink(payLinkHash(ok)), ok);
  // Before: `BigInt('abc')` threw while rendering and the whole app went blank.
  assert.equal(parsePayLink(`#pagar?v=${vault}&r=${ref}&a=abc`), null);
  assert.equal(parsePayLink(`#pagar?v=${vault}&r=${ref}&a=-5`), null);
  assert.equal(parsePayLink(`#pagar?v=${vault}&r=${ref}&a=0`), null);
  assert.equal(parsePayLink(`#pagar?v=GABC&r=${ref}&a=10`), null);
  assert.equal(parsePayLink(`#pagar?v=${vault}&r=xyz&a=10`), null);
  assert.equal(parsePayLink('#settings'), null);
});

