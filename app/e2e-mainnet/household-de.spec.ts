/**
 * Germany, the household in the app: children, a couple, personal deductions and the church reach the tax service, and
 * the tax and the reserve come back. The amounts are worked out by hand from the EStG, the same as in the whole cases of
 * the engine.
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 60_000, expenses: 10_000, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 100_000,
  household: { age: 38, children: [], partner: 'none' }, otherIncome: { general: 0 }, setup: { activity: 'software', client: 'business-local' },
  de: { trade: false, pensionDuty: { work: 'other', oneClient: false, employee: false }, pension: { kind: 'none' }, health: { kind: 'statutory', addOnBps: 250 } },
};
async function open(page: Page, profile: object = base) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: 'de', answers: { ...(savedVault as { answers?: object }).answers, packId: 'de' }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('hd-link').click();
  await expect(page.getByTestId('hd-form')).toBeVisible();
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(`hd-${id}`).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(`hd-${id}`).selectOption(v);
const add = (page: Page, id: string) => page.getByTestId(`hd-${id}-add`).click();
const unfold = (page: Page, id: string) => page.getByTestId(`hd-${id}`).locator('summary').click();
const work = (page: Page) => page.getByTestId('hd-calculate').click();
const money = async (page: Page, id: string) => (await page.getByTestId(`hd-${id}`).innerText()).replace(/[\s€.]/g, '');

test('a lone parent: the relief, childcare, a basis pension and help at home', async ({ page }) => {
  await open(page);
  // Membership of a church is asked, never assumed.
  await work(page);
  await expect(page.getByTestId('hd-gap')).toBeVisible();
  await pick(page, 'member', 'no');
  await page.getByTestId('hd-singleParent').check();
  await add(page, 'children');
  await fill(page, 'children-0-hdBorn', '2019-03-10');
  await unfold(page, 'more');
  await fill(page, 'basisPension', '5000');
  await add(page, 'childcare');
  await fill(page, 'childcare-0-hdPaid', '3000');
  await unfold(page, 'credits');
  await fill(page, 'services', '1000');
  await work(page);
  await expect(page.getByTestId('hd-reserve')).toContainText('26,65');
  expect(await money(page, 'taxable')).toBe('28290,00');
  expect(await money(page, 'einkommensteuer')).toBe('3540,00');
  await page.getByTestId('hd-split').click();
  await expect(page.getByTestId('split-new')).toContainText('26,65');
});

test('a couple with two children: illness above the own burden, and the comparison with separate returns', async ({ page }) => {
  await open(page, { ...base, revenue: 90_000, household: { age: 41, children: [] } });
  await pick(page, 'filing', 'joint');
  await fill(page, 'spouseIncome', '30000');
  await fill(page, 'spouseDeductions', '5000');
  await pick(page, 'member', 'no');
  await pick(page, 'spouseChurch', 'no');
  for (const [i, born] of [[0, '2017-05-01'], [1, '2014-05-01']] as const) {
    await add(page, 'children');
    await fill(page, `children-${i}-hdBorn`, born);
  }
  await unfold(page, 'burdens');
  await fill(page, 'extraordinary', '9000');
  // Without saying whether the couple has other insurances, the dearest case: 17,944 of tax and 13,845.38 of contributions.
  await work(page);
  await expect(page.getByTestId('hd-reserve')).toContainText('39,33');
  await fill(page, 'spouseInsurances', '0');
  await unfold(page, 'more');
  await fill(page, 'otherProvisions', '0');
  await work(page);
  await expect(page.getByTestId('hd-reserve')).toContainText('37,49');
  expect(await money(page, 'einkommensteuer')).toBe('16288,00');
  await expect(page.getByTestId('hd-pending')).toContainText('borneBy');
  await pick(page, 'borneBy', 'self');
  await work(page);
  await expect(page.getByTestId('hd-joint')).toBeVisible();
  expect(await money(page, 'joint')).toBe('16288,00');
  await expect(page.getByTestId('hd-better')).toContainText('conjunta no sale más cara');
});

test('church tax with one member in the couple: the member’s part, the special Kirchgeld and the cap the church granted', async ({ page }) => {
  await open(page, { ...base, revenue: 90_000, household: { age: 41, children: [] } });
  await pick(page, 'filing', 'joint');
  await fill(page, 'spouseIncome', '30000');
  await fill(page, 'spouseDeductions', '5000');
  await pick(page, 'member', 'yes');
  await pick(page, 'spouseChurch', 'no');
  await pick(page, 'land', 'th');
  for (const [i, born] of [[0, '2017-05-01'], [1, '2014-05-01']] as const) {
    await add(page, 'children');
    await fill(page, `children-${i}-hdBorn`, born);
  }
  await unfold(page, 'burdens');
  await fill(page, 'extraordinary', '9000');
  await fill(page, 'spouseInsurances', '0');
  await unfold(page, 'more');
  await fill(page, 'otherProvisions', '0');
  // The church tax also counts the exempt part of dividends: it is asked, never taken as none.
  await work(page);
  await expect(page.getByTestId('hd-gap')).toContainText('dividendos');
  await fill(page, 'exemptShares', '0');
  await work(page);
  // § 5 (2) ThürKiStG: 22,464 / 26,681 of 10,246, 9 % = 776.39; 30,909.77 of 90,000 and 4 points.
  await expect(page.getByTestId('hd-reserve')).toContainText('38,35');
  expect(await money(page, 'einkommensteuer')).toBe('16288,00');
  expect(await money(page, 'kirchensteuer')).toBe('776,39');
  // Hesse: 2 % of the member's 80 / 110 of 66,305.92 (whole euros) = 964.44, above the tax: the cap changes nothing.
  await pick(page, 'land', 'he');
  await page.getByTestId('hd-capGranted').check();
  await fill(page, 'capPct', '2');
  await page.getByTestId('hd-noKirchgeld').check();
  await work(page);
  await expect(page.getByTestId('hd-reserve')).toContainText('38,35');
  expect(await money(page, 'kirchensteuer')).toBe('776,39');
  await page.getByTestId('hd-split').click();
  await expect(page.getByTestId('split-new')).toContainText('38,35');
});

test('a disability, a party and a child of twenty who works too many hours', async ({ page }) => {
  await open(page, { ...base, revenue: 70_000, household: { age: 67, children: [] }, de: { ...base.de, health: { kind: 'private', premium: 8_000, basic: 6_500 } } });
  await pick(page, 'member', 'no');
  // Whether there is a husband, wife or partner is asked, never assumed.
  await work(page);
  await expect(page.getByTestId('hd-gap')).toContainText('pareja');
  await pick(page, 'filing', 'none');
  await unfold(page, 'burdens');
  await add(page, 'disability');
  await fill(page, 'disability-0-hdDegree', '60');
  await unfold(page, 'more');
  await fill(page, 'parties', '1000');
  await add(page, 'children');
  await fill(page, 'children-0-hdBorn', '2006-02-01');
  await pick(page, 'children-0-hdAdult', 'hd-training');
  await page.getByTestId('hd-children-0-hdFirstDone').check();
  await fill(page, 'children-0-hdHours', '30');
  await work(page);
  await expect(page.getByTestId('hd-reserve')).toContainText('30,48');
  expect(await money(page, 'einkommensteuer')).toBe('10535,00');
});

test('2027: the reserve of a year not all published says so and waits for the owner', async ({ page }) => {
  await open(page, { ...base, year: 2027, revenue: 100_000, de: { ...base.de, health: { kind: 'statutory', addOnBps: 270 } } });
  await pick(page, 'member', 'no');
  await work(page);
  // 10,710 + 2,065.50 + 3,442.50 of contributions (care: 4.5 % without children up to 76,500, BGBl. 2026 I Nr. 438)
  // and 19,837 of tax: 36.06 %, and 4 points.
  await expect(page.getByTestId('hd-reserve')).toContainText('40,06');
  expect(await money(page, 'einkommensteuer')).toBe('19837,00');
  await expect(page.getByTestId('year-note')).toContainText('2027');
  await page.getByTestId('hd-split').click();
  await expect(page.getByTestId('split-new')).toContainText('40,06');
  await expect(page.getByTestId('provisional-year')).toContainText('2027');
});

test('an employee with a small activity: nothing is signed until the other income is said, and what is not known of it takes the dearest case', async ({ page }) => {
  const { otherIncome: _o, ...silent } = base;
  await open(page, { ...silent, revenue: 14_000, expenses: 2_000, household: { age: 40, children: [] }, de: { trade: false, health: { kind: 'employee' }, pension: { kind: 'none' } } });
  await pick(page, 'member', 'no');
  await pick(page, 'filing', 'none');
  await work(page);
  await expect(page.getByTestId('hd-gap')).toContainText('Otras rentas');
  await fill(page, 'otherIncome', '40000');
  await work(page);
  await expect(page.getByTestId('hd-gap')).toContainText('Cotizaciones');
  await fill(page, 'otherDeductions', '8000');
  await fill(page, 'otherInsurances', '0');
  await unfold(page, 'more');
  await fill(page, 'otherProvisions', '0');
  await work(page);
  // 43,964 and 31,964 of taxable income: 8,491 - 4,777 = 3,714. Without a word on gifts and church tax, never less.
  expect(await money(page, 'einkommensteuer')).toBe('3719,00');
  await fill(page, 'churchPaid', '0');
  await work(page);
  expect(await money(page, 'einkommensteuer')).toBe('3714,00');
  await expect(page.getByTestId('hd-reserve')).toBeVisible();
  await page.getByTestId('hd-split').click();
  await expect(page.getByTestId('split-new')).toBeVisible();
});
