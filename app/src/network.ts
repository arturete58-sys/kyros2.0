/**
 * Which network a build may run on. The public network moves real money, so the mainnet build starts only
 * with a clean mainnet configuration: nothing of the test network in it, above all no secret key. The
 * testnet build, whose configuration carries test keys on purpose, never runs on the public network.
 */
import { Networks } from '@stellar/stellar-sdk';
import type { AppConfig } from './config';

/** A day: the shortest notice a vault accepts on the public network. */
const MIN_MAINNET_NOTICE_SECS = 86_400;

export function checkNetwork(cfg: AppConfig, build: AppConfig['network']): void {
  const refuse = (why: string): never => {
    throw new Error(`Kyros (${build}) does not start: ${why}.`);
  };
  if (cfg.network !== build) refuse(`its configuration is for ${String(cfg.network)}`);
  const open = cfg.networkPassphrase === Networks.PUBLIC;
  if (build !== 'mainnet') {
    if (open) refuse('the testnet app cannot use the public network');
    return;
  }
  if (!open) refuse('the mainnet app needs the public network');
  if (cfg.faucetSecret) refuse('there is a test faucet key in its configuration');
  if (cfg.taxAccount) refuse('there is a test tax account in its configuration');
  if (cfg.publicMoney) refuse('there is a test issuer in its configuration');
  // Whatever its name: a secret key has no place in a published mainnet configuration.
  if (/"S[A-Z2-7]{55}"/.test(JSON.stringify(cfg))) refuse('there is a secret key in its configuration');
  if (!(cfg.noticeSecs >= MIN_MAINNET_NOTICE_SECS)) refuse('its notice is shorter than a day');
}
