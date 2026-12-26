import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { readInvoice, invoicePlan, classifyDocument } from '../agents/invoice.js';
import { parsePayouts, checkPayouts, payoutsOf } from '../agents/payouts.js';
import { treasuryAdvice, fairValue, observedApyBps, projectYield } from '../agents/treasury.js';
import { buildLedger, parseReserveQuestion, answerReserveQuestion, checkTaxExport } from '../agents/reconcile.js';
import { loadRulePack } from '../rulepacks.js';
import { taxToolCsv } from '../tax-exports.js';
import { invoiceReference } from '../client.js';
import type { VaultEventRow } from '../events.js';
import { daysFromCivil } from '../periods.js';

const contract = () => StrKey.encodeContract(Buffer.from(Keypair.random().rawPublicKey()));
const U = 10_000_000n;

test('invoice agent: a Spanish invoice with VAT and IRPF withheld becomes exact vault terms', () => {
  const text = `FACTURA Nº 2026-041  Fecha: 03/10/2026
    Cliente: Acme Soluciones SL, NIF B12345678
    Concepto: Desarrollo web  1  1.000,00
    Base imponible 1.000,00 €
    IVA 21% 210,00 €
    Retención IRPF 15% -150,00 €
    Total a pagar 1.060,00 €`;
  const r = readInvoice(text);
  assert.equal(r.number, '2026-041');
  assert.equal(r.base, 1000);
  assert.equal(r.vatRateBps, 2100);
  assert.equal(r.withholdingRateBps, 1500);
  assert.equal(r.total, 1060);
  assert.equal(r.treatment, 'standard');
  assert.ok(r.consistent);
  assert.equal(r.currency, 'EUR');
  // A 20% income-tax reserve becomes 5% on top of the 15% the client withholds.
  const p = invoicePlan(r, { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] });
  // The rate of a vault whose reserve already counts the year's withholdings: not taken off twice.
  assert.deepEqual(invoicePlan(r, { vatBps: 2100, buckets: [{ name: 'irpf', bps: 946 }] }, true).terms.buckets, [{ name: 'irpf', bps: 946 }]);
  assert.deepEqual(p.terms, { vatBps: 2100, withholdingBps: 1500, buckets: [{ name: 'irpf', bps: 500 }] });
  assert.deepEqual(p.reference, invoiceReference('2026-041'));
  assert.equal(classifyDocument(text), 'invoice');
});

test('invoice agent: reverse charge, small-business franchise and Italian ritenuta', () => {
  const rc = readInvoice('Invoice No. INV-0077 Bill to: Beta GmbH, VAT DE123456789 Net amount 2,500.00 EUR VAT 0% Reverse charge – Article 196 of Directive 2006/112/EC Total due 2,500.00 EUR');
  assert.equal(rc.treatment, 'reverse-charge');
  assert.equal(rc.number, 'INV-0077');
  assert.equal(rc.base, 2500);
  assert.equal(invoicePlan(rc, { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] }).terms.vatBps, 0);

  const ku = readInvoice('Rechnung Nr. R-2026-12 Nettobetrag 800,00 € Gemäß § 19 UStG wird keine Umsatzsteuer berechnet. Gesamtbetrag 800,00 €');
  assert.equal(ku.treatment, 'franchise');
  assert.equal(ku.number, 'R-2026-12');

  const it = readInvoice("Fattura n. 15/2026 Imponibile 1.000,00 IVA 22% 220,00 Ritenuta d'acconto 20% 200,00 Totale da pagare 1.020,00");
  assert.equal(it.vatRateBps, 2200);
  assert.equal(it.withholdingRateBps, 2000);
  assert.equal(it.total, 1020);
  assert.ok(it.consistent);

  const exempt = readInvoice('Factura nº F-9 Base imponible 300,00 € Operación exenta de IVA (art. 20 de la Ley del IVA) Total 300,00 €');
  assert.equal(exempt.treatment, 'exempt');
});

test('document agent tells notices, invoices, payout lists and tax-tool exports apart', () => {
  assert.equal(classifyDocument('Agencia Tributaria. Liquidación provisional. Importe a ingresar: 1.234,56 €. Plazo de ingreso: hasta el 20/11/2026.'), 'notice');
  assert.equal(classifyDocument('Finanzamt München. Bescheid für 2025 über Einkommensteuer. Abschlusszahlung fällig am 15.12.2026: 2.340,00 €'), 'notice');
  assert.equal(classifyDocument('vault,amount,reference\nCA...,10,inv-1\n', 'pagos.csv'), 'payouts-csv');
  assert.equal(classifyDocument('Date,Sent Amount,Sent Currency,Received Amount,Received Currency,Fee Amount,Fee Currency,Net Worth Amount,Net Worth Currency,Tag,Description,TxHash\n', 'koinly.csv'), 'tax-export-csv');
  assert.equal(classifyDocument('Lorem ipsum dolor sit amet.'), 'unknown');
});

test('payout agent: checks every line, catches wallets, duplicates and ambiguous amounts, and batches the run', () => {
  const [a, b, c] = [contract(), contract(), contract()];
  const g = Keypair.random().publicKey();
  const csv = [
    'Nombre;Dirección;Importe;Referencia;País',
    `Ana;${a};1500,00;NOM-10;ES`,
    `Ben;${b};250.5;NOM-11;DE`,
    `Cris;${c};"1,250.75";NOM-12;US`,
    `Dan;${g};100;NOM-13;FR`,
    `Ana;${a};1500,00;NOM-10;ES`,
    `Eva;${c};1.500;NOM-14;IT`,
    `Fer;${b};1.12345678;NOM-15;PT`,
    `Gus;not-an-address;10;NOM-16;ES`,
  ].join('\n');
  const lines = parsePayouts(csv);
  assert.equal(lines.length, 8);
  assert.equal(lines[0].name, 'Ana');
  const check = checkPayouts(lines, { perRun: 2 });
  const byLine = Object.fromEntries(check.problems.map((p) => [p.line, p.problem]));
  assert.deepEqual(byLine, { 5: 'not-a-vault', 6: 'duplicate', 7: 'ambiguous-amount', 8: 'too-many-decimals', 9: 'not-an-address' });
  assert.equal(check.total, 1500n * U + 2505n * U / 10n + 125075n * U / 100n);
  assert.deepEqual(check.runs.map((r) => r.length), [2, 1]);
  const run = new Uint8Array(32).fill(7);
  const payouts = payoutsOf(check.runs[0], { run, validUntil: 1_900_000_000n });
  assert.equal(payouts[0].vault, a);
  assert.deepEqual(payouts[0].reference, invoiceReference('NOM-10'));
  assert.equal(payouts[0].validUntil, 1_900_000_000n);
  // The same run retried gets the same operation ids (the vault pays each once); another run, other ids.
  assert.deepEqual(payoutsOf(check.runs[0], { run, validUntil: 1_900_000_000n }).map((p) => p.payment), payouts.map((p) => p.payment));
  assert.notDeepEqual(payouts[0].payment, payouts[1].payment);
  assert.notDeepEqual(payoutsOf(check.runs[0], { run: new Uint8Array(32).fill(8), validUntil: 1_900_000_000n })[0].payment, payouts[0].payment);
  assert.throws(() => parsePayouts('nombre,referencia\nx,y'), /address/);
});

function sampleEvents(): VaultEventRow[] {
  const usd = contract();
  const q3 = 2026 * 4 + 2;
  const tx = (n: number) => n.toString(16).padStart(64, 'a');
  return [
    { ledger: 1, closedAt: '2026-07-10T10:00:00Z', txHash: tx(1), kind: 'received', token: usd, period: q3, gross: 12100n * U, net: 8000n * U, vat: 2100n * U, parts: [2000n * U], reserve: 4100n * U, reference: '0'.repeat(64) },
    { ledger: 2, closedAt: '2026-08-05T10:00:00Z', txHash: tx(2), kind: 'received', token: usd, period: q3, gross: 3575n * U, net: 2364n * U, vat: 620n * U, parts: [591n * U], reserve: 1211n * U },
    { ledger: 3, closedAt: '2026-10-20T10:00:00Z', txHash: tx(3), kind: 'tax_paid', token: usd, period: q3, amount: 2720n * U, bucket: 'vat' },
    { ledger: 4, closedAt: '2026-04-12T10:00:00Z', txHash: tx(4), kind: 'received', token: usd, period: q3 - 1, gross: 1210n * U, net: 800n * U, vat: 210n * U, parts: [200n * U], reserve: 410n * U },
  ];
}

test('reconciliation agent: why was 2,591 set aside for income tax in Q3, payment by payment', () => {
  const rows = sampleEvents();
  const kind = { kind: 'Quarter' as const };
  const ledger = buildLedger(rows, { buckets: ['irpf'], periodKind: kind });
  assert.deepEqual(ledger.map((l) => l.label), ['2026-Q2', '2026-Q3']);
  const q = parseReserveQuestion('¿Por qué en el tercer trimestre se reservaron 2.591 EURC en mi Modelo 130?', new Date('2026-10-22T09:00:00Z'));
  assert.equal(q.label, '2026-Q3');
  assert.equal(q.tax, 'income');
  assert.equal(q.metric, 'reserved');
  assert.equal(q.amount, 2591);
  const a = answerReserveQuestion(q, ledger, { periodKind: kind, incomeBuckets: ['irpf'] });
  assert.equal(Object.values(a.totals)[0], 2591n * U);
  assert.equal(a.entries.length, 2);
  assert.deepEqual(a.matches, []);
  // Asked as VAT paid in Q3: the payment on 20 October.
  const paid = answerReserveQuestion(parseReserveQuestion('How much VAT did I pay in Q3 2026?', new Date('2026-10-22T09:00:00Z')), ledger, { periodKind: kind, incomeBuckets: ['irpf'] });
  assert.equal(Object.values(paid.totals)[0], 2720n * U);
  // Other languages and forms.
  assert.equal(parseReserveQuestion('Warum wurde im 2. Quartal so viel zurückgelegt?', new Date('2026-10-22')).label, '2026-Q2');
  assert.equal(parseReserveQuestion('pourquoi le trimestre dernier ?', new Date('2026-10-22')).label, '2026-Q3');
  assert.equal(parseReserveQuestion('IVA de marzo', new Date('2026-10-22')).label, '2026-03');
  assert.equal(parseReserveQuestion('cuánto IVA en el Q4', new Date('2026-10-22')).label, '2026-Q4');
  assert.equal(parseReserveQuestion('IVA de diciembre', new Date('2026-10-22')).label, '2025-12');
});

test('reconciliation agent: a tax-tool export is checked against the chain', () => {
  const rows = sampleEvents();
  const csv = taxToolCsv('koinly', rows, () => 'USDC');
  const ok = checkTaxExport(csv, rows);
  assert.equal(ok.tool, 'koinly');
  assert.equal(ok.fileTxs, 4);
  assert.deepEqual([ok.missing.length, ok.unknown.length, ok.differs.length], [0, 0, 0]);
  // The accountant dropped a line and changed an amount.
  const lines = csv.trim().split('\n');
  const edited = [lines[0], ...lines.slice(1).filter((l) => !l.includes(rows[3].txHash))].join('\n').replace('10000,USDC', '9000,USDC');
  const bad = checkTaxExport(edited, rows);
  assert.deepEqual(bad.missing, [rows[3].txHash]);
  assert.equal(bad.differs.length, 1);
  assert.equal(bad.differs[0].chain, 12100);
});

