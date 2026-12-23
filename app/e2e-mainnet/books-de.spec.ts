/**
 * Germany, the year's expenses and the VAT in the app: what the owner types reaches the tax service, and what each
 * expense deducts, each VAT return, every payment on its day and the reserve come back. The amounts are worked out by
 * hand from §§ 4, 6, 7, 7g and 9 (4a) EStG, § 19 and § 18 UStG and § 37 EStG.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 84_000, expenses: 10_860, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 90_000,
  household: { age: 40, children: [], partner: 'none' }, otherIncome: { general: 0 }, setup: { activity: 'software', client: 'business-local' },
  de: { trade: false, health: { kind: 'statutory', addOnBps: 290 }, pension: { kind: 'none' }, pensionDuty: { work: 'other', oneClient: false } },
};

async function open(page: Page, link: string, profile: object = base) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'de', answers: { ...(savedVault as { answers?: object }).answers, packId: 'de' }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId(link).click();
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(id).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(id).selectOption(v);
const add = (page: Page, id: string) => page.getByTestId(`${id}-add`).click();
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

test('expenses: trips, home office and a laptop, each by its own rule, up to the split', async ({ page }) => {
  await open(page, 'books-de-link');
  await add(page, 'gb-costs');
  await fill(page, 'gb-costs-0-xCost', '9000');
  await add(page, 'gb-costs');
  await pick(page, 'gb-costs-1-xKind', 'x-home-day');
  await fill(page, 'gb-costs-1-xHomeDays', '120');
  await add(page, 'gb-costs');
  await pick(page, 'gb-costs-2-xKind', 'x-trip-meals');
  await fill(page, 'gb-costs-2-xFullDays', '4');
  await fill(page, 'gb-costs-2-xPartDays', '2');
  await page.getByTestId('gb-costs-2-xThreeMonths').check();
  await add(page, 'gb-costs');
  await pick(page, 'gb-costs-3-xKind', 'x-trip-km');
  await fill(page, 'gb-costs-3-xTripKm', '2000');
  await page.getByTestId('gb-costs-3-xPrivateVehicle').check();
  await add(page, 'gb-assets');
  await fill(page, 'gb-assets-0-xAsset', 'Portátil');
  await pick(page, 'gb-assets-0-xDepreciation', 'x-linear');
  await fill(page, 'gb-assets-0-xAssetCost', '1440');
  await fill(page, 'gb-assets-0-xBought', '2026-03-02');
  await page.getByTestId('gb-documented').check();
  await page.getByTestId('gb-work').click();
  await expect(page.getByTestId('gb-gap')).toContainText('Vida útil');
  await fill(page, 'gb-assets-0-xLife', '3');
  await page.getByTestId('gb-assets-0-xMovable').check();
  await page.getByTestId('gb-work').click();
  // 120 x 6 = 720; 4 x 28 + 2 x 14 = 140; 2,000 x 0.30 = 600; 1,440 x 10 / 36 = 400. In all, 10,860.
  await expect(page.getByTestId('gb-reserve')).toBeVisible();
  expect([await money(page, 'gb-expense-1'), await money(page, 'gb-expense-2'), await money(page, 'gb-expense-3'), await money(page, 'gb-asset-0'), await money(page, 'gb-total')]).toEqual(['720,00', '140,00', '600,00', '400,00', '10860,00']);
  await expect(page.getByTestId('gb-reserve')).toContainText('37,73');
  await page.getByTestId('gb-split').click();
  await expect(page.getByTestId('split-new')).toContainText('37,73');
});

test('expenses: Madrid by its own rate, an electric car at a quarter of its price, a purchase with § 7g', async ({ page }) => {
  await open(page, 'books-de-link');
  await add(page, 'gb-costs');
  await pick(page, 'gb-costs-0-xKind', 'x-trip-meals');
  await pick(page, 'gb-costs-0-xAbroadPlace', 'spanien-madrid');
  await fill(page, 'gb-costs-0-xFullDays', '3');
  await page.getByTestId('gb-costs-0-xThreeMonths').check();
  await add(page, 'gb-costs');
  await fill(page, 'gb-costs-1-xCost', '5000');
  await fill(page, 'gb-costs-1-xCarCost', 'M-KY 1');
  await add(page, 'gb-costs');
  await pick(page, 'gb-costs-2-xKind', 'x-car');
  await fill(page, 'gb-costs-2-xCar', 'M-KY 1');
  await pick(page, 'gb-costs-2-xDrive', 'x-electric');
  await fill(page, 'gb-costs-2-xListPrice', '60000');
  await fill(page, 'gb-costs-2-xCarMonths', '12');
  await page.getByTestId('gb-costs-2-xOver50').check();
  await fill(page, 'gb-costs-2-xCarBought', '2026-01-02');
  await add(page, 'gb-assets');
  await fill(page, 'gb-assets-0-xAsset', 'Impresora 3D');
  await pick(page, 'gb-assets-0-xDepreciation', 'x-linear');
  await fill(page, 'gb-assets-0-xAssetCost', '10000');
  await fill(page, 'gb-assets-0-xBought', '2026-01-05');
  await fill(page, 'gb-assets-0-xLife', '5');
  await page.getByTestId('gb-assets-0-xMovable').check();
  await fill(page, 'gb-assets-0-xSpecial', '4000');
  await page.getByTestId('gb-assets-0-xProfitWithin').check();
  await page.getByTestId('gb-assets-0-xUse90').check();
  await page.getByTestId('gb-documented').check();
  await page.getByTestId('gb-work').click();
  // Madrid 42 a day: 126. The car: 60,000 / 4 x 1 % x 12 = 1,800. The printer: 2,000 and 4,000 of § 7g (5).
  await expect(page.getByTestId('gb-total')).toBeVisible();
  expect([await money(page, 'gb-expense-0'), await money(page, 'gb-private'), await money(page, 'gb-asset-0'), await money(page, 'gb-total')]).toEqual(['126,00', '−1800,00', '6000,00', '9326,00']);
  await expect(page.getByTestId('gb-stated')).toBeVisible();
});

test('VAT: four quarters and a notice of prepayments, each on its day, up to the split', async ({ page }) => {
  await open(page, 'vat-de-link');
  await page.getByTestId('gv-liberal').check();
  await fill(page, 'gv-lastTurnover', '90000');
  await fill(page, 'gv-lastTax', '8000');
  await add(page, 'gv-sales');
  await fill(page, 'gv-sales-0-yNet', '21000');
  await add(page, 'gv-purchases');
  await fill(page, 'gv-purchases-0-yPaidVat', '300');
  await page.getByTestId('gv-copy').click();
  await pick(page, 'gv-income', 'notice');
  for (const q of [0, 1, 2, 3]) await fill(page, `gv-incomeNotice-${q}`, '3750');
  await page.getByTestId('gv-work').click();
  await expect(page.getByTestId('gv-frequency')).toContainText('cada trimestre');
  // 21,000 x 19 % less 300: 3,690. The first payment, the income tax of 10 March; then the VAT of 10 April.
  for (const q of [1, 2, 3, 4]) expect(await money(page, `gv-result-2026-Q${q}`)).toBe('3690,00');
  expect([await money(page, 'gv-date-0'), await money(page, 'gv-date-1')]).toEqual(['3750,00', '3690,00']);
  await expect(page.getByTestId('gv-calendar')).toContainText('10 de marzo de 2026 · Pago anticipado de renta');
  await expect(page.getByTestId('gv-calendar')).toContainText('10 de abril de 2026 · Declaración de IVA 2026-Q1');
  await expect(page.getByTestId('gv-calendar')).toContainText('11 de enero de 2027 · Declaración de IVA 2026-Q4');
  // The notices add up to 15,000; the tax is 13,615.
  await expect(page.getByTestId('gv-lower')).toContainText('1385,00');
  await expect(page.getByTestId('gv-reserve')).toContainText('37,73');
  await page.getByTestId('gv-split').click();
  await expect(page.getByTestId('split-new')).toContainText('37,73');
});

test('VAT: a small business that crosses the limit in November owes the VAT of that sale', async ({ page }) => {
  await open(page, 'vat-de-link', { ...base, revenue: 104_000, expenses: 14_000 });
  await pick(page, 'gv-regime', 'small');
  await expect(page.getByTestId('gv-small-goods')).toBeVisible();
  await fill(page, 'gv-lastTurnover', '24000');
  await pick(page, 'gv-every', 'month');
  await add(page, 'gv-sales');
  await fill(page, 'gv-sales-0-yNet', '9500');
  await page.getByTestId('gv-copy').click();
  await pick(page, 'gv-pick', '10');
  await fill(page, 'gv-sales-0-yNet', '4000');
  await fill(page, 'gv-sales-0-yOn', '2026-11-05');
  await add(page, 'gv-sales');
  await fill(page, 'gv-sales-1-yNet', '3570');
  await page.getByTestId('gv-sales-1-yIncluded').check();
  await fill(page, 'gv-sales-1-yOn', '2026-11-10');
  await pick(page, 'gv-pick', '11');
  await fill(page, 'gv-sales-0-yNet', '2000');
  await fill(page, 'gv-sales-0-yOn', '2026-12-03');
  await page.getByTestId('gv-work').click();
  // 3,000 inside the price and 2,000: 950 on 11 January; 570 of it was never charged: 0.55 % of 104,000.
  await expect(page.getByTestId('gv-ended')).toContainText('10 de noviembre de 2026');
  expect(await money(page, 'gv-result-2026-Q4')).toBe('950,00');
  await expect(page.getByTestId('gv-extra')).toContainText('0,55');
  await expect(page.getByTestId('gv-reserve')).toContainText('38,4 %');
});
