/**
 * The day the tests run on. KYROS_NOW (an ISO date) moves the clock of the page and of the test itself; the tax service
 * is started with the same one. Without it, the real day. The figures of a year that depend on the day are given per
 * year with `byYear`, so the same tests hold on 31 December, on 1 January and in the middle of the year.
 */
import { expect, test as base, type Page } from '@playwright/test';
export { expect, type Page } from '@playwright/test';

const NOW = process.env.KYROS_NOW ?? '';
const shift = NOW ? Date.now() - Date.parse(NOW) : 0;
function moved(by: number) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...a: unknown[]) {
      if (a.length) super(...(a as [number]));
      else super(Real.now() - by);
    }
    static now() { return Real.now() - by; }
  } as DateConstructor;
}
if (NOW) {
  if (Number.isNaN(shift)) throw new Error(`KYROS_NOW is not a date: ${NOW}`);
  moved(shift);
}
/** The tax year a plan made today is for. */
export const YEAR = new Date().getFullYear();
/** What is expected in the year the tests run on; a year without its own figure is an error, never the one before. */
export function byYear<T>(of: Record<number, T>): T {
  if (!(YEAR in of)) throw new Error(`no expected figure for ${YEAR}`);
  return of[YEAR];
}
/** From 2027 a plan waits for rules not yet published: the owner accepts that provisional year, and only then. */
export async function acceptYear(page: Page): Promise<void> {
  const box = page.getByTestId('confirm-provisional-year');
  if (YEAR > 2026) await box.check();
  else await expect(box).toHaveCount(0);
}
export const test = base.extend({
  page: async ({ page }, use) => {
    if (NOW) await page.addInitScript(moved, shift);
    await use(page);
  },
});
