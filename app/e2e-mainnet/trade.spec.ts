/**
 * Germany, the business in the app: what the owner types reaches the tax service, and the qualification, the trade tax,
 * its credit and the reserve come back. The amounts are worked out by hand from §§ 7 to 11, 16 and 28 to 31 GewStG and
 * § 35 EStG: a profit of 100,000 less 24,500 is 75,500, and 3.5 % of it 2,642.50.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 120_000, expenses: 20_000, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 100_000,
  household: { age: 40, children: [] }, otherIncome: { general: 0 }, de: { trade: false, health: { kind: 'statutory', addOnBps: 280 }, pension: { kind: 'none' } }, setup: { activity: 'software', client: 'business-local' },
};

async function open(page: Page, profile: object = base) {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'de', answers: { ...(savedVault as { answers?: object }).answers, packId: 'de' }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('trade-link').click();
  await expect(page.getByTestId('trade-form')).toBeVisible();
  return seen;
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(id).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(id).selectOption(v);
const add = (page: Page, id: string) => page.getByTestId(`${id}-add`).click();
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

test('a shop in Munich: the published multiplier guides, and only the confirmed one can be set aside', async ({ page }) => {
  await open(page);
  await pick(page, 'trade-activity', 'commerce');
  await pick(page, 'trade-mixed', 'none');
  await fill(page, 'trade-search', 'München');
  await page.getByTestId('trade-pick-09162000').click();
  await expect(page.getByTestId('trade-published')).toContainText('490');
  await page.getByTestId('trade-noAdjustments').check();
  await page.getByTestId('trade-work').click();
  // 2,642.50 x 490 % = 12,948.25; the credit is 4 x 2,642.50 = 10,570.
  await expect(page.getByTestId('trade-unbacked')).toBeVisible();
  expect(await money(page, 'trade-tax')).toBe('12948,25');
  await expect(page.getByTestId('trade-split')).toHaveCount(0);
  await fill(page, 'trade-multiplier', '490');
  await page.getByTestId('trade-work').click();
  await expect(page.getByTestId('trade-reserve')).toBeVisible();
  expect([await money(page, 'trade-base'), await money(page, 'trade-tax'), await money(page, 'trade-credit')]).toEqual(['75500,00', '12948,25', '10570,00']);
  // The split to sign comes from the same facts; nothing changes until the owner signs.
  await expect(page.getByTestId('trade-reserve')).toContainText('38,77');
  await page.getByTestId('trade-split').click();
  await expect(page.getByTestId('split-new')).toContainText('38,77');
});

test('an engineer pays no trade tax; without the training it is a trade', async ({ page }) => {
  await open(page);
  await pick(page, 'trade-activity', 'engineer');
  await page.getByTestId('trade-work').click();
  await expect(page.getByTestId('trade-unbacked')).toBeVisible();
  await pick(page, 'trade-personal', 'yes');
  await pick(page, 'trade-qualified', 'yes');
  await pick(page, 'trade-mixed', 'none');
  await page.getByTestId('trade-work').click();
  await expect(page.getByTestId('trade-kind')).toContainText('profesión liberal: no pagas');
  await expect(page.getByTestId('trade-reserve')).toContainText('37,22');
  await expect(page.getByTestId('trade-tax')).toHaveCount(0);
  await pick(page, 'trade-qualified', 'no');
  await fill(page, 'trade-multiplier', '400');
  await page.getByTestId('trade-noAdjustments').check();
  await page.getByTestId('trade-work').click();
  await expect(page.getByTestId('trade-tax')).toBeVisible();
  expect(await money(page, 'trade-tax')).toBe('10570,00');
});

test('two establishments, land tax and an earlier loss: each one counts as the law says', async ({ page }) => {
  await open(page);
  await pick(page, 'trade-decided', 'trade');
  await page.getByTestId('trade-several').check();
  await add(page, 'trade-establishments');
  await fill(page, 'trade-establishments-0-multiplier', '400');
  await fill(page, 'trade-establishments-0-wages', '60900');
  await fill(page, 'trade-establishments-0-ownWorkPct', '100');
  await page.getByTestId('trade-establishments-0-management').check();
  await add(page, 'trade-establishments');
  await fill(page, 'trade-establishments-1-multiplier', '300');
  await fill(page, 'trade-establishments-1-wages', '15400');
  await fill(page, 'trade-establishments-1-ownWorkPct', '0');
  await add(page, 'trade-adjustments');
  await pick(page, 'trade-adjustments-0-tradeAdjustment', 'ga-land');
  await fill(page, 'trade-adjustments-0-amount', '1000');
  await fill(page, 'trade-loss', '4000');
  await page.getByTestId('trade-work').click();
  // 100,000 - 1,000 - 4,000 = 95,000; less 24,500, 70,500; 3.5 % = 2,467.50. Wages 85,000 and 15,000 of 100,000:
  // 2,097.37 and 370.13; at 400 % and 300 %, 8,389.48 and 1,110.39.
  await expect(page.getByTestId('trade-tax')).toBeVisible();
  expect([await money(page, 'trade-base'), await money(page, 'trade-loss-used'), await money(page, 'trade-share-0'), await money(page, 'trade-share-1')]).toEqual(['70500,00', '4000,00', '8389,48', '1110,39']);
});

test('a private health cover the service cannot back yet: the taxes are shown and nothing can be signed', async ({ page }) => {
  await open(page, { ...base, de: { ...base.de, health: { kind: 'private', premium: 6_000, basic: 6_000 } } });
  await pick(page, 'trade-decided', 'liberal');
  await page.getByTestId('trade-work').click();
  await expect(page.getByTestId('trade-social')).toBeVisible();
  await expect(page.getByTestId('trade-split')).toHaveCount(0);
});
