/**
 * Spain, the year's Social Security contributions in the app: what the owner types reaches the tax service and its
 * months, regularisation and reserve come back. The amounts are worked out by hand from the law, as in the service's
 * own tests: 45,000 of income and 5,000 of expenses, bases of 950.98 and, from March, 1,500.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const profile = { jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 45_000, expenses: 5_000, vatScope: 'domestic', socialBase: 'chosen', household: { you: { age: 40 }, joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0 }, es: { savings: { yieldsCents: 0, gainsCents: 0 } }, setup: { activity: 'software', client: 'business-local' } };

async function open(page: Page) {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('contributions-link').click();
  await expect(page.getByTestId('contributions-form')).toBeVisible();
  return seen;
}
const base = async (page: Page, i: number, from: string, amount: string) => {
  await page.getByTestId('bases-add').click();
  await page.getByTestId(`bases-${i}-baseFrom`).fill(from);
  await page.getByTestId(`bases-${i}-base`).fill(amount);
};
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

test('chosen bases: the fees, what the regularisation will ask for, and the reserve', async ({ page }) => {
  const seen = await open(page);
  await base(page, 0, '2026-01-01', '950,98');
  await page.getByTestId('bases-add').click();
  await page.getByTestId('bases-1-baseFrom').fill('2026-03-01');
  // Nothing is taken as zero: the empty base is asked for.
  await page.getByTestId('contributions-work').click();
  await expect(page.getByTestId('contributions-gap')).toContainText('Base mensual');
  await page.getByTestId('bases-1-base').fill('1.500');
  await page.getByTestId('co-noBonus').check();
  await page.getByTestId('contributions-work').click();
  await expect(page.getByTestId('contributions-year')).toBeVisible();
  // 2 months at 950.98 and 10 at 1,500, at 31.50 %: 299.56 and 472.50.
  expect(await money(page, 'contributions-annual')).toBe('5324,12');
  expect(await money(page, 'contributions-owed')).toBe('111,16');
  await expect(page.getByTestId('contributions-reserve')).toContainText('%');

  // The split to sign comes from the same facts; nothing changes until the owner signs.
  const reserve = ((await page.getByTestId('contributions-reserve').innerText()).match(/[\d.,]+/) ?? [''])[0];
  await page.getByTestId('contributions-split').click();
  await expect(page.getByTestId('split-new')).toContainText(reserve);
  expect(seen.sent).toEqual([]);
  expect(seen.errors).toEqual([]);

  // What was typed is still there.
  await page.locator('.top .back').click();
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('contributions-link').click();
  await expect(page.getByTestId('bases-1-base')).toHaveValue('1.500');
});

test('a base changed on a day the law does not allow is refused, with the reason', async ({ page }) => {
  await open(page);
  await base(page, 0, '2026-01-01', '950,98');
  await base(page, 1, '2026-04-01', '1.500');
  await page.getByTestId('co-noBonus').check();
  await page.getByTestId('contributions-work').click();
  await expect(page.getByTestId('contributions-error')).toBeVisible();
  await expect(page.getByTestId('contributions-split')).toHaveCount(0);
});

test('a bonus and a job as an employee reach the service as the owner wrote them', async ({ page }) => {
  const seen = await open(page);
  const calls: string[] = [];
  page.on('request', (r) => r.url().startsWith(ENGINE) && calls.push(r.postData() ?? ''));
  await page.getByTestId('bonuses-add').click();
  await page.getByTestId('bonuses-0-kind').selectOption('ceuta-melilla');
  await page.getByTestId('bonuses-0-bonusFrom').fill('2026-01-01');
  await page.getByTestId('co-employed').check();
  await page.getByTestId('co-employeeCommon').fill('15.000');
  await page.getByTestId('contributions-work').click();
  await expect(page.getByTestId('contributions-year')).toBeVisible();
  // Minimum base of the band, 1,437.91: 452.94 less 50 % of 406.93 for nine months, and less 75 % from October.
  expect(await money(page, 'contributions-annual')).toBe('2688,45');
  expect(await money(page, 'contributions-bonus')).toBe('2746,83');
  // Exactly what was written: the open dates and the rest of the situation are not filled in for the owner.
  expect(calls.some((c) => c.includes('"reta":{"bonuses":[{"kind":"ceuta-melilla","from":"2026-01-01"}],"pluriactivity":{"employeeCommon":15000}}'))).toBe(true);
  expect(seen.sent).toEqual([]);
});
