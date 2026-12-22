import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Account, StrKey, Keypair, Networks, scValToNative, nativeToScVal, TransactionBuilder, BASE_FEE, Contract, xdr } from '@stellar/stellar-sdk';
import { split, validateRule, RuleError, formatAmount, parseAmount } from '../split.js';
import { periodOf, periodStart, periodEnd, periodLabel, dueDate, dueAt, duesAfter, validDue, civilFromDays, daysFromCivil, type Due, type PeriodKind } from '../periods.js';
import { listRulePacks, loadRulePack, termsFromPack, vatRatesOn, presetVatBps, checkRuleVat, customRule, vatChanges, vatUpdatePlan, calendarOf } from '../rulepacks.js';
import { ruleToScVal, periodKindToScVal, splitFromScVal } from '../scval.js';
import { sep7TxUri } from '../sep7.js';
import { toCsv } from '../events.js';
import { invoiceReference, KyrosClient, newPaymentId, paymentDeadline, payoutPaymentId, MAX_PAYMENT_WINDOW_SECS } from '../client.js';

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '..', '..', '..', 'test-vectors', 'vectors.json'), 'utf8'));


/** The Swiss pack with a proposed 8.5% from 2028 added, to test how proposed rates are handled. */
function withProposedRate(pack: ReturnType<typeof loadRulePack>): ReturnType<typeof loadRulePack> {
  const proposed = { from: '2028-01-01', proposed: true, rates: { standard: 850, reduced: 260, accommodation: 400 } };
  return { ...pack, vatRates: [...(pack.vatRates ?? []), proposed] } as ReturnType<typeof loadRulePack>;
}

test('the worked example: 1,210 USDC -> 800 net, 210 VAT, 200 income tax', () => {
  const s = split({ vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] }, parseAmount('1210'));
  assert.equal(formatAmount(s.net), '800');
  assert.equal(formatAmount(s.vat), '210');
  assert.equal(formatAmount(s.parts[0]), '200');
  assert.equal(formatAmount(s.reserve), '410');
});

test('every shared split vector matches the contract arithmetic', () => {
  assert.ok(vectors.splits.length >= 50);
  for (const c of vectors.splits) {
    const rule = { vatBps: c.vat_bps, buckets: c.buckets };
    validateRule(rule);
    const s = split(rule, BigInt(c.gross));
    assert.equal(s.base.toString(), c.base, c.rule);
    assert.equal(s.vat.toString(), c.vat, c.rule);
    assert.deepEqual(s.parts.map(String), c.parts, c.rule);
    assert.equal(s.reserve.toString(), c.reserve, c.rule);
    assert.equal(s.net.toString(), c.net, c.rule);
    assert.equal(s.net + s.reserve, s.gross);
  }
});

test('invalid rules are refused like in the contract', () => {
  assert.throws(() => validateRule({ vatBps: 10_001, buckets: [] }), RuleError);
  assert.throws(() => validateRule({ vatBps: 0, buckets: [{ name: 'vat', bps: 1 }] }), RuleError);
  assert.throws(() => validateRule({ vatBps: 0, buckets: [{ name: 'a', bps: 1 }, { name: 'a', bps: 1 }] }), RuleError);
  assert.throws(() => validateRule({ vatBps: 0, buckets: [{ name: 'a', bps: 6000 }, { name: 'b', bps: 4001 }] }), RuleError);
});

test('periods match the shared calendar vectors', () => {
  const kinds: [PeriodKind, string][] = [
    [{ kind: 'Month' }, 'month'],
    [{ kind: 'Quarter' }, 'quarter'],
    [{ kind: 'Year' }, 'year'],
    [{ kind: 'Seconds', seconds: 60n }, 'seconds60'],
  ];
  for (const p of vectors.periods) {
    const ts = BigInt(p.ts);
    for (const [k, key] of kinds) {
      const id = periodOf(k, ts);
      assert.equal(id, p[key].id, `${key} ${p.ts}`);
      assert.equal(periodStart(k, id).toString(), p[key].start, `${key} ${p.ts}`);
      assert.equal(periodEnd(k, id).toString(), p[key].end, `${key} ${p.ts}`);
    }
  }
  assert.equal(periodLabel({ kind: 'Quarter' }, 2027 * 4), '2027-Q1');
  // Q1 2027 ends on 1 April; a fixed delay of 30 days.
  assert.equal(dueDate({ kind: 'Quarter' }, 2027 * 4, duesAfter(30n * 86_400n)), BigInt(Date.UTC(2027, 4, 1) / 1000));
  for (const p of vectors.monthsPeriods) {
    for (const n of [2, 4, 6]) {
      const k: PeriodKind = { kind: 'Months', months: n };
      const id = periodOf(k, BigInt(p.ts));
      assert.equal(id, p[`months${n}`].id);
      assert.equal(periodStart(k, id).toString(), p[`months${n}`].start);
      assert.equal(periodEnd(k, id).toString(), p[`months${n}`].end);
    }
  }
  for (let z = -800_000n; z < 800_000n; z += 9_973n) {
    const [y, m, d] = civilFromDays(z);
    assert.equal(daysFromCivil(y, m, d), z);
  }
});

test('due dates match the shared calendar vectors (the contract checks the same ones)', () => {
  const rule = (r: Record<string, Record<string, number>>): Due => {
    if ('after' in r) return { after: BigInt(r.after as unknown as number) };
    if ('monthDay' in r) return { monthDay: r.monthDay as never };
    return { yearDate: r.yearDate as never };
  };
  const kindOf = (k: string): PeriodKind => (k.startsWith('Months') ? { kind: 'Months', months: Number(k.slice(6)) } : { kind: k as 'Month' });
  assert.ok(vectors.dues.length >= 500);
  for (const d of vectors.dues) {
    const r = rule(vectors.dueRules[d.rule]);
    assert.ok(validDue(r));
    assert.equal(dueAt(kindOf(d.kind), d.id, r).toString(), d.due, `${d.kind} ${d.id} ${d.rule}`);
  }
});

test('contract types encode as Soroban expects (sorted struct keys, enum vectors)', () => {
  const r = scValToNative(ruleToScVal({ vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] }));
  assert.deepEqual(Object.keys(r), ['buckets', 'vat_bps']);
  assert.equal(r.vat_bps, 2100);
  assert.deepEqual(scValToNative(periodKindToScVal({ kind: 'Quarter' })), ['Quarter']);
  assert.deepEqual(scValToNative(periodKindToScVal({ kind: 'Seconds', seconds: 120n })), ['Seconds', 120n]);
  const map = ruleToScVal({ vatBps: 1, buckets: [] }).map()!;
  assert.deepEqual(map.map((e) => e.key().sym().toString()), ['buckets', 'vat_bps']);
  // A Split as the contract returns it: a map with sorted symbol keys.
  const i = (n: bigint) => nativeToScVal(n, { type: 'i128' });
  const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
  const sv = xdr.ScVal.scvMap([
    entry('base', i(8n)), entry('gross', i(10n)), entry('net', i(7n)),
    entry('parts', xdr.ScVal.scvVec([i(1n)])), entry('reserve', i(3n)), entry('vat', i(2n)),
  ]);
  assert.deepEqual(splitFromScVal(sv), { gross: 10n, base: 8n, vat: 2n, parts: [1n], fixed: 0n, reserve: 3n, net: 7n });
});

test('SEP-7 links carry the transaction and the message', () => {
  const src = new Account(Keypair.random().publicKey(), '1');
  const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC').call('quote'))
    .setTimeout(60)
    .build();
  const uri = sep7TxUri(tx, { msg: 'Invoice INV-2027-001', networkPassphrase: Networks.TESTNET });
  assert.ok(uri.startsWith('web+stellar:tx?xdr='));
  const q = new URLSearchParams(uri.slice('web+stellar:tx?'.length));
  assert.equal(q.get('xdr'), tx.toXDR());
  assert.equal(q.get('msg'), 'Invoice INV-2027-001');
  assert.throws(() => sep7TxUri(tx, { msg: 'x'.repeat(301) }));
});

test('CSV export: one line per event, amounts in whole units, links to transactions', () => {
  const csv = toCsv([
    { ledger: 1, closedAt: '2027-02-10T12:00:00Z', txHash: 'ab', kind: 'received', token: 'C1', period: 8108, gross: 12_100_000_000n, net: 8_000_000_000n, vat: 2_100_000_000n, parts: [2_000_000_000n], reserve: 4_100_000_000n, reference: 'ff' },
  ]);
  const [head, line] = csv.trim().split('\n');
  assert.equal(head.split(',')[0], 'closed_at');
  assert.ok(line.includes(',1210,800,210,200,'));
  assert.ok(line.endsWith('/tx/ab'));
});

test('invoice references are 32-byte hashes, never the invoice itself', () => {
  const r = invoiceReference('INV-2027-001');
  assert.equal(r.length, 32);
  assert.notDeepEqual(invoiceReference('INV-2027-002'), r);
});

test('a client abroad gets its own terms and VAT not owed is taken back with a correction', async () => {
  const { KyrosClient } = await import('../client.js');
  const { abroadTerms } = await import('../split.js');
  const c = new KyrosClient({ rpcUrl: 'https://soroban-testnet.stellar.org', networkPassphrase: Networks.TESTNET });
  const vault = StrKey.encodeContract(Buffer.alloc(32, 4));
  const payer = Keypair.random().publicKey();
  const rule = { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] };
  const t = abroadTerms(rule);
  assert.deepEqual(t, { vatBps: 0, withholdingBps: 0, buckets: [{ name: 'irpf', bps: 2000 }] });
  // The VAT a payment of 1,210 carried is what a correction takes back.
  assert.equal(split(rule, 1_210n).vat, 210n);
  const call = c.expectPayerOp(vault, payer, t).body().invokeHostFunctionOp().hostFunction().invokeContract();
  assert.equal(call.functionName().toString(), 'expect_payer');
  assert.equal(scValToNative(call.args()[0]), payer);
  assert.deepEqual(scValToNative(call.args()[1]), { vat_bps: 0, withholding_bps: 0, buckets: [{ name: 'irpf', bps: 2000 }] });
  const corr = c.proposeCorrectionOp(vault, { period: 8108, token: vault, bucket: 'vat', amount: 210n }).body().invokeHostFunctionOp().hostFunction().invokeContract();
  assert.equal(corr.functionName().toString(), 'propose_correction');
  assert.deepEqual(corr.args().map((a) => scValToNative(a)), [8108, vault, 'vat', 210n]);
  assert.equal(c.applyCorrectionOp(vault, 3).body().invokeHostFunctionOp().hostFunction().invokeContract().functionName().toString(), 'apply_correction');
});

test('a mainnet vault is never deployed with a notice shorter than a day', async () => {
  const { KyrosClient, MIN_MAINNET_NOTICE_SECS } = await import('../client.js');
  const c = new KyrosClient({ rpcUrl: 'https://example.invalid', networkPassphrase: Networks.PUBLIC });
  const owner = Keypair.random().publicKey();
  const v = { owner, rule: { vatBps: 2100, buckets: [] }, taxDestination: owner, noticeSecs: 120n, period: { kind: 'Quarter' as const }, dues: { default: { kind: 'AfterEnd' as const, secs: 0n } } as never, tokens: [] };
  assert.throws(() => c.deployVault(Keypair.random(), Buffer.alloc(32), v), /at least 86400 seconds/);
  assert.equal(MIN_MAINNET_NOTICE_SECS, 86_400n);
});

test('brief RPC failures are retried; contract errors are not', async () => {
  const { retrying, KyrosError } = await import('../client.js');
  let n = 0;
  assert.equal(await retrying(async () => (++n < 3 ? Promise.reject(new Error('fetch failed')) : 'ok'), { attempts: 4 }), 'ok');
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(retrying(async () => { n++; throw new KyrosError('simulation failed: Error(Contract, #4)'); }), /Contract, #4/);
  assert.equal(n, 1);
  n = 0;
  assert.equal(await retrying(async () => (++n < 2 ? Promise.reject(new Error('Account not found: G...')) : 'ok'), { alsoIf: (e) => /Account not found/.test(e.message) }), 'ok');
});


test('a payment carries its own operation id and deadline; the id is random, a run line id is stable', () => {
  const c = new KyrosClient({ rpcUrl: 'https://soroban-testnet.stellar.org', networkPassphrase: Networks.TESTNET });
  const router = StrKey.encodeContract(Buffer.alloc(32, 1));
  const vault = StrKey.encodeContract(Buffer.alloc(32, 2));
  const token = StrKey.encodeContract(Buffer.alloc(32, 3));
  const payment = new Uint8Array(32).fill(5);
  const op = c.payOp(router, { from: Keypair.random().publicKey(), vault, token, amount: 121n, reference: invoiceReference('F-1'), payment, validUntil: 1_900_000_000n });
  const call = op.body().invokeHostFunctionOp().hostFunction().invokeContract();
  assert.equal(call.functionName().toString(), 'pay');
  const args = call.args().map((a) => scValToNative(a));
  assert.equal(args.length, 7);
  assert.deepEqual([...(args[5] as Buffer)], [...payment]);
  assert.equal(args[6], 1_900_000_000n);
  assert.equal(call.args()[6].switch().name, 'scvU64');
  // Fresh ids differ; 32 bytes each.
  const a = newPaymentId(), b = newPaymentId();
  assert.equal(a.length, 32);
  assert.notDeepEqual(a, b);
  // Deadline: seconds from now, refused beyond the vault's 7 days.
  assert.equal(paymentDeadline(3_600, 1_700_000_000_000), 1_700_003_600n);
  assert.equal(paymentDeadline(MAX_PAYMENT_WINDOW_SECS, 0), 604_800n);
  assert.throws(() => paymentDeadline(MAX_PAYMENT_WINDOW_SECS + 1), /window/);
  assert.throws(() => paymentDeadline(-1), /window/);
  // A payout line's id: same run, line and reference give the same id; any change gives another.
  const run = new Uint8Array(32).fill(1);
  const ref = invoiceReference('NOM-1');
  assert.deepEqual(payoutPaymentId(run, 2, ref), payoutPaymentId(run, 2, ref));
  assert.notDeepEqual(payoutPaymentId(run, 2, ref), payoutPaymentId(run, 3, ref));
  assert.notDeepEqual(payoutPaymentId(run, 2, ref), payoutPaymentId(new Uint8Array(32).fill(2), 2, ref));
  assert.throws(() => payoutPaymentId(new Uint8Array(31), 2, ref), /32 bytes/);
});

test('invoice authorization: the owner operation carries the reference, token, amount and deadline', () => {
  const c = new KyrosClient({ rpcUrl: 'https://soroban-testnet.stellar.org', networkPassphrase: Networks.TESTNET });
  const vault = StrKey.encodeContract(Buffer.alloc(32, 2));
  const token = StrKey.encodeContract(Buffer.alloc(32, 3));
  const op = c.authorizeInvoiceOp(vault, invoiceReference('F-2'), { token, outstanding: 220n, validUntil: 1_900_000_000n });
  const call = op.body().invokeHostFunctionOp().hostFunction().invokeContract();
  assert.equal(call.functionName().toString(), 'authorize_invoice');
  const args = call.args().map((a) => scValToNative(a));
  assert.deepEqual([Buffer.from(args[0] as Buffer).toString('hex'), args[1], args[2], args[3]], [Buffer.from(invoiceReference('F-2')).toString('hex'), token, 220n, 1_900_000_000n]);
  // Without a payer anyone may pay it; with one, the operation names it.
  assert.equal(args.length, 5);
  assert.ok(args[4] === null || args[4] === undefined);
  const payer = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4));
  const named = c.authorizeInvoiceOp(vault, invoiceReference('F-2'), { token, outstanding: 220n, validUntil: 1_900_000_000n, payer });
  assert.equal(scValToNative(named.body().invokeHostFunctionOp().hostFunction().invokeContract().args()[4]), payer);
  assert.equal(c.forgetInvoiceDueOp(vault, invoiceReference('F-2')).body().invokeHostFunctionOp().hostFunction().invokeContract().functionName().toString(), 'forget_invoice_due');
});
