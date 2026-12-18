/**
 * The shape of the estimate a rule pack carries (`presets[].estimate`), its
 * regions, prepayment rule and enforcement. Types only: the data lives in the
 * packs, and the calculations that use it are not part of this SDK.
 */
import type { Coverage } from './rulepacks.js';

/** `[upTo, bps]`: the rate applies up to `upTo` (null = no upper limit). */
export type Bracket = [number | null, number];

export interface EstimateItem {
  name: string;
  label?: string;
  kind: Coverage;
  /** What the brackets apply to: the taxable profit (default) or the revenue. */
  basis?: 'taxable' | 'revenue';
  /** `marginal` (default): each slice at its own rate. `flat`: the whole amount at the rate of the band it falls in. */
  mode?: 'marginal' | 'flat';
  brackets: Bracket[];
  /** Tax credit subtracted from the amount. */
  credit?: number;
  /** Surcharge on the amount, in bps (cess, local surtax). */
  surchargeBps?: number;
  /**
   * A tariff written as a formula by zones (Germany, § 32a EStG): from `from`, the tax is
   * (a * u + b) * u + c with u = (basis - base) / 10,000. Replaces the brackets.
   */
  zones?: { from: number; base: number; a: number; b: number; c: number }[];
  /** The basis and the result are rounded down to whole currency units (§ 32a (1) EStG). */
  wholeUnits?: boolean;
  /** The result loses its fractions of a cent (§ 4 SolZG: "Bruchteile eines Cents bleiben außer Ansatz"). */
  centsDown?: boolean;
  /** A fixed amount taken off the basis before `reliefBps`, never more than the basis (the Dutch zelfstandigenaftrek). */
  allowance?: number;
  /**
   * Credits that depend on income, each a schedule of formula zones (as `zones`) evaluated on the
   * taxable basis, or on the income before `allowance` and `reliefBps` ('beforeRelief': the Dutch
   * arbeidskorting on arbeidsinkomen), or on the profit before deductible contributions ('profit':
   * Italy's reddito complessivo, art. 13 TUIR). Their sum comes off the amount, never below zero.
   */
  creditZones?: { basis?: 'taxable' | 'beforeRelief' | 'profit'; zones: { from: number; base: number; a: number; b: number; c: number }[] }[];
  /**
   * `allowance` and `reliefBps` save tax at no more than this rate, in bps: the part of them that
   * would save tax in the top bracket is taxed again at the difference (the Dutch aftrekbeperking).
   */
  reliefCapBps?: number;
  /** The basis is the amount of these earlier items (a surcharge on income tax: Germany's Solidaritätszuschlag, church tax). */
  ofItems?: string[];
  /** Above `zeroUpTo`, the amount is at most this share of the basis above it, in bps (§ 4 SolZG: 11.9%). */
  phaseInBps?: number;
  /** Minimum amount due (e.g. a fixed minimum contribution). */
  min?: number;
  /** Maximum amount due (contribution ceilings). */
  max?: number;
  /** The item only applies from this revenue. */
  minRevenue?: number;
  /** Nothing is due while the basis is at or below this amount (e.g. a full rebate). */
  zeroUpTo?: number;
  /** Share of the basis that is relieved before the brackets apply, in bps (e.g. a profit exemption). */
  reliefBps?: number;
  /** A fixed annual amount by band of the basis, `[upTo, amount]` up to and including `upTo`, or `[upTo, amount, true]` strictly below it (last `upTo` null): replaces the brackets (Spain's RETA fee by band of net income). */
  steps?: [number | null, number, true?][];
  /** Share of the basis that picks the band, in bps (Spain: 9300, net income minus the 7% general deduction). */
  stepBasisBps?: number;
}

/** Where a set of rules stands in law. */
export type LawStatus = 'in-force' | 'approved' | 'repealed' | 'proposed';

/** The legal life of an estimate's rules: when published, in force from and until, and its changes. */
export interface LawVersion {
  /** Published in the official journal (YYYY-MM-DD). */
  published?: string;
  /** In force from (YYYY-MM-DD). */
  inForce?: string;
  /** Last day it applies (YYYY-MM-DD), when known. */
  until?: string;
  /** As recorded; `proposed` is never used for a calculation. */
  status?: LawStatus;
  /** Official source of the version. */
  source?: string;
  /** Changes to these rules, newest last. */
  history?: { date: string; what: string }[];
}

export interface Estimate {
  /** Tax year the figures are for (the income year they tax). */
  year: number;
  /** Publication, entry into force, end and status of these rules. */
  law?: LawVersion;
  /** Presumptive regimes: taxable profit = this share of revenue, whatever the expenses. */
  taxableShareBps?: number;
  /** Social contributions are deducted from the taxable profit before income tax. */
  socialDeductible?: boolean;
  /** Only this share of social contributions is deductible, in bps (US: half of self-employment tax). */
  socialDeductibleBps?: number;
  /** A flat deduction from taxable profit, as a share of it (Spain: 5% hard-to-justify expenses in simplified direct estimation). */
  profitReliefBps?: number;
  /** Cap on that deduction, in the pack's currency (Spain: EUR 2,000). */
  profitReliefMax?: number;
  /**
   * A presumptive regime that still asks for justified expenses (Portugal, coefficient 0.75):
   * `bps` of revenue must be justified; `automatic` counts with no receipts (or the social
   * contributions, when `socialCounts` and they are higher); the shortfall is added to the profit.
   */
  justifiedExpenses?: { bps: number; automatic?: number; socialCounts?: boolean };
  items: EstimateItem[];
  notes?: string[];
}

/** How hard a country comes down on late or short payment of income tax. */
export interface Enforcement {
  level: 'strict' | 'standard' | 'lenient';
  /** What a late or short payment costs, in plain words. */
  facts?: string[];
  source?: { title: string; url: string; official?: boolean; checked?: string };
}

/**
 * How a country sets income-tax prepayments, when the law fixes them objectively:
 * - `prior-year`: a share of last year's tax (US safe harbour, UK payments on account,
 *   the German and Australian notices, Irish preliminary tax, Italian acconti...);
 * - `share-of-profit`: a share of each period's profit (Spanish modelo 130).
 * Meeting it means no late-payment penalty, whatever this year's final bill turns out to be.
 */
export interface Prepayment {
  method: 'prior-year' | 'share-of-profit';
  /** Share of last year's tax, or of the period's profit, in bps. */
  bps: number;
  /** A higher share above an income level (US: 110% above USD 150,000 of AGI). */
  above?: { income: number; bps: number };
  /** Shares by tax year (Spain from 2027: 19% below a turnover limit). */
  from?: { year: number; bps: number; reduced?: { turnoverBelow: number; bps: number }; exemptBelow?: number; norm?: string }[];
  /** Income tax withheld by clients in the year comes off the prepayment (Spain: art. 110.3 a) RIRPF, professionals). */
  creditsWithholding?: boolean;
  note: string;
}

/** A part of a country with its own income tax (a US state), added to the national estimate. */
export interface Region {
  id: string;
  name: string;
  items: EstimateItem[];
  /** Names of the national estimate's items this region's items replace (a default regional scale, or a whole foral system). */
  replaces?: string[];
  note?: string;
}

/**
 * How far the reserve check can be trusted for a preset:
 * - `exact`: the tax follows from revenue alone (a flat share of turnover, a flat rate on a presumed profit, or no tax to reserve);
 * - `presumptive`: progressive rates on a profit the law presumes from revenue: exact for that activity, only personal allowances and other income change it;
 * - `exact-on-profit`: one flat rate on profit (above a threshold), exact once expenses are known;
 * - `estimate`: progressive tax or contributions that depend on deductions and personal situation;
 * - `none`: the pack has no estimate (the tax depends on factors it cannot know).
 */
export type Precision = 'exact' | 'presumptive' | 'exact-on-profit' | 'estimate' | 'none';
