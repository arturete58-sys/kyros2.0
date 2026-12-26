/**
 * Spain, the year by quarters, in the app: what the owner types reaches the tax service and its forms and reserve come
 * back. The amounts are worked out by hand from the law: Madrid, 40,000 of income and 6,000 of expenses in four even
 * quarters. Form 130: 1,371.49 in the first three and 1,082.76 in the fourth.
 */
import { expect, test, type Page } from '@playwright/test';
import { asked, connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const profile = { jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 45_000, expenses: 0, vatScope: 'domestic', socialBase: 'minimum', household: { joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0 }, es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 } }, setup: { activity: 'software', client: 'business-local' } };

async function open(page: Page) {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('quarters-link').click();
  await expect(page.getByTestId('quarters-year')).toBeVisible();
  return seen;
}
const fill = (page: Page, o: Record<string, string>) => Object.entries(o).reduce((p, [k, v]) => p.then(() => page.getByTestId(k).fill(v)), Promise.resolve());
const quarter = (page: Page, n: number) => page.getByRole('button', { name: `${n}.º trim.` }).click();
const amounts = async (page: Page, form: string) => {
  const out: string[] = [];
  for (const n of [1, 2, 3, 4]) out.push((await page.getByTestId(`form${form}-${n}`).innerText()).replace(/[\s€.]/g, ''));
  return out;
};
const sale = async (page: Page, i: number, net: string, treatment?: string) => {
  await page.getByTestId('sales-add').click();
  if (treatment) await page.getByTestId(`sales-${i}-treatment`).selectOption(treatment);
  await page.getByTestId(`sales-${i}-netCents`).fill(net);
};

test('four quarters with VAT: forms 130 and 303, and the reserve that covers them', async ({ page }) => {
  const seen = await open(page);
  await page.getByTestId('last-year-withheld').fill('0');
  for (const n of [1, 2, 3, 4]) {
    await quarter(page, n);
    // The income is the sum of the sales when it is left empty.
    await sale(page, 0, '10.000');
    await page.getByTestId('quarter-expenses').fill('1500');
    await page.getByTestId('purchases-add').click();
    // Nothing is taken as zero: the empty amounts of the purchase are asked for.
    if (n === 4) {
      await page.getByTestId('quarters-work').click();
      await expect(page.getByTestId('quarters-gap')).toContainText('4.º trimestre');
    }
    await fill(page, { 'purchases-0-netCents': '1500', 'purchases-0-vatCents': '315' });
  }
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('quarter-forms')).toBeVisible();
  expect(await amounts(page, '130')).toEqual(['1371,49', '1371,49', '1371,49', '1082,76']);
  // 2,100 - 315.
  expect(await amounts(page, '303')).toEqual(['1785,00', '1785,00', '1785,00', '1785,00']);
  await expect(page.getByTestId('quarters-reserve')).toContainText('15,46');
  await expect(page.getByTestId('vat-extra')).toHaveCount(0);

  // The split to sign is worked out from the same facts; nothing changes until the owner signs.
  await page.getByTestId('quarters-split').click();
  await expect(page.getByTestId('split-new')).toContainText('15,46');
  await expect(page.getByTestId('split-current')).toContainText('20');

  // What was typed is still there.
  await page.locator('.top .back').click();
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('quarters-link').click();
  await expect(page.getByTestId('sales-0-netCents')).toHaveValue('10.000');
  expect(seen.sent).toEqual([]);
  expect(await asked(page)).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test('half of the sales exempt and works with reverse charge: the VAT not deducted is added to the reserve', async ({ page }) => {
  await open(page);
  await page.getByTestId('last-year-withheld').fill('0');
  await page.getByTestId('vat-deduct').selectOption('general');
  await page.getByTestId('vat-provisional').fill('50');
  for (const n of [1, 2, 3, 4]) {
    await quarter(page, n);
    await sale(page, 0, '5000');
    await sale(page, 1, '5000', 'exempt');
    await page.getByTestId('quarter-expenses').fill('1500');
    await page.getByTestId('purchases-add').click();
    await page.getByTestId('purchases-0-from').selectOption('domestic-reverse-charge');
    await page.getByTestId('purchases-0-netCents').fill('1000');
  }
  await page.getByTestId('quarters-work').click();
  // 1,050 + 210 - 105, 105 more than customers paid: 1.05 % of 10,000.
  await expect(page.getByTestId('form303-1')).toBeVisible();
  expect(await amounts(page, '303')).toEqual(['1155,00', '1155,00', '1155,00', '1155,00']);
  await expect(page.getByTestId('vat-extra')).toContainText('1,05');
  await expect(page.getByTestId('quarters-reserve')).toContainText('16,51');
});

test('an unpaid invoice: its VAT comes back with the corrective invoice, and a late claim is refused', async ({ page }) => {
  await open(page);
  await page.getByTestId('last-year-withheld').fill('0');
  for (const n of [1, 2, 3, 4]) {
    await quarter(page, n);
    await sale(page, 0, '10000');
    await page.getByTestId('quarter-expenses').fill('1500');
  }
  await quarter(page, 3);
  await page.getByTestId('corrections-add').click();
  await page.getByTestId('corrections-0-reason').selectOption('bad-debt');
  await fill(page, {
    'corrections-0-causedOn': '2026-08-10', 'corrections-0-correctedOn': '2026-09-01', 'corrections-0-u_accruedOn': '2026-02-10', 'corrections-0-u_netCents': '5000', 'corrections-0-u_vatCents': '1050',
    'corrections-0-u_unpaidCents': '6050', 'corrections-0-u_lastYearTurnoverCents': '40000',
  });
  for (const k of ['u_customerEstablished', 'u_customerBusiness', 'u_claimed']) await page.getByTestId(`corrections-0-${k}`).check();
  await page.getByTestId('quarters-work').click();
  // 2,100 a quarter, and 1,050 back in the third.
  await expect(page.getByTestId('form303-1')).toBeVisible();
  expect(await amounts(page, '303')).toEqual(['2100,00', '2100,00', '1050,00', '2100,00']);
  // Without the claim there is no right to it: the service refuses, and no figure is shown.
  await page.getByTestId('corrections-0-u_claimed').uncheck();
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('quarters-error')).toBeVisible();
  await expect(page.getByTestId('quarter-forms')).toHaveCount(0);
});

test('cash accounting: each quarter is collected in the next, and its VAT with it', async ({ page }) => {
  await open(page);
  await page.getByTestId('last-year-withheld').fill('0');
  await page.getByTestId('vat-regime').selectOption('cash');
  const months = ['02', '05', '08', '11'];
  for (let i = 0; i < 4; i++) {
    await page.getByTestId('cash-sales-add').click();
    await fill(page, { [`cash-sales-${i}-operationOn`]: `2026-${months[i]}-10`, [`cash-sales-${i}-netCents`]: '10000' });
    if (i < 3) {
      await page.getByTestId(`cash-sales-${i}-payments-add`).click();
      await fill(page, { [`cash-sales-${i}-payments-0-on`]: `2026-${months[i + 1]}-10`, [`cash-sales-${i}-payments-0-grossCents`]: '12100' });
    }
    await page.getByTestId('cash-purchases-add').click();
    await page.getByTestId(`cash-purchases-${i}-payments-add`).click();
    await fill(page, { [`cash-purchases-${i}-operationOn`]: `2026-${months[i]}-01`, [`cash-purchases-${i}-netCents`]: '1500', [`cash-purchases-${i}-vatCents`]: '315', [`cash-purchases-${i}-payments-0-on`]: `2026-${months[i]}-01`, [`cash-purchases-${i}-payments-0-grossCents`]: '1815' });
    await quarter(page, i + 1);
    await page.getByTestId('quarter-expenses').fill('1500');
  }
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('form303-1')).toBeVisible();
  // -315, set against the second: 2,100 - 315 - 315; then 1,785.
  expect(await amounts(page, '303')).toEqual(['0,00', '1470,00', '1785,00', '1785,00']);
  await expect(page.getByTestId('quarters-reserve')).toContainText('15,46');
});

test('capital goods: a machine deducted in full in 2024 gives back 420 when half of the sales are exempt', async ({ page }) => {
  await open(page);
  await page.getByTestId('last-year-withheld').fill('0');
  await page.getByTestId('vat-deduct').selectOption('general');
  await page.getByTestId('vat-provisional').fill('50');
  await page.getByTestId('goods-add').click();
  await fill(page, { 'goods-0-id': '1', 'goods-0-since': '2024', 'goods-0-vatCents': '4200', 'goods-0-deductedPct': '100' });
  for (const n of [1, 2, 3, 4]) {
    await quarter(page, n);
    await sale(page, 0, '5000');
    await sale(page, 1, '5000', 'exempt');
    await page.getByTestId('quarter-expenses').fill('1500');
  }
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('form303-1')).toBeVisible();
  // A fifth of 4,200 x 50 points in the fourth quarter.
  expect(await amounts(page, '303')).toEqual(['1050,00', '1050,00', '1050,00', '1470,00']);
  await expect(page.getByTestId('quarters-reserve')).toContainText('16,51');
});

test('2027, Valencia: the last filed return decides the forms 130, and the annual VAT return has three payments', async ({ page }) => {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile: { ...profile, year: 2027, region: 'VC' } });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('quarters-link').click();
  await expect(page.getByTestId('quarters-year')).toContainText('Facturación de 2025');
  await fill(page, { 'last-year-withheld': '0', 'filed-turnover': '40.000' });
  await page.getByTestId('vat-annual').check();
  await fill(page, { 'annual-turnover': '40.000', 'annual-last': '9.000' });
  for (const n of [1, 2, 3, 4]) {
    await quarter(page, n);
    await sale(page, 0, '10.000');
    await page.getByTestId('quarter-expenses').fill('1500');
    await page.getByTestId('purchases-add').click();
    await fill(page, { 'purchases-0-netCents': '1500', 'purchases-0-vatCents': '315' });
  }
  await page.getByTestId('quarters-work').click();
  // (10,000 - 1,500 - 1,285.68) less 5 % at 19 %: 1,302.18, and 5,208.74 in the year.
  await expect(page.getByTestId('form130-1')).toContainText('1302,18');
  expect(await amounts(page, '130')).toEqual(['1302,18', '1302,19', '1302,18', '1302,19']);
  // A quarter of 9,000 three times, and 7,140 - 6,750 in January.
  expect(await amounts(page, '303')).toEqual(['2250,00', '2250,00', '2250,00', '390,00']);
  // 5,125.62 of 40,000 and 4 points: 16.82; 150 of each 10,000 more for the payments on account.
  await expect(page.getByTestId('quarters-reserve')).toContainText('18,32');

  // Refunded at least what was prepaid, with turnover under 85,000: no form 130.
  await fill(page, { 'filed-settlement': '-600', 'filed-instalments': '500' });
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('form130-1')).toHaveText(/^0,00/);
  expect(await amounts(page, '130')).toEqual(['0,00', '0,00', '0,00', '0,00']);
  await expect(page.getByTestId('quarters-reserve')).toContainText('18,32');
  await page.getByTestId('quarters-split').click();
  await expect(page.getByTestId('split-new')).toContainText('18,32');
});
