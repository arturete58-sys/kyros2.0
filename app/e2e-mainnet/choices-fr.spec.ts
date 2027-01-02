/**
 * France: the versement libératoire against the scale, and the micro-entreprise against the actual profit, with the facts
 * of the profile. Worked out by hand from arts. 50-0, 102 ter, 151-0 and 197 CGI and the micro rates of the Urssaf.
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const FR = {
  jurisdiction: 'fr', year: 2026, activity: 'software', client: 'business-local', revenue: 40_000, expenses: 0, vatScope: 'domestic', vatSmallEnterprise: 'outside', activityStart: '2020-01-15', setup: { activity: 'software', client: 'business-local' },
  fr: {
    micro: { kind: 'bnc', previousYearEur: 40_000, twoYearsAgoEur: 40_000, fullComparableYears: true, ordinaryMicroConditions: true }, household: { filing: 'single', fullChildren: 0, sharedChildren: 0, otherNetTaxableEur: 0, ordinaryScopeConfirmed: true },
    social: { activity: 'bnc', ordinaryMicroSocialConfirmed: true, frequency: 'quarterly' }, cfe: { amountEur: 300 }, acompte: { none: true },
  },
};
async function open(page: Page) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'fr', answers: { ...(savedVault as { answers?: object }).answers, packId: 'fr' }, profile: FR });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('choices-fr-link').click();
}

test('France: the scale beside the versement libératoire, and the micro-entreprise beside the actual profit', async ({ page }) => {
  await open(page);
  await page.getByTestId('ch-chCosts').fill('5000');
  await page.getByTestId('ch-frRfr').fill('20000');
  await page.getByTestId('ch-frRfrParts').fill('1');
  await page.getByTestId('ch-work').click();
  await expect(page.getByTestId('ch-gap')).toContainText('puedo estar en micro-entreprise');
  await page.getByTestId('ch-chOrdinary').check();
  await page.getByTestId('ch-work').click();
  // 26,400 after the 34 %: 14,545 × 11 % = 1,600, less a décote of 191 (915 - 45.25 %). The other, 2.2 % of 40,000.
  await expect(page.getByTestId('ch-scale')).toContainText('1409,00', { timeout: 30_000 });
  await expect(page.getByTestId('ch-flat')).toContainText('880,00');
  await expect(page.getByTestId('ch-payment-better')).toContainText('El versement libératoire pide 529,00');
  // Micro: 25.6 % and 0.2 % of 40,000 are 10,320, and 1,409 of tax.
  await expect(page.getByTestId('ch-micro')).toContainText('11.729,00');
  await expect(page.getByTestId('ch-regime-better')).toContainText('La micro-entreprise pide');
  // With 25,000 of costs the actual profit asks for less; with 60,000 of income two years ago there is no versement libératoire.
  await page.getByTestId('ch-chCosts').fill('25000');
  await page.getByTestId('ch-frRfr').fill('60000');
  await page.getByTestId('ch-work').click();
  await expect(page.getByTestId('ch-regime-better')).toContainText('El régimen real pide', { timeout: 30_000 });
  await expect(page.getByTestId('ch-no-flat')).toBeVisible();
});
