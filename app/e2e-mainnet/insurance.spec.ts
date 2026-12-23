/**
 * Germany, the insurance in the app: what the owner types reaches the tax service, and who is insured compulsorily, each
 * contribution and the reserve come back. The amounts are worked out by hand from the SGB and the figures of 2026, the
 * same as in the whole cases of the engine.
 */
import { expect, test, type Page } from '@playwright/test';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 60_000, expenses: 10_000, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 100_000,
  household: { age: 40, children: [], partner: 'none' }, otherIncome: { general: 0 }, de: { trade: false }, setup: { activity: 'software', client: 'business-local' },
};
async function open(page: Page, profile: object = base) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'de', answers: { ...(savedVault as { answers?: object }).answers, packId: 'de' }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('ins-link').click();
  await expect(page.getByTestId('ins-form')).toBeVisible();
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(`ins-${id}`).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(`ins-${id}`).selectOption(v);
const work = (page: Page) => page.getByTestId('ins-calculate').click();
const money = async (page: Page, ids: string[]) => {
  await expect(page.getByTestId('ins-answer')).toBeVisible();
  return Promise.all(ids.map(async (id) => (await page.getByTestId(`ins-${id}`).innerText()).replace(/[\s€.]/g, '')));
};

test('a trainer in the second year: the fund from the official list, sick pay and half the pension contribution', async ({ page }) => {
  await open(page);
  await pick(page, 'work', 'teacher');
  await pick(page, 'health', 'statutory');
  await fill(page, 'search', 'techniker');
  await page.getByTestId('ins-pick-0').click();
  await expect(page.getByTestId('ins-fund-rate')).toContainText('2,69');
  // Without saying whether there is an employee, the duty is not known and nothing can be signed.
  await work(page);
  await expect(page.getByTestId('ins-duty')).toContainText('Faltan datos');
  await expect(page.getByTestId('ins-unbacked')).toBeVisible();
  await expect(page.getByTestId('ins-split')).toHaveCount(0);
  await pick(page, 'employee', 'no');
  await pick(page, 'pensionBase', 'starter');
  await fill(page, 'startYear', '2025');
  await page.getByTestId('ins-sickPay').check();
  await work(page);
  await expect(page.getByTestId('ins-reserve')).toContainText('38,79');
  expect(await money(page, ['krankenversicherung', 'zusatzbeitrag', 'pflegeversicherung', 'rentenversicherung', 'total'])).toEqual(['7300,00', '1345,00', '2100,00', '4413,78', '15158,78']);
  await expect(page.getByTestId('ins-duty')).toContainText('obligatorio');
  await page.getByTestId('ins-split').click();
  await expect(page.getByTestId('split-new')).toContainText('38,79');
});

test('a journalist in the Künstlersozialkasse who changed the income reported in July', async ({ page }) => {
  await open(page, { ...base, revenue: 40_000, expenses: 8_000, household: { age: 40, children: [{ age: 10 }], partner: 'none' } });
  await pick(page, 'work', 'artist');
  await pick(page, 'health', 'statutory');
  await fill(page, 'addOn', '2,69');
  for (const [i, from, income] of [[0, '1', '24000'], [1, '7', '36000']] as const) {
    await page.getByTestId('ins-reported-add').click();
    await fill(page, `reported-${i}-fromMonth`, from);
    await fill(page, `reported-${i}-reportedIncome`, income);
  }
  await work(page);
  await expect(page.getByTestId('ins-reserve')).toContainText('26,7');
  expect(await money(page, ['krankenversicherung', 'zusatzbeitrag', 'pflegeversicherung', 'rentenversicherung', 'total'])).toEqual(['2190,00', '403,50', '540,00', '2790,00', '5923,50']);
});

test('private insurance and the pension scheme of the profession', async ({ page }) => {
  await open(page, { ...base, revenue: 120_000, expenses: 20_000 });
  await pick(page, 'work', 'other');
  await page.getByTestId('ins-pensionExempt').check();
  await pick(page, 'pensionBase', 'voluntary');
  await fill(page, 'pensionPaid', '8000');
  await pick(page, 'health', 'private');
  await fill(page, 'premium', '9600');
  await fill(page, 'basicPremium', '7800');
  await work(page);
  await expect(page.getByTestId('ins-reserve')).toContainText('39,23');
  expect(await money(page, ['private_insurance', 'rentenversicherung', 'total'])).toEqual(['9600,00', '8000,00', '17600,00']);
});

test('the spouse outside the statutory funds: half of both incomes counts', async ({ page }) => {
  await open(page, { ...base, revenue: 30_000, household: { age: 40, children: [], spouse: { income: 50_000, church: false } } });
  await pick(page, 'work', 'other');
  await pick(page, 'employee', 'no');
  await pick(page, 'oneClient', 'no');
  await pick(page, 'health', 'statutory');
  await fill(page, 'addOn', '2,5');
  await pick(page, 'spouseHealth', 'private');
  await fill(page, 'spouseHealthIncome', '60000');
  await fill(page, 'kidsCommon', '1');
  await work(page);
  // 20,000 and 60,000 less a third of 47,460: half of 64,180 is 32,090; 14 % of it, 4,492.60.
  expect(await money(page, ['krankenversicherung'])).toEqual(['4492,60']);
});

test('a fund that changed its rate in July: the rate of January is asked, never taken from the list', async ({ page }) => {
  await open(page);
  await pick(page, 'work', 'other');
  await pick(page, 'employee', 'no');
  await pick(page, 'oneClient', 'no');
  await pick(page, 'health', 'statutory');
  await fill(page, 'search', 'techniker');
  await page.getByTestId('ins-pick-0').click();
  await page.getByTestId('ins-changes-add').click();
  await fill(page, 'changes-0-fromMonth', '7');
  await fill(page, 'changes-0-newAddOn', '3');
  await work(page);
  await expect(page.getByTestId('ins-gap')).toBeVisible();
  await fill(page, 'addOn', '2');
  await work(page);
  // 50,000: half of the year at 2 % and half at 3 %, 500 + 750.
  expect(await money(page, ['zusatzbeitrag'])).toEqual(['1250,00']);
});
