/**
 * France and Portugal: a new user fills in one form and gets a plan. The same cases on the test network's app and on the
 * one of the public network, which only differ in how one enters. The amounts are bounds worked out by hand.
 */
import { acceptYear, byYear, expect, test, YEAR, type Page } from './clock';

/** Goes to the plan of a new user of a country, from the page `enter` leaves it at. */
export async function planFrom(enter: (page: Page) => Promise<void>, page: Page, country: string, o: { activity?: string; client?: string; regime?: string; revenue?: string } = {}) {
  await enter(page);
  await page.getByLabel('País').selectOption(country);
  await page.getByTestId('next-1').click();
  await page.getByTestId(`activity-${o.activity ?? 'software'}`).click();
  await page.getByTestId('next-2').click();
  await page.getByTestId(`client-${o.client ?? 'business-local'}`).click();
  if (o.regime) await page.getByTestId(`regime-${o.regime}`).click();
  if (o.revenue) await page.locator('#revenue').fill(o.revenue);
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
}
/** Writes in the profile, field by field: some show only after the answer to another. */
export async function write(page: Page, o: Record<string, string | boolean>) {
  for (const [id, v] of Object.entries(o)) {
    const field = page.getByTestId(`q-${id}`);
    if (v === true) await field.check();
    else if ((await field.evaluate((e) => e.tagName)) === 'SELECT') await field.selectOption(v as string);
    else await field.fill(v as string);
  }
}
export const each = (id: string, values: string[]) => Object.fromEntries(values.map((v, i) => [`${id}-${i + 1}`, v]));
export const planNumber = async (page: Page, id: string) => Number(((await page.getByTestId(id).textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));
export const VAT_ABOVE = { vatScope: 'domestic', vatSmallEnterprise: 'outside' };
export const FR_ALONE = { frFiling: 'fr-single', frChildren: '0', frShared: '0', frOther: '0', frHome: 'fr-mainland' };

/**
 * In 2026 the reserve of France is an upper bound the owner accepts; from 2027 it is provisional, and that is what is accepted.
 * Where the contributions of 2027 are already certain (sales, actual profit) that part is an upper bound: both are accepted.
 */
async function accept(page: Page, both = false): Promise<void> {
  if (YEAR === 2026 || both) await page.getByTestId('confirm-upper-bound').check();
  await acceptYear(page);
}
export const PT_ALONE = { ptOther: '0' };
/** Portugal has the rules of 2026 and 2027: in another year the plan says so, asks for nothing and creates nothing. */
export const PT_YEARS = [2026, 2027];

export function francePortugal(enter: (page: Page) => Promise<void>, settle: (page: Page) => Promise<void> = async () => {}): void {
  test('France: a micro-entrepreneur fills in one form and gets a reserve, provisional while the rules of the year are not published', async ({ page }) => {
    await planFrom(enter, page, 'fr', { revenue: '60000' });
    await expect(page.getByTestId('create-vault')).toBeDisabled();
    await write(page, { expenses: '0', ...VAT_ABOVE, frActivity: 'fr-bnc', frStartedOn: '2020-01-15', frPrevious: '60000', frTwoAgo: '50000', frFrequency: 'fr-quarterly', ...FR_ALONE, frCfe: '300', frAcompte: 'fr-none' });
    // Its conditions are not confirmed: the form says so and nothing is sent.
    await page.getByTestId('profile-apply').click();
    await expect(page.getByTestId('profile-gap')).toBeVisible();
    await write(page, { frOrdinary: true });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-frActivity')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('create-vault')).toBeDisabled();
    await accept(page);
    await expect(page.getByTestId('create-vault')).toBeEnabled();
    expect(await planNumber(page, 'plan-vat')).toBeCloseTo(200, 2);
    // 25.8 % of contributions and training, and the income tax of 39,600 taxable: over 32 % and under 40 %.
    expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(320);
    expect(await planNumber(page, 'plan-reserve')).toBeLessThan(400);
  });

  test('France: a start with the ACRE sets aside less than one without it', async ({ page }) => {
    const start = { expenses: '0', vatScope: 'domestic', vatSmallEnterprise: 'inside', frActivity: 'fr-bnc', frStartedOn: `${YEAR}-01-02`, frFrequency: 'fr-quarterly', ...FR_ALONE, frOrdinary: true };
    const reserve = async (more: Record<string, string | boolean>) => {
      await planFrom(enter, page, 'fr', { revenue: '24000' });
      await write(page, { ...start, ...more });
      await page.getByTestId('profile-apply').click();
      if (more.frAcre) {
        // The ACRE cannot be had twice in three years: without saying so nothing is sent.
        await expect(page.getByTestId('profile-gap')).toBeVisible();
        await write(page, { frAcreFirst: true });
        await page.getByTestId('profile-apply').click();
      }
      await settle(page);
      await expect(page.getByTestId('q-frActivity')).toHaveCount(0, { timeout: 30_000 });
      return planNumber(page, 'plan-reserve');
    };
    const whole = await reserve({});
    // The second plan starts from an empty page: the entry of the test network is the same address.
    await page.goto('about:blank');
    const relieved = await reserve({ frAcre: true, frAcreAsked: `${YEAR}-01-10`, frAcreWhy: 'fr-are-asp' });
    // Contributions of 25.6 % brought to 12.8 % (a start before July 2026): 128 in 1,000. From July 2026 the relief is a quarter: 64.
    expect(whole - relieved).toBeCloseTo(byYear({ 2026: 128, 2027: 64 }), 0);
  });

  test('France: a shop in the VAT franchise charges none and reserves on the sales rates', async ({ page }) => {
    await planFrom(enter, page, 'fr', { activity: 'ecommerce', client: 'consumer-local', revenue: '40000' });
    await write(page, { expenses: '0', vatScope: 'domestic', vatSmallEnterprise: 'inside', frActivity: 'fr-sales', frStartedOn: '2020-01-15', frPrevious: '38000', frTwoAgo: '30000', frFrequency: 'fr-monthly', ...FR_ALONE, frCfe: '0', frAcompte: 'fr-none', frOrdinary: true });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('confirm-vat-conditions')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('confirm-vat-conditions').check();
    await expect(page.getByText('modelo 130')).toHaveCount(0);
    await accept(page, true);
    await expect(page.getByTestId('create-vault')).toBeEnabled();
    expect(await planNumber(page, 'plan-vat')).toBe(0);
    expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(124);
    expect(await planNumber(page, 'plan-reserve')).toBeLessThan(200);
  });

  test('France: actual profit takes the twelve months, the schedule of the Urssaf and the assets', async ({ page }) => {
    await planFrom(enter, page, 'fr', { regime: 'reel-bnc', revenue: '60000' });
    await write(page, { expenses: '10000', ...VAT_ABOVE, lastYearTurnover: '60000', frActivity: 'fr-bnc', frStartedOn: '2020-01-15', frNoContributions: true, frUrssaf: 'fr-monthly-5', ...each('frUrssafM', Array(12).fill('1300')), frDeducted: '14000', ...each('frMonths', Array(12).fill('4000')), ...FR_ALONE, frCfe: '0', frAcompte: 'fr-none', frOrdinary: true });
    await page.getByTestId('q-frAssets-add').click();
    await write(page, { 'frAssets-0-frAssetCost': '3000', 'frAssets-0-frAssetYears': '3', 'frAssets-0-frAssetFrom': '2025-01-01' });
    await page.getByTestId('profile-apply').click();
    // The months add up to 48,000, not to the 60,000 of the year.
    await expect(page.getByTestId('profile-gap')).toContainText('Ingresos de cada mes');
    await write(page, each('frMonths', Array(12).fill('5000')));
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-frActivity')).toHaveCount(0, { timeout: 30_000 });
    await accept(page, true);
    await expect(page.getByTestId('create-vault')).toBeEnabled();
    expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(300);
  });

  const portugal = (form: (page: Page) => Promise<void>) => async ({ page }: { page: Page }) => {
    if (PT_YEARS.includes(YEAR)) return form(page);
    await planFrom(enter, page, 'pt', { revenue: '60000' });
    await expect(page.getByText('Las reglas de ese año todavía no están cargadas')).toBeVisible();
    await expect(page.getByTestId('q-expenses')).toHaveCount(0);
    await expect(page.getByTestId('create-vault')).toBeDisabled();
  };

  test('Portugal: a freelancer on the simplified regime fills in one form and gets a reserve', portugal(async (page) => {
    await planFrom(enter, page, 'pt', { revenue: '60000' });
    await expect(page.getByTestId('create-vault')).toBeDisabled();
    await write(page, { expenses: '0', ...VAT_ABOVE, ptRegime: 'pt-simplified', ptKind: 'pt-listed', ptNoOwn: true, ptJustified: '0', ptHome: 'pt-mainland', ptStartedOn: '2020-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-independent', ptDecember: '600', ...each('ptDeclared', Array(4).fill('15000')), ptOnAccount: 'pt-none', ...PT_ALONE });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
    await page.getByTestId('confirm-upper-bound').check();
    await expect(page.getByTestId('create-vault')).toBeEnabled();
    expect(await planNumber(page, 'plan-vat')).toBeCloseTo(230, 2);
    await expect(page.getByTestId('follow-rate')).toHaveCount(1);
    // 14.98 % of contributions and the IRS of 45,000 taxable: over 30 % and under 40 %.
    expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(300);
    expect(await planNumber(page, 'plan-reserve')).toBeLessThan(400);
  }));

  test('Portugal: who pays into a fund of their own is asked nothing about the Segurança Social, and gets no reserve', portugal(async (page) => {
    await planFrom(enter, page, 'pt', { revenue: '60000' });
    await write(page, { expenses: '0', ...VAT_ABOVE, ptRegime: 'pt-simplified', ptKind: 'pt-listed', ptNoOwn: true, ptJustified: '0', ptStartedOn: '2020-01-15', ptPrevious: '60000', ptScheme: 'pt-own-fund', ptOnAccount: 'pt-none', ...PT_ALONE });
    for (const k of ['ptRate', 'ptDecember', 'ptDeclared-0']) await expect(page.getByTestId(`q-${k}`)).toHaveCount(0);
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('profile-gap')).toHaveCount(0);
    await expect(page.getByTestId('confirm-partial')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('create-vault')).toBeDisabled();
  }));

  test('Portugal: the first year has no contributions, and other income asks for what decides the mínimo de existência', portugal(async (page) => {
    const year = new Date().getFullYear();
    await planFrom(enter, page, 'pt', { client: 'abroad', revenue: '20000' });
    await write(page, { expenses: '0', ptKind: 'pt-services', ptNoOwn: true, ptJustified: '0', ptStartedOn: `${year}-02-01`, ptAlso: 'pt-job', ptJobCovers: true, ptScheme: 'pt-general', ptRate: 'pt-independent', ptOther: '8000', ptGross: '12500', ptGrossWork: '12500', ptSpecific: '4500', ptLiberatory: '0', ptHealth: '200', ptEducation: '0', ptInvoiceVat: '0', ptRent: '6000', ptInterest: '0', ptDomestic: '0', ptAlimony: '0', ptCareHome: '0' });
    await expect(page.getByTestId('q-ptDeclared-1')).toHaveCount(0);
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
    await expect(page.getByTestId('confirm-upper-bound')).toBeVisible();
    // 20,000 of services in the first year: income tax alone, well under 15 %.
    expect(await planNumber(page, 'plan-reserve')).toBeLessThan(150);
  }));

  test('Portugal: organised accounting takes the profit of the books, the months and last year’s profit', portugal(async (page) => {
    await planFrom(enter, page, 'pt', { revenue: '60000' });
    await write(page, { expenses: '20000', ...VAT_ABOVE, ptRegime: 'pt-organized', ptProfit: '35000', ptAutonomous: true, ptCarsBelow: '2000', ptHome: 'pt-azores', ptStartedOn: '2018-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-eni', ptDecember: '700', ptPriorProfit: '30000', ...each('ptMonths', Array(12).fill('5000')), ptOnAccount: 'pt-three', ...each('ptOnAccountEach', ['900', '900', '900']), ptOther: '0' });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
    expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(0);
  }));

  test('Portugal: books in Madeira with a small wage, a disability and the IRS Jovem get a reserve that is not low', portugal(async (page) => {
    await planFrom(enter, page, 'pt', { revenue: '15000' });
    await write(page, { expenses: '3000', ...VAT_ABOVE, ptRegime: 'pt-organized', ptProfit: '12000', ptHome: 'pt-madeira', ptVatPlace: 'pt-madeira', ptStartedOn: '2018-01-15', ptPrevious: '16000', ptAlso: 'pt-job', ptJobCovers: true, ptScheme: 'pt-general', ptRate: 'pt-independent', ptDecember: '0', ptPriorProfit: '12000', ...each('ptMonths', Array(12).fill('1250')), ptOnAccount: 'pt-none',
      ptOther: '1412.91', ptGross: '6000', ptGrossWork: '6000', ptSpecific: '4587.09', ptLiberatory: '0', ptHealth: '0', ptEducation: '0', ptInvoiceVat: '0', ptRent: '0', ptInterest: '0', ptDomestic: '0', ptAlimony: '0', ptCareHome: '0',
      ptTableWork: true, ptDisabled: true, ptDegree: '60', ptJovem: true, ptJovemYear: '9', ptJovemOther: '0', ptJovemOk: true });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
    if (YEAR === 2026) {
      await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
      await expect(page.getByTestId('confirm-upper-bound')).toBeVisible();
    } else {
      // Madeira has not published its minimum wage of 2027, and with a wage it can move the tax either way: no reserve.
      await expect(page.getByTestId('blocked-reserve')).toBeVisible();
      await expect(page.getByTestId('create-vault')).toBeDisabled();
    }
  }));

  test('Portugal: the invoices carry the IVA of Madeira when the owner says so, and it follows no national rate', portugal(async (page) => {
    await planFrom(enter, page, 'pt', { revenue: '60000' });
    await write(page, { expenses: '0', ...VAT_ABOVE, ptRegime: 'pt-simplified', ptKind: 'pt-listed', ptNoOwn: true, ptJustified: '0', ptVatPlace: 'pt-madeira', ptHome: 'pt-madeira', ptStartedOn: '2020-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-independent', ptDecember: '600', ...each('ptDeclared', Array(4).fill('15000')), ptOnAccount: 'pt-none', ...PT_ALONE });
    await page.getByTestId('profile-apply').click();
    await settle(page);
    await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
    await page.getByTestId('confirm-upper-bound').check();
    await expect(page.getByTestId('create-vault')).toBeEnabled();
    // 22 % of 1,000 in Madeira, not the 23 % of the mainland.
    expect(await planNumber(page, 'plan-vat')).toBeCloseTo(220, 2);
    await expect(page.getByTestId('follow-rate')).toHaveCount(0);
  }));
}
