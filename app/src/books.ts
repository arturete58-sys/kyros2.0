/**
 * Spain, the year's books as the owner writes them: the income client by client with what each withheld, the
 * expenses one by one and the assets. Nothing is worked out here: what each expense deducts, the depreciation, the
 * quarters and the reserve are the service's answer.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';
import { without } from './sheet';
import type { Expense, ExpenseCategory } from 'kyros';

export interface BooksForm {
  regime: '' | 'simplified' | 'normal';
  lastYearTurnover: string;
  lastYearMonths: string;
  activityStart: string;
  noEarlier: boolean;
  vatRightPct: string;
  documented: boolean;
  income: Row[];
  expenses: Row[];
  assets: Row[];
  forecast: Row[];
}
export const emptyBooks = (): BooksForm => ({ regime: '', lastYearTurnover: '', lastYearMonths: '', activityStart: '', noEarlier: false, vatRightPct: '', documented: false, income: [], expenses: [], assets: [], forecast: [] });

const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const not = (k: string, ...v: string[]) => (r: Row) => !v.includes(String(r[k] ?? ''));

export const INCOME: Field[] = [
  { k: 'incomeOn', type: 'date' },
  { k: 'client', type: 'text' },
  { k: 'clientKind', type: 'choice', options: ['business', 'consumer', 'foreign'] },
  { k: 'nature', type: 'choice', options: ['professional', 'business-activity', 'royalties', 'royalty-advance', 'industrial-property', 'image-rights', 'farming', 'fattening', 'forestry'] },
  { k: 'netCents', type: 'money' },
  { k: 'withheldCents', type: 'money', when: is('clientKind', 'business') },
  { k: 'clientFault', type: 'flag', when: is('clientKind', 'business') },
];

const CLOSING = ['debtors-provision', 'warranty-provision', 'stock-variation'];
const WHOLE_OR_PART = ['business-current', 'phone-internet', 'software', 'office-rent', 'professional-services', 'marketing', 'training', 'travel', 'business-insurance', 'bank-fees', 'interest', 'taxes'];
export const EXPENSE: Field[] = [
  { k: 'expense', type: 'choice', options: ['business-current', 'software', 'professional-services', 'office-rent', 'phone-internet', 'home-utilities', 'travel', 'meals', 'customer-care', 'vehicle-running', 'health-premium', 'business-insurance', 'marketing', 'training', 'bank-fees', 'network-fees', 'interest', 'taxes', 'professional-fees', 'alternative-mutuality', 'family-wages', 'family-lease', 'bad-debt', 'debtors-provision', 'warranty-provision', 'stock-variation'] },
  { k: 'spentOn', type: 'date', when: not('expense', ...CLOSING) },
  { k: 'netCents', type: 'money', when: not('expense', ...CLOSING) },
  { k: 'vatCents', type: 'money', when: not('expense', ...CLOSING, 'bad-debt') },
  { k: 'document', type: 'choice', options: ['invoice', 'simplified', 'receipt'], when: not('expense', ...CLOSING, 'bad-debt') },
  { k: 'usedPct', type: 'int', optional: true, when: is('expense', ...WHOLE_OR_PART) },
  { k: 'workArea', type: 'int', when: is('expense', 'home-utilities') },
  { k: 'totalArea', type: 'int', when: is('expense', 'home-utilities') },
  { k: 'person', type: 'text', when: is('expense', 'health-premium') },
  { k: 'disabled', type: 'flag', when: is('expense', 'health-premium') },
  { k: 'eligiblePerson', type: 'flag', when: is('expense', 'health-premium') },
  { k: 'paid', type: 'choice', options: ['electronic', 'cash'], when: is('expense', 'meals') },
  { k: 'days', type: 'int', when: is('expense', 'meals') },
  { k: 'abroad', type: 'flag', when: is('expense', 'meals') },
  { k: 'overnight', type: 'flag', when: is('expense', 'meals') },
  { k: 'vehicleCase', type: 'choice', options: ['other-car', 'goods', 'passengers', 'driving-school', 'sales-agent', 'rental', 'demonstration', 'surveillance'], when: is('expense', 'vehicle-running') },
  { k: 'exclusiveUse', type: 'flag', when: (r) => r.expense === 'vehicle-running' && r.vehicleCase === 'other-car' },
  { k: 'alternative', type: 'flag', when: is('expense', 'alternative-mutuality') },
  { k: 'inReta', type: 'flag', when: is('expense', 'alternative-mutuality') },
  { k: 'sameContingencies', type: 'flag', when: is('expense', 'alternative-mutuality') },
  { k: 'livesWithYou', type: 'flag', when: is('expense', 'family-wages', 'family-lease') },
  { k: 'marketValue', type: 'money', when: is('expense', 'family-wages', 'family-lease') },
  { k: 'regularWork', type: 'flag', when: is('expense', 'family-wages') },
  { k: 'contract', type: 'flag', when: is('expense', 'family-wages') },
  { k: 'socialSecurity', type: 'flag', when: is('expense', 'family-wages') },
  { k: 'ownProperty', type: 'flag', when: is('expense', 'family-lease') },
  { k: 'ofActivity', type: 'flag', when: is('expense', 'taxes') },
  { k: 'passedOn', type: 'flag', when: is('expense', 'taxes') },
  { k: 'incomeTax', type: 'flag', when: is('expense', 'taxes') },
  { k: 'due', type: 'date', when: is('expense', 'bad-debt') },
  { k: 'debtor', type: 'choice', options: ['ordinary', 'public', 'related'], when: is('expense', 'bad-debt') },
  { k: 'claimed', type: 'flag', when: is('expense', 'bad-debt') },
  { k: 'insolvent', type: 'flag', when: is('expense', 'bad-debt') },
  { k: 'fraudCharge', type: 'flag', when: is('expense', 'bad-debt') },
  { k: 'disputed', type: 'flag', when: (r) => r.expense === 'bad-debt' && r.debtor === 'public' },
  { k: 'liquidation', type: 'flag', when: (r) => r.expense === 'bad-debt' && r.debtor === 'related' },
  { k: 'smallCompany', type: 'flag', when: is('expense', 'debtors-provision') },
  { k: 'balance', type: 'money', when: is('expense', 'debtors-provision') },
  { k: 'spent', type: 'money', when: is('expense', 'warranty-provision') },
  { k: 'sales', type: 'money', when: is('expense', 'warranty-provision') },
  { k: 'liveSales', type: 'money', when: is('expense', 'warranty-provision') },
  { k: 'previousProvision', type: 'money', when: is('expense', 'debtors-provision', 'warranty-provision') },
  { k: 'opening', type: 'money', when: is('expense', 'stock-variation') },
  { k: 'closing', type: 'money', when: is('expense', 'stock-variation') },
];

const GROUPS = {
  simplified: ['it-equipment-software', 'installations-furniture', 'machinery', 'transport', 'tools', 'buildings', 'livestock', 'horses-non-citrus-fruit', 'citrus-vineyards', 'olive-groves'],
  normal: ['it-equipment', 'software', 'electronic-equipment', 'furniture', 'other-installations', 'machinery', 'external-transport', 'internal-transport', 'trucks', 'tools', 'medical-equipment', 'commercial-buildings', 'industrial-buildings', 'warehouses', 'renewable-plants', 'cables', 'linen', 'glassware', 'moulds', 'productions', 'ships-aircraft', 'other-fixtures', 'other'],
};
const BUILDINGS = ['buildings', 'commercial-buildings', 'industrial-buildings', 'warehouses'];
export const assetFields = (regime: BooksForm['regime'], year: number): Field[] => [
  { k: 'assetName', type: 'text' },
  { k: 'group', type: 'choice', options: GROUPS[regime || 'simplified'] },
  { k: 'cost', type: 'money' },
  { k: 'land', type: 'money', when: is('group', ...BUILDINGS) },
  { k: 'usedPct', type: 'int', optional: true, when: is('group', ...BUILDINGS) },
  { k: 'assetVat', type: 'money', optional: true },
  { k: 'inServiceOn', type: 'date' },
  { k: 'accumulated', type: 'money', when: (r) => /^\d{4}-/.test(String(r.inServiceOn ?? '')) && Number(String(r.inServiceOn).slice(0, 4)) < year },
  { k: 'soldOn', type: 'date', optional: true },
  { k: 'isNew', type: 'flag' },
  { k: 'accelerated', type: 'flag', when: is('isNew', 'yes') },
  ...(regime === 'normal' ? ([{ k: 'method', type: 'choice', options: ['linear', 'constant', 'digits'] }, { k: 'digitYears', type: 'int', when: is('method', 'digits') }] as Field[]) : []),
  { k: 'freedom', type: 'choice', options: ['no-freedom', 'electric-vehicle', 'charger', 'renewable'] },
];
export const FORECAST: Field[] = [
  { k: 'quarter', type: 'choice', options: ['1', '2', '3', '4'] },
  { k: 'expectedIncome', type: 'money', optional: true },
  { k: 'expectedWithheld', type: 'money', optional: true },
  { k: 'expectedExpenses', type: 'money', optional: true },
  { k: 'expectedVat', type: 'money', optional: true },
];

type Out = Record<string, unknown>;
const FORM = emptyYear();
const pick = (o: Out, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const inEuros = (o: Out, keys: string[]) => Object.fromEntries(keys.filter((k) => typeof o[k] === 'number').map((k) => [k, (o[k] as number) / 100]));

function expenseRow(r: Row, i: number): Out {
  const x = send(EXPENSE, r, FORM);
  const kind = x.expense as string;
  const closing = CLOSING.includes(kind);
  const pct = x.usedPct as number | undefined;
  if (pct !== undefined && (pct < 1 || pct > 100)) throw new FormGap('usedPct');
  const facts: Record<string, () => Out> = {
    'home-utilities': () => pick(x, ['workArea', 'totalArea']),
    'health-premium': () => pick(x, ['person', 'disabled', 'eligiblePerson']),
    meals: () => pick(x, ['paid', 'days', 'abroad', 'overnight']),
    'vehicle-running': () => ({ ...(x.vehicleCase !== 'other-car' ? { vehicleCase: x.vehicleCase } : x.exclusiveUse ? { exclusiveUse: true } : {}) }),
    'alternative-mutuality': () => ({ mutuality: pick(x, ['alternative', 'inReta', 'sameContingencies']) }),
    'family-wages': () => ({ family: { ...pick(x, ['livesWithYou', 'regularWork', 'contract', 'socialSecurity']), ...inEuros(x, ['marketValue']) } }),
    'family-lease': () => ({ family: { ...pick(x, ['livesWithYou', 'ownProperty']), ...inEuros(x, ['marketValue']) } }),
    taxes: () => ({ tax: pick(x, ['ofActivity', 'passedOn', 'incomeTax']) }),
    'bad-debt': () => ({ debt: pick(x, ['due', 'debtor', 'claimed', 'insolvent', 'fraudCharge', 'disputed', 'liquidation']) }),
    'debtors-provision': () => ({ debtors: { smallCompany: x.smallCompany, ...inEuros(x, ['balance', 'previousProvision']) } }),
    'warranty-provision': () => ({ warranty: inEuros(x, ['spent', 'sales', 'liveSales', 'previousProvision']) }),
    'stock-variation': () => ({ stock: inEuros(x, ['opening', 'closing']) }),
  };
  return {
    id: `g${i + 1}`,
    kind,
    cents: closing ? 0 : x.netCents,
    ...(x.vatCents !== undefined ? { vatCents: x.vatCents } : {}),
    ...(x.document ? { document: x.document } : {}),
    ...(closing ? {} : { date: x.spentOn }),
    ...(pct !== undefined && pct < 100 ? { shareBps: pct * 100 } : {}),
    documented: true,
    ...facts[kind]?.(),
  };
}

function assetRow(fields: Field[], r: Row, i: number): Out {
  const x = send(fields, r, FORM);
  return {
    id: `${i + 1} ${x.assetName}`,
    group: x.group,
    ...inEuros(x, ['cost', 'land', 'accumulated']),
    ...(x.usedPct !== undefined ? { shareBps: (x.usedPct as number) * 100 } : {}),
    ...(x.assetVat !== undefined ? { deductibleVat: x.assetVat } : {}),
    inService: x.inServiceOn,
    ...(x.soldOn ? { outOfService: x.soldOn } : {}),
    isNew: x.isNew,
    ...(x.accelerated ? { accelerated: true } : {}),
    ...(x.method && x.method !== 'linear' ? { method: x.method } : {}),
    ...(x.digitYears !== undefined ? { years: x.digitYears } : {}),
    ...(x.freedom !== 'no-freedom' ? { free: { basis: x.freedom, documented: true } } : {}),
  };
}

/** The profile without its books and the quarters they gave: for figures typed by hand again. */
export function withoutBooks(b: Record<string, unknown>): Record<string, unknown> {
  if (b.incomeBook === undefined && b.expenseBook === undefined) return b;
  const { incomeBook: _i, expenseBook: _e, ...rest } = b;
  return rest;
}

/** The profile's facts for the tax service, with the books in place of the figures typed before. */
export function bookFacts(f: BooksForm, given: Record<string, unknown>): Record<string, unknown> {
  // The books are of the direct estimation of a resident.
  const base = given.es ? without(given, [], ['objective', 'nonResident']) : given;
  if (!f.regime) throw new FormGap('directMode');
  if (!f.income.length && !f.forecast.length) throw new FormGap('bookIncome');
  if (!f.documented) throw new FormGap('documented');
  const year = Number(base.year ?? new Date().getFullYear());
  const forecast = f.forecast.map((r) => send(FORECAST, r, FORM));
  const pct = f.vatRightPct.trim() ? Number(f.vatRightPct) : undefined;
  if (pct !== undefined && !(Number.isInteger(pct) && pct >= 0 && pct <= 100)) throw new FormGap('vatRightPct');
  const turnover = f.lastYearTurnover.trim() ? toCents(f.lastYearTurnover) : undefined;
  if (f.lastYearTurnover.trim() && (turnover === undefined || turnover < 0)) throw new FormGap('lastYearTurnover');
  const months = f.lastYearMonths.trim() ? Number(f.lastYearMonths) : undefined;
  if (months !== undefined && !(Number.isInteger(months) && months >= 1 && months <= 12)) throw new FormGap('lastYearMonths');
  const assets = assetFields(f.regime, year);
  const income = forecast.filter((x) => x.expectedIncome !== undefined || x.expectedWithheld !== undefined);
  const costs = forecast.filter((x) => x.expectedExpenses !== undefined || x.expectedVat !== undefined);
  const { revenue: _r, expenses: _e, withheld: _w, incomeBook: _i, expenseBook: _x, es: before, ...rest } = base;
  const { prepayment, simplified: _s, ...es } = (before as Record<string, unknown> | undefined) ?? {};
  const { quarters: _q, ...pre } = (prepayment as Record<string, unknown> | undefined) ?? {};
  const kept = { ...es, ...(Object.keys(pre).length ? { prepayment: pre } : {}), ...(months !== undefined && f.regime === 'simplified' ? { simplified: { lastYearMonths: months } } : {}) };
  return {
    ...rest,
    year,
    regime: f.regime,
    ...(turnover !== undefined ? { lastYearTurnover: turnover / 100 } : {}),
    incomeBook: {
      complete: true,
      items: f.income.map((r, i) => {
        const x = send(INCOME, r, FORM);
        return { id: `f${i + 1}`, date: x.incomeOn, client: x.client, clientKind: x.clientKind, nature: x.nature === 'business-activity' ? 'business' : x.nature, cents: x.netCents, withheldCents: x.withheldCents ?? 0, ...(x.clientFault ? { clientFault: true } : {}), documented: true };
      }),
      ...(income.length ? { forecast: income.map((x) => ({ quarter: Number(x.quarter), cents: x.expectedIncome ?? 0, withheldCents: x.expectedWithheld ?? 0 })) } : {}),
      ...(f.activityStart ? { activityStart: f.activityStart, ...(f.noEarlier ? { noEarlierActivity: true } : {}) } : {}),
    },
    expenseBook: {
      complete: true,
      items: f.expenses.map(expenseRow),
      ...(f.assets.length ? { assets: f.assets.map((r, i) => assetRow(assets, r, i)) } : {}),
      ...(costs.length ? { forecast: costs.map((x) => ({ quarter: Number(x.quarter), cents: x.expectedExpenses ?? 0, vatCents: x.expectedVat ?? 0 })) } : {}),
      ...(pct !== undefined && pct < 100 ? { vatRightBps: pct * 100 } : {}),
    },
    ...(Object.keys(kept).length ? { es: kept } : {}),
  };
}

const FROM_CATEGORY: Record<ExpenseCategory, string> = { software: 'software', equipment: 'business-current', office: 'business-current', travel: 'travel', professional: 'professional-services', telecom: 'phone-internet', training: 'training', marketing: 'marketing', other: 'business-current' };
const typed = (x: number) => String(x).replace('.', ',');
/** The expenses the Expenses screen keeps for that year, as rows to check; one already brought is not brought twice. */
export function fromExpenses(list: Expense[], rows: Row[], year: number): Row[] {
  const seen = new Set(rows.map((r) => r.from_expense).filter(Boolean));
  return list
    .filter((e) => e.deductible && e.date.startsWith(`${year}-`))
    .map((e, i): Row => ({ expense: FROM_CATEGORY[e.category], spentOn: e.date, netCents: typed(e.base), vatCents: typed(e.inputVat), document: 'invoice', from_expense: e.ref ? `${e.ref} ${e.date}` : `${e.date} ${e.base} ${e.supplier ?? i}` }))
    .filter((r) => !seen.has(r.from_expense as string));
}

const key = (vault: string) => `kyros.books.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadBooks(vault: string): BooksForm {
  try {
    return { ...emptyBooks(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<BooksForm>) };
  } catch {
    return emptyBooks();
  }
}
export function saveBooks(vault: string, f: BooksForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
