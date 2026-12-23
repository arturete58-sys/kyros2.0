/**
 * Spain, the year's books in the app: invoices by client, expenses and an asset reach the tax service, and what each
 * one deducts, the quarters and the reserve come back. The amounts are worked out by hand from the law, as in the
 * service's own tests.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';
import { VAULT } from './config';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const profile = { jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 45_000, expenses: 5_000, vatScope: 'domestic', socialBase: 'minimum', otherIncome: { general: 0, rentas: 0 }, household: { you: { age: 40 }, joint: { mode: 'individual' } }, setup: { activity: 'software', client: 'business-local' }, es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 } } };

async function open(page: Page, kept?: object[]) {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile });
  if (kept) await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [`kyros.mainnet.expenses.${VAULT}`, JSON.stringify(kept)] as const);
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('books-link').click();
  await expect(page.getByTestId('books-form')).toBeVisible();
  return seen;
}
const row = async (page: Page, list: string, i: number, values: Record<string, string | boolean>) => {
  await page.getByTestId(`${list}-add`).click();
  for (const [k, v] of Object.entries(values)) {
    const at = page.getByTestId(`${list}-${i}-${k}`);
    if (typeof v === 'boolean') await at.setChecked(v);
    else if ((await at.evaluate((e) => e.tagName)) === 'SELECT') await at.selectOption(v);
    else await at.fill(v);
  }
};
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

test('invoices by client, a home bill and a computer: the quarters, the withholdings and the reserve', async ({ page }) => {
  const seen = await open(page);
  await row(page, 'income', 0, { incomeOn: '2026-02-10', client: 'Clínica A', netCents: '10.000', withheldCents: '1.500' });
  await row(page, 'income', 1, { incomeOn: '2026-05-10', client: 'Una persona', clientKind: 'consumer', netCents: '6.000' });
  await row(page, 'income', 2, { incomeOn: '2026-08-10', client: 'Acme GmbH', clientKind: 'foreign', netCents: '8.000' });
  await row(page, 'income', 3, { incomeOn: '2026-11-10', client: 'Estudio B', netCents: '12.000', withheldCents: '840' });
  await row(page, 'costs', 0, { expense: 'software', spentOn: '2026-01-15', netCents: '1.000', vatCents: '210' });
  await row(page, 'costs', 1, { expense: 'home-utilities', spentOn: '2026-04-20', netCents: '1.000', vatCents: '210', workArea: '20', totalArea: '100' });
  await row(page, 'assets', 0, { assetName: 'Portátil', group: 'it-equipment-software', cost: '1.200', assetVat: '252', inServiceOn: '2026-07-01', isNew: true });
  // Nothing goes without the owner saying there is proof of it.
  await page.getByTestId('books-work').click();
  await expect(page.getByTestId('books-gap')).toBeVisible();
  await page.getByTestId('books-documented').check();
  await page.getByTestId('books-work').click();
  await expect(page.getByTestId('books-year')).toBeVisible();
  // Supplies: 30 % of 20/100 of 1,000 = 60, and 20 % of the VAT = 42. Computer: 1,200 x 26 % x 6/12 = 156, half in each quarter.
  expect(await money(page, 'books-q1-expenses')).toBe('1000,00');
  expect(await money(page, 'books-q2-expenses')).toBe('60,00');
  expect(await money(page, 'books-q2-vat')).toBe('42,00');
  expect(await money(page, 'books-q3-expenses')).toBe('78,00');
  expect(await money(page, 'books-q3-vat')).toBe('252,00');
  expect(await money(page, 'books-q4-expenses')).toBe('78,00');
  expect(await money(page, 'books-asset-0')).toBe('156,00');
  expect(await money(page, 'books-q1-withheld')).toBe('1500,00');
  // Estudio B withheld 7 % and the law sets 15 % of 12,000 = 1,800.
  await expect(page.getByTestId('books-clients')).toContainText('1800,00');
  await expect(page.getByTestId('books-reserve')).toContainText('%');

  const reserve = ((await page.getByTestId('books-reserve').innerText()).match(/[\d.,]+/) ?? [''])[0];
  await page.getByTestId('books-split').click();
  await expect(page.getByTestId('split-new')).toContainText(reserve);
  expect(seen.sent).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test('the expenses kept in the app are brought once, to check them', async ({ page }) => {
  await open(page, [
    { date: '2026-03-02', supplier: 'Hosting', base: 200.5, inputVat: 42.11, category: 'software', deductible: true, ref: 'H-1' },
    { date: '2025-03-02', supplier: 'Hosting', base: 100, inputVat: 21, category: 'software', deductible: true, ref: 'H-0' },
  ]);
  await page.getByTestId('books-bring').click();
  await expect(page.getByTestId('costs-0-netCents')).toHaveValue('200,5');
  await expect(page.getByTestId('costs-1')).toHaveCount(0);
  await expect(page.getByTestId('books-bring')).toHaveCount(0);
  await row(page, 'income', 0, { incomeOn: '2026-02-10', client: 'A', clientKind: 'consumer', netCents: '20.000' });
  await page.getByTestId('books-documented').check();
  await page.getByTestId('books-work').click();
  expect(await money(page, 'books-q1-expenses')).toBe('200,50');
});

test('over 600,000 last year the simplified modality is refused, and the normal one takes its place', async ({ page }) => {
  await open(page);
  await page.getByTestId('books-turnover').fill('425.000');
  await page.getByTestId('books-months').fill('6');
  await row(page, 'forecast', 0, { expectedIncome: '40.000', expectedExpenses: '5.000' });
  await page.getByTestId('books-documented').check();
  await page.getByTestId('books-work').click();
  await expect(page.getByTestId('books-error')).toContainText('850000');
  await page.getByTestId('books-regime').selectOption('normal');
  await page.getByTestId('books-work').click();
  await expect(page.getByTestId('books-year')).toBeVisible();
});
