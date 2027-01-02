/** A made-up public network and wallet for the tests of the mainnet build: nothing is ever sent. */
import { expect, type Page } from '@playwright/test';
import { Account, FeeBumpTransaction, Keypair, nativeToScVal, Operation, SorobanDataBuilder, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { INBOX, mainnet, OWNER, RPC, VAULT } from './config';

export const U = 10_000_000n;
/** The tax engine's API, when it runs here; the build must name the same one (VITE_KYROS_TAX_API). */
export const ENGINE = process.env.KYROS_TAX_API ?? '';

/** What the made-up network was asked. `sent` must stay empty: nothing is ever submitted. */
export interface Seen {
  sent: string[];
  signed: string[];
  outside: string[];
  errors: string[];
}

const map = (o: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));
const i128 = (v: bigint) => nativeToScVal(v, { type: 'i128' });

/** The value a read of the made-up vault returns; undefined: the call fails, as an unknown one would. */
function readValue(tx: string): xdr.ScVal | undefined {
  const t = TransactionBuilder.fromXDR(tx, mainnet.networkPassphrase);
  if (t instanceof FeeBumpTransaction) return undefined;
  const op = t.operations[0] as Operation.InvokeHostFunction;
  if (op.type !== 'invokeHostFunction' || op.func.switch().name !== 'hostFunctionTypeInvokeContract') return undefined;
  switch (op.func.invokeContract().functionName().toString()) {
    case 'balance':
      return i128(1_000n * U);
    case 'position':
      return map({ held: i128(250n * U), invested: i128(0n), liquid: i128(250n * U), surplus: i128(0n) });
    case 'current_period':
      return xdr.ScVal.scvU32(227);
    case 'accepts':
      return xdr.ScVal.scvBool(true);
    default:
      return undefined;
  }
}

export async function madeUpMainnet(page: Page, cfg: object = mainnet, o: { feeKeyXlm?: string } = {}): Promise<Seen> {
  const seen: Seen = { sent: [], signed: [], outside: [], errors: [] };
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('dialog', (d) => void d.dismiss());
  const own = `http://localhost:${process.env.KYROS_E2E_PORT ?? '4174'}` + '/';
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.endsWith('/mainnet.json')) return route.fulfill({ json: cfg });
    if (url.startsWith(own) || url.startsWith('data:') || url.startsWith('blob:')) return route.fallback();
    if (url.startsWith(RPC)) {
      const b = req.postDataJSON() as { id: number; method: string; params?: { transaction?: string } };
      const ok = (result: unknown) => route.fulfill({ json: { jsonrpc: '2.0', id: b.id, result } });
      if (b.method === 'sendTransaction') {
        seen.sent.push(b.params?.transaction ?? '');
        return route.abort();
      }
      if (b.method === 'getLatestLedger') return ok({ id: '0'.repeat(64), protocolVersion: 26, sequence: 60_000_000 });
      if (b.method === 'getEvents') return ok({ events: [], latestLedger: 60_000_000, cursor: '' });
      if (b.method === 'getLedgerEntries') return ok({ entries: [], latestLedger: 60_000_000 });
      if (b.method === 'simulateTransaction') {
        const v = readValue(b.params!.transaction!);
        return ok(v ? { latestLedger: 60_000_000, minResourceFee: '100', transactionData: EMPTY_DATA, results: [{ xdr: v.toXDR('base64'), auth: [] }] } : { latestLedger: 60_000_000, error: 'HostError: not in the made-up network' });
      }
      return ok({});
    }
    if (url.startsWith('https://horizon.stellar.org/accounts/')) {
      if (url.endsWith(OWNER))
        return route.fulfill({
          json: {
            balances: [
              { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: mainnet.tokens.usd.issuer, balance: '1000' },
              { asset_type: 'credit_alphanum4', asset_code: 'EURC', asset_issuer: mainnet.tokens.eur.issuer, balance: '1000' },
              { asset_type: 'native', balance: '20' },
            ],
          },
        });
      // Any other account is this browser's fee key.
      return o.feeKeyXlm ? route.fulfill({ json: { balances: [{ asset_type: 'native', balance: o.feeKeyXlm }] } }) : route.fulfill({ status: 404, json: {} });
    }
    // The tax engine on this machine, when there is one (KYROS_TAX_API): it moves no money.
    if (ENGINE && url.startsWith(ENGINE)) return route.fallback();
    seen.outside.push(url);
    return route.abort();
  });
  return seen;
}

const EMPTY_DATA = new SorobanDataBuilder().build().toXDR('base64');

/** A browser wallet (Rabet's interface) that says who it is and refuses to sign, writing down that it was asked. */
export async function wallet(page: Page, vault: boolean, saved: object = savedVault) {
  await page.addInitScript(
    ([owner, v]) => {
      (window as never as { asked: string[] }).asked = [];
      (window as never as { rabet: object }).rabet = {
        connect: async () => ({ publicKey: owner }),
        sign: async (tx: string, net: string) => {
          (window as never as { asked: string[] }).asked.push(`${net} ${tx}`);
          throw new Error('the owner said no');
        },
      };
      if (v) localStorage.setItem(`kyros.mainnet.vault.${owner}`, v);
    },
    [OWNER, vault ? JSON.stringify(saved) : ''] as const,
  );
}
export const asked = (page: Page) => page.evaluate(() => (window as never as { asked: string[] }).asked);

export const savedVault = {
  vault: VAULT,
  inbox: INBOX,
  owner: OWNER,
  answers: { packId: 'es', region: 'MD', resident: 'yes', activity: 'software', client: 'business-local', revenue: 45_000 },
  rule: { vatBps: 2100, buckets: [{ name: 'irpf', bps: 2000 }] },
  presetId: 'general',
  createdAt: '2026-10-05T09:00:00.000Z',
  deployedAt: mainnet.deployedAt,
};

/** getAccount reads a ledger entry: the owner's account, for the wallet to connect. */
export async function ownerAccount(page: Page) {
  const id = xdr.PublicKey.publicKeyTypeEd25519(Keypair.fromPublicKey(OWNER).rawPublicKey());
  const entry = xdr.LedgerEntryData.account(
    new xdr.AccountEntry({
      accountId: id,
      balance: xdr.Int64.fromString('200000000'),
      seqNum: xdr.Int64.fromString(new Account(OWNER, '1').sequenceNumber()),
      numSubEntries: 0,
      inflationDest: null,
      flags: 0,
      homeDomain: '',
      thresholds: Buffer.from([1, 0, 0, 0]),
      signers: [],
      ext: xdr.AccountEntryExt.fromXDR(Buffer.alloc(4)),
    }),
  );
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: id })).toXDR('base64');
  await page.route(`${RPC}/**`, async (route) => {
    const b = route.request().postDataJSON() as { id: number; method: string; params?: { keys?: string[] } };
    if (b.method !== 'getLedgerEntries' || b.params?.keys?.[0] !== key) return route.fallback();
    return route.fulfill({ json: { jsonrpc: '2.0', id: b.id, result: { latestLedger: 60_000_000, entries: [{ key, xdr: entry.toXDR('base64'), lastModifiedLedgerSeq: 1 }] } } });
  });
}

export async function connect(page: Page) {
  await page.getByTestId('connect-wallet').click();
  await page.getByText('Rabet').first().click();
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await expect(page.getByTestId('error')).toHaveCount(0);
}

/** No screen of the mainnet app may speak of test money or offer a simulated payment. */
export async function realMoneyScreen(page: Page, where: string) {
  const text = await page.locator('body').innerText();
  expect(text, where).not.toMatch(/testnet|dinero de prueba|red de pruebas|no es real|cliente de pruebas|faucet|simular/i);
  await expect(page.getByTestId('network'), where).toContainText('dinero real');
}
