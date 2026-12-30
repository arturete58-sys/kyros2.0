/**
 * Sets up what the Kyros web app uses on Stellar's public network (mainnet), and
 * writes it to app/public/mainnet.json:
 *   - the uploaded contract code (vault, inbox) and a shared Router;
 *   - a Rate Registry seeded with every rule pack's standard VAT rate and
 *     each country's public holidays for this year and the next;
 *   - Circle's USDC and EURC as the tokens (no test tokens, no faucet);
 *   - the Kyros swapper over Soroswap's router, priced by Reflector, for euro
 *     conversion;
 *   - the Kyros CCTP receiver over Circle's mainnet CCTP, so a client can pay a
 *     vault with USDC from Ethereum, Base, Arbitrum, OP or Avalanche.
 * There is no tax authority account: on mainnet each vault releases its tax to
 * its owner's own wallet on the due date. Vaults hold at most 500 of each token
 * during the beta (enforced by the contract on this network).
 *
 * The deployer key comes from the MAINNET_DEPLOYER_SECRET environment variable
 * (a GitHub secret); it needs XLM for fees and the registry's storage.
 *
 *   MAINNET_DEPLOYER_SECRET=S… node dist/deploy/app-mainnet.js --wasm-dir ../contracts/target/wasm32v1-none/release --out ../app/public/mainnet.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import { KyrosClient } from '../client.js';
import { REFLECTOR, SOROSWAP_ROUTER, STABLECOINS, stablecoinContract } from '../assets.js';
import { STELLAR_CCTP } from '../cctp.js';
import { readRuleData, simulateUploads } from './preflight.js';
import { registryHolidays } from '../workdays.js';
import { registrySyncPlan } from '../registry.js';

const args = process.argv.slice(2);
const flag = (n: string, d?: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};
const RPC = process.env.STELLAR_RPC_URL ?? 'https://mainnet.sorobanrpc.com';
const PASS = Networks.PUBLIC;
/** A day: the shortest notice a mainnet vault or registry change may have. */
const NOTICE = 86_400n;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function main(): Promise<void> {
  const secret = process.env.MAINNET_DEPLOYER_SECRET;
  if (!secret) throw new Error('MAINNET_DEPLOYER_SECRET is not set');
  const deployer = Keypair.fromSecret(secret);
  const wasmDir = flag('wasm-dir', '../contracts/target/wasm32v1-none/release')!;
  const out = flag('out', '../app/public/mainnet.json')!;
  const dryRun = args.includes('--dry-run');
  const wasm = (n: string) => readFileSync(join(wasmDir, `${n}.wasm`));
  // Read first: without the packs nothing is asked of the network, in the rehearsal or for real.
  const rules = readRuleData();
  log(`${rules.length} rule packs read, ${rules.filter((r) => r.holidays).length} with holidays`);
  const c = new KyrosClient({ rpcUrl: RPC, networkPassphrase: PASS, readAs: deployer.publicKey() });

  log(`deployer ${deployer.publicKey()}`);
  await c.server.getAccount(deployer.publicKey()); // fails clearly if the account is not funded
  const contracts = Object.fromEntries(['kyros_reserve_vault', 'kyros_inbox', 'kyros_router', 'kyros_rate_registry', 'kyros_swap_soroswap', 'kyros_cctp_pay'].map((n) => [n, wasm(n)]));
  if (dryRun) {
    const cost = await simulateUploads(c, deployer.publicKey(), contracts);
    for (const [n, x] of cost.each) log(`${n}: at most ${x} XLM`);
    log(`uploading the ${cost.each.length} contracts: at most ${cost.totalXlm} XLM. Creating them and filling the registry comes on top and can only be simulated once they are uploaded`);
    log('dry run: account found, rule packs read and every contract built; nothing sent');
    return;
  }

  log('uploading the contracts');
  const vaultHash = await c.upload(deployer, wasm('kyros_reserve_vault'));
  const inboxHash = await c.upload(deployer, wasm('kyros_inbox'));
  const routerHash = await c.upload(deployer, wasm('kyros_router'));
  const registryHash = await c.upload(deployer, wasm('kyros_rate_registry'));
  const swapperHash = await c.upload(deployer, wasm('kyros_swap_soroswap'));
  const cctpHash = await c.upload(deployer, wasm('kyros_cctp_pay'));
  const router = await c.deployRouter(deployer, routerHash);
  log(`router ${router.contractId}`);

  log('CCTP receiver over Circle\'s mainnet CCTP');
  const cctp = await c.deployCctpPay(deployer, cctpHash, { transmitter: STELLAR_CCTP.mainnet.messageTransmitter, minter: STELLAR_CCTP.mainnet.tokenMessengerMinter });

  log('rate registry, seeded with every pack\'s standard VAT');
  const registry = await c.deployRegistry(deployer, registryHash, deployer.publicKey(), NOTICE);
  const now = BigInt(Math.floor(Date.now() / 1000));
  let seeded = 0;
  for (const { pack } of rules) {
    for (const a of registrySyncPlan(pack, {}, now, NOTICE)) {
      if (a.rate !== 'standard') continue;
      if (a.kind === 'seed') await c.send(deployer, c.seedRateOp(registry.contractId, pack.country, a.rate, a.bps));
      else if (a.kind === 'publish') await c.send(deployer, c.publishRateOp(registry.contractId, pack.country, a.rate, a.from, a.bps));
      else continue;
      seeded++;
    }
  }
  log(`registry: ${seeded} entries`);

  const year = new Date().getUTCFullYear();
  const published = new Set<string>();
  for (const { holidays: data } of rules) {
    if (!data || published.has(data.country)) continue;
    published.add(data.country);
    for (const y of [year, year + 1]) {
      const days = registryHolidays(data, y);
      if (days.length) await c.send(deployer, c.setHolidaysOp(registry.contractId, data.country, y, days));
    }
  }
  log(`registry: holidays of ${published.size} countries`);

  log('euro conversion: the Kyros swapper over Soroswap');
  let swapper: string | null = null;
  try {
    swapper = (await c.deploySwapper(deployer, swapperHash, SOROSWAP_ROUTER.mainnet)).contractId;
  } catch (e) {
    log(`euro conversion not available: ${(e as Error).message}`);
  }

  const usdc = { code: 'USDC', issuer: STABLECOINS.mainnet.USDC.issuer, contract: stablecoinContract('mainnet', 'USDC') };
  const eurc = { code: 'EURC', issuer: STABLECOINS.mainnet.EURC.issuer, contract: stablecoinContract('mainnet', 'EURC') };
  const config = {
    network: 'mainnet',
    rpcUrl: RPC,
    networkPassphrase: PASS,
    deployedAt: new Date().toISOString(),
    noticeSecs: Number(NOTICE),
    wasm: { vault: vaultHash.toString('hex'), inbox: inboxHash.toString('hex') },
    router: router.contractId,
    registry: registry.contractId,
    tokens: { usd: usdc, eur: eurc },
    cctp: { receiver: cctp.contractId, usdc },
    conversion: swapper ? { swapper, oracle: REFLECTOR.mainnet.fiat, eurUsdAtDeploy: null } : null,
    // Face ID wallets are not offered on mainnet yet.
    passkeyWalletWasmHash: '',
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(config, null, 2) + '\n');
  log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
