/**
 * What the owner writes about a year's quarters in Spain (forms 130, 303 and 309), and how it is sent to the tax
 * service. Nothing is worked out here except adding up what was typed: the forms and the reserve are the service's answer.
 */
import { normalizeAmount } from 'kyros';

export type Row = { [k: string]: string | Row[] };
export type FieldType = 'text' | 'money' | 'int' | 'date' | 'choice' | 'flag' | 'rows';
export interface Field {
  k: string;
  type: FieldType;
  /** For a choice, its values; the first is the default when there is no `empty`. */
  options?: string[];
  /** Names of its values that are proper names, not words of the app: they are shown as given. */
  names?: Record<string, string>;
  optional?: boolean;
  when?: (r: Row, f: YearForm) => boolean;
  rows?: Field[];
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
}
export interface YearForm {
  regime: 'general' | 'cash' | 'surcharge' | 'small-business' | 'retail';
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
  quarters: QuarterForm[];
  goods: Row[];
  cashSales: Row[];
  cashPurchases: Row[];
}

const quarter = (): QuarterForm => ({ revenue: '', expenses: '', withheld: '', casilla05: '', lateNet: '', lateVat: '', sales: [], purchases: [], corrections: [] });
export const emptyYear = (): YearForm => ({
  regime: 'general', priorTurnover: '', deduct: 'full', provisionalPct: '', chooseSpecial: false, carried: '', started: false, homeLoan: false, laPalma: false, lastYearNet: '', lastYearWithheldPct: '',
  quarters: [quarter(), quarter(), quarter(), quarter()], goods: [], cashSales: [], cashPurchases: [],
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
const IGIC_FROM = ['domestic', 'non-eu', 'domestic-reverse-charge', 'import'];
/** Canarias, a small business or a retailer: only what they buy accounting for the IGIC themselves. */
export const PURCHASE_IGIC: Field[] = [
  { k: 'netCents', type: 'money' },
  { k: 'rateBps', type: 'choice', options: IGIC },
];
/** The rows of the form of the place: the VAT, or the IGIC in Canarias. */
export const fieldsOf = (region: string) => (region === 'CN' ? { SALE: igic(SALE), PURCHASE: igic(PURCHASE), CORRECTION: igic(CORRECTION), CASH_SALE: igic(CASH_SALE) } : { SALE, PURCHASE, CORRECTION, CASH_SALE });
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
    else if (x.type === 'flag') out[x.k] = v === 'yes';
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

/** The profile's facts for the tax service: the year's income and expenses, `es.prepayment` and `es.vat`. */
export function yearFacts(f: YearForm, base: Record<string, unknown>): Record<string, unknown> {
  const region = String(base.region ?? ''), rows = fieldsOf(region), foral = ['VI', 'SS', 'NC'].includes(region);
  const quarters = f.quarters.map((q, i) => {
    const revenue = incomeOf(f, i);
    if (revenue === undefined || revenue < 0) throw new FormGap('revenue', i + 1);
    const withheld = maybe(q.withheld, (s) => euros(s, 'withheld', i + 1));
    const casilla05 = i ? maybe(q.casilla05, (s) => euros(s, 'casilla05', i + 1)) : undefined;
    return clean({ revenue, expenses: euros(q.expenses, 'expenses', i + 1), withheld, casilla05 });
  });
  const sum = (k: 'revenue' | 'expenses' | 'withheld') => Math.round(quarters.reduce((a, q) => a + (q[k] ?? 0), 0) * 100) / 100;
  const anyWithheld = quarters.some((q) => q.withheld !== undefined);
  const pct = maybe(f.lastYearWithheldPct, (s) => euros(s, 'lastYearWithheldPct'));
  const byQuarter = anyWithheld ? quarters.map((q) => ({ ...q, withheld: q.withheld ?? 0 })) : quarters;
  // Álava, Gipuzkoa and Navarra have their own instalments: here only the quarters.
  const prepayment = foral ? { quarters: byQuarter.map(({ casilla05: _c, ...q }) => q) } : clean({
    quarters: byQuarter,
    lastYearNet: maybe(f.lastYearNet, (s) => euros(s, 'lastYearNet')),
    lastYearWithheldPct: pct,
    ...(f.started ? { started: true } : {}),
    ...(f.homeLoan ? { homeLoan: true } : {}),
    ...(f.laPalma ? { laPalma: true } : {}),
  });
  const vat =
    f.regime === 'surcharge'
      ? { regime: 'surcharge', quarters: f.quarters.map((q, i) => ({ purchases: q.purchases.map((r) => send(PURCHASE_309, r, f, i + 1)) })) }
      : f.regime === 'small-business' || f.regime === 'retail'
        ? clean({ regime: f.regime, priorYearTurnoverEur: f.regime === 'small-business' ? euros(f.priorTurnover, 'priorTurnover') : undefined, quarters: f.quarters.map((q, i) => ({ purchases: q.purchases.map((r) => send(PURCHASE_IGIC, r, f, i + 1)) })) })
        : clean({
          regime: f.regime,
          ...(f.deduct === 'full' ? { fullDeduction: true } : { prorrata: { main: { method: f.deduct, provisionalPct: euros(f.provisionalPct, 'provisionalPct'), ...(f.chooseSpecial ? { chooseSpecial: true } : {}) } } }),
          carriedCents: maybe(f.carried, (s) => Math.round(euros(s, 'carried') * 100)),
          quarters: f.quarters.map((q, i) => ({
            sales: q.sales.map((r) => send(rows.SALE, r, f, i + 1)),
            purchases: q.purchases.map((r) => send(rows.PURCHASE, r, f, i + 1)),
            ...(q.corrections.length ? { corrections: q.corrections.map((r) => correction(send(rows.CORRECTION, r, f, i + 1))) } : {}),
            ...(q.lateNet.trim() || q.lateVat.trim() ? { outstanding: { netCents: Math.round(euros(q.lateNet, 'lateNet', i + 1) * 100), vatCents: Math.round(euros(q.lateVat, 'lateVat', i + 1) * 100) } } : {}),
          })),
          ...(f.goods.length ? { capitalGoods: f.goods.map((r) => good(send(GOOD, r, f))) } : {}),
          ...(f.regime === 'cash'
            ? { cash: { sales: f.cashSales.map((r, i) => ({ id: `s${i + 1}`, ...send(rows.CASH_SALE, r, f) })), purchases: f.cashPurchases.map((r, i) => ({ id: `c${i + 1}`, ...send(CASH_PURCHASE, r, f) })) } }
            : {}),
        });
  // Figures typed by quarter take the place of the books.
  const { withheld: _w, incomeBook: _i, expenseBook: _x, ...rest } = base;
  return { ...rest, revenue: sum('revenue'), expenses: sum('expenses'), ...(anyWithheld ? { withheld: sum('withheld') } : base.withheld !== undefined ? { withheld: base.withheld } : {}), es: { ...((base.es as object | undefined) ?? {}), prepayment, vat } };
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
