import { acceptYear, expect, test } from './clock';
import { FeeBumpTransaction, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { checkNetwork } from '../src/network';
import type { AppConfig } from '../src/config';
import { mainnet, OWNER, secret, testnet, VAULT } from './config';
import { asked, connect, ENGINE, madeUpMainnet, ownerAccount, realMoneyScreen, U, wallet } from './harness';

const as = (c: object) => c as AppConfig;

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
  // Real money: the terms are the website's, not those of the test network.
  await expect(page.getByRole('link', { name: 'Condiciones' })).toHaveAttribute('href', 'https://kyrosfinance.com/legal/es/terms.html');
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
  // A partner is asked, never assumed: with what was answered so far nothing can be created.
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('q-hh-age')).toHaveCount(0);
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('q-de-partner').selectOption('none');
  await page.getByTestId('profile-apply').click();
  await acceptYear(page);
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
