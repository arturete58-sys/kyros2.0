/**
 * Álava, Gipuzkoa, Bizkaia, Navarra and the Canary Islands in the app: what the owner types reaches the tax service, and the tax,
 * the instalments and the split of their own law come back. By hand: 40,000 of income, 6,000 of expenses and 5,126.52 of
 * contributions leave 28,873.48; each figure is worked out from there beside it.
 */
import { byYear, expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const profile = (region: string) => ({ jurisdiction: 'es', region, year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 40_000, expenses: 6_000, vatScope: 'domestic', socialBase: 'minimum', household: { joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0 }, es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 } }, setup: { activity: 'software', client: 'business-local' } });
async function open(page: Page, region: string, link: string, form: string) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile: profile(region) });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId(link).click();
  await expect(page.getByTestId(form)).toBeVisible();
}
/** What the rest of the year adds is asked, never taken as none: other income, savings and the kind of return. */
async function rest(page: Page, before = false) {
  for (const k of ['foWages', 'foOther', 'foRentas', 'savingsYields', 'savingsGains']) await page.getByTestId(`fo-${k}`).fill('0');
  if (before) {
    await page.getByTestId('foral-work').click();
    await expect(page.getByTestId('foral-gap')).toContainText('hace dos años');
    await page.getByTestId('fo-foBefore').fill('20.000');
    await page.getByTestId('fo-foBeforeWithheld').fill('0');
  }
  await page.getByTestId('foral-work').click();
  await expect(page.getByTestId('foral-gap')).toContainText('conjunta');
  await page.getByTestId('fo-foJoint').selectOption('j-none');
}
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

for (const [region, city] of [['VI', 'Vitoria-Gasteiz'], ['SS', 'Donostia'], ['BI', 'Bilbao']])
  test(`${city}: the income tax and the four instalments of its law`, async ({ page }) => {
    await open(page, region, 'foral-link', 'foral-faYou');
    await expect(page.getByTestId('family-link')).toHaveCount(0);
    await page.getByTestId('fo-age').fill('40');
    await page.getByTestId('foral-work').click();
    // Nothing is taken as zero: the expenses the method replaces are asked for, and then the profit of two years ago.
    await expect(page.getByTestId('foral-gap')).toBeVisible();
    await page.getByTestId('fo-foExcluded').fill('0');
    // Bizkaia: one percentage by the difference of last year; with none, 20 %.
    if (region === 'BI') await page.getByTestId('fo-foPrevious').fill('0');
    await rest(page, true);
    await page.getByTestId('foral-work').click();
    // Contributions on the net profit of its law (4,817.64): 80 % is 23,345.89, 5,632.85 by the scale, less 1,615.
    await expect(page.getByTestId('foral-tax')).toBeVisible();
    expect(await money(page, 'foral-tax')).toContain('4017,85');
    // 5 % of 20,000 each.
    for (const n of [1, 2, 3, 4]) expect(await money(page, `foral-instalment-${n}`)).toContain('1000,00');
    await expect(page.getByTestId('foral-by-authority')).toHaveCount(region === 'VI' ? 1 : 0);
    // 10.0446 % and the margin of four points.
    await expect(page.getByTestId('foral-reserve')).toContainText('14,05');
    await expect(page.getByTestId('foral-split')).toBeVisible();
  });

test('Bilbao: the first two years pay by the quarter, and the lowest percentage is used until last year is said', async ({ page }) => {
  await open(page, 'BI', 'foral-link', 'foral-faYou');
  await page.getByTestId('fo-age').fill('40');
  await page.getByTestId('fo-foExcluded').fill('0');
  await page.getByTestId('fo-foPrevious').fill('50.000');
  await page.getByTestId('fo-foStartYears').check();
  await expect(page.getByTestId('fo-foBefore')).toHaveCount(0);
  await rest(page);
  await page.getByTestId('foral-work').click();
  // 29,182.36 less 15 % = 24,805.01: 6,041.40 less 1,615.
  await expect(page.getByTestId('foral-tax')).toBeVisible();
  expect(await money(page, 'foral-tax')).toContain('4426,40');
  // 20 % of 10,000 - 1,500 - a quarter of 4,817.64 (1,204.41): 1,459.12.
  for (const n of [1, 2, 3, 4]) expect(await money(page, `foral-instalment-${n}`)).toContain('1459,12');
});

test('Pamplona: the instalments on the profit of this year, by the second modality', async ({ page }) => {
  await open(page, 'NC', 'foral-link', 'foral-faYou');
  await page.getByTestId('fo-age').fill('40');
  await page.getByTestId('fo-foCurrent').check();
  await rest(page);
  await expect(page.getByTestId('fo-foBefore')).toHaveCount(0);
  await page.getByTestId('foral-work').click();
  // 95 % is 27,429.81: 6,342.98 by the scale, less 1,466.35.
  await expect(page.getByTestId('foral-tax')).toBeVisible();
  expect(await money(page, 'foral-tax')).toContain('4876,63');
  await expect(page.getByTestId('foral-reserve')).toContainText('16,2');
  await expect(page.getByTestId('foral-split')).toBeVisible();
});

test('Las Palmas: the quarters with the IGIC and its form 420', async ({ page }) => {
  await open(page, 'CN', 'quarters-link', 'quarters-year');
  await page.getByTestId('last-year-withheld').fill('0');
  for (const n of [1, 2, 3, 4]) {
    await page.getByRole('button', { name: `${n}.º trim.` }).click();
    await page.getByTestId('sales-add').click();
    await page.getByTestId('sales-0-netCents').fill('10.000');
    await page.getByTestId('quarter-expenses').fill('1500');
    await page.getByTestId('purchases-add').click();
    await page.getByTestId('purchases-0-netCents').fill('1500');
    await page.getByTestId('purchases-0-vatCents').fill('105');
  }
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('quarter-forms')).toBeVisible();
  // 7 % of 10,000, less 105; the instalments are those of the State.
  for (const n of [1, 2, 3, 4]) expect(await money(page, `form420-${n}`)).toBe('595,00');
  expect(await money(page, 'form130-1')).toBe('1371,49');
  await expect(page.getByTestId('quarters-reserve')).toContainText('15,9');
  // Into the farming regime: the 7 % of 1,000 not used yet and 1 % of 5,000 of crops not delivered.
  await page.getByTestId('schemes-add').click();
  await page.getByTestId('schemes-0-goods-add').click();
  await page.getByTestId('schemes-0-goods-0-costCents').fill('1000');
  await page.getByTestId('schemes-0-products-add').click();
  await page.getByTestId('schemes-0-products-0-valueCents').fill('5000');
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('form420-4')).toContainText('715,00');
});

test('a new vault in Álava asks for what its law needs, and in the Canary Islands and Melilla the plan has the IGIC and the IPSI; Ceuta is refused', async ({ page }) => {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, false);
  await page.goto('./');
  await connect(page);
  const plan = async (region: string) => {
    await page.locator('#region').selectOption(region);
    await page.getByTestId('next-1').click();
    await page.getByTestId('activity-software').click();
    await page.getByTestId('next-2').click();
    await page.getByTestId('client-business-local').click();
    await page.locator('#revenue').fill('40000');
    await page.getByTestId('next-3').click();
    await expect(page.getByTestId('profile-form')).toBeVisible();
    await page.getByTestId('q-expenses').fill('6000');
    for (const [id, v] of [['q-vatScope', 'domestic'], ['q-socialBase', 'minimum'], ['q-regime', 'simplified']]) if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v);
    await page.getByTestId('q-hh-none').check();
    await page.getByTestId('q-es-nobonus').check();
    for (const k of ['q-otherIncome', 'q-other-rentas', 'q-es-yields', 'q-es-gains']) if (await page.getByTestId(k).count()) await page.getByTestId(k).fill('0');
  };
  await plan('VI');
  await page.getByTestId('profile-apply').click();
  // The answers given are no longer asked: what is typed from here on is not cleared by the new plan.
  await expect(page.getByTestId('q-expenses')).toHaveCount(0);
  await expect(page.getByTestId('q-foBefore')).toBeVisible();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('q-foExcluded').fill('0');
  await page.getByTestId('q-foBefore').fill('20000');
  await page.getByTestId('q-foBeforeWithheld').fill('0');
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('launch-outside')).toHaveCount(0);
  // The plan is for the year of the day.
  await expect(page.getByTestId('plan-reserve')).toContainText(byYear({ 2026: '140,50', 2027: '140,40' }));

  await page.reload();
  await connect(page);
  await plan('CN');
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('plan-vat')).toContainText('70');
  await expect(page.getByText('IGIC 7 %')).toBeVisible();
  await expect(page.getByTestId('launch-outside')).toHaveCount(0);

  await page.reload();
  await connect(page);
  await plan('ML');
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('plan-vat')).toContainText('40');
  await expect(page.getByText('IPSI 4 %')).toBeVisible();
  await expect(page.getByTestId('launch-outside')).toHaveCount(0);

  // Ceuta: its rates since 2025 are not confirmed. The plan says so and no vault can be created.
  await page.reload();
  await connect(page);
  await plan('CE');
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('launch-outside')).toContainText('El IPSI de Ceuta no está incluido, tampoco sus módulos');
  await expect(page.getByTestId('create-vault')).toBeDisabled();
});

test('Melilla: the quarters with the IPSI, never deducted, and the 60 % off the income tax', async ({ page }) => {
  await open(page, 'ML', 'quarters-link', 'quarters-year');
  // One regime: neither the systems of the VAT nor its deduction are asked for.
  await expect(page.getByTestId('quarters-ipsi')).toBeVisible();
  for (const x of ['vat-regime', 'vat-deduct', 'margins', 'corrections', 'schemes']) await expect(page.getByTestId(x)).toHaveCount(0);
  await page.getByTestId('last-year-withheld').fill('0');
  for (const n of [1, 2, 3, 4]) {
    await page.getByRole('button', { name: `${n}.º trim.` }).click();
    await page.getByTestId('sales-add').click();
    await page.getByTestId('sales-0-netCents').fill('10.000');
    await page.getByTestId('quarter-expenses').fill('1500');
    await page.getByTestId('purchases-add').click();
    await page.getByTestId('purchases-0-ipsiKind').selectOption('ipsi-electronic');
    await page.getByTestId('purchases-0-netCents').fill('1000');
  }
  await page.getByTestId('quarters-work').click();
  await expect(page.getByTestId('quarter-forms')).toBeVisible();
  // 4 % of 10,000, and 0.5 % of 1,000 bought outside.
  for (const n of [1, 2, 3, 4]) expect(await money(page, `formIPSI-${n}`)).toBe('405,00');
  // 1,371.49 less 60 %.
  expect(await money(page, 'form130-1')).toBe('548,60');
  // 4.91 %, four points and 0.05 %.
  await expect(page.getByTestId('quarters-reserve')).toContainText('8,96');
});
