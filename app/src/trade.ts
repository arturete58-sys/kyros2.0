/**
 * What the owner writes about a business in Germany (liberal profession or trade, municipality, trade tax), and how it is
 * sent to the tax service. Nothing is worked out here: the qualification, the tax and the reserve are the service's answer.
 */
import { FormGap, toCents, type Field, type Row } from './quarters';

export interface Municipality { id: string; name: string; multiplierPct: number; year: number }
export interface TradeForm {
  activity: string;
  personal: string;
  qualified: string;
  comparableWork: string;
  mixed: string;
  /** What the tax office has already said, when it has: it comes before the description of the work. */
  decided: '' | 'liberal' | 'trade';
  place: Municipality | null;
  multiplier: string;
  several: boolean;
  establishments: Row[];
  costs: Row[];
  adjustments: Row[];
  noAdjustments: boolean;
  turnoverAndWages: string;
  loss: string;
}
export const emptyTrade = (): TradeForm => ({
  activity: '', personal: '', qualified: '', comparableWork: '', mixed: '', decided: '', place: null, multiplier: '', several: false, establishments: [], costs: [], adjustments: [], noAdjustments: false, turnoverAndWages: '', loss: '',
});

/** The service's list of activities, in the order the screen shows them. */
export const ACTIVITIES = [
  'engineer', 'similar-profession', 'architect', 'business-consultant', 'tax-adviser', 'auditor', 'sworn-accountant', 'tax-agent', 'lawyer', 'notary', 'patent-attorney', 'doctor', 'dentist', 'vet', 'physiotherapist',
  'alternative-practitioner', 'journalist', 'photo-reporter', 'interpreter', 'translator', 'surveyor', 'commercial-chemist', 'pilot', 'scientific', 'artistic', 'writing', 'teaching', 'educational',
  'executor-or-manager', 'commerce', 'craft', 'brokerage', 'hospitality', 'transport', 'other',
];
const COSTS: Record<string, string> = { 'gc-interest': 'interest', 'gc-movable': 'movable', 'gc-green': 'movableGreen', 'gc-immovable': 'immovable', 'gc-licences': 'licences' };
const ADJUSTMENTS: Record<string, string> = {
  'ga-land': 'landTax', 'ga-profit': 'partnershipProfit', 'ga-held': 'heldDividends', 'ga-foreign': 'foreignEstablishment', 'ga-gifts': 'donations', 'ga-gifts-before': 'donationsCarried',
  'ga-dividends': 'exemptDividends', 'ga-loss': 'partnershipLoss', 'ga-shares': 'shareLosses', 'ga-taxes': 'foreignTaxes',
};
export const COST: Field[] = [{ k: 'tradeCost', type: 'choice', options: Object.keys(COSTS) }, { k: 'amount', type: 'money' }];
export const ADJUSTMENT: Field[] = [{ k: 'tradeAdjustment', type: 'choice', options: Object.keys(ADJUSTMENTS) }, { k: 'amount', type: 'money' }];
export const ESTABLISHMENT: Field[] = [
  { k: 'placeName', type: 'text', optional: true },
  { k: 'multiplier', type: 'money' },
  { k: 'wages', type: 'money' },
  { k: 'ownWorkPct', type: 'int' },
  { k: 'management', type: 'flag' },
];

const amount = (v: unknown, field: string): number => {
  const c = toCents(String(v ?? ''));
  if (c === undefined || c < 0) throw new FormGap(field);
  return c / 100;
};
/** Several rows of one kind are one amount of the law. */
const sums = (rows: Row[], k: string, names: Record<string, string>) => {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const n = names[String(r[k])];
    if (!n) throw new FormGap(k);
    out[n] = Math.round(((out[n] ?? 0) + amount(r.amount, 'amount')) * 100) / 100;
  }
  return out;
};

/** The profile's facts for the tax service, with the business in place of what was said before about it. */
export function tradeFacts(f: TradeForm, base: Record<string, unknown>): Record<string, unknown> {
  const { trade: _t, multiplierPct: _m, municipality: _p, establishments: _e, tradeAdditions: _a, tradeAdjustments: _j, tradeLoss: _l, qualification: _q, ...de } = (base.de as Record<string, unknown> | undefined) ?? {};
  if (f.decided) de.trade = f.decided === 'trade';
  else {
    if (!f.activity) throw new FormGap('activity');
    const said = (k: 'personal' | 'qualified' | 'comparableWork') => (f[k] ? { [k]: f[k] === 'yes' } : {});
    de.qualification = { activity: f.activity, ...said('personal'), ...said('qualified'), ...said('comparableWork'), ...(f.mixed ? { mixed: f.mixed } : {}) };
  }
  if (f.several)
    de.establishments = f.establishments.map((r) => ({ multiplierPct: amount(r.multiplier, 'multiplier'), wages: amount(r.wages, 'wages'), ownerShare: amount(r.ownWorkPct, 'ownWorkPct') / 100, ...(r.management === 'yes' ? { management: true } : {}) }));
  else {
    if (f.place) de.municipality = f.place.id;
    if (f.multiplier.trim()) de.multiplierPct = amount(f.multiplier, 'multiplier');
  }
  if (f.costs.length) de.tradeAdditions = sums(f.costs, 'tradeCost', COSTS);
  if (f.adjustments.length) de.tradeAdjustments = { ...sums(f.adjustments, 'tradeAdjustment', ADJUSTMENTS), ...(f.turnoverAndWages.trim() ? { turnoverAndWages: amount(f.turnoverAndWages, 'turnoverAndWages') } : {}) };
  else if (f.noAdjustments) de.tradeAdjustments = {};
  if (f.loss.trim()) de.tradeLoss = amount(f.loss, 'tradeLoss');
  return { ...base, de };
}

const key = (vault: string) => `kyros.trade.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadTrade(vault: string): TradeForm {
  try {
    return { ...emptyTrade(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<TradeForm>) };
  } catch {
    return emptyTrade();
  }
}
export function saveTrade(vault: string, f: TradeForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
/** The activities § 18 EStG does not name are a trade whatever the training; those it names by their nature ask for none. */
export const isTrade = (a: string) => ['commerce', 'craft', 'brokerage', 'hospitality', 'transport', 'other'].includes(a);
export const isFreeActivity = (a: string) => ['scientific', 'artistic', 'writing', 'teaching', 'educational', 'executor-or-manager'].includes(a);
