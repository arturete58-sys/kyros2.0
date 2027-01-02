/**
 * Portugal: the simplified regime and organised accounting over three years, and the least each payment on account may be.
 * Worked out by hand from arts. 28, 31, 32, 68 and 102 CIRS and the rules of the Segurança Social.
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const profile = (pt: object) => ({
  jurisdiction: 'pt', year: 2026, activity: 'software', client: 'business-local', revenue: 40_000, expenses: 0, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 40_000, activityStart: '2020-01-15', setup: { activity: 'software', client: 'business-local' },
  pt: {
    currentRegime: 'simplified', residence: 'mainland', activityStart: '2020-01-15', framing: 'first', socialScheme: 'general', categoryAorH: false, ceasedWithinFiveYears: false, activityYear: 7, justifiedExpenses: 4_000, contributionsPaid: 'when-due',
    listedProfession: true, ownCompany: false, irsJovem: false, prepayments: { amountsEur: [2_500, 2_500, 2_500] }, socialDeclarations: { rate: 'independent', openingDecember: 499.33, declarations: [1, 4, 7, 10].map((month) => ({ month, services: 10_000 })) },
    household: { joint: false, otherTaxable: 0, dependants: [] }, ...pt,
  },
});
async function open(page: Page, pt: object = {}) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'pt', answers: { ...(savedVault as { answers?: object }).answers, packId: 'pt' }, profile: profile(pt) });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('regime-pt-link').click();
}

test('Portugal: the two regimes over three years with a machine, and the payments on account that may be lowered', async ({ page }) => {
  await open(page);
  // The tax of the year is 5,494.38: 2,500, 2,500 and then the 494.38 left.
  const pays = page.getByTestId('rg-on-account');
  await expect(pays).toContainText('494,38', { timeout: 30_000 });
  await expect(pays).toContainText('1500,00');
  await page.getByTestId('rg-ptPrevious').fill('40000');
  await page.getByTestId('rg-rgAccountant').fill('1800');
  await page.getByTestId('rg-work').click();
  await expect(page.getByTestId('rg-gap')).toContainText('de dos a seis');
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('rg-rgYears-add').click();
    for (const [k, v] of [['rgRevenue', '40000'], ['rgCosts', '8000'], ['ptJustified', '4000']]) await page.getByTestId(`rg-rgYears-${i}-${k}`).fill(v);
  }
  await page.getByTestId('rg-rgMachines-add').click();
  for (const [k, v] of [['rgMachine', '30000'], ['rgFrom', '2026-02-01'], ['rgShare', '25']]) await page.getByTestId(`rg-rgMachines-0-${k}`).fill(v);
  await page.getByTestId('rg-work').click();
  // Simplified: 5,494.38 + 5,991.96 in 2026; with the scale of 2027, 5,375.04 + 5,991.96. With accounts: 2,516.02 + 5,991.96 + 1,800 in 2026 and
  // 2,479.46 + 5,991.96 + 1,800 in 2027; in 2028 contributions of 3,575.52 (3,776.89 paid), profit 18,923.11, tax 2,856.61 + 393.11 × 23.6 % = 2,949.38.
  // 34,220.34 against 28,904.30.
  await expect(page.getByTestId('rg-simple-2026')).toContainText('11.486,34', { timeout: 30_000 });
  await expect(page.getByTestId('rg-books-2026')).toContainText('10.307,98');
  await expect(page.getByTestId('rg-books-2028')).toContainText('8324,90');
  await expect(page.getByTestId('rg-better')).toContainText('la contabilidad organizada pide 5316,04');
});

test('Portugal: with a job besides the activity the regimes are not compared, and the screen says so', async ({ page }) => {
  await open(page, { socialDeclarations: { rate: 'independent', openingDecember: 0, declarations: [1, 4, 7, 10].map((month) => ({ month, services: 10_000 })), accumulation: { otherEmployer: true, coversAllRisks: true, payAtLeastIas: true } } });
  await expect(page.getByText('sin empleo ni pensión además')).toBeVisible();
  await expect(page.getByTestId('rg-work')).toHaveCount(0);
});
