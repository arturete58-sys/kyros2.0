/**
 * Estimación objetiva (módulos) as the owner writes it: the units of each activity, the farms and what the instalments
 * and the simplified VAT need. The yield, the forms and the reserve are the tax service's answer.
 */
import { FormGap, type Field, type Row } from './quarters';
import { facts, is, on, without, type Facts } from './sheet';
import type { ObjectiveCatalogue } from './tax-service';

const lists = (k: string, m: string) => (r: Row) => String(r[k] ?? '').split(',').includes(m);
/** The modules of the official tables besides people, which are asked apart. */
const MODULES = ['electricityKWh', 'powerKW', 'premisesM2', 'productionM2', 'independentM2', 'sharedM2', 'otherIndependentM2', 'otherSharedM2', 'tables', 'barMetres', 'machinesA', 'machinesB', 'places', 'seats', 'vehicles', 'loadTonnes', 'loadKg', 'fiscalCV', 'distanceKm', 'ovenDm2', 'workshopM2', 'roasterPieces'];
const HOURS: Field[] = [{ k: 'wHours', to: 'hours', type: 'money' }, { k: 'wDisabled', to: 'disabled', type: 'flag' }];
const EMPLOYEE: Field[] = [HOURS[0], { k: 'wAgreement', to: 'agreementHours', type: 'money', optional: true }, HOURS[1], { k: 'wYoung', to: 'youngOrTraining', type: 'flag' }];
const MAKER: Field[] = [...EMPLOYEE, { k: 'wProduction', to: 'production', type: 'flag' }];
const asset = (groups: number): Field => ({
  k: 'oAssets', to: 'assets', type: 'rows', optional: true,
  rows: [
    { k: 'aGroup', to: 'group', type: 'choice', prefix: 'og-', options: Array.from({ length: groups }, (_, i) => `og-${i + 1}`) },
    { k: 'aCost', to: 'cost', type: 'money' },
    { k: 'aAccumulated', to: 'accumulated', type: 'money', optional: true },
    { k: 'aResidual', to: 'residual', type: 'money', optional: true },
    { k: 'aStart', to: 'start', type: 'date', optional: true },
    { k: 'aEnd', to: 'end', type: 'date', optional: true },
    { k: 'aUsed', to: 'used', type: 'flag' },
    { k: 'aPct', to: 'pct', type: 'money', optional: true },
    { k: 'aUnitCost', to: 'unitCost', type: 'money', optional: true },
  ],
});
const vatOf = (when: (r: Row) => boolean): Field[] => [
  { k: 'vInput', to: 'vat.input', type: 'money', when },
  { k: 'vAdded', to: 'vat.added', type: 'four', optional: true, when },
  { k: 'vAssets', to: 'vat.assets', type: 'four', optional: true, when },
];
const people = (j: '' | 'j_'): Field[] => {
  const at = j && 'january.', when = (w?: (r: Row) => boolean) => (r: Row) => (!j || r.oJanuary === 'yes') && (!w || w(r));
  return [
    ...MODULES.map((m): Field => ({ k: `${j || 'u_'}${m}`, to: `${at}units.${m}`, type: 'money', when: when((r) => lists('modules', m)(r) || (r.oVat === 'yes' && lists('vatModules', m)(r))) })),
    { k: `${j}oOwnerHours`, to: `${at}owner.hours`, type: 'money', optional: true, when: when() },
    { k: `${j}oOwnerDisabled`, to: `${at}owner.disabled`, type: 'flag', when: when() },
    { k: `${j}oFamily`, to: `${at}family`, type: 'rows', rows: HOURS, optional: true, when: when() },
    { k: `${j}oEmployees`, to: `${at}employees`, type: 'rows', rows: EMPLOYEE, optional: true, when: when((r) => r.twoKinds !== 'yes') },
    { k: `${j}oMakers`, to: `${at}employees`, type: 'rows', rows: MAKER, optional: true, when: when(is('twoKinds', 'yes')) },
  ];
};
const moves = (r: Row) => lists('modules', 'loadTonnes')(r) || lists('modules', 'vehicles')(r);
/** One activity of the tables; what it asks for came from the service when it was chosen. */
export const ACTIVITY: Field[] = [
  ...people(''),
  { k: 'oStaffLastYear', to: 'staffLastYear', type: 'money', optional: true },
  asset(4),
  { k: 'oPopulation', to: 'population', type: 'int', optional: true },
  { k: 'oMadridOrBarcelona', to: 'madridOrBarcelona', type: 'flag', when: is('id', 'e659_4_kiosk') },
  { k: 'oVehicles', to: 'vehicles', type: 'int', optional: true, when: moves },
  { k: 'oTractors', to: 'tractors.count', type: 'int', optional: true, when: moves },
  { k: 'oTrailers', to: 'tractors.trailers', type: 'int', optional: true, when: moves },
  { k: 'oSmall', to: 'small', type: 'flag' },
  { k: 'oSeason', type: 'flag' },
  { k: 'oDays', to: 'season.days', type: 'int', when: on('oSeason') },
  { k: 'oLastYearDays', to: 'season.lastYearDays', type: 'int', optional: true, when: on('oSeason') },
  { k: 'oSeasonQuarters', to: 'season.quarters', type: 'four', when: on('oSeason') },
  { k: 'oNew', to: 'newActivity', type: 'choice', prefix: 'on-', options: ['on-unsaid', 'on-1', 'on-2'] },
  { k: 'oGrants', to: 'grants', type: 'money', optional: true },
  { k: 'oNoneElse', type: 'flag', none: [['family', []], ['employees', []], ['grants', 0]] },
  { k: 'oExtraordinary', to: 'extraordinary', type: 'money', optional: true },
  { k: 'oFrom', to: 'from', type: 'date', optional: true },
  { k: 'oTo', to: 'to', type: 'date', optional: true },
  { k: 'oJanuary', type: 'flag' },
  ...people('j_'),
  { k: 'oNoData', to: 'salesByQuarter', type: 'four', optional: true },
  { k: 'oIpsi', to: 'ipsi', type: 'choice', prefix: 'ipsi-', options: ['ipsi-services', 'ipsi-bars', 'ipsi-hospitality', 'ipsi-taxi', 'ipsi-renovation', 'ipsi-housing-works', 'ipsi-electronic', 'ipsi-advertising', 'ipsi-vehicle-rental', 'ipsi-coach-transport', 'ipsi-unsaid'], when: is('melilla', 'yes') },
  { k: 'oVat', type: 'flag', when: is('simplifiedVat', 'yes') },
  ...vatOf((r) => r.oVat === 'yes' && r.simplifiedVat === 'yes'),
  { k: 'vCommissions', to: 'vat.commissions', type: 'four', optional: true, when: (r) => r.oVat === 'yes' && r.commissions === 'yes' },
  { k: 'vForeign', to: 'vat.foreignRefunds', type: 'money', optional: true, when: (r) => r.oVat === 'yes' && r.igic !== 'yes' },
];
const chosen = (list: { id: string; name: string }[]) => ({ options: list.map((x) => x.id), names: Object.fromEntries(list.map((x) => [x.id, x.name])) });
const farm = (c: ObjectiveCatalogue): Field[] => [
  {
    k: 'fProducts', to: 'products', type: 'rows',
    rows: [
      { k: 'pProduct', to: 'product', type: 'choice', ...chosen(c.farmProducts) },
      { k: 'pIncome', to: 'income', type: 'money' },
      { k: 'pTransformed', to: 'transformed', type: 'flag', when: (r) => !!c.farmProducts.find((p) => p.id === r.pProduct)?.transformed },
      { k: 'pRented', to: 'rentedPct', type: 'money', optional: true },
      { k: 'pIrrigated', to: 'irrigatedPct', type: 'money', optional: true },
      { k: 'pFeed', to: 'boughtFeed', type: 'flag' },
      { k: 'pOrganic', to: 'organic', type: 'flag' },
      { k: 'pOthersMeans', to: 'othersMeans', type: 'flag' },
    ],
  },
  { k: 'fQuarters', to: 'quarters', type: 'four' },
  { k: 'fDecoupled', to: 'decoupled', type: 'money', optional: true },
  { k: 'fNoAid', type: 'flag', none: [['decoupled', 0]] },
  { k: 'fStaffCost', to: 'staffCost', type: 'money', optional: true },
  { k: 'fDiesel', to: 'diesel', type: 'money', optional: true },
  { k: 'fFertiliser', to: 'fertiliser', type: 'money', optional: true },
  asset(10),
  { k: 'fYoung', to: 'young', type: 'flag' },
  { k: 'fForestPlan', to: 'forestPlan', type: 'flag' },
  { k: 'fRafts', to: 'rafts', type: 'int', optional: true },
  { k: 'oExtraordinary', to: 'extraordinary', type: 'money', optional: true },
  { k: 'oVat', type: 'flag' },
  { k: 'fLines', to: 'vat.lines', type: 'rows', rows: [{ k: 'lKind', to: 'kind', type: 'choice', ...chosen(c.farmVatKinds) }, { k: 'lQuarters', to: 'quarters', type: 'four' }], when: on('oVat') },
  ...vatOf(on('oVat')),
];
const vatIn = (r: Row) => [...((r.oActivities as Row[] | undefined) ?? []), ...((r.oFarms as Row[] | undefined) ?? [])].some((a) => a.oVat === 'yes' || (a.melilla === 'yes' && a.oIpsi !== 'ipsi-unsaid'));
const some = (k: string) => (r: Row) => ((r[k] as Row[] | undefined) ?? []).length > 0;
export const WORK = (c: ObjectiveCatalogue): Field[] => [
  { k: 'oActivities', to: 'activities', type: 'rows', rows: ACTIVITY, optional: true },
  { k: 'oFarms', to: 'farms', type: 'rows', rows: farm(c), optional: true },
  { k: 'oAgrarian', type: 'flag', when: some('oFarms') },
];
export const YEAR: Field[] = [
  { k: 'oRevenue', to: 'revenueByQuarter', type: 'four' },
  { k: 'oCharged', to: 'vatCharged', type: 'four', when: vatIn },
  { k: 'oWithheld', to: 'instalments.withheld', type: 'four', optional: true },
  { k: 'lastYearNet', to: 'instalments.lastYearNet', type: 'money', optional: true },
  { k: 'oFarmWithheldPct', to: 'instalments.lastYearWithheldPct', type: 'money', optional: true, when: some('oFarms') },
  { k: 'started', to: 'instalments.started', type: 'flag' },
  { k: 'homeLoan', to: 'instalments.homeLoan', type: 'flag' },
  { k: 'laPalma', to: 'instalments.laPalma', type: 'flag' },
  { k: 'oDisabled', to: 'disabled', type: 'flag' },
];
/** Last year's figures: the service checks with them that the method can be used. */
export const LIMITS: Field[] = [
  { k: 'yRevenue', to: 'lastYear.revenue', type: 'money', optional: true },
  { k: 'yBusinesses', to: 'lastYear.toBusinesses', type: 'money', optional: true },
  { k: 'yPurchases', to: 'lastYear.purchases', type: 'money', optional: true },
  { k: 'yFarming', to: 'lastYear.farming', type: 'money', optional: true, when: some('oFarms') },
  { k: 'yPeople', to: 'lastYear.people', type: 'money', optional: true },
  { k: 'yVehicles', to: 'lastYear.vehicles', type: 'money', optional: true },
];

/** The activity chosen in the search, as a row: the service's own words on what it asks for. */
export const activityRow = (a: ObjectiveCatalogue['activities'][number], region?: string): Row => ({
  id: a.id, name: `${a.iae} · ${a.name}`, modules: a.modules.join(','), twoKinds: a.twoKindsOfStaff ? 'yes' : 'no', simplifiedVat: a.simplifiedVat && region !== 'ML' && region !== 'CE' ? 'yes' : 'no', ...(region === 'CN' ? { igic: 'yes' } : {}), ...(region === 'ML' ? { melilla: 'yes', oIpsi: 'ipsi-services' } : {}), vatModules: (a.vatModules ?? []).join(','), commissions: a.commissions ? 'yes' : 'no',
});
const cents = (xs: number[]) => Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100;

export function objectiveFacts(r: Row, base: Facts, c: ObjectiveCatalogue): Facts {
  const list = (r.oActivities as Row[] | undefined) ?? [];
  if (!list.length && !some('oFarms')(r)) throw new FormGap('oActivities');
  const { oAgrarian, ...work } = facts(WORK(c), r);
  const o = { ...work, ...facts(YEAR, r), ...facts(LIMITS, r) } as Facts;
  if (list.length) o.activities = (o.activities as Facts[]).map(({ oSeason: _s, oJanuary: _j, oVat: _v, ...a }, i) => ({ activity: list[i].id, ...a }));
  if (o.farms) o.farms = (o.farms as Facts[]).map(({ oVat: _v, ...f }) => f);
  const withheld = (o.instalments as { withheld?: number[] } | undefined)?.withheld;
  // The books and the expenses are of the direct estimation: the tables hold the costs.
  const { es, ...rest } = without(base, ['expenses', 'regime', 'withheld', 'incomeBook', 'expenseBook'], ['prepayment', 'foral', 'artistic', 'nonResident', 'objective', ...(vatIn(r) ? ['vat'] : [])]);
  const { agrarian: _a, ...reta } = (es.reta as Facts | undefined) ?? {};
  const own = oAgrarian ? { ...reta, agrarian: {} } : reta;
  const { reta: _r, ...others } = es;
  return { ...rest, revenue: cents(o.revenueByQuarter as number[]), ...(withheld ? { withheld: cents(withheld) } : {}), es: { ...others, ...(Object.keys(own).length ? { reta: own } : {}), objective: o } };
}
