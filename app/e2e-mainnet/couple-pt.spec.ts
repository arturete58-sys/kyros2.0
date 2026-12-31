/**
 * Portugal, a couple: what each one earns goes in once, and the joint return and the two separate ones come back. The
 * amounts are worked out by hand from arts. 25, 31, 68, 69 and 70 CIRS.
 */
import { expect, test } from '@playwright/test';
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

test('Portugal: a couple sees the joint return and the two separate ones, and which asks for less', async ({ page }) => {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'pt', answers: { ...(savedVault as { answers?: object }).answers, packId: 'pt' }, profile: PT });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('couple-pt-link').click();
  const write = async (who: string, o: Record<string, string>) => { for (const [k, v] of Object.entries(o)) await page.getByTestId(`cp-${who}-${k}`).fill(v); };
  await page.getByTestId('cp-work').click();
  await expect(page.getByTestId('cp-gap')).toContainText('Esa otra renta tuya');
  await write('me', { ptGross: '0', ptGrossWork: '0', ptSpecific: '0', ptLiberatory: '0' });
  await write('partner', { ptGross: '12000', ptGrossWork: '12000', ptSpecific: '4587.09', ptLiberatory: '0' });
  await page.getByTestId('cp-work').click();
  // Contributions paid: 600 + 11 × 749 = 8,839. Taxable: 45,000 − 2,839 + (9,000 − 6,000) = 45,161; the partner, 7,412.91.
  // Joint: 52,573.91 / 2 = 26,286.96 → 4,967.73, twice. Apart: 11,549.78, and 7,412.91 − 6,243.73 of mínimo de existência → 142.64.
  await expect(page.getByTestId('cp-joint')).toContainText('9935,46', { timeout: 30_000 });
  await expect(page.getByTestId('cp-separate')).toContainText('11.692,42');
  await expect(page.getByTestId('cp-better')).toContainText('Con una sola declaración pagáis 1756,96');
  // A child has to be said to have no income: art. 70 counts it.
  await write('kids', { ptAges: '8' });
  await page.getByTestId('cp-work').click();
  await expect(page.getByTestId('cp-gap')).toContainText('los hijos no tienen');
  await page.getByTestId('cp-kids-ptKidsNoIncome').check();
  await page.getByTestId('cp-work').click();
  // 600 less for the child in one return; 300 in each of the two, of which the partner only uses 142.64.
  await expect(page.getByTestId('cp-joint')).toContainText('9335,46', { timeout: 30_000 });
  await expect(page.getByTestId('cp-separate')).toContainText('11.249,78');
  // Rent of 4,000: 15 % is 600 in one return; apart, the cap of 900 is halved.
  await write('me', { ptRent: '4000' });
  await page.getByTestId('cp-work').click();
  await expect(page.getByTestId('cp-joint')).toContainText('8735,46', { timeout: 30_000 });
  await expect(page.getByTestId('cp-separate')).toContainText('10.799,78');
  // The child earns 4,000: all of it in one return, 2,000 in each of the two (art. 59), and no mínimo de existência.
  await write('me', { ptRent: '' });
  await page.getByTestId('cp-kids-ptKidsNoIncome').uncheck();
  await write('kids', { ptKidsIncome: '4000' });
  await page.getByTestId('cp-work').click();
  // Joint: 56,573.91 / 2 = 28,286.96 → 5,579.73, twice, less 600. Apart: 47,161 → 12,420.71 and 9,412.91 → 1,180.50, less 300 each.
  await expect(page.getByTestId('cp-joint')).toContainText('10.559,46', { timeout: 30_000 });
  await expect(page.getByTestId('cp-separate')).toContainText('13.001,21');
  await expect(page.getByTestId('cp-no-minimo')).toBeVisible();
});
