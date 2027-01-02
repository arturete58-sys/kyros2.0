/**
 * Spain, the family, the reductions and the deductions in the app: what the owner types reaches the tax service, and the
 * tax, each deduction and the reserve come back. The amounts are worked out by hand from the law: art. 57 to 61 LIRPF
 * for the minimum, art. 84 for the joint return, art. 19 Ley 49/2002 for donations and arts. 4 and 7 of Madrid's law.
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = { jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 45_000, expenses: 5_000, vatScope: 'domestic', socialBase: 'minimum', household: { you: { age: 40 }, joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0 }, setup: { activity: 'software', client: 'business-local' } };

async function open(page: Page, profile: object = base) {
  const seen = await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('family-link').click();
  await expect(page.getByTestId('family-form')).toBeVisible();
  return seen;
}
const fill = (page: Page, id: string, v: string) => page.getByTestId(id).fill(v);
const pick = (page: Page, id: string, v: string) => page.getByTestId(id).selectOption(v);
const add = (page: Page, id: string) => page.getByTestId(`${id}-add`).click();
const money = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).replace(/[\s€.]/g, '');

test('a child, a parent, a pension plan, a donation and two deductions of Madrid: each takes off what the law says', async ({ page }) => {
  const seen = await open(page, { ...base, revenue: 35_000, es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 } } });
  await fill(page, 'fa-age', '40');
  await add(page, 'fa-children');
  await fill(page, 'fa-children-0-fAge', '1');
  await add(page, 'fa-parents');
  await fill(page, 'fa-parents-0-fAge', '76');
  await pick(page, 'fa-parents-0-fRight', 'right-you');
  await add(page, 'fa-reductions');
  await fill(page, 'fa-reductions-0-dAmount', '1.500');
  await fill(page, 'fa-netWork', '0');
  await add(page, 'fa-deductions');
  await fill(page, 'fa-deductions-0-dEntity', 'Cruz Roja');
  await fill(page, 'fa-deductions-0-dAmount', '300');

  await pick(page, 'regional-pick', 'md-birth');
  await page.getByTestId('regional-add').click();
  await fill(page, 'regional-0-units-0-g_event', '2025-03-10');
  await page.getByTestId('regional-0-units-0-g_both').check();
  await pick(page, 'regional-pick', 'md-ascendants');
  await page.getByTestId('regional-add').click();
  await page.getByTestId('regional-1-tick-minimum').check();

  // A condition nobody ticked is asked for, never taken for granted; nor is the income of the rest of the family.
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('condiciones');
  await page.getByTestId('regional-0-tick-lives-with-child').check();
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('los demás miembros');
  await fill(page, 'fa-othersBases', '20.000');
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-answer')).toBeVisible();

  // 5,550 of the owner, half of 2,400 + 2,800 for the child, and 1,150 + 1,400 for the parent over 75.
  expect(await money(page, 'family-minimum')).toContain('10700');
  expect(await money(page, 'family-reduction-pension')).toContain('1500');
  // 80 % of 250 and 40 % of 50.
  expect(await money(page, 'family-donations')).toContain('220');
  // Half of 721.70, and 515.50 whole.
  expect(await money(page, 'family-regional-md-birth')).toContain('360,85');
  expect(await money(page, 'family-regional-md-ascendants')).toContain('515,5');
  await expect(page.getByTestId('family-rests')).toBeVisible();
  await expect(page.getByTestId('family-unbacked')).toHaveCount(0);

  // The split to sign comes from the same facts; nothing changes until the owner signs.
  const reserve = ((await page.getByTestId('family-reserve').innerText()).match(/[\d.,]+/) ?? [''])[0];
  await page.getByTestId('family-split').click();
  await expect(page.getByTestId('split-new')).toContainText(reserve);
  expect(seen.sent).toEqual([]);
  expect(seen.errors).toEqual([]);

  // What was typed is still there.
  await page.locator('.top .back').click();
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('family-link').click();
  await expect(page.getByTestId('fa-deductions-0-dEntity')).toHaveValue('Cruz Roja');
});

test('the joint return is compared only with the family unit stated, and saves what the law gives', async ({ page }) => {
  await open(page);
  await fill(page, 'fa-age', '40');
  await pick(page, 'fa-joint', 'biparental');
  await fill(page, 'fa-spAge', '39');
  await fill(page, 'fa-spIncome', '0');
  await fill(page, 'fa-spYields', '0');
  await fill(page, 'fa-spGains', '0');
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('unidad familiar');
  await page.getByTestId('fa-unit').check();
  await page.getByTestId('family-work').click();
  // The savings of the year are asked, never taken as none.
  await expect(page.getByTestId('family-gap')).toContainText('Intereses');
  await fill(page, 'fa-savingsYields', '0');
  await fill(page, 'fa-savingsGains', '0');
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-better')).toBeVisible();
  // 3,400 less of base inside the 15 % State band and Madrid's 12.8 % one: 945.20.
  await expect(page.getByTestId('family-better')).toContainText('945,2');
  // Without knowing about bonuses the fee could be lower and the income tax higher: nothing to sign, and the way to say it.
  await expect(page.getByTestId('family-split')).toHaveCount(0);
  await page.getByTestId('family-fees').click();
  await expect(page.getByTestId('contributions-form')).toBeVisible();
});

test('nothing is worked out until the list of the community has arrived, and no deduction is said to be gone', async ({ page }) => {
  await page.route(`${ENGINE}/**`, async (route) => {
    if (/regional/i.test(route.request().postData() ?? '')) await new Promise((ok) => setTimeout(ok, 2_000));
    await route.continue();
  });
  await open(page);
  await fill(page, 'fa-age', '40');
  await pick(page, 'fa-joint', 'biparental');
  await expect(page.getByTestId('family-work')).toBeDisabled();
  await expect(page.getByTestId('family-work')).toBeEnabled();
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('unidad familiar');
});

test('State deductions wait for the owner to say the conditions are met; maternity reaches the service whole', async ({ page }) => {
  await open(page);
  const calls: string[] = [];
  page.on('request', (r) => r.url().startsWith(ENGINE) && calls.push(r.postData() ?? ''));
  await fill(page, 'fa-age', '34');
  await add(page, 'fa-children');
  await fill(page, 'fa-children-0-fAge', '1');
  await pick(page, 'fa-children-0-fRight', 'right-you');
  await add(page, 'fa-deductions');
  await pick(page, 'fa-deductions-0-kind_', 'd-party');
  await fill(page, 'fa-deductions-0-dAmount', '100');
  await add(page, 'fa-maternity');
  await fill(page, 'fa-maternity-0-mBorn', '2025-05-20');
  await fill(page, 'fa-maternity-0-mFrom', '1');
  await fill(page, 'fa-maternity-0-mTo', '12');
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('justificantes');
  await page.getByTestId('fa-met').check();
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-gap')).toContainText('sin tu actividad');
  await pick(page, 'fa-withoutActivity', 'none');
  await fill(page, 'fa-savingsYields', '0');
  await fill(page, 'fa-savingsGains', '0');
  await page.getByTestId('family-work').click();
  await expect(page.getByTestId('family-answer')).toBeVisible();
  // 20 % of 100, and 100 a month for the child under three.
  expect(await money(page, 'family-deduction-party-fees')).toContain('20');
  expect(await money(page, 'family-state')).toContain('1200');
  expect(calls.some((c) => c.includes('"born":"2025-05-20"') && c.includes('"altaAtBirth":true') && c.includes('"confirmed":true'))).toBe(true);
});

test('each community has its own list, with its conditions', async ({ page }) => {
  await open(page, { ...base, region: 'GA' });
  await expect(page.getByTestId('regional-pick')).toBeVisible();
  await pick(page, 'regional-pick', 'ga-birth');
  await page.getByTestId('regional-add').click();
  await expect(page.getByTestId('regional-0')).toContainText('Marca cada condición');
  // With another income the amount follows the order of the child, so it is asked here too.
  await expect(page.getByTestId('regional-0')).toContainText('Qué número de hijo es');
});

test('a deduction the activity takes away is told apart, so that the reserve covers it', async ({ page }) => {
  await open(page, { ...base, region: 'EX' });
  await expect(page.getByTestId('regional-pick')).toBeVisible();
  await pick(page, 'regional-pick', 'ex-work');
  await page.getByTestId('regional-add').click();
  await expect(page.getByTestId('regional-0')).toContainText('Solo la tendrías sin tu actividad');
});
