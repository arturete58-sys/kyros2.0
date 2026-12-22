import { expect, test, type Page } from '@playwright/test';
import { Account, FeeBumpTransaction, Keypair, nativeToScVal, Operation, SorobanDataBuilder, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { checkNetwork } from '../src/network';
import type { AppConfig } from '../src/config';
import { INBOX, mainnet, OWNER, RPC, secret, testnet, VAULT } from './config';

const U = 10_000_000n;
const as = (c: object) => c as AppConfig;
/** The tax engine's API, when it runs here; the build must name the same one (VITE_KYROS_TAX_API). */
const ENGINE = process.env.KYROS_TAX_API ?? '';

/** What the made-up network was asked. `sent` must stay empty: nothing is ever submitted. */
interface Seen {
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

async function madeUpMainnet(page: Page, cfg: object = mainnet, o: { feeKeyXlm?: string } = {}): Promise<Seen> {
  const seen: Seen = { sent: [], signed: [], outside: [], errors: [] };
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('dialog', (d) => void d.dismiss());
  const own = 'http://localhost:4174/';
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
async function wallet(page: Page, vault: boolean) {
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
    [OWNER, vault ? JSON.stringify(savedVault) : ''] as const,
  );
}
const asked = (page: Page) => page.evaluate(() => (window as never as { asked: string[] }).asked);

const savedVault = {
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
async function ownerAccount(page: Page) {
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

async function connect(page: Page) {
  await page.getByTestId('connect-wallet').click();
  await page.getByText('Rabet').first().click();
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await expect(page.getByTestId('error')).toHaveCount(0);
}

/** No screen of the mainnet app may speak of test money or offer a simulated payment. */
async function realMoneyScreen(page: Page, where: string) {
  const text = await page.locator('body').innerText();
  expect(text, where).not.toMatch(/testnet|dinero de prueba|red de pruebas|no es real|cliente de pruebas|faucet|simular/i);
  await expect(page.getByTestId('network'), where).toContainText('dinero real');
}

test('the network guard: mainnet only on a clean mainnet configuration, and testnet never on the public network', () => {
  expect(() => checkNetwork(as(mainnet), 'mainnet')).not.toThrow();
  expect(() => checkNetwork(as({ ...testnet, faucetSecret: secret, taxAccount: OWNER, publicMoney: { code: 'TUSD', issuer: OWNER, contract: VAULT, issuerSecret: secret } }), 'testnet')).not.toThrow();

  // Anything of the test network in a mainnet configuration.
  for (const [what, extra] of Object.entries({
    faucetSecret: { faucetSecret: secret },
    taxAccount: { taxAccount: OWNER },
    publicMoney: { publicMoney: { code: 'TUSD', issuer: OWNER, contract: VAULT, issuerSecret: secret } },
    'a test issuer without its key': { publicMoney: { code: 'TUSD', issuer: OWNER, contract: VAULT } },
    'a secret key under any name': { other: { nested: [secret] } },
    'the test network passphrase': { networkPassphrase: testnet.networkPassphrase },
    'less than a day of notice': { noticeSecs: 60 },
  }))
    expect(() => checkNetwork(as({ ...mainnet, ...extra }), 'mainnet'), what).toThrow();

  // Testnet with the public network, and a configuration of the other build.
  expect(() => checkNetwork(as({ ...testnet, networkPassphrase: mainnet.networkPassphrase }), 'testnet')).toThrow();
  expect(() => checkNetwork(as(mainnet), 'testnet')).toThrow();
  expect(() => checkNetwork(as(testnet), 'mainnet')).toThrow();
});

test('the mainnet build starts, and every screen opens without sending anything', async ({ page }) => {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true);
  await page.goto('./');
  await expect(page.getByTestId('connect-wallet')).toBeVisible();
  // Face ID wallets are not offered on mainnet yet.
  await expect(page.getByTestId('create-passkey')).toHaveCount(0);
  await realMoneyScreen(page, 'welcome');
  await connect(page);

  await expect(page.locator('.greet')).toBeVisible();
  // The figures of the made-up vault were read: this is the real home, not an empty shell.
  await expect(page.getByText('250,00').first()).toBeVisible();
  await expect(page.getByTestId('simulate-payment')).toHaveCount(0);
  await realMoneyScreen(page, 'home');

  const tab = async (name: string) => page.locator('.tabs').getByRole('button', { name }).click();
  for (const name of await page.locator('.tabs button').allInnerTexts()) {
    await tab(name.trim());
    await expect(page.locator('.content').first()).toBeVisible();
    await page.waitForTimeout(300);
    await realMoneyScreen(page, name.trim());
  }
  await tab('Ajustes');
  const links = await page.locator('.link-card').count();
  expect(links).toBeGreaterThan(4);
  for (let i = 0; i < links; i++) {
    await tab('Ajustes');
    const card = page.locator('.link-card').nth(i);
    const what = (await card.innerText()).split('\n')[0];
    await card.click();
    await expect(page.locator('.link-card').nth(4)).toHaveCount(0);
    await page.waitForTimeout(300);
    await realMoneyScreen(page, what);
    // Some screens have no tabs: their own way back is the first button.
    if (!(await page.locator('.tabs').count())) await page.locator('.top .back').click();
  }

  expect(seen.sent).toEqual([]);
  expect(await asked(page)).toEqual([]);
  expect(seen.errors).toEqual([]);
  // Not even a read goes to testnet, friendbot or a faucet.
  expect(seen.outside.filter((u) => /testnet|friendbot|sepolia|sandbox/.test(u))).toEqual([]);
});

test('mainnet onboarding: without a vault the questions show, and nothing is funded or sent', async ({ page }) => {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, false);
  await page.goto('./');
  await connect(page);
  await expect(page.getByText('¿Dónde vives la mayor parte del año?')).toBeVisible();
  await realMoneyScreen(page, 'onboarding');
  expect(seen.sent).toEqual([]);
  expect(await asked(page)).toEqual([]);
});

test('creating a vault asks the owner to fund the fee key first, on the public network, and stops if they say no', async ({ page }) => {
  test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API): the plan is its answer');
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, false);
  await page.goto('./');
  await connect(page);
  await page.getByLabel('País').selectOption('de');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByTestId('profile-form')).toBeVisible();
  // Only the questions the service asks are on the screen.
  for (const [id, v] of Object.entries({ 'q-vatScope': 'domestic', 'q-region': 'none', 'q-vatSmallEnterprise': 'outside', 'q-de-trade': 'no', 'q-de-health': 'statutory', 'q-de-pension': 'none' })) if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v);
  for (const [id, v] of Object.entries({ 'q-expenses': '6000', 'q-lastYearTurnover': '60000', 'q-activityStart': '2020-01-15', 'q-hh-age': '35', 'q-otherIncome': '0', 'q-de-addon': '2,5' })) if (await page.getByTestId(id).count()) await page.getByTestId(id).fill(v);
  await page.getByTestId('q-de-nokids').check();
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  await realMoneyScreen(page, 'plan');
  await page.getByTestId('create-vault').click();
  await expect(page.getByTestId('error')).toBeVisible();

  // One request to sign, from the owner's account on the public network: 3 XLM to a new account that only pays fees.
  const [request, ...more] = await asked(page);
  expect(more).toEqual([]);
  const [net, tx] = request.split(' ');
  expect(net).toBe('mainnet');
  const t = TransactionBuilder.fromXDR(tx, mainnet.networkPassphrase);
  if (t instanceof FeeBumpTransaction) throw new Error('not a fee bump');
  expect(t.source).toBe(OWNER);
  expect(t.operations).toHaveLength(1);
  const op = t.operations[0] as Operation.CreateAccount;
  expect(op.type).toBe('createAccount');
  expect(Number(op.startingBalance)).toBe(3);
  expect(op.destination).not.toBe(OWNER);
  expect(seen.sent).toEqual([]);
});

test('a mainnet configuration with a test key in it does not start', async ({ page }) => {
  await madeUpMainnet(page, { ...mainnet, faucetSecret: secret });
  await page.goto('./');
  await expect(page.getByTestId('config-error')).toBeVisible();
  await expect(page.getByTestId('connect-wallet')).toHaveCount(0);
});

const link = `./#pagar?v=${VAULT}&r=${'ab'.repeat(32)}&a=${1_210n * U}`;

test('the payment link on mainnet: no simulated client, and no payment from another network while nobody can finish it', async ({ page }) => {
  const seen = await madeUpMainnet(page);
  await page.goto(link);
  await expect(page.getByText('1210 USDC')).toBeVisible();
  await realMoneyScreen(page, 'payment link');
  await expect(page.getByText('Simular el pago')).toHaveCount(0);
  // Burning USDC elsewhere needs somebody to pay the fee on Stellar: without it, it is not offered.
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId('cross-chain')).toHaveCount(0);
  expect(seen.sent).toEqual([]);
});

test('the payment link offers other networks once this browser can pay the fee on Stellar', async ({ page }) => {
  await madeUpMainnet(page, mainnet, { feeKeyXlm: '2.5' });
  await page.goto(link);
  await expect(page.getByTestId('cross-chain')).toBeVisible();
  await expect(page.getByTestId('cross-chain')).not.toContainText(/sepolia|fuji/i);
});
