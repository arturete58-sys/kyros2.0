/**
 * Spain and Germany: the proposals of the tax service on the screen. The savings were worked out by hand from the law:
 * 1,341.34 for the first year of an activity (40,000 of income, 8,000 of expenses, Madrid) and 597.70 for a parent alone.
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const spain = (x: object = {}) => ({
  jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'business-local', regime: 'simplified', revenue: 40_000, expenses: 8_000, vatScope: 'domestic', socialBase: 'minimum', setup: { activity: 'software', client: 'business-local' },
  household: { you: { age: 40 }, descendants: [], ascendants: [], joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0, wages: 0, art20: 0 },
  es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 }, deductions: { confirmed: true }, regionalDeductions: { claims: [] } }, ...x,
});
const germany = {
  jurisdiction: 'de', region: 'none', year: 2026, activity: 'software', client: 'business-local', revenue: 60_000, expenses: 10_000, vatScope: 'domestic', vatSmallEnterprise: 'outside', lastYearTurnover: 60_000, setup: { activity: 'software', client: 'business-local' },
  household: { age: 40, children: [], partner: 'none' }, otherIncome: { general: 0, deductions: 0, otherProvisions: 0, exemptShares: 0 },
  de: { trade: false, health: { kind: 'statutory', addOnBps: 290 }, pension: { kind: 'none' }, personal: { otherProvisions: 0 }, special: { donations: 0, carry: 0, churchPaid: 0, churchRefund: 0, activityTurnoverPayroll: 0, otherTurnoverPayroll: 0, confirmed: true } },
};
async function open(page: Page, profile: { jurisdiction: string }) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, packId: profile.jurisdiction, answers: { ...(savedVault as { answers?: object }).answers, packId: profile.jurisdiction }, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('improvements-link').click();
}
const ask = (page: Page, id: string) => page.getByTestId(`im-q-${id}`);

test('Spain: with questions open it never says it is the best option; a new activity saves 1,341.34 and the answer can be changed', async ({ page }) => {
  await open(page, spain());
  await expect(page.getByTestId('im-verdict')).toContainText('no se puede decir que sea la mejor opción', { timeout: 30_000 });
  const q = ask(page, 'es-new-activity');
  await q.locator('summary').click();
  // It is answered with its data, never with a plain no.
  await expect(page.getByTestId('im-q-es-new-activity-no')).toHaveCount(0);
  await page.getByTestId('im-q-es-new-activity-send').click();
  await expect(page.getByTestId('im-q-es-new-activity-gap')).toBeVisible();
  await page.getByTestId('im-q-es-new-activity-start').fill('2026-02-01');
  await page.getByTestId('im-q-es-new-activity-firstProfitYear').fill('2026');
  for (const k of ['activityYearBefore', 'formerPayerOver50']) await page.getByTestId(`im-q-es-new-activity-${k}`).getByRole('button', { name: 'No' }).click();
  await page.getByTestId('im-q-es-new-activity-send').click();
  await expect(page.getByTestId('im-p-es-new-activity-eur')).toContainText('1341,34', { timeout: 30_000 });
  await expect(page.getByTestId('im-plan')).toContainText('1341,34');
  await expect(page.getByTestId('im-verdict')).toContainText('preguntas por contestar');
  await page.getByTestId('im-p-es-new-activity-undo').click();
  await expect(ask(page, 'es-new-activity')).toBeVisible({ timeout: 30_000 });
});

test('Spain: a parent alone is asked about the joint return with the children, 597.70', async ({ page }) => {
  await open(page, spain({ household: { you: { age: 40 }, descendants: [{ age: 8, shared: false }], ascendants: [], joint: { mode: 'individual' } } }));
  const q = page.getByTestId('im-questions').locator('details').filter({ hasText: 'monoparental' }).first();
  await q.locator('summary').click({ timeout: 30_000 });
  for (const [k, v] of [['married', 'No'], ['childrenWithYou', 'Sí'], ['livesWithOtherParent', 'No'], ['childrenNoIncome', 'Sí']]) await q.locator(`[data-testid$="-${k}"]`).getByRole('button', { name: v }).click();
  await q.locator('[data-testid$="-send"]').click();
  // The return of 2026 is filed until 30 June 2027: after it the joint return can no longer be chosen (art. 83.2 LIRPF).
  if (new Date().toISOString().slice(0, 10) <= '2027-06-30') await expect(page.locator('section.card').filter({ hasText: 'monoparental' }).first()).toContainText('597,70', { timeout: 30_000 });
  else {
    await page.getByTestId('im-rest').locator('summary').click({ timeout: 30_000 });
    await expect(page.getByTestId('im-rest').locator('div').filter({ hasText: 'monoparental' }).first()).toContainText('Fuera de plazo');
  }
});

test('Spain: without the ages it recommends nothing and leads to the profile', async ({ page }) => {
  await open(page, spain({ household: { joint: { mode: 'individual' } } }));
  await expect(page.getByTestId('im-verdict')).toContainText('no se recomienda nada', { timeout: 30_000 });
  await expect(page.getByTestId('im-plan')).toHaveCount(0);
  await page.getByTestId('im-profile').click();
  await expect(page.getByRole('heading', { name: 'Tu perfil fiscal' })).toBeVisible();
});

test('Germany: the fund is asked with its data, and a no closes only its own question', async ({ page }) => {
  await open(page, germany);
  await ask(page, 'de-energy').locator('summary').click({ timeout: 30_000 });
  const n = await page.getByTestId('im-questions').locator('details').count();
  await page.getByTestId('im-q-de-energy-no').click();
  await expect(ask(page, 'de-energy')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('im-questions').locator('details')).toHaveCount(n - 1);
  await ask(page, 'de-fund').locator('summary').click();
  await page.getByTestId('im-q-de-fund-land').selectOption('Bayern');
  await page.getByTestId('im-q-de-fund-since').fill('2020-01-01');
  await page.getByTestId('im-q-de-fund-send').click();
  await expect(page.getByTestId('im-p-de-fund')).toBeVisible({ timeout: 30_000 });
});

test('when the free calculations of the day are used up the screen says so, and not that the engine is off', async ({ page }) => {
  await page.route('**/v1/app/call', async (route) => {
    const body = route.request().postDataJSON() as { fn?: string } | null;
    if (route.request().method() !== 'POST' || body?.fn !== 'improvements') return route.continue();
    return route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, json: { error: { code: 'free_limit', message: 'the 5 free calculations of the day are used up' } } });
  });
  await open(page, spain());
  await expect(page.getByTestId('free-limit')).toContainText('cálculos gratis de hoy', { timeout: 30_000 });
  await expect(page.getByTestId('tax-engine-off')).toHaveCount(0);
});
