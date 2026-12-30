/**
 * Shapes of what the tax engine's API answers (/v1/app/call): the contract between
 * the app and the engine, with no rule, rate or formula of the engine in it.
 */
import type { CalendarPeriod, CountryChangePlan, Dues, GuardAlert, PayoutCheck, PeriodKind, PrepaymentAmount, Rule, RulePack, TreasuryReading, VaultEventRow } from 'kyros-sdk';

export type AssistantAction = {
    kind: 'go';
    screen: 'pay' | 'request' | 'settings' | 'activity' | 'home' | 'expenses' | 'shop';
    label: string;
} | {
    kind: 'move';
    label: string;
    country: string;
    date: string;
} | {
    kind: 'attach';
    accept: 'document' | 'csv';
    label: string;
} | {
    kind: 'ask';
    text: string;
} | {
    kind: 'apply-notice';
    label: string;
    date: string;
    amount?: number;
    taxYearStart: bigint;
} | {
    kind: 'register-invoice';
    label: string;
    number: string;
    terms: {
        vatBps: number;
        withholdingBps: number;
        buckets: {
            name: string;
            bps: number;
        }[];
    };
} | {
    kind: 'pay-many';
    label: string;
    check: PayoutCheck;
} | {
    kind: 'convert';
    label: string;
    period: number;
} | {
    kind: 'add-expense';
    label: string;
    expense: Expense;
} | {
    kind: 'propose-rule';
    label: string;
    rule: Rule;
    /** The profile changes behind the figure: the rule signed comes from the service for these. */
    changes: Record<string, unknown>;
} | {
    kind: 'stop-change';
    label: string;
    alert: GuardAlert;
};

export interface AssistantContext {
    lang: AssistantLang;
    now?: Date;
    countryName: string;
    pack?: RulePack | null;
    presetId?: string;
    rule?: Rule;
    revenue?: number;
    activity?: string;
    region?: string;
    spendable?: Pair;
    reserved?: Pair;
    buckets?: Record<string, Pair>;
    deadlines?: Deadline[];
    events?: VaultEventRow[];
    periodKind?: PeriodKind | null;
    incomeBuckets?: string[];
    dollarReserve?: {
        period: number;
        amount: bigint;
        dueAt: bigint;
    };
    euroTokens?: string[];
    loadTreasury?: (apyBps?: number) => Promise<TreasuryReading | undefined>;
    expenses?: Expense[];
    incomeYtd?: number;
    withheldYtd?: number;
    paidYtd?: number;
    guard?: GuardAlert[];
    calendar?: {
        period: CalendarPeriod | 'Seconds';
        dues: Dues;
        following?: boolean;
        noticeSecs: bigint;
    };
    loadPacks?: (countries: string[]) => Promise<RulePack[]>;
    verifyPayouts?: (c: PayoutCheck) => Promise<PayoutCheck['problems']>;
    /** The tax profile the vault was set up with: the service answers with the figures the vault was built on. */
    taxProfile?: Record<string, unknown>;
}

export interface AssistantReply {
    intent: Intent;
    text: string;
    actions: AssistantAction[];
}

export interface Deadline {
    date: string;
    legal: string;
    lock: string;
    amount?: PrepaymentAmount;
    kind: 'vat' | 'income' | 'bucket' | 'prepayment';
    bucket?: string;
    period?: number;
    what: string;
}

export interface DeductionSummary {
    currency: string;
    expenses: number;
    count: number;
    byCategory: Partial<Record<ExpenseCategory, number>>;
    income: {
        treatment: IncomeDeduction;
        incomeTax?: {
            without: number;
            with: number;
        };
        social?: {
            without: number;
            with: number;
        };
        saving?: number;
        taxableShareBps?: number;
        justify?: {
            required: number;
            automatic: number;
            missing: number;
        };
    };
    vat: VatRecovery & {
        amount: number;
    };
    prepayment: {
        effect: PrepaymentEffect;
        es130?: {
            before: number;
            after: number;
        };
        reduction?: string;
    };
    reserve: Pick<ExpenseImpact, 'recommendedBefore' | 'recommendedAfter' | 'currentBps' | 'proposal'>;
}

export interface Expense {
    date: string;
    supplier?: string;
    base: number;
    inputVat: number;
    category: ExpenseCategory;
    deductible: boolean;
    ref?: string;
    vatReclaimed?: number;
}

export type ExpenseCategory = 'software' | 'equipment' | 'office' | 'travel' | 'professional' | 'telecom' | 'training' | 'marketing' | 'other';

export interface InputVatPlan {
    claims: {
        period: number;
        token: string;
        amount: bigint;
    }[];
    byExpense: {
        index: number;
        vat: number;
    }[];
    total: number;
    unclaimed: number;
}

export interface VatHeld {
    period: number;
    token: string;
    available: bigint;
    perUnit: number;
    preferred: boolean;
}

export interface VatRecovery {
    recoverable: boolean;
    reason: 'registered' | 'zero-rated' | 'not-registered' | 'sales-tax' | 'no-vat';
}

export interface MoveSchedule {
    plan: CountryChangePlan;
    effective: string;
    proposeBy?: string;
    ruleAt?: {
        rule: Rule;
        at: bigint;
    };
}

export interface PeriodFigures {
    id: number;
    income: bigint;
    withheld: bigint;
    incomeHeld: bigint;
    incomePaid: bigint;
}

export interface InstalmentInputs {
    expenses?: bigint;
    /** Turnover of the last tax year already filed. */
    filedTurnover?: number;
    previousYearTax?: bigint;
    notice?: bigint;
}

export interface Suggestion {
    amount: bigint | null;
    needs?: 'expenses' | 'previousYear' | 'notice' | 'filedTurnover';
    rate?: number;
    rule: PrepaymentAmount['kind'];
    income?: bigint;
    withheld?: bigint;
    paid?: bigint;
    estimate?: bigint;
    mayBeExempt?: boolean;
}

export interface Setup {
    presetId: string;
    vat: {
        bps: number;
        rate?: string;
        treatment: 'standard' | 'reduced' | 'exempt' | 'reverse-charge' | 'outside-scope' | 'none';
    };
    rule: Rule;
    reserveBps: number;
    precision: string;
    reasons: string[];
}

export type ActivityId = 'software' | 'consulting' | 'creative' | 'education' | 'health' | 'ecommerce' | 'books' | 'hospitality' | 'web3';

export type ClientKind = 'consumer-local' | 'business-local' | 'business-eu' | 'abroad';

export interface FixedFeeSuggestion {
    bucket: string;
    monthly: number;
    label?: string;
    inReserve: boolean;
    proposal?: Rule;
}

export type AssistantLang = 'es' | 'en' | 'pt' | 'fr' | 'de' | 'it';

export interface Pair {
    usd: bigint;
    eur: bigint;
}

export type Intent = 'greet' | 'deadline' | 'reserved' | 'spendable' | 'why' | 'vat' | 'enough' | 'abroad' | 'withholding' | 'notice' | 'invoice' | 'export' | 'fx' | 'yield' | 'payouts' | 'law' | 'move' | 'custody' | 'late' | 'payTax' | 'residence' | 'expense' | 'guard' | 'x402' | 'settlement' | 'unknown';

export interface ExpenseImpact {
    expenses: number;
    inputVat: number;
    recommendedBefore?: number;
    recommendedAfter?: number;
    currentBps: number;
    proposal?: Rule;
    es130?: {
        before: number;
        after: number;
    };
}

export type PrepaymentEffect = 'es130' | 'fixed' | 'follows-reserve' | 'none';

export type IncomeDeduction = 'profit' | 'partial' | 'presumptive' | 'justify' | 'turnover' | 'no-income-tax' | 'unknown';
