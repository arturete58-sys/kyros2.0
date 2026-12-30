/**
 * France and Portugal, the VAT of the year as the owner writes it: the sales and purchases of each month. Nothing is worked
 * out here: how often a return is due, its lines, every payment on its day and the reserve are the service's answer.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';

export type VatCountry = 'fr' | 'pt';
export interface VatMonth { sales: Row[]; purchases: Row[]; lateNet: string; lateVat: string }
export interface VatYearForm {
  regime: string;
  region: string;
  lastTurnover: string;
  lastServices: string;
  lastTax: string;
  lastMonths: string;
  started: string;
  /** France: the day of the return in the tax account. */
  day: string;
  credit: string;
  lastEuGoods: string;
  byChoice: boolean;
  /** The percentage of deduction of last year, for who also has exempt sales. */
  proRata: string;
  /** Portugal: fixed assets of earlier years whose deduction changes. */
  goods: Row[];
  periods: VatMonth[];
}
export const REGIMES_OF: Record<VatCountry, string[]> = { fr: ['normal', 'simplified', 'franchise'], pt: ['normal', 'exempt'] };
export const REGIONS_OF: Record<VatCountry, string[]> = { fr: ['metropole', 'corse', 'dom'], pt: ['mainland', 'madeira', 'azores'] };
const month = (): VatMonth => ({ sales: [], purchases: [], lateNet: '', lateVat: '' });
export const emptyVatYear = (cc: VatCountry): VatYearForm => ({
  regime: 'normal', region: REGIONS_OF[cc][0], lastTurnover: '', lastServices: '', lastTax: '', lastMonths: '', started: '', day: '', credit: '', lastEuGoods: '', byChoice: false, proRata: '', goods: [],
  periods: Array.from({ length: 12 }, month),
});

type When = (r: Row) => boolean;
const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const SALES: Record<string, string> = { 'y-with-vat': 'taxed', 'y-eu-services': 'eu-services', 'y-eu-goods': 'eu-goods', 'y-export': 'export', 'y-exempt': 'exempt', 'y-buyer-owes': 'reverse-charge', 'y-abroad': 'outside', 'y-one-stop': 'one-stop-shop' };
const FROM: Record<string, string> = { 'y-invoice-vat': 'domestic', 'y-import': 'import', 'y-eu-purchase': 'eu-goods', 'y-eu-service': 'eu-services', 'y-non-eu-service': 'non-eu-services', 'y-i-owe': 'reverse-charge' };
/** The rates of each region, the standard one first. */
const RATES: Record<VatCountry, Record<string, string[]>> = {
  fr: { metropole: ['2000', '1000', '550', '210'], corse: ['2000', '1300', '1000', '550', '210', '90'], dom: ['850', '210', '175', '105'] },
  pt: { mainland: ['2300', '1300', '600'], madeira: ['2200', '1200', '400'], azores: ['1600', '900', '400'] },
};
const STATES = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
export const saleFields = (cc: VatCountry, region: string): Field[] => [
  { k: 'ySale', type: 'choice', options: Object.keys(SALES) },
  ...(cc === 'fr' ? [{ k: 'yKind', type: 'choice', options: ['y-services', 'y-goods'] } as Field] : []),
  { k: 'yNet', type: 'money' },
  { k: 'rateBps', type: 'choice', options: RATES[cc][region], when: is('ySale', 'y-with-vat') },
  { k: 'yIncluded', type: 'flag', when: is('ySale', 'y-with-vat', 'y-one-stop') },
  { k: 'yState', type: 'choice', options: STATES.filter((s) => s !== cc.toUpperCase()), names: {}, when: is('ySale', 'y-one-stop') },
  { k: 'yOn', type: 'date', optional: true },
  { k: 'yAsset', type: 'flag' },
];
export const PT_GOOD: Field[] = [
  { k: 'yGood', type: 'text' },
  { k: 'yCost', type: 'money' },
  { k: 'yGoodVat', type: 'money' },
  { k: 'yDeductedPct', type: 'int' },
  { k: 'yFirstUse', type: 'date' },
  { k: 'yProperty', type: 'flag' },
  { k: 'yNow', type: 'choice', options: ['y-now-same', 'y-now-sold-taxed', 'y-now-sold-exempt'], when: (r) => r.yProperty !== 'yes' },
  { k: 'yNowHome', type: 'choice', options: ['y-now-same', 'y-now-sold-taxed', 'y-now-sold-exempt', 'y-now-exempt-only', 'y-now-private'], when: is('yProperty', 'yes') },
  { k: 'yUsePct', type: 'int', optional: true, when: (r) => String((r.yProperty === 'yes' ? r.yNowHome : r.yNow) ?? 'y-now-same') === 'y-now-same' },
];
const owed = is('yFrom', 'y-eu-purchase', 'y-eu-service', 'y-non-eu-service', 'y-i-owe');
/** With exempt sales the service has to know what each purchase is used for. Portugal always asks. */
export const asksUse = (cc: VatCountry, f: VatYearForm) => cc === 'pt' || (f.regime === 'normal' && f.periods.some((p) => p.sales.some((r) => r.ySale === 'y-exempt')));
export const purchaseFields = (cc: VatCountry, region: string, use = cc === 'pt'): Field[] => {
  // Portugal: the VAT of an import is paid at customs, unless the owner opted to put it in the return.
  const inReturn: When = (r) => r.yFrom === 'y-import' && (cc === 'fr' || r.yInReturn === 'yes'), paid: When = (r) => r.yFrom === 'y-invoice-vat' || (r.yFrom === 'y-import' && !inReturn(r));
  return [
    { k: 'yFrom', type: 'choice', options: Object.keys(FROM) },
    ...(cc === 'pt' ? [{ k: 'yInReturn', type: 'flag', when: is('yFrom', 'y-import') } as Field] : []),
    { k: 'yPaidNet', type: 'money', when: (r) => owed(r) || inReturn(r) },
    { k: 'yPaidVat', type: 'money', when: paid },
    { k: 'rateBps', type: 'choice', options: RATES[cc][region], when: (r) => owed(r) || inReturn(r) },
    ...(use ? [{ k: 'yUse', type: 'choice', options: ['y-use-taxed', 'y-use-mixed', 'y-use-exempt'] } as Field] : []),
    { k: 'yRightPct', type: 'int', optional: true },
    { k: 'yOn', type: 'date', optional: true },
  ];
};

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

const percent = (v: unknown, field: string) => { if ((v as number) > 100) throw new FormGap(field); return (v as number) * 100; };
const good = (r: Row, i: number): Out => {
  const x = send(PT_GOOD, r, FORM), now = String(x.yNow ?? x.yNowHome).slice(6);
  return put({ id: `${i + 1} ${x.yGood}`, costCents: x.yCost, vatCents: x.yGoodVat, deductedBps: percent(x.yDeductedPct, 'yDeductedPct'), firstUse: x.yFirstUse, property: x.yProperty ? true : undefined, now: now === 'same' ? undefined : now, useBps: x.yUsePct === undefined ? undefined : percent(x.yUsePct, 'yUsePct') });
};

/** What a purchase is used for, as each country's service takes it. */
const rightTo = (cc: VatCountry, use: string | undefined, part: number | undefined): Out =>
  cc === 'pt' ? { use, deductibleBps: part } : use === 'exempt' ? { deductibleBps: 0 } : use === 'mixed' ? { mixed: true, deductibleBps: part } : { deductibleBps: part ?? (use ? 10_000 : undefined) };

/** The profile's facts for the tax service, with the VAT returns of the country. */
export function vatYearFacts(cc: VatCountry, f: VatYearForm, base: Record<string, unknown>): Record<string, unknown> {
  // Without the facts of the country the service has nothing to add the VAT to.
  if (!base[cc]) throw new FormGap('yCountry');
  const year = Number(base.year ?? new Date().getFullYear()), starting = f.started.startsWith(`${year}-`);
  const last = starting ? undefined : cents(f.lastTurnover, 'yLastTurnover'), services = starting ? undefined : cents(f.lastServices, 'yLastServices');
  if (!starting && last === undefined) throw new FormGap('yLastTurnover');
  if (cc === 'fr' && !starting && (services === undefined || services > last!)) throw new FormGap('yLastServices');
  const pro = whole(f.proRata, 'yProRata');
  if (pro !== undefined && pro > 100) throw new FormGap('yProRata');
  const sale = saleFields(cc, f.region), purchase = purchaseFields(cc, f.region, asksUse(cc, f));
  const periods = f.periods.map((p, i) => {
    try {
      const lateNet = cents(p.lateNet, 'lateNet'), lateVat = cents(p.lateVat, 'lateVat');
      return put({
        sales: p.sales.map((r) => {
          const x = send(sale, r, FORM);
          return put({ treatment: SALES[x.ySale as string], kind: x.yKind === undefined ? undefined : String(x.yKind).slice(2), netCents: x.yNet, rateBps: x.rateBps === undefined ? undefined : Number(x.rateBps), vatIncluded: x.yIncluded ? true : undefined, state: x.yState, on: x.yOn, fixedAsset: x.yAsset ? true : undefined });
        }),
        purchases: p.purchases.map((r) => {
          const x = send(purchase, r, FORM), part = x.yRightPct as number | undefined;
          if (part !== undefined && part > 100) throw new FormGap('yRightPct');
          return put({ from: FROM[x.yFrom as string], inReturn: x.yInReturn ? true : undefined, netCents: x.yPaidNet, vatCents: x.yPaidVat, rateBps: x.rateBps === undefined ? undefined : Number(x.rateBps), ...rightTo(cc, x.yUse === undefined ? undefined : String(x.yUse).slice(6), part === undefined ? undefined : part * 100), on: x.yOn });
        }),
        outstanding: lateNet !== undefined || lateVat !== undefined ? { netCents: lateNet ?? 0, vatCents: lateVat ?? 0 } : undefined,
      });
    } catch (e) {
      if (e instanceof FormGap) throw new FormGap(e.field, i + 1);
      throw e;
    }
  });
  const mixed = cc === 'fr' && periods.some((p) => ((p.purchases ?? []) as Out[]).some((x) => x.mixed));
  if (mixed && pro === undefined) throw new FormGap('yProRata');
  const vatReturns = put({
    regime: f.regime, region: f.region, startedOn: f.started || undefined, monthlyByChoice: f.byChoice ? true : undefined, creditCents: cents(f.credit, 'yCredit'), lastYearEuGoodsCents: cents(f.lastEuGoods, 'yLastEuGoods'), periods,
    ...(cc === 'fr'
      ? { lastYear: last === undefined ? undefined : { totalCents: last, servicesCents: services }, lastYearTaxCents: starting ? undefined : cents(f.lastTax, 'yLastTax', true), lastYearMonths: starting ? undefined : whole(f.lastMonths, 'yLastMonths'), day: whole(f.day, 'yReturnDay'), taxation: mixed ? { estimateBps: pro! * 100 } : undefined }
      : { lastYearTurnoverCents: last, lastYearMonths: starting ? undefined : whole(f.lastMonths, 'yLastMonths'), proRataBps: pro === undefined ? undefined : pro * 100, capitalGoods: f.goods.length && f.regime === 'normal' ? f.goods.map(good) : undefined }),
  });
  // The year's income: the sales without VAT. With an amount that has the VAT inside, the income of the profile stays.
  const sales = periods.flatMap((p) => (p.sales ?? []) as Out[]);
  if (!sales.length) throw new FormGap('ySale');
  const inside = sales.some((s) => s.vatIncluded || s.fixedAsset);
  const revenue = inside ? base.revenue : sales.reduce((a, s) => a + (s.netCents as number), 0) / 100;
  const { vatSmallEnterprise: _s, ...rest } = base;
  return { ...rest, revenue, ...(last === undefined ? {} : { lastYearTurnover: last / 100 }), [cc]: { ...((base[cc] as Out | undefined) ?? {}), vatReturns } };
}

const key = (vault: string) => `kyros.vat-year.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadVatYear(vault: string, cc: VatCountry, region?: string): VatYearForm {
  const empty = emptyVatYear(cc);
  if (region && REGIONS_OF[cc].includes(region)) empty.region = region;
  try {
    const saved = JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<VatYearForm>;
    return { ...empty, ...saved, ...(saved.periods?.length === 12 ? {} : { periods: empty.periods }) };
  } catch {
    return empty;
  }
}
export function saveVatYear(vault: string, f: VatYearForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
