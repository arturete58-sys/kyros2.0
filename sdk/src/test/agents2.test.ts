import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Address, Keypair, MuxedAccount, Account, StrKey } from '@stellar/stellar-sdk';
import { x402Vat, x402Gross, x402Price, x402Requirement, x402RatesNeeded, EU_STANDARD_VAT } from '../agents/x402.js';
import { guardAlerts, guardStopOp, guardMessage } from '../agents/watchdog.js';
import { checkIban, checkSettlement, settlementOps, workingDaysBefore } from '../agents/settlement.js';
import { blendRates, lendingAdvice } from '../agents/blend.js';
import { listRulePacks, loadRulePack, calendarOf, duesOfCalendar } from '../rulepacks.js';
import { KyrosClient } from '../client.js';
import type { VaultEventRow, InboxMove } from '../events.js';

const U = 10_000_000n;
const contract = () => StrKey.encodeContract(Buffer.from(Keypair.random().rawPublicKey()));
const client = new KyrosClient({ rpcUrl: 'http://localhost:1', networkPassphrase: 'Test SDF Network ; September 2015' });



test('settlement agent: IBAN, anchor, destination and the day to start', () => {
  assert.deepEqual(checkIban('ES91 2100 0418 4502 0005 1332'), { ok: true, iban: 'ES9121000418450200051332', country: 'ES' });
  assert.deepEqual(checkIban('ES91 2100 0418 4502 0005 1333'), { ok: false, reason: 'checksum' });
  assert.deepEqual(checkIban('ES91 2100 0418'), { ok: false, reason: 'length' });
  assert.deepEqual(checkIban('DE89370400440532013000'), { ok: true, iban: 'DE89370400440532013000', country: 'DE' });
  // Friday 20 November 2026, three working days before: Tuesday 17.
  assert.equal(workingDaysBefore('2026-11-20', 3), '2026-11-17');
  assert.equal(workingDaysBefore('2026-11-23', 1), '2026-11-20');
  const anchor = Keypair.random().publicKey();
  const ok = checkSettlement({ iban: 'ES9121000418450200051332', amount: 500, deadline: '2026-11-20', today: '2026-11-10', info: { enabled: true, feeFixed: 1, feePercent: 0.5 }, taxDestination: anchor, target: { account: anchor, memo: '123', memoType: 'id' } });
  assert.deepEqual(ok.issues, []);
  assert.equal(ok.fee, 3.5);
  const bad = checkSettlement({ iban: 'ES00', amount: 5, deadline: '2026-11-20', today: '2026-11-19', info: { enabled: false, minAmount: 10 }, taxDestination: Keypair.random().publicKey(), target: { account: anchor, memo: 'x', memoType: 'text' } });
  assert.deepEqual(bad.issues.map((i) => i.kind), ['iban', 'withdrawals-off', 'below-minimum', 'destination-differs', 'memo-type', 'late']);
  const vault = contract();
  const [op] = settlementOps(client, vault, anchor, { id: 't1', account: anchor, memo: '42', memoType: 'id' }, [{ period: 8106, token: contract(), bucket: 'vat', amount: 500n * U }]);
  const args = op.body().invokeHostFunctionOp().hostFunction().invokeContract().args();
  const muxed = new MuxedAccount(new Account(anchor, '0'), '42').accountId();
  assert.equal(Address.fromScVal(args[4]).toString(), muxed);
});

