/**
 * A made-up mainnet configuration, with the shape sdk/src/deploy/app-mainnet.ts writes. None of these
 * contracts exists: it is served by the test only and must never be copied to app/public/mainnet.json.
 */
import { Keypair, Networks, StrKey } from '@stellar/stellar-sdk';

const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const account = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();

export const RPC = 'https://rpc.mainnet.invalid';
export const OWNER = account(1);
export const VAULT = contract(20);
export const INBOX = contract(21);
const usdc = { code: 'USDC', issuer: account(2), contract: contract(1) };

export const mainnet = {
  network: 'mainnet',
  rpcUrl: RPC,
  networkPassphrase: Networks.PUBLIC as string,
  deployedAt: '2026-01-01T00:00:00.000Z',
  noticeSecs: 86_400,
  wasm: { vault: '11'.repeat(32), inbox: '22'.repeat(32) },
  router: contract(3),
  registry: contract(4),
  tokens: { usd: usdc, eur: { code: 'EURC', issuer: account(3), contract: contract(2) } },
  cctp: { receiver: contract(5), usdc },
  conversion: { swapper: contract(6), oracle: contract(7), eurUsdAtDeploy: null as string | null },
  passkeyWalletWasmHash: '',
};
export const testnet = { ...mainnet, network: 'testnet', networkPassphrase: Networks.TESTNET as string };
export const secret = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).secret();
