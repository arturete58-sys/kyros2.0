/**
 * The tax engine, as the app reaches it: a client of the API of the private tax repository
 * (/v1/app). The app ships no tax rule, scale or formula: every figure comes from
 * that API, the same engine the REST API, the MCP server and the assistant use.
 *
 * VITE_KYROS_TAX_API names the API (for development: `npm run api` in the private tax repository, then
 * VITE_KYROS_TAX_API=http://127.0.0.1:8402). Without it, or when it does not answer, every
 * call fails with TaxEngineUnavailable: the screens say so and leave out what depends on it.
 * There is no fallback formula here.
 */
import type { HolidayData, PeriodKind, Rule, RulePack, PrepaymentAmount, CountryChangePlan } from 'kyros-sdk';
import type {
  ActivityId,
  AssistantContext,
  AssistantLang,
  AssistantReply,
  ClientKind,
  Deadline,
  DeductionSummary,
  Expense,
  FixedFeeSuggestion,
  InputVatPlan,
  InstalmentInputs,
  MoveSchedule,
  PeriodFigures,
  Setup,
  Suggestion,
  VatHeld,
  VatRecovery,
} from './tax-types';

export type * from './tax-types';

const API = ((import.meta.env.VITE_KYROS_TAX_API as string | undefined) ?? '').trim().replace(/\/+$/, '');

export class TaxEngineUnavailable extends Error {
  constructor(message = 'tax engine not available') {
    super(message);
    this.name = 'TaxEngineUnavailable';
  }
}

/** The engine is there, and the free calculations of the day are used up. */
export class FreeLimitReached extends Error {
  constructor() {
    super('the free calculations of the day are used up');
    this.name = 'FreeLimitReached';
  }
}

/** Whether this build names a tax engine at all. */
export const taxEngineConfigured = (): boolean => API !== '';

function encode(v: unknown): unknown {
  if (typeof v === 'bigint') return { $big: v.toString() };
  if (v instanceof Date) return { $date: v.toISOString() };
  if (Array.isArray(v)) return v.map(encode);
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  // A pack travels by id: the engine uses its own copy, never one from the browser.
  if (typeof o.id === 'string' && typeof o.country === 'string' && Array.isArray(o.presets) && 'calendar' in o) return { $pack: o.id };
  return Object.fromEntries(Object.entries(o).filter(([, x]) => typeof x !== 'function' && x !== undefined).map(([k, x]) => [k, encode(x)]));
}

function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 1 && typeof o.$big === 'string') return BigInt(o.$big);
  if (keys.length === 1 && typeof o.$date === 'string') return new Date(o.$date);
  return Object.fromEntries(keys.map((k) => [k, decode(o[k])]));
}

let down = false;
const listeners = new Set<(up: boolean) => void>();
function mark(up: boolean): void {
  if (down === !up) return;
  down = !up;
  for (const l of listeners) l(up);
}

/** Called with false when the engine stops answering and with true when it answers again. */
export function onTaxEngine(l: (up: boolean) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!API) throw new TaxEngineUnavailable('no tax engine configured (VITE_KYROS_TAX_API)');
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch {
    mark(false);
    throw new TaxEngineUnavailable(`the tax engine at ${API} does not answer`);
  }
  if (res.status === 429 && ((await res.clone().json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code === 'free_limit') {
    mark(true);
    throw new FreeLimitReached();
  }
  if (res.status >= 500 || res.status === 429) {
    mark(false);
    throw new TaxEngineUnavailable(`the tax engine answered ${res.status}`);
  }
  mark(true);
  const body = (await res.json()) as { error?: { message?: string } } & Record<string, unknown>;
  if (!res.ok) throw new Error(body.error?.message ?? `tax engine: ${res.status}`);
  return body as T;
}

async function call<T>(fn: string, ...args: unknown[]): Promise<T> {
  const body = await request<{ result: unknown }>('/v1/app/call', post(fn, args));
  return decode(body.result) as T;
}

/** Whether the engine answers now. */
export async function taxEngineUp(): Promise<boolean> {
  try {
    await request('/v1/app/packs');
    return true;
  } catch {
    return false;
  }
}

/** Jurisdictions the engine offers. */
export async function engineJurisdictions(): Promise<{ id: string; country: string; name: string; currency: string }[]> {
  return (await request<{ packs: { id: string; country: string; name: string; currency: string }[] }>('/v1/app/packs')).packs;
}

/** The public view of a pack (no estimate formulas) and its public holidays. */
export async function enginePack(id: string): Promise<{ pack: RulePack; holidays?: HolidayData }> {
  const r = await request<{ pack: RulePack; holidays: HolidayData | null }>(`/v1/app/packs/${encodeURIComponent(id)}`);
  return { pack: r.pack, holidays: r.holidays ?? undefined };
}

// The engine's functions the app uses, with the names and arguments they have in the engine.
export const incomeTaxBuckets = (pack: RulePack, presetId: string) => call<string[]>('incomeTaxBuckets', pack, presetId);
export const regimeChoices = (pack: RulePack) => call<{ id: string; label: string }[]>('regimeChoices', pack);

/** How reliable one figure is, as the tax service judged it. Only the service decides it. */
export interface CalcEligibility {
  calc: 'vat' | 'incomeTax' | 'social' | 'prepayment' | 'cryptoSavings';
  status: 'verified' | 'upper-bound' | 'provisional' | 'not-applicable';
  actionable: boolean;
  amount?: number;
  reason?: string;
  limitations: { what: string; effect: string; direction?: string }[];
  /** What the owner stated and the figure rests on. */
  conditions?: string[];
}

/** What an assessment is bound to: the figures given, tax year, currency and rule version. */
export interface TaxBinding {
  profile: string;
  jurisdiction: string;
  preset: string;
  taxYear?: number;
  currency: string;
  pack: { id: string; version: string };
  knowledge: string;
  issued: string;
  expires: string;
}

/** A question of the tax profile the service still has: only those of the user's jurisdiction. */
export interface ProfileQuestion {
  field: 'expenses' | 'region' | 'vatScope' | 'vatSmallEnterprise' | 'socialBase' | 'regime' | 'household' | 'otherIncome' | 'lastYearTurnover' | 'filedTurnover' | 'activityStart' | 'withheld' | 'prepaid' | 'alreadyReserved' | 'de' | 'es' | 'fr' | 'pt' | 'foral';
  kind: 'amount' | 'choice' | 'date' | 'household-es' | 'other-income-es' | 'activity-es' | 'household-de' | 'other-income-de' | 'activity-de' | 'foral-es' | 'activity-fr' | 'activity-pt';
  options?: string[];
  /** What is still missing of a household, an income or an activity (`partner`, `spouse.deductions`): only that is asked. */
  missing?: string[];
  affects: string[];
  optional?: boolean;
}

export interface TaxAssessment {
  currency: string;
  complete: boolean;
  /** Figures the user has not given, and what each changes (`field`: the question that answers it). */
  missing: { what: string; effect: string; field?: string }[];
  eligibility: { calculations: CalcEligibility[]; reserve: { actionable: string[]; provisional: string[]; /** Provisional only because rules of the year are not published: the owner can accept them in express terms. */ awaiting?: string[] } };
  /** What the user can still answer; unknown stays unknown, never zero. */
  questions: ProfileQuestion[];
  /** Spain: what of the case is outside the profile Kyros launches with; `blocked`: no split is set with it; `confirm`: only a provisional one the owner accepts. */
  launch?: { status: 'inside' | 'outside'; outside: { code: string; effect: 'blocked' | 'confirm' | 'warned' }[] };
  /** What the estimate does not take into account at all. */
  notModelled: string[];
  binding: TaxBinding;
  token: string;
  /** The estimate itself; Spain: the forms of each quarter with it. */
  result?: {
    /** The year's figures by name, in euros. */
    lines?: { name: string; amount: number }[];
    recommendedBps?: number;
    annualTaxBps?: number;
    revenue?: number;
    prepayment?: { requiredBps?: number; assumed?: string; quarters?: { quarter: number; revenue: number; payment: number }[]; dates?: { due: string; what: string; amount: number }[]; form?: string; payments?: { date: string; form: string; quarter: number; amount: number }[]; adjustment?: { difference: number; canBeAskedUntil: string } };
    /** Spain: the contributions month by month, and what the next year's regularisation will ask for or give back. */
    reta?: { annual: number; bonus: number; months: { month: number; fee: number }[]; regularisation?: { owed: number; refund: number | null }; pluriRefund?: number };
    vatReturns?: Partial<GermanReturns> & { form: string; extraBps: number; creditCents?: number; quarters?: { quarter: number; toPayCents: number; creditCents?: number; recapitulative?: boolean; boxes?: Record<string, number> }[] };
  };
  /** Spain, módulos: the yield of each activity and of the year. */
  objective?: { net: number; contributionBase: number; activities: { name: string; net: number }[]; farms: { name: string; net: number }[] };
  /** Spain: the income tax of someone who is not a resident. */
  nonResident?: { treaty: 'loaded' | 'not-loaded' | 'none'; tax: number; refund: number; income: { quarter: number; payer?: string; status: 'taxed' | 'exempt-by-treaty' | 'not-spanish-source'; capBps?: number; tax: number }[] };
  /** Spain: the income tax of the activity with the family, and what each deduction takes off. */
  incomeTax?: {
    attributable: number;
    withActivity: { base: number; minimum: { state: number; regional: number } };
    /** Crypto-assets and other savings: the balance taxed, and the tax the activity adds on it. */
    savings?: { withActivity: { baseCents: number; taxCents: { total: number } }; withoutActivity: { taxCents: { total: number } }; addedByActivityCents: number; ledger?: { gainsCents: number; yieldsCents: number; generalGainsCents: number; rewards?: string[]; unclassifiedCents?: number } };
    joint?: { individual: number; joint: number; chosen: 'individual' | 'joint'; savingByJoint: number };
    /** Álava, Gipuzkoa and Navarra: the return by their own law. */
    foral?: { law: string; withActivity: { quota: number; reductions: { id: string; article: string; amount: number }[]; deductions: { id: string; article: string; amount: number }[] } };
    baseReductions?: { withActivity: { lines: { id: string; article: string; amount: number }[]; carried: { id: string; year: number; amount: number; until: number }[] }[] };
    deductions?: { withActivity: { lines: { id: string; article: string; amount: number; applied: number }[]; carried: { id: string; year: number; amount: number; until: number }[] } };
    donations?: { withActivity: { deduction: number; applied: number } };
    stateDeductions?: { applied: { withActivity: number } };
    regional?: { withActivity: { lines: { id: string; title: string; computed: number; applied: number; pending?: { year: number; amountEur: number; until: number }[] }[] } };
  };
  /** Álava, Gipuzkoa and Navarra: the instalments of the year, each with its days. */
  instalments?: { by: 'authority' | 'self'; total: number; needs?: string; instalments: { quarter: number; payment: number; from: string; until: string }[] };
  /** France: the two ways of paying the income tax, and the two regimes, on the same facts. */
  alternatives?: {
    incomeTax?: { versementLiberatoire?: { state: string }; householdTotalCents?: { progressive: number; versementLiberatoire: number } };
    regime?: { actualProfit: { totalEur: number }; micro: { totalEur: number } | null; lower?: string; differenceEur?: number };
  };
  /** Portugal, a couple: the tax of the joint return and of the two separate ones, in cents; a range where the law can be read in two ways. */
  portugal?: { filing?: { jointCents: number; separate: { holderCents: number; spouseCents: number; totalCents: number | null; range?: [number, number] }; determined: boolean };
    /** The least each payment on account may be, if the year ends as stated: a choice of the owner. */
    paymentsOnAccountChoice?: { payments: { due: string; askedCents: number; leastCents: number }[]; interestAboveCents: number } };
  /** Germany: what the work is, the trade tax and its credit against the income tax. */
  germany?: {
    attributable: number;
    qualification?: { result: 'liberal' | 'trade' | 'undetermined'; code: string };
    /** Whether the pension insurance is compulsory for the work described (§ 2 SGB VI). */
    pensionDuty?: { result: 'compulsory' | 'none' | 'ksk' | 'undetermined'; mayApply?: string };
    tradeTax?: { base: number; measure: number; amount: number; income?: { lossUsed: number; lossCarryForward: number }; shares?: { multiplierPct: number; measure: number; amount: number }[] };
    withActivity: { taxable: number; childAllowances: boolean; incomeTax: number; soli: number; church: number; tradeCredit: number };
    /** Crypto-assets held privately: what is taxed, with the order of the lots taken, and the tax they add on their own. */
    crypto?: { privateSalesNet: number; privateSales: number; otherIncome: number; contributions: number; order: 'any' | 'named' | 'dearest'; ownTaxEur: number };
    /** A couple: the whole household’s tax with a joint return and with separate ones, or what is missing to compare. */
    filingComparison?: { currentJointEur: number | null; separateEur: number | null; pending: string[] };
  };
  /** Spain, with books: how each invoice, expense and asset was read, and the year by quarter. */
  books?: {
    quarters?: { quarter: number; revenueCents: number; expensesCents: number; inputVatCents: number; withheldCents: number }[];
    income?: { clients: { client: string; cents: number; withheldCents: number; legalCents: number; creditCents: number }[]; revenueCents: number };
    expenses?: { items: { id: string; bookCents: number; deductibleCents: number; notes?: string[] }[]; deductibleCents: number; depreciation?: { items: { id: string; amount: number }[] } | GermanAssetLine[]; privateUseCents?: number; stated?: string[] };
  };
  meta: { taxYear?: number; provisional: boolean; limitations: { what: string; effect: string }[] };
}

export interface GermanAssetLine { id: string; deductibleCents: number }
/** Germany: the VAT returns of the year, line by line, and every payment on its day. */
export interface GermanReturns {
  frequency: 'month' | 'quarter' | 'none';
  small: { turnoverCents: number; capCents: number; endedOn?: string; nextYearExempt?: boolean };
  payments: { due: string; what: string; period: string; cents: number; shortCents: number }[];
  returns: { period: string; due: string; resultCents: number; lines: { line: number; baseEur?: number; cents?: number }[] }[];
  recapitulative: { period: string; due: string; goodsCents: number; servicesCents: number; triangularCents?: number }[];
  oneStopShop: { quarter: number; due: string; cents: number }[];
  annual: { taxCents: number; balanceCents: number };
  limitations: string[];
}

/** France and Portugal: the VAT returns of the year, each with its payment. */
export interface VatYearReturns {
  frequency: 'month' | 'quarter' | 'year';
  extraBps: number;
  franchise?: { endedOn?: string };
  exemption?: { endedOn?: string };
  payments: { due: string; what: string; period: string; cents: number }[];
  returns: { period: string; lines?: { line: string; baseEur?: number; taxEur?: number }[]; toPayEur?: number; creditEur?: number; taxCents?: number; deductibleCents?: number; toPayCents?: number; creditCents?: number }[];
  statements: { period: string; legal: string; goodsCents: number; servicesCents: number }[];
  /** Portugal: what a fixed asset of an earlier year adds to the last return, and the credits that can be asked back. */
  capitalGoods?: { id: string; cents: number }[];
  refundable?: { period: string; cents: number }[];
}

/** A deduction of a Spanish community as the service describes it: its conditions, and the data it asks for. */
export interface RegionalDeduction {
  id: string;
  title: string;
  article: string;
  requires: { id: string; text: string }[];
  /** Conditions that lift or change its income limit. */
  optional?: { id: string; text: string }[];
  /** Circumstances that change its figures; `on: 'unit'` for one child or good. */
  options?: { id: string; text: string; on?: 'claim' | 'unit' }[];
  parts?: string[];
  inputs: { claim: string[]; optional: string[]; units: boolean; unit: string[]; maxUnits?: number; household: string[] };
}
/** The deductions of a community and year. Their names are the official ones; the conditions, in Spanish or English. */
export const regionalCatalogue = (region: string, year: number, lang: string) => call<{ modelled: RegionalDeduction[] }>('regionalCatalogue', region, year, lang === 'es' ? 'es' : 'en').then((c) => c.modelled);

/** What each activity of the módulos asks for; the names are those of the official tables. */
export interface ObjectiveCatalogue {
  activities: { id: string; iae: string; name: string; modules: string[]; twoKindsOfStaff: boolean; simplifiedVat: boolean; vatModules?: string[]; commissions?: boolean }[];
  farmProducts: { id: string; name: string; transformed: boolean }[];
  farmVatKinds: { id: string; name: string; igic?: boolean }[];
}
export const spanishObjectiveActivities = (q: string) => call<ObjectiveCatalogue>('spanishObjectiveActivities', q);
/** Whether someone is a tax resident of Spain in a year, and by what. */
export interface SpanishResidence {
  year: number;
  status: 'resident' | 'non-resident' | 'undetermined';
  reasons: string[];
  missing: string[];
  tax: 'irpf' | 'irnr' | null;
  treaty?: { decidedBy?: 'home' | 'vital-interests' | 'abode' | 'nationality' };
}
export const spanishResidence = (facts: Record<string, unknown>) => call<SpanishResidence>('spanishResidence', facts);
/** The other returns of the year with their days, and the books to keep. */
export interface SpanishFilings {
  filings: { form: string; period: string; date: string; amount?: number; lines?: { party?: string; total?: number; base?: number; paid?: number }[] }[];
  excused: { form: string; why: string }[];
  books: string[];
  eligibility: { calculations: { limitations: { what: string; effect: string }[] }[] };
}
export const spanishFilings = (facts: Record<string, unknown>) => call<SpanishFilings>('spanishFilings', facts);

/** France and Portugal: the year's gains on crypto-assets held privately, and the choice between the flat rate and the scale. */
export interface CryptoLedger {
  result: {
    activityIncome: { total: number };
    /** France. */
    net?: number; lostLoss?: number; exempt?: boolean; tax?: { income: number; social: number | null; total: number | null };
    /** Portugal. */
    balance?: { net: number; tax: number };
  };
  scaleOption?: { status: string; flatEur?: number; scaleEur?: number; lower?: 'flat' | 'scale' | 'equal' };
  aggregation?: { flatEur: number; scaleEur: number; lower: 'flat' | 'scale' | 'equal' };
  eligibility: { calculations: { status: string; limitations: { what: string; effect: string }[] }[] };
}
/** Portugal: the two regimes over several years. A comparison to read, nothing is reserved with it. */
export interface PortugueseRegimes {
  simplifiedEnds?: { year: number };
  simplified: { years: { year: number; totalEur: number }[]; totalEur: number } | null;
  organized: { years: { year: number; totalEur: number }[]; totalEur: number };
  lower: string | null;
  differenceEur: number | null;
}
export const portugueseRegimes = (facts: Record<string, unknown>) => call<PortugueseRegimes>('portugueseRegimes', facts);
export const cryptoLedger = (facts: Record<string, unknown>) => call<CryptoLedger>('cryptoLedger', facts);

/** German municipalities by name, each with the last trade tax multiplier the official statistics published and its year. */
export const germanMunicipalities = (q: string) => call<{ id: string; name: string; multiplierPct: number; year: number }[]>('germanMunicipalities', q);

/** German statutory health funds by name, each with its add-on rate in the official list, and the date of the list. */
/** Germany: the places of the official table of meals on trips. */
export const germanTravelPlaces = (year: number) => call<{ place: string; name: string }[]>('germanTravelPlaces', year);
export const germanHealthFunds = (q: string) => call<{ asOf: string; funds: { name: string; addOnBps: number }[] }>('germanHealthFunds', q);

/** The tax profile the service computes on; only what the user gave. */
export interface TaxProfile {
  jurisdiction: string;
  activity: ActivityId;
  client: ClientKind;
  revenue?: number;
  expenses?: number;
  region?: string;
  presetId?: string;
  [k: string]: unknown;
}

/** The onboarding setup: the same estimate as the API and the assistant, signed by the service. */
export const taxSetup = (profile: TaxProfile) => call<{ setup: Setup; assessment: TaxAssessment; request: Record<string, unknown> }>('setup', profile);

/** The same estimate again, for a profile already assessed (to see whether its rules changed). */
export const taxAssess = (request: Record<string, unknown>) => call<TaxAssessment & Required<Pick<TaxAssessment, 'result'>>>('assess', request);

/** Ways to pay less, as the service words them (Spain and Germany). An answer is 'no' or the values of the question's own fields. */
export type ImprovementAnswer = 'no' | Record<string, string | number | boolean>;
export interface ImprovementField { key: string; type: 'money' | 'int' | 'date' | 'yesno' | 'land'; optional?: boolean; label: string; choices?: string[] }
export interface ImprovementQuestion { id: string; title: string; norm: string; asks: string[]; canSayNo: boolean; fields?: ImprovementField[] }
export interface ImprovementProposal {
  id: string; title: string; kind: 'permanent' | 'deferral' | 'trade-off'; norm: string;
  netSavingEur: number | null; taxEur: number | null; contributionsEur: number | null; costEur: number; deferredEur: number | null; nextYearEur: number | null; vatEur?: number;
  detail: string; requirements: string[]; risk: string; deadline: string; until?: string; laterYears: string; why?: string;
}
export type ImprovementsAnswer =
  | { available: false; message: string }
  | {
      available: true; verdict: 'missing-data' | 'improve' | 'ask' | 'partial' | 'already-best'; headline: string; lawLanguage: 'es' | 'de'; note: string; missing: string[]; notCompared: string[];
      plan: { netSavingEur: number | null; titles: string[] }; improves: ImprovementProposal[]; nextYear: ImprovementProposal[]; questions: ImprovementQuestion[];
      rest: { id: string; title: string; status: string; norm: string; why?: string }[];
    };
export const taxImprovements = (profile: Record<string, unknown>, answers: Record<string, ImprovementAnswer>, lang: string) => call<ImprovementsAnswer>('improvements', profile, answers, lang);

/** What the split configures: a new vault or a new rule for one, for this owner on this network. */
export interface TaxOperation {
  kind: 'vault-setup' | 'rule-update';
  network: 'testnet' | 'mainnet';
  owner: string;
  vault?: string;
  current?: Rule;
}

/** Why VAT is (or is not) charged on the vault's default address: the service's EU VAT determination. */
export interface VatPartBasis {
  treatment: string;
  status: 'verified' | 'conditions' | 'provisional' | 'unknown';
  legalBasis: string[];
  obligations: string[];
  taxedIn?: string;
  payer: string;
}

/** One part of the split and what backs it. */
export interface InstructionPart {
  part: 'vat' | 'reserve';
  bucket: string;
  bps: number;
  calcs: string[];
  /** `conditions-confirmed`: no VAT charged on facts the owner confirmed; `kept-current`: the vault's current figure, kept by the owner's decision, not backed by the service. */
  basis: 'verified' | 'upper-bound-confirmed' | 'conditions-confirmed' | 'provisional-confirmed' | 'kept-current';
  /** `provisional-confirmed` (Spain): some rules of `year` are not published, those of `rulesOf` are used, and it is worked out again when they are. */
  provisional?: { year: number; rulesOf: number; pending: string[]; recalculate: true; upperBound?: true };
  /** What the service recommends, when the owner chose less. */
  recommendedBps?: number;
  vat?: VatPartBasis;
  conditions?: string[];
  obligation?: { owed: number; toReserve?: number; requiredBps?: number; marginBps?: number; state: 'positive' | 'legally-zero' | 'covered-by-payments'; /** What clients withhold is already taken off this rate. */ withholdingCounted?: boolean };
}

export interface BlockedPart {
  part: 'vat' | 'reserve';
  calcs: string[];
  reason: string;
  /** Rule update: what the vault sets aside now for this part, and what the owner decided. */
  current?: number;
  decision?: 'keep' | 'remove';
}

/** The split the tax service can back, part by part. Its signature is advice, never an authorization of funds. */
export interface ReserveInstruction {
  binding: TaxBinding & { operation: TaxOperation };
  rule: Rule;
  parts: InstructionPart[];
  blocked: BlockedPart[];
  vat: { treatment: string; bps: number; base: 'net'; basis?: VatPartBasis };
  currency: string;
  calendar: { period: string };
  prepayments: { coveredBy: 'reserve' | 'none'; separateReserve: false; reason?: string; shortfallBps?: number; status?: string;
    /** Spain: what the modelo 130 asks for at its deadlines, what the year's tax and its margin ask for, and whether the first is the higher. */
    requiredBps?: number; annualTaxBps?: number; drivesReserve?: boolean; assumed?: 'even-quarters' };
  issued: string;
  expires: string;
  nonce: string;
  token: string;
}

export interface InstructionOptions {
  operation: TaxOperation;
  confirmUpperBound?: boolean;
  /** Spain: the year whose rules are not all published, accepted by the owner in the app (never assumed). */
  confirmProvisionalYear?: number;
  /** The owner keeps less than recommended, never less than the year's tax and its margin. */
  chosenReserveBps?: number;
  /** The owner confirms the facts a VAT treatment without VAT charged rests on. */
  confirmVatConditions?: boolean;
  /** Rule update: for a part the service cannot back that the vault sets aside now, keep it or remove it. */
  onBlocked?: { vat?: 'keep' | 'remove'; reserve?: 'keep' | 'remove' };
  partial?: boolean;
}

/**
 * The split a vault may be configured with. The service checks the assessment again and backs
 * each part only with a verified figure, or an upper bound the user accepts; a provisional figure
 * never, except the one the service allows for a year not fully published (`confirmProvisionalYear`). With `partial`, the parts it cannot back are left out (listed in `blocked`).
 */
export const reserveInstruction = (request: Record<string, unknown>, assessment: string, o: InstructionOptions) =>
  call<ReserveInstruction>('reserveInstruction', {
    ...request,
    assessment,
    operation: o.operation,
    ...(o.confirmUpperBound ? { confirmUpperBound: true } : {}),
    ...(o.confirmVatConditions ? { confirmVatConditions: true } : {}),
    ...(o.confirmProvisionalYear ? { confirmProvisionalYear: o.confirmProvisionalYear } : {}),
    ...(o.chosenReserveBps !== undefined ? { chosenReserveBps: o.chosenReserveBps } : {}),
    ...(o.onBlocked && Object.keys(o.onBlocked).length ? { onBlocked: o.onBlocked } : {}),
    ...(o.partial ? { partial: true } : {}),
  });

/** Once, just before the owner signs: the transaction configures exactly what the instruction authorized. */
export const verifyInstruction = (token: string, operation: TaxOperation, rule: Rule) => call<{ ok: true }>('verifyInstruction', token, operation, rule);
/** The holidays argument is not sent: the engine uses its own for the pack. */
export const upcomingDeadlines = (pack: RulePack, presetId: string, from: Date = new Date(), days = 400, _holidays?: HolidayData) =>
  call<Deadline[]>('upcomingDeadlines', pack, presetId, from, days, { $holidays: pack.id });
export const suggestPrepayment = (rule: PrepaymentAmount | undefined, pack: RulePack, kind: PeriodKind, due: bigint, periods: PeriodFigures[], inputs: InstalmentInputs = {}) =>
  call<Suggestion>('suggestPrepayment', rule ?? null, pack, kind, due, periods, inputs);
/** The VAT and reserve of a collection address (a client's, a shop rate's), decided by the service: null VAT when it cannot be decided. */
export interface ServiceClientTerms {
  vatBps: number | null;
  withholdingBps: number;
  buckets: Rule['buckets'];
  treatment: string;
  status: 'verified' | 'conditions' | 'provisional' | 'unknown';
  conditions: string[];
  missing: string[];
  legalBasis: string[];
  obligations: string[];
  evidence: string;
  /** The last day a VIES check behind a reverse charge still counts; after it the number is checked again. */
  validUntil?: string;
}
/** A VIES answer signed by the service (the same as POST /v1/vat/vies), passed back as it came. */
export interface ViesCheck {
  valid: boolean;
  requestDate: string;
  receivedAt: string;
  name?: string;
  proof: string;
}
export type ViesAnswer = ViesCheck | { unavailable: string; receivedAt: string } | { invalidInput: string };
export interface ClientPayer {
  country?: string;
  business?: boolean;
  vatId?: string;
  withholdingBps?: number;
  vies?: ViesCheck;
}
export const checkVatNumber = (country: string, number: string) => call<ViesAnswer>('checkVatNumber', country, number);
export const serviceClientTerms = (pack: RulePack, rule: Rule, payer: ClientPayer, o: { ossOptIn?: boolean; supplyKind?: 'services' | 'electronic' | 'goods'; art59?: boolean } = {}) =>
  call<ServiceClientTerms>('clientTerms', pack, { vatBps: rule.vatBps, buckets: rule.buckets.map((b) => ({ name: b.name, bps: b.bps })) }, payer, o);
export const vatRecovery = (pack: RulePack, presetId: string, date: Date | string = new Date()) => call<VatRecovery>('vatRecovery', pack, presetId, date);
export const fixedFeeSuggestion = (pack: RulePack, presetId: string, rule: Rule, input: { revenue: number; activity?: string; region?: string }, profile?: Record<string, unknown>) =>
  call<FixedFeeSuggestion | null>('fixedFeeSuggestion', pack, presetId, rule, input, profile).then((r) => r ?? undefined);
export const expensesInTaxYear = (pack: RulePack, list: Expense[], at: Date = new Date()) => call<{ from: string; to: string; expenses: Expense[] }>('expensesInTaxYear', pack, list, at);
/** `profile`: the tax profile the vault was set up with, so the reserve shown is the one the vault was built on. */
export const deductionSummary = (pack: RulePack, presetId: string, rule: Rule, input: Record<string, unknown>, profile?: Record<string, unknown>) =>
  call<DeductionSummary>('deductionSummary', pack, presetId, rule, input, profile);
/** The texts of a deductions summary; the service works the summary out again from the same inputs. */
export const deductionTexts = (lang: AssistantLang, pack: RulePack, presetId: string, rule: Rule, input: Record<string, unknown>, o: { countryName: string; vatName?: string; revenue?: number }, profile?: Record<string, unknown>) =>
  call<{ treatment: string; justify?: string; vat?: string; prepayment: string[]; note?: string }>('deductionTexts', lang, pack, presetId, rule, input, o, profile);
export const expenseFromDocument = (text: string, date?: string) => call<{ expense: Expense; reading: Record<string, unknown> }>('expenseFromDocument', text, date);
/** The engine works out each expense's period from the vault's period kind. */
export const inputVatPlan = (expenses: Expense[], held: VatHeld[], kind: PeriodKind) => call<InputVatPlan>('inputVatPlan', expenses, held, kind);
export const scheduleMove = (...args: unknown[]) => call<MoveSchedule>('scheduleMove', ...args);
export type { CountryChangePlan };
/**
 * The assistant runs in the engine. When an answer needs the on-chain treasury reading (the
 * context's loadTreasury, which reads Stellar from this browser), the engine asks for it and the
 * call is made again with the reading.
 */
async function assistantCall(fn: string, args: unknown[], ctx: AssistantContext): Promise<AssistantReply> {
  const first = await request<{ result?: unknown; needs?: { treasury?: { apyBps?: number } } }>('/v1/app/call', post(fn, args));
  const need = first.needs?.treasury;
  if (!need) return decode(first.result) as AssistantReply;
  const reading = await ctx.loadTreasury?.(need.apyBps).catch(() => undefined);
  const withReading = args.map((a) => (a === ctx ? { ...ctx, treasury: { apyBps: need.apyBps, reading } } : a));
  const again = await request<{ result?: unknown }>('/v1/app/call', post(fn, withReading));
  return decode(again.result) as AssistantReply;
}
const post = (fn: string, args: unknown[]): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fn, args: encode(args) }) });

export const assistantIntro = (ctx: AssistantContext) => assistantCall('assistantIntro', [ctx], ctx);
export const assistantReply = (question: string, ctx: AssistantContext) => assistantCall('assistantReply', [question, ctx], ctx);
export const assistantDocument = (text: string, fileName: string, ctx: AssistantContext) => assistantCall('assistantDocument', [text, fileName, ctx], ctx);
export const assistantExpenseAdded = (ctx: AssistantContext, added: Expense) => assistantCall('assistantExpenseAdded', [ctx, added], ctx);
