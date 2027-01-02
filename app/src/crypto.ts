/**
 * What the owner writes about the crypto-assets they hold privately, and how it is sent to the tax service. Nothing is
 * worked out here: which unit was sold, what is taxed, the thresholds, the contributions and the reserve are its answer.
 */
import { normalizeAmount } from 'kyros';
import { FormGap, toCents, type Field, type Row } from './quarters';

export interface CryptoForm {
  moves: Row[];
  /** What became of the fees received in crypto-assets, and whether the revenue already holds them. */
  fees: '' | 'kept' | 'withdrawn';
  inRevenue: boolean;
  otherSales: string;
  otherServices: string;
  priorLosses: string;
  otherProvisions: string;
  /** Asked only while the profile does not say them. */
  otherIncome: string;
  savingsYields: string;
  savingsGains: string;
  /** Spain: losses of earlier years not used yet, each with its year. */
  pending: Row[];
  /** France and Portugal: every purchase since the first is written; the taxable income of the household, and what else the option of the scale takes in. */
  complete: boolean;
  taxable: string;
  otherGains: string;
  yearLosses: Row[];
  cooperative: boolean;
}
export const emptyCrypto = (): CryptoForm => ({ moves: [], fees: '', inRevenue: false, otherSales: '', otherServices: '', priorLosses: '', otherProvisions: '', otherIncome: '', savingsYields: '', savingsGains: '', pending: [], complete: false, taxable: '', otherGains: '', yearLosses: [], cooperative: false });

const at = (...kinds: string[]) => (r: Row) => kinds.includes(String(r.cKind ?? 'c-buy'));
export const MOVE: Field[] = [
  { k: 'cKind', type: 'choice', options: ['c-buy', 'c-sell', 'c-swap', 'c-yield', 'c-transfer', 'c-income'] },
  { k: 'cDate', type: 'date' },
  { k: 'cAsset', type: 'text' },
  { k: 'cAmount', type: 'text' },
  { k: 'cToAsset', type: 'text', when: at('c-swap') },
  { k: 'cToAmount', type: 'text', when: at('c-swap') },
  { k: 'cEuros', type: 'money', when: at('c-buy', 'c-sell', 'c-swap', 'c-yield', 'c-income') },
  { k: 'cMarket', type: 'text', when: at('c-swap', 'c-yield', 'c-income') },
  { k: 'cFee', type: 'money', optional: true, when: at('c-buy', 'c-sell', 'c-swap') },
  { k: 'cWallet', type: 'text', optional: true },
  { k: 'cToWallet', type: 'text', when: at('c-transfer') },
  { k: 'cLots', type: 'text', optional: true, when: at('c-sell', 'c-swap') },
];
/** Spain: always the first bought is the first sold (art. 37.2 LIRPF): no purchase is named. */
export const MOVE_ES: Field[] = MOVE.filter((f) => f.k !== 'cLots').flatMap((f): Field[] =>
  // What a reward comes from decides the base it is taxed in.
  f.k === 'cKind' ? [f, { k: 'cReward', type: 'choice', options: ['cr-staking', 'cr-airdrop', 'cr-mining', 'cr-lending', 'cr-pool', 'cr-vault', 'cr-other'], when: at('c-yield') }] : [f]);
/** France: one portfolio for the household, worth what it was worth just before each sale; no purchase is named. */
export const MOVE_FR: Field[] = MOVE.filter((f) => !['cLots', 'cWallet', 'cToWallet'].includes(f.k)).flatMap((f): Field[] =>
  f.k === 'cEuros' ? [f, { k: 'cBalance', type: 'money', optional: true, when: at('c-swap') }, { k: 'cPortfolio', type: 'money', when: (r) => r.cKind === 'c-sell' || (r.cKind === 'c-swap' && String(r.cBalance ?? '').trim() !== '') }] : [f]);
/** Portugal: the oldest units of each platform go first, so the platform is always said. */
export const MOVE_PT: Field[] = MOVE.filter((f) => f.k !== 'cLots').map((f) => (f.k === 'cWallet' ? { k: f.k, type: 'text' } : f));
export const YEAR_LOSS: Field[] = [{ k: 'cpYear', type: 'int' }, { k: 'cpAmount', type: 'money' }];
export const PENDING: Field[] = [
  { k: 'cpKind', type: 'choice', options: ['cp-gains', 'cp-yields'] },
  { k: 'cpYear', type: 'int' },
  { k: 'cpAmount', type: 'money' },
];
export const hasFees = (f: CryptoForm) => f.moves.some((r) => r.cKind === 'c-income');
/** The other insurances matter when other income is taxed too; the household screen may have said them already. */
export const provisionsSaid = (base: Record<string, unknown>) => ((base.de as { personal?: { otherProvisions?: number } } | undefined)?.personal?.otherProvisions) !== undefined;

/** Whether the profile says the other income of the year: it is never taken as none. */
export const incomeSaid = (base: Record<string, unknown>) => (base.otherIncome as { general?: number } | undefined)?.general !== undefined;
/** Spain: whether it says the interest, the dividends and the gains outside the crypto-assets. */
export const savingsSaid = (base: Record<string, unknown>) => {
  const s = (base.es as { savings?: { yieldsCents?: number; gainsCents?: number } } | undefined)?.savings;
  return s?.yieldsCents !== undefined && s.gainsCents !== undefined;
};

const text = (r: Row, k: string): string => {
  const v = String(r[k] ?? '').trim();
  if (!v) throw new FormGap(k);
  return v;
};
/** Units keep all their digits. "1.234" could be a thousand or one and a bit: it is asked again, never guessed. */
export function unitsOf(v: string, field: string): string {
  const x = v.replace(/\s/g, '');
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(x)) throw new FormGap('cAmountClear');
  const n = normalizeAmount(x);
  if (!n || !(Number(n) > 0)) throw new FormGap(field);
  return n;
}
const euros = (v: unknown, field: string, signed = false): number => {
  const c = toCents(String(v ?? ''));
  if (c === undefined || (c < 0 && !signed)) throw new FormGap(field);
  return c / 100;
};
const said = (v: unknown) => String(v ?? '').trim() !== '';

function event(r: Row, i: number, all: Row[]): Record<string, unknown> {
  const kind = String(r.cKind ?? 'c-buy').slice(2), day = String(r.cDate ?? '');
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new FormGap('cDate');
  const asset = text(r, 'cAsset').toUpperCase();
  const wallet = said(r.cWallet) ? { wallet: String(r.cWallet).trim() } : {};
  const value = () => ({ eur: euros(r.cEuros, 'cEuros'), source: 'market', quote: text(r, 'cMarket') });
  // The movements are named by their place in the list, as the screen numbers them.
  const lots = said(r.cLots) && ['sell', 'swap'].includes(kind)
    ? { lots: String(r.cLots).split(/[\s,;]+/).filter(Boolean).map((n) => { if (!/^\d+$/.test(n) || !all[Number(n) - 1]) throw new FormGap('cLots'); return `m${n}`; }) }
    : {};
  const fee = said(r.cFee) && ['buy', 'sell', 'swap'].includes(kind) ? { fee: { asset: 'EUR', amount: euros(r.cFee, 'cFee') } } : {};
  return {
    id: `m${i + 1}`, source: 'manual', at: day, kind, asset, amount: unitsOf(text(r, 'cAmount'), 'cAmount'), ...wallet, ...fee, ...lots,
    ...(kind === 'buy' || kind === 'sell' ? { eur: euros(r.cEuros, 'cEuros') } : {}),
    ...(kind === 'swap' ? { to: { asset: text(r, 'cToAsset').toUpperCase(), amount: unitsOf(text(r, 'cToAmount'), 'cToAmount'), value: value() } } : {}),
    ...(kind === 'yield' || kind === 'income' ? { value: value() } : {}),
    ...(kind === 'transfer' ? { toWallet: text(r, 'cToWallet') } : {}),
  };
}

/** The profile's facts for the tax service, with the crypto-assets as written here. An empty list takes them out. */
export function germanCryptoFacts(f: CryptoForm, base: Record<string, unknown>): Record<string, unknown> {
  const { crypto: _c, ...de } = (base.de as Record<string, unknown> | undefined) ?? {};
  if (!f.moves.length) return { ...base, de };
  if (hasFees(f) && !f.fees) throw new FormGap('cFees');
  const events = f.moves.map(event);
  const crypto = {
    events, otherPrivateSales: euros(f.otherSales, 'cOtherSales', true), otherServices: euros(f.otherServices, 'cOtherServices'),
    ...(said(f.priorLosses) ? { priorLosses: euros(f.priorLosses, 'cPriorLosses') } : {}),
    ...(hasFees(f) ? { feesWithdrawn: f.fees === 'withdrawn', inRevenue: f.inRevenue } : {}),
  };
  const personal = provisionsSaid(base) ? {} : { personal: { ...(de.personal as object | undefined), otherProvisions: euros(f.otherProvisions, 'cOtherProvisions') } };
  return { ...base, ...(incomeSaid(base) ? {} : { otherIncome: { ...(base.otherIncome as object | undefined), general: euros(f.otherIncome, 'hdOtherIncome') } }), de: { ...de, ...personal, crypto } };
}

/** Spain: the same movements for the savings base, with what the family screen says of other savings income kept. */
export function spanishCryptoFacts(f: CryptoForm, base: Record<string, unknown>): Record<string, unknown> {
  const { savings: before, ...es } = (base.es as Record<string, unknown> | undefined) ?? {};
  const { ledger: _l, pending: _p, ...others } = (before as Record<string, unknown> | undefined) ?? {};
  const pending = f.pending.map((r) => {
    if (!/^\d{4}$/.test(String(r.cpYear ?? '').trim())) throw new FormGap('cpYear');
    return { component: String(r.cpKind).slice(3), cents: Math.round(euros(r.cpAmount, 'cpAmount') * 100), year: Number(r.cpYear) };
  });
  const outside = savingsSaid(base) || !f.moves.length ? {} : { yieldsCents: Math.round(euros(f.savingsYields, 'savingsYields') * 100), gainsCents: Math.round(euros(f.savingsGains, 'savingsGains', true) * 100) };
  const savings = { ...others, ...outside, ...(f.moves.length ? { ledger: { events: f.moves.map((r, i, all) => ({ ...event({ ...r, cLots: '' }, i, all), ...(r.cKind === 'c-yield' ? { reward: String(r.cReward ?? 'cr-staking').slice(3) } : {}) })), ...(hasFees(f) ? { inRevenue: f.inRevenue } : {}) } } : {}), ...(pending.length ? { pending } : {}) };
  return { ...base, year: base.year ?? new Date().getFullYear(), ...(incomeSaid(base) ? {} : { otherIncome: { ...(base.otherIncome as object | undefined), general: euros(f.otherIncome, 'otherIncome') } }), es: { ...es, ...(Object.keys(savings).length ? { savings } : {}) } };
}

/** France and Portugal: what the ledger of the year is asked with. Its tax is apart from the activity's and joins no reserve. */
export function ledgerFacts(f: CryptoForm, base: Record<string, unknown>, country: 'fr' | 'pt'): Record<string, unknown> {
  const facts = (base[country] as { household?: Record<string, unknown>; residence?: string } | undefined) ?? {}, home = facts.household;
  const events = f.moves.map((r, i, all) => {
    const e = event({ ...r, cLots: '', ...(country === 'fr' ? { cWallet: '', cToWallet: r.cToWallet || '2' } : {}) }, i, all);
    if (country === 'pt') return { ...e, wallet: text(r, 'cWallet') };
    const balance = r.cKind === 'c-swap' && said(r.cBalance) ? euros(r.cBalance, 'cBalance', true) : 0;
    return { ...e, ...(balance ? { eur: balance } : {}), ...(r.cKind === 'c-sell' || balance ? { portfolioEur: euros(r.cPortfolio, 'cPortfolio') } : {}) };
  });
  const taxable = said(f.taxable) ? euros(f.taxable, 'cTaxable') : undefined;
  const losses = f.yearLosses.map((r) => {
    if (!/^\d{4}$/.test(String(r.cpYear ?? '').trim())) throw new FormGap('cpYear');
    return { year: Number(r.cpYear), amount: euros(r.cpAmount, 'cpAmount') };
  });
  const household = taxable === undefined || !home ? {} : country === 'fr'
    ? { household: { filing: home.filing, fullChildren: home.fullChildren, sharedChildren: home.sharedChildren, ...(home.overseas ? { overseas: home.overseas } : {}), otherNetTaxableEur: Math.round(taxable) } }
    : { household: { joint: home.joint === true, residence: facts.residence ?? 'mainland', otherTaxable: taxable, otherGains: said(f.otherGains) ? euros(f.otherGains, 'cOtherGains', true) : 0, losses } };
  return {
    jurisdiction: country, year: base.year ?? new Date().getFullYear(), events, ...household,
    ...(country === 'fr' ? (f.complete ? { opening: { totalAcquisition: 0 } } : {}) : { cooperative: f.cooperative }),
  };
}

const key = (vault: string) => `kyros.crypto.${vault}`;
export function loadCrypto(vault: string): CryptoForm {
  try {
    return { ...emptyCrypto(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<CryptoForm>) };
  } catch {
    return emptyCrypto();
  }
}
export function saveCrypto(vault: string, f: CryptoForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
