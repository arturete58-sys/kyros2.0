/**
 * What the owner writes about a year's quarters in Spain (forms 130, 303 and 309), and how it is sent to the tax
 * service. Nothing is worked out here except adding up what was typed: the forms and the reserve are the service's answer.
 */
import { normalizeAmount } from 'kyros';

export type Row = { [k: string]: string | Row[] };
/** `four`: one amount for each quarter; one left empty among others is zero. */
export type FieldType = 'text' | 'money' | 'int' | 'date' | 'choice' | 'flag' | 'rows' | 'four';
export interface Field {
  k: string;
  type: FieldType;
  /** For a choice, its values; the first is the default when there is no `empty`. */
  options?: string[];
  /** Names of its values that are proper names, not words of the app: they are shown as given. */
  names?: Record<string, string>;
  optional?: boolean;
  /** For the forms of `sheet.ts`: its place in what the service takes (its own name without it), what its values have before the word the service knows, and a no that has to be said. */
  to?: string;
  prefix?: string;
  always?: boolean;
  /** For a yes that says the rest is nothing: what the service takes for each thing left empty. */
  none?: [string, unknown][];
  when?: (r: Row, f: YearForm) => boolean;
  rows?: Field[];
  /** For `four`: the months it is asked by, in place of the four quarters. */
  months?: number[];
}
export interface QuarterForm {
  revenue: string;
  expenses: string;
  withheld: string;
  casilla05: string;
  lateNet: string;
  lateVat: string;
  sales: Row[];
  purchases: Row[];
  corrections: Row[];
  /** Farming, forestry or fishing income of the quarter, and what was withheld on it. */
  farmRevenue: string;
  farmExpenses: string;
  farmWithheld: string;
  schemes: Row[];
}
export interface YearForm {
  regime: 'general' | 'cash' | 'surcharge' | 'small-business' | 'retail' | 'ipsi';
  /** Canarias, small business: what was invoiced last year. */
  priorTurnover: string;
  deduct: 'full' | 'general' | 'special';
  provisionalPct: string;
  chooseSpecial: boolean;
  carried: string;
  started: boolean;
  homeLoan: boolean;
  laPalma: boolean;
  lastYearNet: string;
  lastYearWithheldPct: string;
  lastYearFarmWithheldPct: string;
  /** From 2027: the last return already filed (arts. 109 and 110 RIRPF). */
  filedTurnover: string;
  filedSettlement: string;
  filedInstalments: string;
  averageRatePct: string;
  /** From 2027: the annual VAT return with three payments on account. */
  annual: boolean;
  annualTurnover: string;
  annualLast: string;
  quarters: QuarterForm[];
  goods: Row[];
  cashSales: Row[];
  cashPurchases: Row[];
  /** Used goods whose margin is taken all together, one row for each rate. */
  margins: Row[];
}

const quarter = (): QuarterForm => ({ revenue: '', expenses: '', withheld: '', casilla05: '', lateNet: '', lateVat: '', sales: [], purchases: [], corrections: [], farmRevenue: '', farmExpenses: '', farmWithheld: '', schemes: [] });
export const emptyYear = (): YearForm => ({
  regime: 'general', priorTurnover: '', deduct: 'full', provisionalPct: '', chooseSpecial: false, carried: '', started: false, homeLoan: false, laPalma: false, lastYearNet: '', lastYearWithheldPct: '', lastYearFarmWithheldPct: '',
  filedTurnover: '', filedSettlement: '', filedInstalments: '', averageRatePct: '', annual: false, annualTurnover: '', annualLast: '',
  quarters: [quarter(), quarter(), quarter(), quarter()], goods: [], cashSales: [], cashPurchases: [], margins: [],
});

const RATES = ['2100', '1000', '400', '0'];
const IGIC = ['700', '300', '0', '100', '500', '950', '1500', '2000'];
const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const shared = (_r: Row, f: YearForm) => f.deduct === 'special';
const unpaid = (r: Row) => r.side === 'output' && is('reason', 'bad-debt', 'insolvency')(r);
const plain = (r: Row) => !unpaid(r);

export const SALE: Field[] = [
  { k: 'treatment', type: 'choice', options: ['domestic-taxed', 'reverse-charge', 'export', 'outside-scope', 'domestic-reverse-charge', 'one-stop-shop', 'exempt', 'margin'] },
  { k: 'netCents', type: 'money' },
  { k: 'rateBps', type: 'choice', options: RATES, when: is('treatment', 'domestic-taxed', 'margin') },
  { k: 'purchaseCents', type: 'money', when: is('treatment', 'margin') },
  { k: 'surcharge', type: 'flag', when: is('treatment', 'domestic-taxed') },
  { k: 'outOfProrrata', type: 'flag', when: (_r, f) => f.deduct !== 'full' },
];
export const PURCHASE: Field[] = [
  { k: 'from', type: 'choice', options: ['domestic', 'eu', 'non-eu', 'domestic-reverse-charge', 'import', 'farmer'] },
  { k: 'netCents', type: 'money' },
  { k: 'vatCents', type: 'money', when: is('from', 'domestic', 'import', 'farmer') },
  { k: 'rateBps', type: 'choice', options: RATES, when: is('from', 'eu', 'non-eu', 'domestic-reverse-charge') },
  { k: 'capital', type: 'flag' },
  { k: 'use', type: 'choice', options: ['shared', 'right', 'none'], when: shared },
];
/** Canarias: the same rows with the rates of the IGIC, and without what only the VAT has. */
const igic = (fields: Field[]): Field[] => fields.filter((f) => f.k !== 'surcharge').map((f) => (f.k === 'rateBps' ? { ...f, options: IGIC } : f.k === 'treatment' ? { ...f, options: f.options!.filter((o) => IGIC_SALES.includes(o)) } : f.k === 'from' ? { ...f, options: IGIC_FROM } : f));
const IGIC_SALES = ['domestic-taxed', 'export', 'outside-scope', 'domestic-reverse-charge', 'exempt'];
const IGIC_FROM = ['domestic', 'non-eu', 'domestic-reverse-charge', 'import', 'farmer'];
/** Canarias, a small business or a retailer: only what they buy accounting for the IGIC themselves. */
export const PURCHASE_IGIC: Field[] = [
  { k: 'netCents', type: 'money' },
  { k: 'rateBps', type: 'choice', options: IGIC },
];
/** Melilla: the kind of each service decides its rate of the IPSI; nothing borne is deducted. */
const IPSI = ['services', 'electronic', 'advertising', 'hospitality', 'bars', 'taxi', 'vehicle-rental', 'coach-transport', 'gaming-services', 'telecom', 'renovation', 'housing-works', 'new-housing-works', 'works'].map((k) => `ipsi-${k}`);
export const SALE_IPSI: Field[] = [
  { k: 'ipsiPlace', type: 'choice', options: ['ipsi-local', 'ipsi-outside', 'ipsi-exempt'] },
  { k: 'netCents', type: 'money' },
  { k: 'ipsiKind', type: 'choice', options: IPSI, when: is('ipsiPlace', 'ipsi-local') },
];
export const PURCHASE_IPSI: Field[] = [{ k: 'ipsiKind', type: 'choice', options: IPSI }, { k: 'netCents', type: 'money' }];
/** The names of the service for a row: without the prefix that keeps its texts apart. */
const ipsi = (r: Record<string, unknown>) => clean({ treatment: r.ipsiPlace === undefined ? undefined : String(r.ipsiPlace).slice(5), kind: r.ipsiKind === undefined ? undefined : String(r.ipsiKind).slice(5), netCents: r.netCents });
/** Melilla has one regime; the form of a vault there is always it. */
export const placed = (f: YearForm, region: string): YearForm => (region === 'ML' && f.regime !== 'ipsi' ? { ...f, regime: 'ipsi', deduct: 'full' } : f);
/** The rows of the form of the place: the VAT, the IGIC in Canarias or the IPSI in Melilla. */
export const fieldsOf = (region: string) => (region === 'ML' ? { SALE: SALE_IPSI, PURCHASE: PURCHASE_IPSI, CORRECTION, CASH_SALE, SCHEME } : region === 'CN' ? { SALE: igic(SALE), PURCHASE: igic(PURCHASE), CORRECTION: igic(CORRECTION), CASH_SALE: igic(CASH_SALE), SCHEME: SCHEME_IGIC } : { SALE, PURCHASE, CORRECTION, CASH_SALE, SCHEME });
export const chargesNone = (f: YearForm) => ['surcharge', 'small-business', 'retail'].includes(f.regime);
/** Purchases of a retailer under the equivalence surcharge that go in the form 309. */
export const PURCHASE_309: Field[] = [
  { k: 'netCents', type: 'money' },
  { k: 'rateBps', type: 'choice', options: ['2100', '1000', '400'] },
  { k: 'forResale', type: 'flag' },
];
export const CORRECTION: Field[] = [
  { k: 'side', type: 'choice', options: ['output', 'input'] },
  { k: 'reason', type: 'choice', options: ['return', 'discount', 'cancelled', 'price', 'error', 'bad-debt', 'insolvency'] },
  { k: 'causedOn', type: 'date' },
  { k: 'correctedOn', type: 'date' },
  { k: 'netCents', type: 'money', when: plain },
  { k: 'vatCents', type: 'money', when: is('side', 'input') },
  { k: 'rateBps', type: 'choice', options: RATES, when: (r) => plain(r) && r.side === 'output' },
  { k: 'u_accruedOn', type: 'date', when: unpaid },
  { k: 'u_netCents', type: 'money', when: unpaid },
  { k: 'u_vatCents', type: 'money', when: unpaid },
  { k: 'u_unpaidCents', type: 'money', when: unpaid },
  { k: 'u_securedCents', type: 'money', optional: true, when: unpaid },
  { k: 'u_dueOn', type: 'date', optional: true, when: (r) => unpaid(r) && r.reason === 'bad-debt' },
  { k: 'u_months', type: 'choice', options: ['6', '12'], when: (r) => unpaid(r) && r.reason === 'bad-debt' },
  { k: 'u_customerEstablished', type: 'flag', when: unpaid },
  { k: 'u_related', type: 'flag', when: unpaid },
  { k: 'u_customerBusiness', type: 'flag', when: (r) => unpaid(r) && r.reason === 'bad-debt' },
  { k: 'u_claimed', type: 'flag', when: (r) => unpaid(r) && r.reason === 'bad-debt' },
  { k: 'u_lastYearTurnoverCents', type: 'money', when: (r) => unpaid(r) && r.reason === 'bad-debt' },
  { k: 'u_orderOn', type: 'date', when: (r) => unpaid(r) && r.reason === 'insolvency' },
  { k: 'u_publishedOn', type: 'date', when: (r) => unpaid(r) && r.reason === 'insolvency' },
];
export const GOOD: Field[] = [
  { k: 'id', type: 'int' },
  { k: 'since', type: 'int' },
  { k: 'vatCents', type: 'money' },
  { k: 'deductedPct', type: 'int' },
  { k: 'property', type: 'flag' },
  { k: 'use', type: 'choice', options: ['shared', 'right', 'none'], when: shared },
  { k: 'isSold', type: 'flag' },
  { k: 'soldTaxed', type: 'flag', when: is('isSold', 'yes') },
  { k: 'soldVatCents', type: 'money', when: (r) => r.isSold === 'yes' && r.soldTaxed === 'yes' },
];
const PAYMENT: Field[] = [
  { k: 'on', type: 'date' },
  { k: 'grossCents', type: 'money' },
];
export const CASH_SALE: Field[] = [
  { k: 'operationOn', type: 'date' },
  { k: 'netCents', type: 'money' },
  { k: 'rateBps', type: 'choice', options: RATES },
  { k: 'payments', type: 'rows', rows: PAYMENT },
];
export const CASH_PURCHASE: Field[] = [
  { k: 'operationOn', type: 'date' },
  { k: 'netCents', type: 'money' },
  { k: 'vatCents', type: 'money' },
  { k: 'capital', type: 'flag' },
  { k: 'use', type: 'choice', options: ['shared', 'right', 'none'], when: shared },
  { k: 'payments', type: 'rows', rows: PAYMENT },
];

const FARMING = is('scheme', 'farming');
/** Into or out of the equivalence surcharge or the flat-rate scheme of farming: the inventory of the day before. */
export const SCHEME: Field[] = [
  { k: 'scheme', type: 'choice', options: ['surcharge', 'farming'] },
  { k: 'event', type: 'choice', options: ['start', 'end'] },
  { k: 'goods', type: 'rows', rows: [{ k: 'costCents', type: 'money' }, { k: 'rateBps', type: 'choice', options: ['2100', '1000', '400'] }, { k: 'tobacco', type: 'flag' }] },
  { k: 'products', type: 'rows', rows: [{ k: 'valueCents', type: 'money' }, { k: 'produce', type: 'choice', options: ['crops', 'animals'] }], when: FARMING },
];
/** Canarias: only the farming regime has an inventory (art. 67 DLeg 1/2025). */
const SCHEME_IGIC: Field[] = SCHEME.map((f) => (f.k === 'scheme' ? { ...f, options: ['farming'] } : f.k === 'goods' ? { ...f, rows: [{ k: 'costCents', type: 'money' }, { k: 'rateBps', type: 'choice', options: IGIC }] } : f));
export const MARGIN: Field[] = [
  { k: 'marginKind', type: 'choice', options: ['authorised', 'stamps-coins', 'recordings', 'books'] },
  { k: 'rateBps', type: 'choice', options: ['2100', '1000', '400'] },
  { k: 'mSales', type: 'four' },
  { k: 'mPurchases', type: 'four' },
  { k: 'openingStockCents', type: 'money' },
  { k: 'closingStockCents', type: 'money' },
  { k: 'marginCarried', type: 'money', optional: true },
];
const margin = (r: Record<string, unknown>) => {
  const { marginKind, mSales, mPurchases, marginCarried, ...x } = r as { marginKind: string; mSales: number[]; mPurchases: number[]; marginCarried?: number };
  return { kind: marginKind, ...x, quarters: mSales.map((salesCents, i) => ({ salesCents, purchasesCents: mPurchases[i] })), ...(marginCarried !== undefined ? { carriedCents: marginCarried } : {}) };
};
/** Rows the service takes without the number each one has here. */
const bare = (rows: unknown) => (rows as Record<string, unknown>[] | undefined)?.map(({ id: _i, ...x }) => x);
const change = (r: Record<string, unknown>) => ({ ...r, goods: bare(r.goods), ...(r.products ? { products: bare(r.products)!.map(({ produce, ...p }) => ({ ...p, kind: produce === 'animals' ? 'livestock' : produce })) } : {}) });

/** A new row, with the first value of each choice. */
export const newRow = (fields: Field[]): Row => Object.fromEntries(fields.filter((f) => f.type === 'choice').map((f) => [f.k, f.options![0]]));
export const shown = (fields: Field[], r: Row, f: YearForm) => fields.filter((x) => !x.when || x.when(r, f));

/** Cents of an amount as typed; a corrective amount may be negative. Undefined: empty or not an amount. */
export function toCents(s: string | undefined): number | undefined {
  const x = (s ?? '').trim();
  if (!x) return undefined;
  const n = Number(normalizeAmount(x.replace(/^[-−]/, '')) ?? NaN);
  return Number.isFinite(n) ? Math.round(n * 100) * (/^[-−]/.test(x) ? -1 : 1) : undefined;
}

/** What is missing in a form: the field's name, for the screen to say it. */
export class FormGap extends Error {
  constructor(
    public field: string,
    public quarter?: number,
  ) {
    super(field);
  }
}

/** A row as the service takes it: amounts in cents. */
export function send(fields: Field[], r: Row, f: YearForm, q?: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const x of shown(fields, r, f)) {
    const v = r[x.k];
    if (x.type === 'rows') out[x.k] = ((v as Row[] | undefined) ?? []).map((y, i) => ({ id: `p${i + 1}`, ...send(x.rows!, y, f, q) }));
    else if (x.type === 'four') {
      const each = (x.months ?? [1, 2, 3, 4]).map((_, i) => (String(v ?? '').split('|')[i] ?? '').trim());
      if (each.every((s) => !s)) {
        if (!x.optional) throw new FormGap(x.k, q);
      } else out[x.k] = each.map((s) => (s ? toCents(s) ?? NaN : 0));
      if ((out[x.k] as number[] | undefined)?.some(Number.isNaN)) throw new FormGap(x.k, q);
    } else if (x.type === 'flag') out[x.k] = v === 'yes';
    else if (x.type === 'choice') out[x.k] = x.k === 'rateBps' || x.k === 'u_months' ? Number(v) : v;
    else {
      const s = String(v ?? '').trim();
      const y = x.type === 'text' ? s || undefined : x.type === 'money' ? toCents(s) : x.type === 'int' ? (/^\d+$/.test(s) ? Number(s) : undefined) : /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
      if (y !== undefined) out[x.k] = y;
      else if (!x.optional || s) throw new FormGap(x.k, q);
    }
  }
  return out;
}

const correction = (r: Record<string, unknown>) => {
  const own = Object.entries(r).filter(([k]) => !k.startsWith('u_'));
  const debt = Object.entries(r).filter(([k]) => k.startsWith('u_')).map(([k, v]) => [k.slice(2), v]);
  return { ...Object.fromEntries(own), ...(debt.length ? { unpaid: Object.fromEntries(debt) } : {}) };
};
const good = ({ isSold, soldTaxed, soldVatCents, id, ...r }: Record<string, unknown>) => ({ id: `g${id}`, ...r, ...(isSold ? { sold: { taxed: soldTaxed, ...(soldVatCents !== undefined ? { vatCents: soldVatCents } : {}) } } : {}) });

const euros = (s: string, field: string, q?: number): number => {
  const c = toCents(s);
  if (c === undefined || c < 0) throw new FormGap(field, q);
  return c / 100;
};
const signed = (s: string, field: string): number => toCents(s) ?? (() => { throw new FormGap(field); })();
const maybe = <T>(s: string, f: (s: string) => T): T | undefined => (s.trim() ? f(s) : undefined);
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** A quarter's income, as typed or, when left empty, the sum of its sales. */
export function incomeOf(f: YearForm, i: number): number | undefined {
  const typed = toCents(f.quarters[i].revenue);
  if (typed !== undefined) return typed / 100;
  if (chargesNone(f)) return undefined;
  const q = f.quarters[i];
  const sales = q.sales.map((r) => toCents(r.netCents as string));
  const cash = f.regime === 'cash' ? f.cashSales.filter((r) => Math.floor((Number(String(r.operationOn ?? '').slice(5, 7)) - 1) / 3) === i).map((r) => toCents(r.netCents as string)) : [];
  const all = [...sales, ...cash];
  return all.length && all.every((x) => x !== undefined) ? (all as number[]).reduce((a, x) => a + x, 0) / 100 : undefined;
}

/** The tax year of the profile. */
export const yearOf = (base: Record<string, unknown>) => Number(base.year ?? new Date().getFullYear());
/** The annual VAT return: from 2027, in the common system and the general regime. */
export const annualOpen = (f: YearForm, base: Record<string, unknown>) => yearOf(base) >= 2027 && f.regime === 'general' && !['VI', 'SS', 'NC', 'BI', 'CN', 'ML', 'CE'].includes(String(base.region ?? ''));

/** The profile's facts for the tax service: the year's income and expenses, `es.prepayment` and `es.vat`. */
export function yearFacts(form: YearForm, base: Record<string, unknown>): Record<string, unknown> {
  const region = String(base.region ?? ''), f = placed(form, region), rows = fieldsOf(region), foral = ['VI', 'SS', 'BI', 'NC'].includes(region);
  // Under the módulos only the VAT is worked out here: the yield and the instalments are of the tables.
  const { objective, ...es } = (base.es as { objective?: Record<string, unknown>; nonResident?: unknown } | undefined) ?? {};
  delete es.nonResident;
  const filed = yearOf(base) >= 2027 && !foral && !objective;
  const quarters = f.quarters.map((q, i) => {
    const revenue = incomeOf(f, i);
    if (revenue === undefined || revenue < 0) throw new FormGap('revenue', i + 1);
    const withheld = maybe(q.withheld, (s) => euros(s, 'withheld', i + 1));
    const casilla05 = i ? maybe(q.casilla05, (s) => euros(s, 'casilla05', i + 1)) : undefined;
    const farmRevenue = foral ? undefined : maybe(q.farmRevenue, (s) => euros(s, 'farmRevenue', i + 1));
    const farmWithheld = farmRevenue === undefined ? undefined : maybe(q.farmWithheld, (s) => euros(s, 'farmWithheld', i + 1));
    const farmExpenses = farmRevenue === undefined || objective ? undefined : euros(q.farmExpenses, 'farmExpenses', i + 1);
    return clean({ revenue, expenses: objective ? 0 : euros(q.expenses, 'expenses', i + 1), withheld, casilla05, farmRevenue, farmExpenses, farmWithheld });
  });
  const sum = (k: 'revenue' | 'expenses' | 'withheld') => Math.round(quarters.reduce((a, q) => a + (q[k] ?? 0), 0) * 100) / 100;
  const anyWithheld = quarters.some((q) => q.withheld !== undefined);
  const pct = maybe(f.lastYearWithheldPct, (s) => euros(s, 'lastYearWithheldPct'));
  const byQuarter = anyWithheld ? quarters.map((q) => ({ ...q, withheld: q.withheld ?? 0 })) : quarters;
  // Álava, Gipuzkoa, Bizkaia and Navarra have their own instalments: here only the quarters.
  const prepayment = foral ? { quarters: byQuarter.map(({ casilla05: _c, ...q }) => q) } : clean({
    quarters: byQuarter,
    lastYearNet: maybe(f.lastYearNet, (s) => euros(s, 'lastYearNet')),
    lastYearWithheldPct: pct,
    lastYearFarmWithheldPct: f.quarters.some((q) => q.farmRevenue.trim()) ? maybe(f.lastYearFarmWithheldPct, (s) => euros(s, 'oFarmWithheldPct')) : undefined,
    ...(filed ? { filedSettlement: maybe(f.filedSettlement, (s) => signed(s, 'filedSettlement') / 100), filedInstalments: maybe(f.filedInstalments, (s) => euros(s, 'filedInstalments')), averageRatePct: maybe(f.averageRatePct, (s) => euros(s, 'averageRatePct')) } : {}),
    ...(f.started ? { started: true } : {}),
    ...(f.homeLoan ? { homeLoan: true } : {}),
    ...(f.laPalma ? { laPalma: true } : {}),
  });
  const outstanding = (q: QuarterForm, i: number) => (q.lateNet.trim() || q.lateVat.trim() ? { outstanding: { netCents: Math.round(euros(q.lateNet, 'lateNet', i + 1) * 100), vatCents: Math.round(euros(q.lateVat, 'lateVat', i + 1) * 100) } } : {});
  const vat =
    f.regime === 'ipsi'
      ? { regime: 'ipsi', quarters: f.quarters.map((q, i) => ({ sales: q.sales.map((r) => ipsi(send(rows.SALE, r, f, i + 1))), purchases: q.purchases.map((r) => ipsi(send(rows.PURCHASE, r, f, i + 1))), ...outstanding(q, i) })) }
      : f.regime === 'surcharge'
      ? { regime: 'surcharge', quarters: f.quarters.map((q, i) => ({ purchases: q.purchases.map((r) => send(PURCHASE_309, r, f, i + 1)) })) }
      : f.regime === 'small-business' || f.regime === 'retail'
        ? clean({ regime: f.regime, priorYearTurnoverEur: f.regime === 'small-business' ? euros(f.priorTurnover, 'priorTurnover') : undefined, quarters: f.quarters.map((q, i) => ({ purchases: q.purchases.map((r) => send(PURCHASE_IGIC, r, f, i + 1)) })) })
        : clean({
          regime: f.regime,
          ...(f.deduct === 'full' ? { fullDeduction: true } : { prorrata: { main: { method: f.deduct, provisionalPct: euros(f.provisionalPct, 'provisionalPct'), ...(f.chooseSpecial ? { chooseSpecial: true } : {}) } } }),
          ...(f.annual && annualOpen(f, base) ? { annual: f.started ? { started: true } : { lastYearCents: signed(f.annualLast, 'annualLast'), lastYearTurnoverCents: Math.round(euros(f.annualTurnover, 'annualTurnover') * 100) } } : {}),
          carriedCents: maybe(f.carried, (s) => Math.round(euros(s, 'carried') * 100)),
          quarters: f.quarters.map((q, i) => ({
            sales: q.sales.map((r) => send(rows.SALE, r, f, i + 1)),
            purchases: q.purchases.map((r) => send(rows.PURCHASE, r, f, i + 1)),
            ...(q.corrections.length ? { corrections: q.corrections.map((r) => correction(send(rows.CORRECTION, r, f, i + 1))) } : {}),
            ...(q.schemes.length ? { schemeChanges: q.schemes.map((r) => change(send(rows.SCHEME, r, f, i + 1))) } : {}),
            ...outstanding(q, i),
          })),
          ...(f.margins.length && region !== 'CN' ? { globalMargin: f.margins.map((r) => margin(send(MARGIN, r, f))) } : {}),
          ...(f.goods.length ? { capitalGoods: f.goods.map((r) => good(send(GOOD, r, f))) } : {}),
          ...(f.regime === 'cash'
            ? { cash: { sales: f.cashSales.map((r, i) => ({ id: `s${i + 1}`, ...send(rows.CASH_SALE, r, f) })), purchases: f.cashPurchases.map((r, i) => ({ id: `c${i + 1}`, ...send(CASH_PURCHASE, r, f) })) } }
            : {}),
        });
  // Figures typed by quarter take the place of the books.
  const { withheld: _w, incomeBook: _i, expenseBook: _x, ...rest } = base;
  if (objective) {
    const { expenses: _e, regime: _g, ...own } = rest;
    return { ...own, revenue: sum('revenue'), ...(base.withheld !== undefined ? { withheld: base.withheld } : {}), es: { ...es, vat, objective: { ...objective, revenueByQuarter: quarters.map((q) => q.revenue) } } };
  }
  const turnover = filed ? maybe(f.filedTurnover, (s) => euros(s, 'filedTurnover')) : undefined;
  return { ...rest, ...(turnover !== undefined ? { filedTurnover: turnover } : {}), revenue: sum('revenue'), expenses: sum('expenses'), ...(anyWithheld ? { withheld: sum('withheld') } : base.withheld !== undefined ? { withheld: base.withheld } : {}), es: { ...es, prepayment, vat } };
}

const key = (vault: string) => `kyros.quarters.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadYear(vault: string): YearForm {
  try {
    const saved = JSON.parse(localStorage.getItem(key(vault)) ?? 'null') as Partial<YearForm> | null;
    return saved && Array.isArray(saved.quarters) && saved.quarters.length === 4 ? { ...emptyYear(), ...saved, quarters: saved.quarters.map((q) => ({ ...quarter(), ...q })) } : emptyYear();
  } catch {
    return emptyYear();
  }
}
export function saveYear(vault: string, f: YearForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
