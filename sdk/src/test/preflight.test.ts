/** The rehearsal of a mainnet deployment: it fails without the rule packs, and it prices the uploads without sending. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@stellar/stellar-sdk';
import { readRuleData, simulateUploads } from '../deploy/preflight.js';

const here = dirname(fileURLToPath(import.meta.url)), example = join(here, '..', '..', 'examples', 'rule-packs');
const withPacks = <T>(dir: string, run: () => T): T => {
  const was = process.env.KYROS_RULE_PACKS;
  process.env.KYROS_RULE_PACKS = dir;
  try { return run(); } finally { if (was === undefined) delete process.env.KYROS_RULE_PACKS; else process.env.KYROS_RULE_PACKS = was; }
};

test('without packs or holidays the deployment stops', () => {
  const dir = mkdtempSync(join(tmpdir(), 'packs-'));
  assert.throws(() => withPacks(join(dir, 'none'), readRuleData), /does not exist/);
  assert.throws(() => withPacks(dir, readRuleData), /no rule packs/);
  cpSync(example, dir, { recursive: true, filter: (f) => !f.endsWith('holidays') });
  assert.throws(() => withPacks(dir, readRuleData), /no public holidays/);
});

test('every pack is read with its holidays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'packs-'));
  cpSync(example, dir, { recursive: true });
  // The example has no holidays of its own.
  mkdirSync(join(dir, 'holidays'), { recursive: true });
  writeFileSync(join(dir, 'holidays', 'xx.json'), JSON.stringify({ country: 'XX' }));
  const [one] = withPacks(dir, readRuleData);
  assert.deepEqual([one.pack.id, one.holidays?.country], ['xx', 'XX']);
});

test('the uploads are only prepared, and their fees added up in XLM', async () => {
  const asked: string[] = [], from = Keypair.random().publicKey();
  const client = { prepare: async (source: string) => { asked.push(source); return { fee: '12345678' } as never; } };
  assert.deepEqual(await simulateUploads(client, from, { a: Buffer.from('1'), b: Buffer.from('2') }), { each: [['a', '1.2345678'], ['b', '1.2345678']], totalXlm: '2.4691356' });
  assert.deepEqual(asked, [from, from]);
});

test('the script itself stops before the network when the packs are missing, dry run or not', () => {
  for (const more of [['--dry-run'], []])
    assert.throws(() => execFileSync(process.execPath, [join(here, '..', 'deploy', 'app-mainnet.js'), '--wasm-dir', '/none', '--out', '/none/x.json', ...more], { stdio: 'pipe', env: { ...process.env, KYROS_RULE_PACKS: '/none', STELLAR_RPC_URL: 'https://rpc.invalid', MAINNET_DEPLOYER_SECRET: Keypair.random().secret() } }),
      (e: Error & { stderr: Buffer }) => /KYROS_RULE_PACKS: \/none does not exist/.test(String(e.stderr)));
});
