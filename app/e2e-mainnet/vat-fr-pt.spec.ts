/**
 * France and Portugal, the VAT returns in the app: what the owner types for each month reaches the tax service, and each
 * return, every payment on its day and the reserve come back. The amounts are worked out by hand from the notice of the
 * CA3 and arts. 283 and 287 CGI, and from arts. 19, 22, 27 and 41 CIVA.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const PT = {
  jurisdiction: 'pt', year: 2026, activity: 'software', client: 'business-local', revenue: 60_000, expenses: 0, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 60_000, activityStart: '2020-01-15', setup: { activity: 'software', client: 'business-local' },
  pt: {
    currentRegime: 'simplified', residence: 'mainland', activityStart: '2020-01-15', framing: 'first', socialScheme: 'general', categoryAorH: false, ceasedWithinFiveYears: false, activityYear: 7, justifiedExpenses: 0, contributionsPaid: 'when-due',
    listedProfession: true, ownCompany: false, irsJovem: false, prepayments: { none: true }, socialDeclarations: { rate: 'independent', openingDecember: 600, declarations: [1, 4, 7, 10].map((month) => ({ month, services: 15_000 })) },
    household: { joint: false, otherTaxable: 0, dependants: [] },
  },
};
const FR = {
  jurisdiction: 'fr', year: 2026, activity: 'software', client: 'business-local', revenue: 24_000, expenses: 0, vatScope: 'domestic', activityStart: '2020-01-15', setup: { activity: 'software', client: 'business-local' },
  fr: {
    micro: { kind: 'bnc', previousYearEur: 24_000, twoYearsAgoEur: 24_000, fullComparableYears: true, ordinaryMicroConditions: true }, household: { filing: 'single', fullChildren: 0, sharedChildren: 0, otherNetTaxableEur: 0, ordinaryScopeConfirmed: true },
    social: { activity: 'bnc', ordinaryMicroSocialConfirmed: true, frequency: 'quarterly' }, cfe: { amountEur: 300 }, acompte: { none: true },
  },
};

async function open(page: Page, packId: 'fr' | 'pt', profile: object) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId, answers: { ...(savedVault as { answers?: object }).answers, packId }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('vat-year-link').click();
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(`fv-${id}`).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(`fv-${id}`).selectOption(v);
const add = (page: Page, id: string) => page.getByTestId(`fv-${id}-add`).click();
/** The same sale in every month. */
async function sales(page: Page, net: string) {
  await add(page, 'sales');
  await fill(page, 'sales-0-yNet', net);
  await page.getByTestId('fv-copy').click();
}
const work = (page: Page) => page.getByTestId('fv-work').click();

test('Portugal: quarterly returns, a purchase abroad that is owed and deducted, and the reserve up to the split', async ({ page }) => {
  await open(page, 'pt', PT);
  await sales(page, '5000');
  await add(page, 'purchases');
  await fill(page, 'purchases-0-yPaidVat', '230');
  await pick(page, 'pick', '1');
  await add(page, 'purchases');
  await pick(page, 'purchases-0-yFrom', 'y-non-eu-service');
  await work(page);
  await expect(page.getByTestId('fv-gap')).toContainText('Ventas del año pasado');
  await fill(page, 'lastTurnover', '60000');
  await work(page);
  await expect(page.getByTestId('fv-gap')).toContainText('febrero');
  await fill(page, 'purchases-0-yPaidNet', '100');
  await work(page);
  await expect(page.getByTestId('fv-frequency')).toContainText('trimestre');
  // 15,000 x 23 % = 3,450, plus 23 owed on the purchase abroad; 230 and those 23 are deducted. Then 3,450 a quarter.
  const results = page.locator('[data-testid^="fv-result-"]');
  await expect(results).toHaveCount(4);
  await expect(results.nth(0)).toContainText('3220,00');
  await expect(results.nth(1)).toContainText('3450,00');
  await expect(page.getByTestId('fv-calendar')).toContainText('25 de mayo');
  await expect(page.getByTestId('fv-reserve')).toBeVisible();
  await page.getByTestId('fv-split').click();
  await expect(page.getByTestId('fv-form')).toHaveCount(0);
});

test('Portugal: a machine sold with VAT, an import put in the return and a credit that can be asked back', async ({ page }) => {
  await open(page, 'pt', { ...PT, revenue: 5_000 });
  await fill(page, 'lastTurnover', '60000');
  await page.getByTestId('fv-byChoice').check();
  await add(page, 'sales');
  await fill(page, 'sales-0-yNet', '5000');
  await add(page, 'purchases');
  await pick(page, 'purchases-0-yFrom', 'y-import');
  await page.getByTestId('fv-purchases-0-yInReturn').check();
  await fill(page, 'purchases-0-yPaidNet', '1000');
  await add(page, 'purchases');
  await fill(page, 'purchases-1-yPaidVat', '4200');
  await add(page, 'goods');
  await fill(page, 'goods-0-yGood', 'Torno');
  await fill(page, 'goods-0-yCost', '10000');
  await fill(page, 'goods-0-yGoodVat', '2300');
  await fill(page, 'goods-0-yDeductedPct', '80');
  await fill(page, 'goods-0-yFirstUse', '2024-06-01');
  await pick(page, 'goods-0-yNow', 'y-now-sold-taxed');
  await work(page);
  // January: 1,150 + 230 of the import, less 230 and 4,200: 3,050 in favour. The machine adds (2,300 - 1,840) x 3 / 5 = 276 in December.
  await expect(page.getByTestId('fv-result-2026-01')).toContainText('3050,00');
  await expect(page.getByTestId('fv-good-1')).toContainText('276,00');
  await expect(page.getByTestId('fv-result-2026-12')).toContainText('3326,00');
  await expect(page.getByTestId('fv-refund')).toContainText('3326,00');
});

test('France: without the facts of the country the screen says what comes first', async ({ page }) => {
  const { fr: _f, ...bare } = FR;
  await open(page, 'fr', bare);
  await work(page);
  await expect(page.getByTestId('fv-gap')).toContainText('completa los datos de tu país');
  await page.getByTestId('fv-first').click();
  await expect(page.getByTestId('fv-form')).toHaveCount(0);
});

test('France: the VAT of a service bought abroad is due without charging any VAT', async ({ page }) => {
  await open(page, 'fr', FR);
  await pick(page, 'regime', 'franchise');
  await fill(page, 'lastTurnover', '24000');
  await fill(page, 'lastServices', '24000');
  await sales(page, '2000');
  await pick(page, 'pick', '2');
  await add(page, 'purchases');
  await pick(page, 'purchases-0-yFrom', 'y-non-eu-service');
  await fill(page, 'purchases-0-yPaidNet', '100');
  await work(page);
  // 100 x 20 % = 20 on the return of March, due from 15 April; nothing else in the year.
  await expect(page.getByTestId('fv-date-0')).toContainText('20,00');
  await expect(page.getByTestId('fv-calendar')).toContainText('15 de abril');
  await expect(page.getByTestId('fv-date-1')).toHaveCount(0);
  await expect(page.getByTestId('fv-extra')).toBeVisible();
});

test('France: quarterly returns when last year asked for under 4,000, line by line', async ({ page }) => {
  await open(page, 'fr', FR);
  await fill(page, 'lastTurnover', '40000');
  await fill(page, 'lastServices', '40000');
  await fill(page, 'lastTax', '3000');
  await sales(page, '1000');
  await add(page, 'purchases');
  await fill(page, 'purchases-0-yPaidVat', '50');
  await work(page);
  await expect(page.getByTestId('fv-frequency')).toContainText('trimestre');
  const results = page.locator('[data-testid^="fv-result-"]');
  // 3,000 x 20 % - 50 = 550, then 600 a quarter.
  await expect(results.nth(0)).toContainText('550,00');
  await expect(results.nth(3)).toContainText('600,00');
  await page.locator('[data-testid^="fv-return-"]').first().click();
  await expect(page.locator('[data-testid^="fv-return-"]').first()).toContainText('Línea 08');
});

test('France: with exempt sales each purchase says what it is used for, and April settles the percentage', async ({ page }) => {
  await open(page, 'fr', FR);
  await fill(page, 'lastTurnover', '40000');
  await fill(page, 'lastServices', '40000');
  await expect(page.getByTestId('fv-proRata')).toHaveCount(0);
  await sales(page, '1000');
  await add(page, 'sales');
  await page.getByTestId('fv-sales-1-ySale').selectOption('y-exempt');
  await fill(page, 'sales-1-yNet', '1000');
  await add(page, 'purchases');
  await fill(page, 'purchases-0-yPaidVat', '100');
  await page.getByTestId('fv-purchases-0-yUse').selectOption('y-use-mixed');
  await fill(page, 'proRata', '100');
  await work(page);
  // January: 1,000 x 20 % - 100 = 100.
  await expect(page.locator('[data-testid^="fv-result-"]').first()).toContainText('100,00');
  // The year: 12,000 taxed of 13,000 is 92.3 %, up to 93: 7 of the 100 go back in April.
  await expect(page.getByTestId('fv-calendar').locator('.row', { hasText: '2026 (prorata)' })).toContainText('7,00');
});
