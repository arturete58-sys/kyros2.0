/**
 * Germany, the VAT of the year and the prepayments as the owner writes them: the sales and purchases of each month or
 * quarter and the amounts of the notices. Nothing is worked out here: how often a return is due, its lines, every
 * payment on its day and the reserve are the service's answer.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';

export interface GermanPeriod { sales: Row[]; purchases: Row[]; lateNet: string; lateVat: string }
export interface GermanVatForm {
  regime: 'standard' | 'small';
  taxation: 'received' | 'agreed';
  liberal: boolean;
  every: 'month' | 'quarter';
  lastTurnover: string;
  lastTax: string;
  lastMonths: string;
  started: string;
  expectedTax: string;
  byChoice: boolean;
  released: boolean;
  waivedFrom: string;
  extension: boolean;
  lastPrepayments: string;
  periods: GermanPeriod[];
  goods: Row[];
  lastEuGoods: Row[];
  /** Prepayments of income tax and trade tax: the four amounts of each notice, or what was last assessed. */
  income: 'none' | 'notice' | 'last';
  incomeNotice: string[];
  lastIncome: string;
  trade: 'none' | 'notice' | 'last';
  tradeNotice: string[];
  lastTrade: string;
}
const period = (): GermanPeriod => ({ sales: [], purchases: [], lateNet: '', lateVat: '' });
export const emptyGermanVat = (): GermanVatForm => ({
  regime: 'standard', taxation: 'received', liberal: false, every: 'quarter', lastTurnover: '', lastTax: '', lastMonths: '', started: '', expectedTax: '', byChoice: false, released: false, waivedFrom: '', extension: false, lastPrepayments: '',
  periods: Array.from({ length: 12 }, period), goods: [], lastEuGoods: [], income: 'none', incomeNotice: ['', '', '', ''], lastIncome: '', trade: 'none', tradeNotice: ['', '', '', ''], lastTrade: '',
});

const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const SALES: Record<string, string> = { 'y-taxed': 'taxed', 'y-eu-goods': 'eu-goods', 'y-export': 'export', 'y-exempt': 'exempt', 'y-triangular': 'triangular', 'y-customer-owes': 'reverse-charge', 'y-eu-services': 'eu-services', 'y-outside': 'outside', 'y-one-stop': 'one-stop-shop' };
const FROM: Record<string, string> = { 'y-germany': 'domestic', 'y-import': 'import', 'y-eu-purchase': 'eu-goods', 'y-eu-service': 'eu-services', 'y-13b': 'reverse-charge' };
export const GERMAN_SALE: Field[] = [
  { k: 'ySale', type: 'choice', options: Object.keys(SALES) },
  { k: 'yNet', type: 'money' },
  { k: 'rateBps', type: 'choice', options: ['1900', '700', '0'], when: is('ySale', 'y-taxed') },
  { k: 'yIncluded', type: 'flag', when: is('ySale', 'y-taxed', 'y-one-stop') },
  { k: 'yState', type: 'choice', options: ['AT', 'BE', 'BG', 'CY', 'CZ', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'], names: {}, when: is('ySale', 'y-one-stop') },
  { k: 'yOssRate', type: 'money', optional: true, when: is('ySale', 'y-one-stop') },
  { k: 'yOn', type: 'date', optional: true },
  { k: 'yAsset', type: 'flag' },
];
export const GERMAN_PURCHASE: Field[] = [
  { k: 'yFrom', type: 'choice', options: Object.keys(FROM) },
  { k: 'yPaidNet', type: 'money', when: is('yFrom', 'y-eu-purchase', 'y-eu-service', 'y-13b') },
  { k: 'yPaidVat', type: 'money', when: is('yFrom', 'y-germany', 'y-import') },
  { k: 'rateBps', type: 'choice', options: ['1900', '700'], when: is('yFrom', 'y-eu-purchase', 'y-eu-service', 'y-13b') },
  { k: 'yRightPct', type: 'int', optional: true },
];
export const GERMAN_GOOD: Field[] = [
  { k: 'yGood', type: 'text' },
  { k: 'yGoodVat', type: 'money' },
  { k: 'yDeductedPct', type: 'int' },
  { k: 'yFirstUse', type: 'date' },
  { k: 'yProperty', type: 'flag' },
  { k: 'yUsePct', type: 'int', optional: true },
  { k: 'yUseFrom', type: 'int', optional: true },
  { k: 'ySoldOn', type: 'date', optional: true },
  { k: 'ySoldTaxed', type: 'flag', when: (r) => !!r.ySoldOn },
];
export const LAST_EU: Field[] = [{ k: 'quarter', type: 'choice', options: ['1', '2', '3', '4'] }, { k: 'yEuGoods', type: 'money' }];

type Out = Record<string, unknown>;
const FORM = emptyYear();
const put = (o: Out) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const cents = (s: string, field: string, negative = false): number | undefined => {
  if (!s.trim()) return undefined;
  const c = toCents(s);
  if (c === undefined || (!negative && c < 0)) throw new FormGap(field);
  return c;
};
const whole = (s: string, field: string): number | undefined => {
  if (!s.trim()) return undefined;
  if (!/^\d+$/.test(s.trim())) throw new FormGap(field);
  return Number(s);
};
const four = (list: string[], field: string) => list.map((s) => { const c = cents(s, field); if (c === undefined) throw new FormGap(field); return c / 100; });

export const periodsOf = (f: GermanVatForm) => f.periods.slice(0, f.every === 'month' ? 12 : 4);

/** The profile's facts for the tax service, with `de.vat` and `de.prepayments`. */
export function germanVatFacts(f: GermanVatForm, base: Record<string, unknown>): Record<string, unknown> {
  const periods = periodsOf(f).map((p, i) => {
    const at = <T>(g: () => T): T => { try { return g(); } catch (e) { if (e instanceof FormGap) throw new FormGap(e.field, i + 1); throw e; } };
    return at(() => {
      const lateNet = cents(p.lateNet, 'lateNet'), lateVat = cents(p.lateVat, 'lateVat');
      return put({
        sales: p.sales.map((r) => { const x = send(GERMAN_SALE, r, FORM); return put({ treatment: SALES[x.ySale as string], netCents: x.yNet, rateBps: x.rateBps ?? x.yOssRate, vatIncluded: x.yIncluded ? true : undefined, state: x.yState, on: x.yOn, fixedAsset: x.yAsset ? true : undefined }); }),
        purchases: p.purchases.map((r) => { const x = send(GERMAN_PURCHASE, r, FORM); const pct = x.yRightPct as number | undefined; if (pct !== undefined && pct > 100) throw new FormGap('yRightPct'); return put({ from: FROM[x.yFrom as string], netCents: x.yPaidNet, vatCents: x.yPaidVat, rateBps: x.rateBps, deductibleBps: pct === undefined ? undefined : pct * 100 }); }),
        outstanding: lateNet !== undefined || lateVat !== undefined ? { netCents: lateNet ?? 0, vatCents: lateVat ?? 0 } : undefined,
      });
    });
  });
  const lastTurnover = cents(f.lastTurnover, 'yLastTurnover');
  const standard = f.regime === 'standard';
  const eu = f.lastEuGoods.map((r) => send(LAST_EU, r, FORM));
  const vat = put({
    regime: f.regime, taxation: f.taxation, liberalProfession: f.liberal && f.taxation === 'received' ? true : undefined, lastYearTurnoverCents: lastTurnover, lastYearTaxCents: standard ? cents(f.lastTax, 'yLastTax', true) : undefined,
    lastYearMonths: whole(f.lastMonths, 'yLastMonths'), startedOn: f.started || undefined, expectedTaxCents: f.started && standard ? cents(f.expectedTax, 'yExpectedTax', true) : undefined, monthlyByChoice: f.byChoice ? true : undefined, released: f.released ? true : undefined,
    waivedFrom: whole(f.waivedFrom, 'yWaivedFrom'), extension: f.extension && standard ? put({ lastYearPrepaymentsCents: f.every === 'month' ? cents(f.lastPrepayments, 'yLastPrepayments') : undefined, lastYearMonths: f.every === 'month' ? whole(f.lastMonths, 'yLastMonths') : undefined }) : undefined,
    lastYearEuGoodsCents: eu.length ? [1, 2, 3, 4].map((q) => eu.filter((x) => Number(x.quarter) === q).reduce((a, x) => a + (x.yEuGoods as number), 0)) : undefined,
    periods,
    capitalGoods: f.goods.length ? f.goods.map((r, i) => {
      const x = send(GERMAN_GOOD, r, FORM);
      return put({ id: `${i + 1} ${x.yGood}`, vatCents: x.yGoodVat, deductedBps: (x.yDeductedPct as number) * 100, firstUse: x.yFirstUse, property: x.yProperty, use: x.yUsePct === undefined ? undefined : put({ bps: (x.yUsePct as number) * 100, fromMonth: x.yUseFrom }), sold: x.ySoldOn ? { on: x.ySoldOn, taxed: x.ySoldTaxed } : undefined });
    }) : undefined,
  });
  // The year's income: the sales without VAT. With an amount that has the VAT inside, the income of the profile stays.
  const sales = periods.map((p) => (p.sales ?? []) as Out[]);
  const inside = sales.flat().some((s) => s.vatIncluded || s.fixedAsset);
  const net = sales.map((list) => list.reduce((a, s) => a + (s.netCents as number), 0));
  if (!sales.flat().length) throw new FormGap('ySale');
  const revenue = inside ? base.revenue : net.reduce((a, x) => a + x, 0) / 100;
  const prepayments = put({
    incomeTax: f.income === 'notice' ? four(f.incomeNotice, 'yNotice') : undefined, tradeTax: f.trade === 'notice' ? four(f.tradeNotice, 'yNotice') : undefined, lastTradeTax: f.trade === 'last' ? need(f.lastTrade, 'yLastTrade') : undefined,
    months: !inside && f.every === 'month' && net.every((x) => x >= 0) ? net.map((x) => x / 100) : undefined,
  });
  const { vatSmallEnterprise: _s, lastYearTurnover: _t, lastYearTax: _l, de: before, preset: _p, ...rest } = base;
  const { vat: _v, prepayments: _q, ...de } = (before as Out | undefined) ?? {};
  return {
    ...rest, revenue,
    ...(lastTurnover === undefined && base.lastYearTurnover !== undefined && !f.started ? { lastYearTurnover: base.lastYearTurnover } : {}),
    ...(f.income === 'last' ? { lastYearTax: need(f.lastIncome, 'yLastIncome') } : {}),
    de: { ...de, vat, ...(f.income !== 'none' || f.trade !== 'none' ? { prepayments } : {}) },
  };
}
const need = (s: string, field: string): number => { const c = cents(s, field); if (c === undefined) throw new FormGap(field); return c / 100; };

const key = (vault: string) => `kyros.vat-de.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadGermanVat(vault: string): GermanVatForm {
  try {
    const saved = JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<GermanVatForm>;
    return { ...emptyGermanVat(), ...saved, ...(saved.periods?.length === 12 ? {} : { periods: emptyGermanVat().periods }) };
  } catch {
    return emptyGermanVat();
  }
}
export function saveGermanVat(vault: string, f: GermanVatForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
