import { t } from './i18n';
/** What the deployment workflow wrote: app/public/testnet.json, or app/public/mainnet.json for the mainnet build. */
export interface AppConfig {
  network: 'testnet' | 'mainnet';
  rpcUrl: string;
  networkPassphrase: string;
  deployedAt: string;
  noticeSecs: number;
  wasm: { vault: string; inbox: string };
  router: string;
  registry: string;
  tokens: { usd: Token; eur: Token };
  /**
   * Testnet only, and public on purpose: the key of the issuer of the test tokens, so the app can give test
   * money to a simulated client. It is made anew at each deployment, holds nothing of value and controls
   * nothing else; the mainnet configuration has none (see docs/threat-model.md).
   */
  faucetSecret?: string;
  /** Testnet only: a test tax authority. On mainnet the tax is released to the owner's own wallet on its due date. */
  taxAccount?: string;
  conversion: { swapper: string; oracle: string; eurUsdAtDeploy: string | null } | null;
  /** Cross-chain payments: the Kyros CCTP receiver and Circle's testnet USDC they arrive in (older deployments have none). */
  cctp?: { receiver: string; usdc: Token };
  /** passkey-kit's smart-wallet code; empty where Face ID wallets are not offered yet (mainnet). */
  passkeyWalletWasmHash: string;
  /** A test digital dollar issued like public money (holders need authorization); its issuer key lets the app authorize a vault on testnet. */
  publicMoney?: Token & { issuerSecret: string };
}

export interface Token {
  code: string;
  issuer: string;
  contract: string;
}

/** The network this build runs on (VITE_KYROS_NETWORK=mainnet for the mainnet build). */
export const NETWORK: 'testnet' | 'mainnet' = import.meta.env.VITE_KYROS_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
export const isMainnet = (c: { network: string }) => c.network === 'mainnet';

/** Where the tax goes on its due date: the test authority on testnet, the owner's own wallet on mainnet. */
export const taxDestinationFor = (c: AppConfig, owner: string) => c.taxAccount ?? owner;

export async function loadConfig(): Promise<AppConfig> {
  const file = `${NETWORK}.json`;
  const notDeployed = NETWORK === 'mainnet' ? 'notDeployedMainnet' : 'notDeployed';
  const r = await fetch(`${import.meta.env.BASE_URL}${file}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${t(notDeployed)} (${file})`);
  const c = (await r.json()) as Partial<AppConfig>;
  if (!c.router || !c.rpcUrl) throw new Error(t(notDeployed));
  return c as AppConfig;
}
