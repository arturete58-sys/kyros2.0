/**
 * Germany, the year's expenses as the owner writes them: each expense with the facts its rule asks for, the assets,
 * the vehicles and the investment deduction. Nothing is worked out here: what each one deducts and the reserve are
 * the service's answer.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';

export interface GermanBooksForm {
  revenue: string;
  documented: boolean;
  expenses: Row[];
  assets: Row[];
  /** § 7g: what is deducted this year for a future purchase, its expected cost, and what is still open. */
  invest: string;
  investCost: string;
  investOpen: Row[];
  /** § 4 (4a): money taken out of the business and put in, for the limit on interest. */
  taken: string;
  paidIn: string;
  takenBefore: string;
}
export const emptyGermanBooks = (): GermanBooksForm => ({ revenue: '', documented: false, expenses: [], assets: [], invest: '', investCost: '', investOpen: [], taken: '', paidIn: '', takenBefore: '' });

type Out = Record<string, unknown>;
const FORM = emptyYear();
const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const on = (r: Row, k: string) => String(r[k] ?? '');
const powered = (r: Row) => r.xKind === 'x-car' && r.xDrive !== 'x-combustion';
const logbook = (r: Row) => r.xKind === 'x-car' && r.xMethod === 'x-logbook';

const KINDS: Record<string, string> = {
  'x-current': 'business-current', 'x-trip-meals': 'travel-meals', 'x-trip-km': 'travel-km', 'x-commute': 'commute', 'x-hospitality': 'business-meal', 'x-gift': 'gift', 'x-home-day': 'home-office-day', 'x-home-room': 'home-office-room',
  'x-second-home': 'second-home', 'x-loan-interest': 'interest', 'x-car': 'vehicle-private-use', 'x-fine': 'not-deductible', 'x-private': 'private', 'x-flat-rate': 'flat-rate',
};
/** `places`: the official table of meals on trips, by the name it gives each place. */
export const germanExpense = (places: { place: string; name: string }[]): Field[] => [
  { k: 'xKind', type: 'choice', options: Object.keys(KINDS) },
  { k: 'xWhat', type: 'text', optional: true },
  { k: 'xCost', type: 'money', when: (r) => is('xKind', 'x-current', 'x-hospitality', 'x-gift', 'x-second-home', 'x-loan-interest', 'x-fine', 'x-private')(r) || (r.xKind === 'x-home-room' && r.xRoomFlat !== 'yes') || (r.xKind === 'x-commute' && r.xMeans === 'x-public') },
  { k: 'xAbroadPlace', type: 'choice', options: ['de', ...places.map((p) => p.place)], names: { de: 'Deutschland', ...Object.fromEntries(places.map((p) => [p.place, p.name])) }, when: is('xKind', 'x-trip-meals') },
  { k: 'xFullDays', type: 'int', optional: true, when: is('xKind', 'x-trip-meals') },
  { k: 'xPartDays', type: 'int', optional: true, when: is('xKind', 'x-trip-meals') },
  { k: 'xThreeMonths', type: 'flag', when: is('xKind', 'x-trip-meals') },
  { k: 'xMeans', type: 'choice', options: ['x-own-car', 'x-business-car', 'x-public', 'x-other-means'], when: is('xKind', 'x-commute') },
  { k: 'xWorkDays', type: 'int', when: is('xKind', 'x-commute') },
  { k: 'xOneWay', type: 'int', when: is('xKind', 'x-commute') },
  { k: 'xTripVehicle', type: 'choice', options: ['x-own-car', 'x-motorbike'], when: is('xKind', 'x-trip-km') },
  { k: 'xTripKm', type: 'int', when: is('xKind', 'x-trip-km') },
  { k: 'xPrivateVehicle', type: 'flag', when: is('xKind', 'x-trip-km') },
  { k: 'xReasonable', type: 'flag', when: is('xKind', 'x-hospitality') },
  { k: 'xRecipient', type: 'text', when: is('xKind', 'x-gift') },
  { k: 'xEmployee', type: 'flag', when: is('xKind', 'x-gift') },
  { k: 'xHomeDays', type: 'int', when: is('xKind', 'x-home-day') },
  { k: 'xCentre', type: 'flag', when: is('xKind', 'x-home-room') },
  { k: 'xRoomFlat', type: 'flag', when: is('xKind', 'x-home-room') },
  { k: 'xMonthsOff', type: 'int', optional: true, when: (r) => r.xKind === 'x-home-room' && r.xRoomFlat === 'yes' },
  { k: 'xHomeMonths', type: 'int', when: is('xKind', 'x-second-home') },
  { k: 'xHomeAbroad', type: 'flag', when: is('xKind', 'x-second-home') },
  { k: 'xAssetLoan', type: 'flag', when: is('xKind', 'x-loan-interest') },
  { k: 'xFine', type: 'choice', options: ['x-fines', 'x-trade-tax', 'x-income-tax', 'x-evaded', 'x-yacht', 'x-political'], when: is('xKind', 'x-fine') },
  { k: 'xProfession', type: 'choice', options: ['x-writer', 'x-secondary'], when: is('xKind', 'x-flat-rate') },
  // A business vehicle: its private use.
  { k: 'xCar', type: 'text', when: (r) => r.xKind === 'x-car' || (r.xKind === 'x-commute' && r.xMeans === 'x-business-car') },
  { k: 'xCarCost', type: 'text', optional: true, when: is('xKind', 'x-current', 'x-loan-interest') },
  { k: 'xLease', type: 'flag', when: (r) => r.xKind === 'x-current' && !!on(r, 'xCarCost').trim() },
  { k: 'xMethod', type: 'choice', options: ['x-one-percent', 'x-logbook'], when: is('xKind', 'x-car') },
  { k: 'xDrive', type: 'choice', options: ['x-combustion', 'x-electric', 'x-hybrid'], when: is('xKind', 'x-car') },
  { k: 'xListPrice', type: 'money', when: (r) => r.xKind === 'x-car' && (!logbook(r) || powered(r)) },
  { k: 'xCarMonths', type: 'int', when: (r) => r.xKind === 'x-car' && !logbook(r) },
  { k: 'xOver50', type: 'flag', when: (r) => r.xKind === 'x-car' && !logbook(r) },
  { k: 'xAllTagged', type: 'flag', when: (r) => r.xKind === 'x-car' && !logbook(r) },
  { k: 'xCarBought', type: 'date', when: powered },
  { k: 'xCo2', type: 'int', when: (r) => powered(r) && r.xDrive === 'x-hybrid' },
  { k: 'xRange', type: 'int', when: (r) => powered(r) && r.xDrive === 'x-hybrid' },
  { k: 'xEmog', type: 'flag', when: (r) => powered(r) && r.xDrive === 'x-hybrid' && on(r, 'xCarBought') < '2022' },
  { k: 'xBatteryIn', type: 'flag', when: (r) => powered(r) && !!on(r, 'xCarBought') && on(r, 'xCarBought') < '2023' },
  { k: 'xBattery', type: 'int', when: (r) => powered(r) && r.xBatteryIn === 'yes' && on(r, 'xCarBought') < '2023' },
  { k: 'xProper', type: 'flag', when: logbook },
  { k: 'xPrivateKm', type: 'int', when: logbook },
  { k: 'xTotalKm', type: 'int', when: logbook },
  { k: 'xCommuteKm', type: 'int', optional: true, when: logbook },
];

const METHODS: Record<string, string> = { 'x-gwg': 'gwg', 'x-pool': 'pool', 'x-linear': 'linear', 'x-degressive': 'degressive', 'x-ev': 'electric-vehicle', 'x-building': 'building', 'x-building-degressive': 'building-degressive', 'x-land': 'non-depreciable' };
const life = is('xDepreciation', 'x-linear', 'x-degressive');
const house = is('xDepreciation', 'x-building', 'x-building-degressive');
export const germanAsset = (year: number): Field[] => {
  const older = (r: Row) => !!on(r, 'xBought') && Number(on(r, 'xBought').slice(0, 4)) < year;
  return [
    { k: 'xAsset', type: 'text' },
    { k: 'xDepreciation', type: 'choice', options: Object.keys(METHODS) },
    { k: 'xAssetCost', type: 'money' },
    { k: 'xBought', type: 'date' },
    { k: 'xLife', type: 'int', when: life },
    { k: 'xShortLife', type: 'int', optional: true, when: is('xDepreciation', 'x-building') },
    { k: 'xMovable', type: 'flag', when: life },
    { k: 'xSelfUse', type: 'flag', when: is('xDepreciation', 'x-gwg', 'x-pool') },
    { k: 'xIsElectric', type: 'flag', when: is('xDepreciation', 'x-ev') },
    { k: 'xBookValue', type: 'money', optional: true, when: (r) => older(r) && !is('xDepreciation', 'x-gwg', 'x-pool')(r) },
    { k: 'xFirstRate', type: 'money', when: (r) => r.xDepreciation === 'x-degressive' && on(r, 'xBought') >= '2020' && on(r, 'xBought') < '2023' },
    { k: 'xSwitched', type: 'flag', when: (r) => older(r) && r.xDepreciation === 'x-linear' },
    { k: 'xHouseUse', type: 'choice', options: ['x-business-use', 'x-housing'], when: house },
    { k: 'xCompleted', type: 'date', when: house },
    { k: 'xBegun', type: 'date', when: house },
    { k: 'xLandOut', type: 'flag', when: house },
    { k: 'xOwnBuilt', type: 'flag', when: is('xDepreciation', 'x-building-degressive') },
    { k: 'xEea', type: 'flag', when: is('xDepreciation', 'x-building-degressive') },
    { k: 'xAssetCar', type: 'text', optional: true, when: is('xDepreciation', 'x-linear', 'x-degressive', 'x-ev') },
    { k: 'xSpecial', type: 'money', optional: true, when: (r) => life(r) && r.xMovable === 'yes' },
    { k: 'xSpecialBefore', type: 'money', optional: true, when: (r) => life(r) && r.xMovable === 'yes' && older(r) },
    { k: 'xProfitWithin', type: 'flag', when: (r) => !!on(r, 'xSpecial').trim() || !!on(r, 'xSpecialBefore').trim() },
    { k: 'xAddBack', type: 'money', optional: true, when: (r) => !house(r) && r.xDepreciation !== 'x-land' && !older(r) },
    { k: 'xReduction', type: 'money', optional: true, when: (r) => !house(r) && r.xDepreciation !== 'x-land' },
    { k: 'xUse90', type: 'flag', when: (r) => ['xSpecial', 'xSpecialBefore', 'xAddBack', 'xReduction'].some((k) => !!on(r, k).trim()) },
    { k: 'xSold', type: 'date', optional: true },
    { k: 'xSoldIncome', type: 'flag', when: (r) => !!on(r, 'xSold') && !is('xDepreciation', 'x-gwg', 'x-pool')(r) },
  ];
};
export const OPEN: Field[] = [{ k: 'xOpenYear', type: 'int' }, { k: 'xOpenAmount', type: 'money' }];

const put = (o: Out) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const plain = (v: unknown) => String(v).replace(/^x-/, '');
const FINES: Record<string, string> = { 'x-fines': 'fine', 'x-trade-tax': 'trade-tax', 'x-income-tax': 'income-tax', 'x-evaded': 'evaded-tax-interest', 'x-yacht': 'hunting-yacht', 'x-political': 'political-gift' };
const MEANS: Record<string, string> = { 'x-own-car': 'own-car', 'x-business-car': 'business-car', 'x-public': 'public-transport', 'x-other-means': 'other' };

function expenseRow(fields: Field[], r: Row, i: number): Out {
  const x = send(fields, r, FORM);
  const facts: Record<string, () => Out> = {
    'business-current': () => ({ vehicleId: x.xCarCost, lease: x.xLease ? true : undefined }),
    interest: () => ({ fixedAssetLoan: x.xAssetLoan, vehicleId: x.xCarCost }),
    'travel-meals': () => ({ place: x.xAbroadPlace, fullDays: x.xFullDays ?? 0, partDays: x.xPartDays ?? 0, withinThreeMonths: x.xThreeMonths }),
    'travel-km': () => ({ km: x.xTripKm, vehicle: x.xTripVehicle === 'x-own-car' ? 'car' : 'other', privateVehicle: x.xPrivateVehicle }),
    commute: () => ({ means: MEANS[x.xMeans as string], workingDays: x.xWorkDays, km: x.xOneWay, vehicleId: x.xCar }),
    'business-meal': () => ({ reasonableAndRecorded: x.xReasonable }),
    gift: () => ({ recipient: x.xRecipient, employee: x.xEmployee }),
    'home-office-day': () => ({ days: x.xHomeDays }),
    'home-office-room': () => ({ centreOfActivity: x.xCentre, ...(x.xRoomFlat ? { flat: true, monthsNotCentre: x.xMonthsOff ?? 0 } : {}) }),
    'second-home': () => ({ months: x.xHomeMonths, abroad: x.xHomeAbroad }),
    'not-deductible': () => ({ what: FINES[x.xFine as string] }),
    'flat-rate': () => ({ profession: plain(x.xProfession) }),
    'vehicle-private-use': () => ({
      vehicleId: x.xCar, drive: x.xDrive === 'x-hybrid' ? 'plug-in-hybrid' : plain(x.xDrive), listPriceCents: x.xListPrice, acquired: x.xCarBought, co2GramsPerKm: x.xCo2, electricRangeKm: x.xRange, emogConditions: x.xEmog, batteryIncluded: x.xBatteryIn, batteryKwh: x.xBattery,
      ...(x.xMethod === 'x-logbook' ? { method: 'logbook', logbook: put({ proper: x.xProper, privateKm: x.xPrivateKm, totalKm: x.xTotalKm, commuteKm: x.xCommuteKm }) } : { months: x.xCarMonths, businessShareOver50: x.xOver50, allCostsTagged: x.xAllTagged ? true : undefined }),
    }),
  };
  const kind = KINDS[x.xKind as string];
  return { id: `g${i + 1}`, kind, cents: x.xCost ?? 0, documented: true, ...put(facts[kind]?.() ?? {}) };
}

function assetRow(fields: Field[], r: Row, i: number): Out {
  const x = send(fields, r, FORM);
  const special = x.xSpecial !== undefined || x.xSpecialBefore !== undefined;
  const invest = x.xAddBack !== undefined || x.xReduction !== undefined;
  const method = METHODS[x.xDepreciation as string];
  return put({
    id: `${i + 1} ${x.xAsset}`, method, costCents: x.xAssetCost, acquired: x.xBought, usefulLifeYears: x.xLife ?? x.xShortLife, movable: x.xMovable ?? (invest ? true : undefined), selfUse: x.xSelfUse, electric: x.xIsElectric, vehicleId: x.xAssetCar,
    openingBookValueCents: x.xBookValue, statedRateBps: x.xFirstRate, switchedFromDegressive: x.xSwitched ? true : undefined, disposed: x.xSold, proceedsInRevenue: x.xSold ? x.xSoldIncome : undefined,
    building: house(r) ? put({ use: x.xHouseUse === 'x-housing' ? 'housing' : 'business', completed: x.xCompleted, begun: x.xBegun, landExcluded: x.xLandOut, inEEA: x.xEea, ownBuiltOrBoughtInYear: x.xOwnBuilt }) : undefined,
    special: special ? put({ cents: x.xSpecial ?? 0, takenBeforeCents: x.xSpecialBefore, previousYearProfitWithin: x.xProfitWithin, businessUse90: x.xUse90 }) : undefined,
    investment: invest ? put({ addBackCents: on(r, 'xBought').startsWith('2026') ? (x.xAddBack ?? 0) : undefined, reductionCents: x.xReduction ?? 0, businessUse90: x.xUse90 }) : undefined,
  });
}

const cents = (s: string, field: string): number | undefined => {
  if (!s.trim()) return undefined;
  const c = toCents(s);
  if (c === undefined || c < 0) throw new FormGap(field);
  return c;
};

/** The profile's facts for the tax service, with the book in place of the expenses typed before. */
export function germanBookFacts(f: GermanBooksForm, base: Record<string, unknown>, places: { place: string; name: string }[]): Record<string, unknown> {
  if (!f.documented) throw new FormGap('documented');
  const { expenses: _e, expenseBook: _b, ...rest } = base;
  const revenue = cents(f.revenue, 'xRevenue') ?? (typeof base.revenue === 'number' ? Math.round(base.revenue * 100) : undefined);
  if (revenue === undefined) throw new FormGap('xRevenue');
  const invest = cents(f.invest, 'xInvest'), expected = cents(f.investCost, 'xInvestCost');
  if (invest !== undefined && expected === undefined) throw new FormGap('xInvestCost');
  const taken = cents(f.taken, 'xTaken'), paidIn = cents(f.paidIn, 'xPaidIn'), before = f.takenBefore.trim() ? toCents(f.takenBefore) : undefined;
  if (taken !== undefined && before === undefined) throw new FormGap('xTakenBefore');
  const expense = germanExpense(places), asset = germanAsset(Number(base.year ?? 2026));
  return {
    ...rest,
    revenue: revenue / 100,
    expenseBook: {
      complete: true,
      items: f.expenses.map((r, i) => expenseRow(expense, r, i)),
      ...(f.assets.length ? { assets: f.assets.map((r, i) => assetRow(asset, r, i)) } : {}),
      ...(invest !== undefined || f.investOpen.length ? { investment: { ...(invest !== undefined ? { deductionCents: invest, expectedCostCents: expected } : {}), open: f.investOpen.map((r) => send(OPEN, r, FORM)).map((x) => ({ year: x.xOpenYear, cents: x.xOpenAmount })) } } : {}),
      ...(taken !== undefined ? { withdrawals: { takenCents: taken, paidInCents: paidIn ?? 0, previousCents: before } } : {}),
    },
  };
}

const key = (vault: string) => `kyros.books-de.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadGermanBooks(vault: string): GermanBooksForm {
  try {
    return { ...emptyGermanBooks(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<GermanBooksForm>) };
  } catch {
    return emptyGermanBooks();
  }
}
export function saveGermanBooks(vault: string, f: GermanBooksForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
