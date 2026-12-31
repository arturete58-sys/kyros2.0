/**
 * Crypto-assets in the app: each movement written by the owner reaches the tax service, and what is taxed, the tax it adds
 * and the reserve come back. The amounts are worked out by hand from §§ 22, 23 and 32a EStG, the same as in the whole cases
 * of the engine.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 60_000, expenses: 10_000, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 90_000,
  household: { age: 40, children: [], partner: 'none' }, otherIncome: { general: 0 }, setup: { activity: 'software', client: 'business-local' },
  de: { trade: false, pensionDuty: { work: 'other', oneClient: false, employee: false }, pension: { kind: 'none' }, health: { kind: 'statutory', addOnBps: 290 } },
};
async function open(page: Page, profile: object = base, packId = 'de') {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId, answers: { ...(savedVault as { answers?: object }).answers, packId }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('crypto-link').click();
  await expect(page.getByTestId('cr-form')).toBeVisible();
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(`cr-${id}`).fill(v);
/** Adds a movement; its number is its place in the list. */
async function move(page: Page, i: number, kind: string, x: Record<string, string>) {
  await page.getByTestId('cr-moves-add').click();
  await page.getByTestId(`cr-moves-${i}-cKind`).selectOption(`c-${kind}`);
  for (const [k, v] of Object.entries(x)) await fill(page, `moves-${i}-${k}`, v);
}
const work = (page: Page) => page.getByTestId('cr-work').click();

test('a sale within the year, an exchange after it and a reward, naming the purchases: what is taxed and the reserve', async ({ page }) => {
  await open(page);
  await move(page, 0, 'buy', { cDate: '2025-11-10', cAsset: 'btc', cAmount: '0,5', cEuros: '20.000' });
  await move(page, 1, 'buy', { cDate: '2024-02-01', cAsset: 'ETH', cAmount: '2', cEuros: '4.000' });
  await move(page, 2, 'yield', { cDate: '2026-04-01', cAsset: 'SOL', cAmount: '3', cEuros: '400', cMarket: 'Kraken' });
  await move(page, 3, 'sell', { cDate: '2026-05-04', cAsset: 'BTC', cAmount: '0,5', cEuros: '24.000', cFee: '100', cLots: '1' });
  await move(page, 4, 'swap', { cDate: '2026-06-01', cAsset: 'ETH', cAmount: '2', cToAsset: 'ADA', cToAmount: '9.000', cEuros: '6.000', cMarket: 'Kraken', cLots: '2' });
  await fill(page, 'otherServices', '0');
  await fill(page, 'otherProvisions', '0');
  // What decides the thresholds is asked for, and so is an amount that can be read two ways.
  await fill(page, 'otherSales', '0');
  await work(page);
  await expect(page.getByTestId('cr-gap')).toContainText('sin separador de miles');
  await fill(page, 'moves-4-cToAmount', '9000');
  await fill(page, 'otherSales', '');
  await work(page);
  await expect(page.getByTestId('cr-gap')).toContainText('otras ventas privadas');
  await fill(page, 'otherSales', '0');
  await work(page);
  // 24,000 - 100 - 20,000 = 3,900 and 400 of rewards; 7,974 of tax and 11,879.30 of contributions of 60,000, plus 4.
  await expect(page.getByTestId('cr-taxed')).toContainText('3900,00');
  await expect(page.getByTestId('cr-rewards')).toContainText('400,00');
  await expect(page.getByTestId('cr-own')).toContainText('0,00');
  await expect(page.getByTestId('cr-order')).toContainText('has indicado');
  await expect(page.getByTestId('cr-reserve')).toContainText('37,09');
  await page.getByTestId('cr-split').click();
  await expect(page.getByTestId('cr-form')).toHaveCount(0);
});

test('without naming the purchases the dearest order is taken, and the tax of the crypto-assets is said to be apart', async ({ page }) => {
  await open(page, { ...base, revenue: 80_000, otherIncome: { general: 20_000, deductions: 0 }, de: { ...base.de, special: { donations: 0, carry: 0, churchPaid: 0, churchRefund: 0, activityTurnoverPayroll: 0, otherTurnoverPayroll: 0, confirmed: true }, health: { kind: 'private', premium: 6_000, basic: 5_000, care: 600 } } });
  await move(page, 0, 'buy', { cDate: '2025-02-03', cAsset: 'BTC', cAmount: '0,5', cEuros: '10.000', cWallet: 'A' });
  await move(page, 1, 'buy', { cDate: '2025-12-01', cAsset: 'BTC', cAmount: '0,5', cEuros: '40.000', cWallet: 'B' });
  await move(page, 2, 'sell', { cDate: '2026-03-20', cAsset: 'BTC', cAmount: '0,5', cEuros: '42.000', cWallet: 'A' });
  for (const k of ['otherSales', 'otherServices', 'otherProvisions']) await fill(page, k, '0');
  await work(page);
  await expect(page.getByTestId('cr-taxed')).toContainText('2000,00');
  await expect(page.getByTestId('cr-order')).toContainText('el orden que más tributa');
  await expect(page.getByTestId('cr-apart')).toContainText('502,00');
  await expect(page.getByTestId('cr-reserve')).toContainText('41,41');
});

test('fees in crypto-assets: without saying that the revenue holds them no reserve is offered', async ({ page }) => {
  await open(page, { ...base, revenue: 40_000, expenses: 4_000 });
  await move(page, 0, 'income', { cDate: '2026-01-05', cAsset: 'USDC', cAmount: '1000', cEuros: '900', cMarket: 'Kraken' });
  await move(page, 1, 'sell', { cDate: '2026-02-05', cAsset: 'USDC', cAmount: '1000', cEuros: '950' });
  for (const k of ['otherSales', 'otherServices', 'otherProvisions']) await fill(page, k, '0');
  await work(page);
  await expect(page.getByTestId('cr-gap')).toContainText('cobras en criptoactivos');
  await page.getByTestId('cr-fees').selectOption('kept');
  await work(page);
  await expect(page.getByTestId('cr-unbacked')).toBeVisible();
  await expect(page.getByTestId('cr-split')).toHaveCount(0);
  await page.getByTestId('cr-inRevenue').check();
  await work(page);
  await expect(page.getByTestId('cr-reserve')).toContainText('32,4 %');
});

const abroad = (jurisdiction: 'fr' | 'pt', facts: object) => ({ jurisdiction, year: 2026, activity: 'software', client: 'business-local', revenue: 40_000, expenses: 0, setup: { activity: 'software', client: 'business-local' }, [jurisdiction]: facts });

test('France: one portfolio, the flat rate with the social levies, and the scale beside it', async ({ page }) => {
  await open(page, abroad('fr', { household: { filing: 'single', fullChildren: 0, sharedChildren: 0, otherNetTaxableEur: 0 } }), 'fr');
  await move(page, 0, 'buy', { cDate: '2025-02-03', cAsset: 'BTC', cAmount: '1', cEuros: '10.000' });
  await move(page, 1, 'sell', { cDate: '2026-05-04', cAsset: 'BTC', cAmount: '0,5', cEuros: '8.000', cFee: '100' });
  await page.getByTestId('cr-complete').check();
  await work(page);
  await expect(page.getByTestId('cr-gap')).toContainText('justo antes');
  await fill(page, 'moves-1-cPortfolio', '16.000');
  await fill(page, 'taxable', '20.000');
  await work(page);
  // 8,000 - 100 - 10,000 x 8,000 / 16,000 = 2,900: 371.20 of tax and 539.40 of social levies (18.6 %).
  await expect(page.getByTestId('cr-net')).toContainText('2900,00');
  await expect(page.getByTestId('cr-tax')).toContainText('910,60');
  await expect(page.getByTestId('cr-lower')).toContainText('al tipo fijo');
  await expect(page.getByTestId('cr-apart')).toContainText('910,60');
  // It is apart from the activity: no split is offered with it.
  await expect(page.getByTestId('cr-split')).toHaveCount(0);
});

test('Portugal: the oldest units of the platform go first, 365 days are not taxed, and the scale beside the 28 %', async ({ page }) => {
  await open(page, abroad('pt', { residence: 'mainland', household: { joint: false, otherTaxable: 0 } }), 'pt');
  await move(page, 0, 'buy', { cDate: '2024-01-10', cAsset: 'ETH', cAmount: '1', cEuros: '1.000', cWallet: 'Kraken' });
  await move(page, 1, 'buy', { cDate: '2026-02-02', cAsset: 'ETH', cAmount: '2', cEuros: '4.000', cWallet: 'Kraken' });
  await move(page, 2, 'sell', { cDate: '2026-06-01', cAsset: 'ETH', cAmount: '3', cEuros: '10.500' });
  await page.getByTestId('cr-cooperative').check();
  await work(page);
  await expect(page.getByTestId('cr-gap')).toContainText('plataforma');
  await fill(page, 'moves-2-cWallet', 'Kraken');
  await fill(page, 'taxable', '10.000');
  await work(page);
  // The unit of 2024 is out. The other two: 7,000 - 4,000 = 3,000, at 28 %.
  await expect(page.getByTestId('cr-net')).toContainText('3000,00');
  await expect(page.getByTestId('cr-tax')).toContainText('840,00');
  await expect(page.getByTestId('cr-lower')).toContainText('con la escala');
});
