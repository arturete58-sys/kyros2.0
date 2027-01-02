/**
 * Spain in the app, the ways of being taxed besides direct estimation: módulos, non-residents, the other returns, crypto-assets
 * and the islands. What the owner writes reaches the tax service whole; the amounts are those worked out by hand in the
 * whole cases of the engine (35, 41, 43, 44, 46 and 47).
 */
import { expect, test, type Page } from './clock';
import { connect, ENGINE, madeUpMainnet, ownerAccount, savedVault, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

const base = {
  jurisdiction: 'es', region: 'MD', year: 2026, activity: 'software', client: 'consumer-local', regime: 'simplified', revenue: 40_000, expenses: 6_000, vatScope: 'domestic', socialBase: 'minimum',
  household: { you: { age: 40 }, descendants: [], ascendants: [], joint: { mode: 'individual' } }, otherIncome: { general: 0, rentas: 0 }, setup: { activity: 'software', client: 'consumer-local' }, es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 }, deductions: { confirmed: true }, regionalDeductions: { claims: [] } },
};
async function open(page: Page, link: string, profile: object = base) {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, true, { ...savedVault, profile });
  await page.goto('./');
  await connect(page);
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId(`${link}-link`).click();
}
const id = (page: Page, x: string) => page.getByTestId(x);
const fill = async (page: Page, x: Record<string, string>) => { for (const [k, v] of Object.entries(x)) await id(page, k).fill(v); };
const four = async (page: Page, k: string, v: string[]) => { for (const [i, x] of v.entries()) await id(page, `${k}-${i + 1}`).fill(x); };
async function pick(page: Page, search: string, activity: string) {
  await id(page, 'objective-search').fill(search);
  await id(page, 'objective-find').click();
  await id(page, `objective-pick-${activity}`).click();
}

test('módulos: a cafeteria with two employees, its form 131, the simplified VAT and the reserve', async ({ page }) => {
  await open(page, 'objective');
  await id(page, 'objective-work').click();
  await expect(id(page, 'objective-gap')).toContainText('Actividades');
  await pick(page, 'cafeterías', 'e672_1');
  const a = 'objective-oActivities-0-';
  await fill(page, { [`${a}u_powerKW`]: '20', [`${a}u_tables`]: '5', [`${a}u_machinesA`]: '0', [`${a}u_machinesB`]: '2', [`${a}oStaffLastYear`]: '2' });
  for (const n of [0, 1]) {
    await id(page, `${a}oEmployees-add`).click();
    await id(page, `${a}oEmployees-${n}-wHours`).fill('1800');
  }
  await id(page, `${a}oNoneElse`).check();
  await id(page, `${a}oVat`).check();
  await id(page, `${a}vInput`).fill('4000');
  await four(page, 'objective-oRevenue', ['20000', '20000', '30000', '20000']);
  await id(page, 'objective-work').click();
  await expect(id(page, 'objective-gap')).toContainText('que cobras en tus facturas');
  await four(page, 'objective-oCharged', ['100', '2000', '3000', '2000']);
  await fill(page, { 'objective-lastYearNet': '20000', 'objective-yRevenue': '80000', 'objective-yPurchases': '30000', 'objective-yPeople': '3' });
  await id(page, 'objective-work').click();
  await expect(id(page, 'objective-net')).toContainText('33.475,62');
  await expect(id(page, 'objective-tax')).toContainText('6662,34');
  await expect(id(page, 'form131-1')).toContainText('1339,02');
  await expect(id(page, 'objective-vat-4')).toContainText('6063,90');
  await expect(id(page, 'objective-reserve')).toContainText('13,23');
  await id(page, 'objective-split').click();
  await expect(id(page, 'objective-answer')).toHaveCount(0);
});

test('módulos in Melilla: the IPSI on their yield in place of the simplified VAT', async ({ page }) => {
  await open(page, 'objective', { ...base, region: 'ML', es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 }, deductions: { confirmed: true } } });
  await pick(page, 'cafeterías', 'e672_1');
  const a = 'objective-oActivities-0-';
  await expect(id(page, `${a}oVat`)).toHaveCount(0);
  await id(page, `${a}oIpsi`).selectOption('ipsi-bars');
  await fill(page, { [`${a}u_powerKW`]: '20', [`${a}u_tables`]: '5', [`${a}u_machinesA`]: '0', [`${a}u_machinesB`]: '2', [`${a}oStaffLastYear`]: '2' });
  for (const n of [0, 1]) {
    await id(page, `${a}oEmployees-add`).click();
    await id(page, `${a}oEmployees-${n}-wHours`).fill('1800');
  }
  await four(page, 'objective-oRevenue', ['20000', '20000', '30000', '20000']);
  await four(page, 'objective-oCharged', ['100', '200', '300', '200']);
  await id(page, 'objective-work').click();
  // 33,475.62 by 1.5 at 1 %: 502.13, a quarter of it each time.
  await expect(id(page, 'objective-vat-1')).toContainText('125,53');
  await expect(id(page, 'objective-vat-4')).toContainText('125,54');
  await expect(id(page, 'form131-1')).toContainText('535,61');
});

test('módulos in the Canary Islands: the simplified scheme of the IGIC on the form 420', async ({ page }) => {
  await open(page, 'objective', { ...base, region: 'CN', es: { bonuses: 'none', savings: { yieldsCents: 0, gainsCents: 0 }, deductions: { confirmed: true } } });
  await pick(page, 'cafeterías', 'e672_1');
  const a = 'objective-oActivities-0-';
  await id(page, `${a}oVat`).check();
  await expect(id(page, `${a}vForeign`)).toHaveCount(0);
  await fill(page, { [`${a}u_powerKW`]: '20', [`${a}u_tables`]: '5', [`${a}u_machinesA`]: '0', [`${a}u_machinesB`]: '2', [`${a}oStaffLastYear`]: '2', [`${a}vInput`]: '3000' });
  for (const n of [0, 1]) {
    await id(page, `${a}oEmployees-add`).click();
    await id(page, `${a}oEmployees-${n}-wHours`).fill('1800');
  }
  await four(page, 'objective-oRevenue', ['20000', '20000', '30000', '20000']);
  await four(page, 'objective-oCharged', ['900', '1400', '2100', '1400']);
  await id(page, 'objective-work').click();
  // 12 % of 8,850.05 on account and the rest of 5,761.55 in January.
  await expect(page.getByTestId('objective-answer')).toContainText('420');
  await expect(id(page, 'objective-vat-1')).toContainText('1062,01');
  await expect(id(page, 'objective-vat-4')).toContainText('2575,52');
});

test('módulos in farming: the products by their official names, and the farming system of contributions', async ({ page }) => {
  await open(page, 'objective');
  await id(page, 'objective-oFarms-add').click();
  const f = 'objective-oFarms-0-';
  await id(page, `${f}fProducts-add`).click();
  await id(page, `${f}fProducts-0-pProduct`).selectOption({ label: 'Cereales' });
  await fill(page, { [`${f}fProducts-0-pIncome`]: '60000', [`${f}fDecoupled`]: '10000', [`${f}fDiesel`]: '5000', [`${f}fFertiliser`]: '8000' });
  await id(page, `${f}oAssets-add`).click();
  await id(page, `${f}oAssets-0-aGroup`).selectOption('og-3');
  await fill(page, { [`${f}oAssets-0-aCost`]: '12000', [`${f}oAssets-0-aAccumulated`]: '3000' });
  await four(page, `${f}fQuarters`, ['10000', '30000', '10000', '20000']);
  await four(page, 'objective-oRevenue', ['10000', '30000', '10000', '20000']);
  await four(page, 'objective-oWithheld', ['', '600', '', '']);
  await id(page, 'objective-oAgrarian').check();
  await fill(page, { 'objective-lastYearNet': '15000', 'objective-oFarmWithheldPct': '20' });
  await id(page, 'objective-work').click();
  await expect(id(page, 'objective-net')).toContainText('11.025,00');
  await expect(id(page, 'objective-tax')).toContainText('879,86');
  await expect(id(page, 'form131-4')).toContainText('400,00');
  await expect(id(page, 'objective-reserve')).toContainText('4,4 %');
});

test('módulos with the equivalence surcharge: the quarters screen only asks for the VAT', async ({ page }) => {
  await open(page, 'objective', { ...base, activity: 'ecommerce', setup: { activity: 'ecommerce', client: 'consumer-local' } });
  await pick(page, '659.4', 'e659_4');
  const a = 'objective-oActivities-0-';
  await fill(page, { [`${a}u_electricityKWh`]: '4000', [`${a}u_premisesM2`]: '40', [`${a}u_fiscalCV`]: '0', 'objective-lastYearNet': '20000', 'objective-yRevenue': '58000', 'objective-yPurchases': '30000', 'objective-yPeople': '1' });
  await four(page, 'objective-oRevenue', ['15000', '15000', '15000', '15000']);
  await id(page, 'objective-work').click();
  // Whether anybody else works in it is not said: no reserve until it is.
  await expect(id(page, 'objective-tax')).toContainText('2845,70');
  await expect(id(page, 'objective-split')).toHaveCount(0);
  await id(page, `${a}oNoneElse`).check();
  await id(page, 'objective-work').click();
  await expect(id(page, 'objective-tax')).toContainText('2845,70');
  await id(page, 'objective-split').click();
  await expect(page.getByTestId('split-new')).toBeVisible();
  await expect(page.getByTestId('launch-outside')).toHaveCount(0);
  await page.getByRole('button', { name: 'Atrás' }).click();
  await page.locator('.tabs').getByRole('button', { name: 'Ajustes' }).click();
  await id(page, 'quarters-link').click();
  await expect(id(page, 'quarters-tables')).toBeVisible();
  await expect(id(page, 'quarter-expenses')).toHaveCount(0);
  await id(page, 'vat-regime').selectOption('surcharge');
  for (const n of [1, 2, 3, 4]) {
    await page.getByRole('button', { name: `${n}.º trim.` }).click();
    await id(page, 'quarter-revenue').fill('15000');
    if (n !== 2) continue;
    await id(page, 'purchases-add').click();
    await id(page, 'purchases-0-netCents').fill('1000');
    await id(page, 'purchases-0-forResale').check();
  }
  await id(page, 'quarters-work').click();
  await expect(id(page, 'form309-2')).toContainText('262,00');
  await expect(id(page, 'form130-1')).toContainText('393,84');
  await expect(id(page, 'quarters-reserve')).toContainText('9,63');
});

test('not a resident, no treaty: each client and quarter, the form 210 and what comes back', async ({ page }) => {
  await open(page, 'residence');
  await id(page, 'residence-rAbout').selectOption('ra-non-resident');
  await id(page, 'residence-work').click();
  await expect(id(page, 'residence-gap')).toBeVisible();
  await id(page, 'residence-rCountry').selectOption('PE');
  await id(page, 'residence-rCertificate').check();
  await id(page, 'residence-nVat').selectOption('nv-charged');
  const i = 'residence-nIncome-';
  await id(page, `${i}add`).click();
  await fill(page, { [`${i}0-nPayer`]: 'Escuela SL', [`${i}0-nRevenue`]: '12000', [`${i}0-nWithheld`]: '2880', [`${i}0-nStaff`]: '2000' });
  await id(page, `${i}0-nWithholds`).check();
  await id(page, `${i}add`).click();
  await id(page, `${i}1-iQuarter`).selectOption('iq-3');
  await id(page, `${i}1-nRevenue`).fill('8000');
  await id(page, 'residence-work').click();
  await expect(id(page, 'irnr-tax')).toContainText('4320,00');
  await expect(id(page, 'irnr-210-0')).toContainText('1920,00');
  await expect(id(page, 'irnr-refund')).toContainText('480,00');
  await expect(id(page, 'irnr-no-treaty')).toContainText('no tiene convenio');
  await expect(id(page, 'irnr-reserve')).toContainText('13,6 %');
});

test('a consultant who lives in Argentina: the 10 % cap of the treaty, and what is done from home', async ({ page }) => {
  await open(page, 'residence');
  await id(page, 'residence-rAbout').selectOption('ra-non-resident');
  await id(page, 'residence-rCountry').selectOption('AR');
  await id(page, 'residence-rCertificate').check();
  await id(page, 'residence-nVat').selectOption('nv-charged');
  const i = 'residence-nIncome-';
  for (const n of [0, 1, 2]) {
    await id(page, `${i}add`).click();
    await id(page, `${i}${n}-iQuarter`).selectOption(`iq-${n + 1}`);
    await id(page, `${i}${n}-nNature`).selectOption('nn-services');
  }
  await fill(page, { [`${i}0-nRevenue`]: '9000', [`${i}0-nWithheld`]: '900', [`${i}1-nRevenue`]: '6000', [`${i}1-nStaff`]: '5000', [`${i}2-nRevenue`]: '5000' });
  await id(page, `${i}0-nWithholds`).check();
  await id(page, `${i}2-nWorkIn`).selectOption('rs-abroad');
  await id(page, `${i}2-nUsedPct`).fill('100');
  await id(page, 'residence-work').click();
  await expect(id(page, 'irnr-tax')).toContainText('1140,00');
  await expect(page.getByText('con el tope del convenio: 10 % de lo cobrado').first()).toBeVisible();
  await expect(page.getByText('exento por el convenio')).toBeVisible();
  await expect(id(page, 'irnr-210-0')).toContainText('240,00');
  await expect(id(page, 'irnr-no-treaty')).toHaveCount(0);
  await expect(id(page, 'irnr-reserve')).toContainText('5,2 %');
});

test('someone who lives in Peru works for Gipuzkoa: the form 210 of its own tax office, on its dates', async ({ page }) => {
  await open(page, 'residence', { ...base, region: 'SS' });
  await id(page, 'residence-rAbout').selectOption('ra-non-resident');
  await id(page, 'residence-rCountry').selectOption('PE');
  await id(page, 'residence-rCertificate').check();
  await id(page, 'residence-nVat').selectOption('nv-charged');
  const i = 'residence-nIncome-';
  await id(page, `${i}add`).click();
  await id(page, `${i}add`).click();
  await id(page, `${i}0-iQuarter`).selectOption('iq-2');
  await id(page, `${i}1-iQuarter`).selectOption('iq-4');
  await fill(page, { [`${i}0-nRevenue`]: '8000', [`${i}0-nMaterials`]: '500', [`${i}1-nRevenue`]: '4000', [`${i}1-nWithheld`]: '960' });
  await id(page, `${i}1-nWithholds`).check();
  await id(page, `${i}1-nWorkIn`).selectOption('rs-abroad');
  await id(page, `${i}1-nUsedPct`).fill('100');
  await id(page, 'residence-work').click();
  await expect(id(page, 'irnr-tax')).toContainText('2760,00');
  await expect(id(page, 'irnr-210-0')).toContainText('1800,00');
  await expect(page.getByText(/27.*2026/).first()).toBeVisible();
  await expect(id(page, 'irnr-reserve')).toContainText('22,5 %');
});

test('a studio in Spain of someone who lives in Switzerland: forms 202 and 200', async ({ page }) => {
  await open(page, 'residence', { ...base, region: 'CT' });
  await id(page, 'residence-rAbout').selectOption('ra-non-resident');
  await id(page, 'residence-rCountry').selectOption('CH');
  await id(page, 'residence-rCertificate').check();
  await id(page, 'residence-nVat').selectOption('nv-charged');
  await id(page, 'residence-nOffice').check();
  await four(page, 'residence-nOfficeRevenue', ['20000', '20000', '20000', '20000']);
  await four(page, 'residence-nOfficeExpenses', ['5000', '5000', '5000', '5000']);
  await fill(page, { 'residence-nLosses': '10000', 'residence-nTaxApril': '8000', 'residence-nTaxOctober': '10000', 'residence-nTaxDecember': '10000' });
  await id(page, 'residence-work').click();
  await expect(id(page, 'irnr-tax')).toContainText('12.500,00');
  await expect(id(page, 'irnr-202-0')).toContainText('1440,00');
  await expect(id(page, 'irnr-200-3')).toContainText('7460,00');
  await expect(id(page, 'irnr-reserve')).toContainText('19,63');
  await id(page, 'residence-split').click();
  await expect(id(page, 'residence-tax-answer')).toHaveCount(0);
});

test('residence: over 183 days, and the treaty decides when the other state holds it too', async ({ page }) => {
  await open(page, 'residence');
  await fill(page, { 'residence-rDays': '200' });
  await id(page, 'residence-rInterests').selectOption('rs-abroad');
  await id(page, 'residence-work').click();
  await expect(id(page, 'residence-status')).toContainText('Residente fiscal en España en 2026');
  await id(page, 'residence-rCountry').selectOption('DE');
  await id(page, 'residence-rCertificate').check();
  await id(page, 'residence-work').click();
  await expect(id(page, 'residence-status')).toContainText('no se puede saber');
  await id(page, 'residence-rHome').selectOption('rs-other');
  await id(page, 'residence-work').click();
  await expect(id(page, 'residence-status')).toContainText('No residente');
  await expect(id(page, 'residence-treaty')).toContainText('vivienda permanente');
  // An answer to read: nothing of it changes the split.
  await expect(id(page, 'residence-split')).toHaveCount(0);
});

test('the other returns: 347, 349, 390, 111 and 190 on their days, and the books', async ({ page }) => {
  await open(page, 'filings');
  await id(page, 'filings-iParties-add').click();
  await id(page, 'filings-iParties-0-iId').fill('Acme SL');
  await four(page, 'filings-iParties-0-iSales', ['3000', '1000']);
  await id(page, 'filings-iEu-add').click();
  await fill(page, { 'filings-iEu-0-iMonth': '2', 'filings-iEu-0-iVatNumber': 'DE123456789', 'filings-iEu-0-iBase': '1000' });
  await four(page, 'filings-iEuBefore', ['0', '0', '0', '0']);
  await id(page, 'filings-iProfessionals-add').click();
  await fill(page, { 'filings-iProfessionals-0-iParty': 'Gestoría', 'filings-iProfessionals-0-iPaid': '1000', 'filings-iProfessionals-0-iWithheld': '150' });
  await id(page, 'filings-work').click();
  await expect(id(page, 'filing-111-2026-Q1')).toContainText('150,00');
  await expect(id(page, 'filing-349-2026-Q1-DE123456789')).toContainText('1000,00');
  await expect(id(page, 'filing-347-2026-Acme SL')).toContainText('4000,00');
  await expect(id(page, 'filing-390-2026')).toBeVisible();
  await expect(id(page, 'filing-190-2026')).toBeVisible();
  await expect(id(page, 'book-irpf-advances')).toBeVisible();
});

test('crypto-assets: fees in USDC, bitcoin sold by the order of purchase and a loss of 2023', async ({ page }) => {
  await open(page, 'crypto');
  const add = async (i: number, kind: string, x: Record<string, string>) => {
    await id(page, 'cr-moves-add').click();
    await id(page, `cr-moves-${i}-cKind`).selectOption(`c-${kind}`);
    await fill(page, Object.fromEntries(Object.entries(x).map(([k, v]) => [`cr-moves-${i}-${k}`, v])));
  };
  await add(0, 'buy', { cDate: '2023-04-10', cAsset: 'BTC', cAmount: '0,5', cEuros: '10000' });
  await add(1, 'buy', { cDate: '2026-01-15', cAsset: 'BTC', cAmount: '0,5', cEuros: '40000' });
  await add(2, 'income', { cDate: '2026-02-01', cAsset: 'USDC', cAmount: '5000', cEuros: '4000', cMarket: 'Kraken' });
  await add(3, 'sell', { cDate: '2026-05-20', cAsset: 'USDC', cAmount: '5000', cEuros: '3900' });
  await add(4, 'sell', { cDate: '2026-06-10', cAsset: 'BTC', cAmount: '0,75', cEuros: '52500' });
  await expect(id(page, 'cr-moves-4-cLots')).toHaveCount(0);
  await id(page, 'cr-pending-add').click();
  await fill(page, { 'cr-pending-0-cpYear': '2023', 'cr-pending-0-cpAmount': '2100' });
  await id(page, 'cr-work').click();
  await expect(id(page, 'cr-unbacked')).toContainText('4000');
  await id(page, 'cr-inRevenue').check();
  await id(page, 'cr-work').click();
  await expect(id(page, 'cr-es-gains')).toContainText('22.400,00');
  await expect(id(page, 'cr-es-base')).toContainText('20.300,00');
  await expect(id(page, 'cr-es-tax')).toContainText('4143,00');
  // 4,143 less the 1,093.13 the activity adds.
  await expect(id(page, 'cr-apart')).toContainText('3049,87');
  await expect(id(page, 'cr-reserve')).toContainText('18,19');
});

test('crypto-assets: staking to the savings base, an airdrop to the general base, lending to the savings base, and another vault at the dearer of the two', async ({ page }) => {
  await open(page, 'crypto');
  const add = async (i: number, kind: string, x: Record<string, string>, reward?: string) => {
    await id(page, 'cr-moves-add').click();
    await id(page, `cr-moves-${i}-cKind`).selectOption(`c-${kind}`);
    if (reward) await id(page, `cr-moves-${i}-cReward`).selectOption(`cr-${reward}`);
    await fill(page, Object.fromEntries(Object.entries(x).map(([k, v]) => [`cr-moves-${i}-${k}`, v])));
  };
  await add(0, 'buy', { cDate: '2023-04-10', cAsset: 'BTC', cAmount: '0,5', cEuros: '10000' });
  await add(1, 'buy', { cDate: '2026-01-15', cAsset: 'BTC', cAmount: '0,5', cEuros: '40000' });
  await add(2, 'sell', { cDate: '2026-06-10', cAsset: 'BTC', cAmount: '0,75', cEuros: '52500' });
  await add(3, 'yield', { cDate: '2026-07-01', cAsset: 'ETH', cAmount: '0,1', cEuros: '300', cMarket: 'Kraken' }, 'staking');
  await add(4, 'yield', { cDate: '2026-07-01', cAsset: 'XYZ', cAmount: '10', cEuros: '200', cMarket: 'Kraken' }, 'airdrop');
  await id(page, 'cr-work').click();
  // 22,500 and 300 in the savings base, 200 in the general one: 14.23 % and 4 points (case 44 b).
  await expect(id(page, 'cr-es-yields')).toContainText('300,00');
  await expect(id(page, 'cr-es-general')).toContainText('200,00');
  await expect(id(page, 'cr-es-tax')).toContainText('4668,00');
  await expect(id(page, 'cr-reserve')).toContainText('18,23');
  // DGT V0648-24: lending is savings income too, the same figures as the staking.
  await id(page, 'cr-moves-3-cReward').selectOption('cr-lending');
  await id(page, 'cr-work').click();
  await expect(id(page, 'cr-deposits')).toContainText('V0648-24');
  await expect(id(page, 'cr-reserve')).toContainText('18,23');
  await expect(id(page, 'cr-lending')).toHaveCount(0);
  await id(page, 'cr-moves-3-cReward').selectOption('cr-other');
  await id(page, 'cr-work').click();
  // The 300 of a vault the ruling does not describe go to the base that costs more, and the answer says so.
  await expect(id(page, 'cr-lending')).toContainText('300,00');
  await expect(id(page, 'cr-reserve')).toBeVisible();
});

test('Canarias: the reserve for investments and new equipment take off the tax due', async ({ page }) => {
  await open(page, 'family', { ...base, region: 'CN', presetId: 'canarias-igic', setup: { ...base.setup, presetId: 'canarias-igic' } });
  await fill(page, { 'fa-age': '40' });
  await id(page, 'fa-deductions-add').click();
  await id(page, 'fa-deductions-0-kind_').selectOption('d-canarias');
  await fill(page, { 'fa-deductions-0-dIslandTurnover': '40000', 'fa-deductions-0-dOtherAid': '0', 'fa-deductions-0-dReserve': '10000', 'fa-deductions-0-dFixedAssets': '8000' });
  await id(page, 'fa-met').check();
  await id(page, 'family-work').click();
  await expect(id(page, 'family-tax')).toContainText('927,69');
});

test('quarters: used goods by the global margin, stock into the surcharge, and farming income apart', async ({ page }) => {
  await open(page, 'quarters');
  await id(page, 'margins-add').click();
  await id(page, 'margins-0-marginKind').selectOption('books');
  await four(page, 'margins-0-mSales', ['1210', '', '', '']);
  await four(page, 'margins-0-mPurchases', ['605', '', '', '']);
  await fill(page, { 'margins-0-openingStockCents': '0', 'margins-0-closingStockCents': '0', 'last-year-net': '30000' });
  for (const n of [1, 2, 3, 4]) {
    await page.getByRole('button', { name: `${n}.º trim.` }).click();
    await id(page, 'sales-add').click();
    // The first quarter also has the used goods, 1,210 with 105 of VAT inside.
    await fill(page, { 'sales-0-netCents': '10000', 'quarter-revenue': n === 1 ? '11105' : '10000', 'quarter-expenses': '1500', 'quarter-farmRevenue': '10000', 'quarter-farmExpenses': '1500' });
    if (n !== 4) continue;
    await id(page, 'schemes-add').click();
    await id(page, 'schemes-0-goods-add').click();
    await id(page, 'schemes-0-goods-0-costCents').fill('1000');
  }
  await id(page, 'quarters-work').click();
  // 2,100 and (1,210 - 605) x 21 / 121 = 105; into the surcharge, 21 % and 5.2 % of 1,000; farming, 2 % of 10,000: the
  // other 1,105 of the quarter are under the contributions of the RETA.
  await expect(id(page, 'form303-1')).toContainText('2205,00');
  await expect(id(page, 'form303-4')).toContainText('2362,00');
  await expect(id(page, 'form130-1')).toContainText('200,00');
});

test('the other returns of 2027: with the annual VAT return the 390 is listed with its warning', async ({ page }) => {
  await open(page, 'filings', { ...base, year: 2027 });
  await id(page, 'filings-iAnnual').check();
  await id(page, 'filings-work').click();
  await expect(id(page, 'filing-390-2027')).toBeVisible();
  await page.getByText('Detalle técnico').click();
  await expect(page.getByText('with the annual VAT return', { exact: false })).toBeVisible();
});
