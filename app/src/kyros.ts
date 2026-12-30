/** What the app does with the Kyros contracts, on behalf of the connected wallet. */
import { Asset, Keypair, Operation, scValToNative } from '@stellar/stellar-sdk';
import { fmtNumber, t } from './i18n';
import { taxDestinationFor } from './config';
import { allowanceData, balanceOfData, burnCalls, fastFeeBps, fetchAttestation, mintAndPayOp, newPaymentId, paymentDeadline, type EvmChain } from 'kyros';
import {
  abroadTerms,
  daysFromCivil,
  dayString,
  dueAt,
  dueOf,
  incomeTaxBuckets,
  payBy,
  periodEnd,
  periodOf,
  periodStart,
  requestRef,
  requestTerms,
  taxSetup,
  taxAssess,
  reserveInstruction,
  verifyInstruction,
  validateRule,
  type InstructionPart, type ReserveInstruction,
  serviceClientTerms,
  checkVatNumber,
  type ViesCheck,
  type InstructionOptions,
  type TaxOperation,
  type TaxAssessment,
  type TaxBinding,
  taxYearStart,
  split,
  termsFromPack,
  transfersInto,
  upcomingDeadlines,
  vaultEvents,
  GUARD_EVENT_KINDS,
  inboxMoves,
  guardAlerts,
  calendarOf,
  scheduleMove,
  shopInboxTermsOp,
  type ShopConfig,
  outsideIncome,
  pendingReserve,
  walletPaymentsHorizon,
  walletPaymentsRpc,
  type PaidAsset,
  type WalletPayment,
  clientTermsOp,
  inputVatPlan,
  mixedPayers,
  outsideDeposits,
  fixedPerPeriod,
  type AddressPayment,
  type Fixed,
  type InputVatPlan,
  type MixedPayer,
  type ReserveDeposit,
  type VatHeld,
  assetContract,
  holdersToAuthorize,
  issuerControls,
  readIssuerFlags,
  type IssuerControl,
  type ClientProfile,
  type ClientTerms,
  type CalendarPeriod,
  type MoveSchedule,
  type Expense,
  type GuardAlert,
  type Correction,
  type ActivityId,
  type ClientKind,
  type Deadline,
  type Dues,
  type HolidayData,
  type PaymentRequest,
  type PeriodFigures,
  type PeriodKind,
  type RulePack,
  type Rule,
  type ScheduledItem,
  type ScheduledPayment,
  type Setup,
  type Transfer,
  type VaultEventRow,
} from 'kyros';
import { loadHolidays, loadPack } from './packs';
import { Chain, localKey, store } from './chain';
import { withoutBooks } from './books';
import type { Wallet } from './wallet/types';
import type { EvmWallet } from './wallet/evm';

export interface Answers {
  packId: string;
  region?: string;
  resident: 'yes' | 'no' | 'unsure';
  activity: ActivityId;
  client: ClientKind;
  revenue: number;
  /** A regime picked by name rather than by VAT (Argentina's monotributo). */
  regime?: string;
  /** The answers to the tax-profile questions (only those asked); an unanswered one stays absent. */
  profile?: Record<string, unknown>;
}

export interface Plan {
  setup: Setup;
  /** The setup's split, as an estimate: what the vault is configured with is `preview.rule`. */
  rule: Rule;
  pack: RulePack;
  /** The tax service's assessment of these answers: figures, eligibility, what is missing. */
  assessment: TaxAssessment;
  /** The exact request assessed, to ask for the reserve instruction. */
  request: Record<string, unknown>;
  /**
   * What the service can back for a new vault of this owner (upper bounds included, provisional
   * parts left out), to show before creating it. Null when nothing can be backed (`previewError`).
   */
  preview: ReserveInstruction | null;
  previewError?: string;
  /** The owner chose to keep only the year's tax, not what the prepayments ask for: the rate, for the instruction. */
  chosenReserveBps?: number;
}

const isUpper = (p: InstructionPart) => p.basis === 'upper-bound-confirmed' || !!p.provisional?.upperBound;
export const provisionalPart = (i: ReserveInstruction | null | undefined) => i?.parts.find((p) => p.basis === 'provisional-confirmed')?.provisional ?? null;

/** The year the service still waits for rules of, when it offers a provisional reserve for it (Spain). */
const awaitingYear = (a: TaxAssessment) => (a.launch?.outside.some((o) => o.code === 'year' && o.effect === 'confirm') ? a.binding.taxYear : undefined);

/** The rate of the owner who keeps only the year's tax: only where the prepayments are what raises it. */
const lessBps = (i: ReserveInstruction, less: boolean | undefined) => (less && i.prepayments.drivesReserve ? i.prepayments.annualTaxBps : undefined);

/** What the service could back, with every confirmation taken as given, to show it: nothing is used or signed. */
async function lookAt(request: Record<string, unknown>, a: TaxAssessment, o: InstructionOptions, less?: boolean): Promise<{ instruction: ReserveInstruction; chosenReserveBps?: number }> {
  const year = awaitingYear(a);
  const opts: InstructionOptions = { ...o, confirmUpperBound: true, partial: true, ...(year ? { confirmProvisionalYear: year } : {}) };
  const instruction = await reserveInstruction(request, a.token, opts);
  const chosenReserveBps = lessBps(instruction, less);
  if (chosenReserveBps === undefined) return { instruction };
  return { instruction: await reserveInstruction(request, a.token, { ...opts, chosenReserveBps }), chosenReserveBps };
}

/** The parts of a plan: whether an upper bound needs the user's word, and what is left out. */
export const planParts = (plan: Plan) => ({
  upperBound: (plan.preview?.parts ?? []).some((p) => isUpper(p)),
  /** No VAT charged (reverse charge, exemption, export...) on facts the owner has to confirm. */
  vatConditions: (plan.preview?.parts ?? []).find((p) => p.part === 'vat' && p.basis === 'conditions-confirmed') ?? null,
  /** Spain: part of the year's rules is not published. The reserve is provisional and needs the owner's word. */
  provisional: provisionalPart(plan.preview),
  blocked: plan.preview?.blocked ?? [],
  rule: plan.preview?.rule ?? null,
});

const networkOf = (chain: Chain): TaxOperation['network'] => (chain.cfg.network === 'mainnet' ? 'mainnet' : 'testnet');
const setupOp = (chain: Chain, owner: string): TaxOperation => ({ kind: 'vault-setup', network: chain.cfg.network === 'mainnet' ? 'mainnet' : 'testnet', owner });

export async function makePlan(pack: RulePack, a: Answers, chain?: Chain, owner?: string, less = false): Promise<Plan> {
  const { setup, assessment, request } = await taxSetup({ ...(a.profile ?? {}), jurisdiction: pack.id, activity: a.activity, client: a.client, revenue: a.revenue, region: a.region, presetId: a.regime });
  let preview: ReserveInstruction | null = null;
  let previewError: string | undefined;
  let chosenReserveBps: number | undefined;
  if (chain && owner) {
    try {
      // A look at what could be backed: the owner still confirms an upper bound and VAT conditions before anything is created.
      ({ instruction: preview, chosenReserveBps } = await lookAt(request, assessment, { operation: setupOp(chain, owner), confirmVatConditions: true }, less));
    } catch (e) {
      previewError = e instanceof Error ? e.message : String(e);
    }
  }
  return { setup, rule: setup.rule, pack, assessment, request, preview, ...(previewError ? { previewError } : {}), ...(chosenReserveBps !== undefined ? { chosenReserveBps } : {}) };
}

/** The reserve bps a vault's tax basis set (0 when its reserve was left out). */
export const basisReserveBps = (b: NonNullable<VaultInfo['taxBasis']>) => b.parts?.find((p) => p.part === 'reserve')?.bps ?? b.reserveBps ?? 0;

/**
 * Whether the rules behind a vault's reserve changed since it was set up: a new pack version
 * (a law change, a fix) or new verification knowledge, or a different reserve for the same
 * figures. Only tells the user: the vault changes when the user signs a new rule.
 */
export async function taxBasisReview(v: VaultInfo): Promise<{ changed: false } | { changed: true; reserveBps?: number; provisional: boolean; from: TaxBinding; to: TaxBinding }> {
  if (!v.taxBasis) return { changed: false };
  const now = await taxAssess(v.taxBasis.request);
  const b = v.taxBasis.binding;
  // An owner who chose to keep only the year's tax is told when that figure changes, not that more is recommended.
  const bps = v.taxBasis.less ? (now.result.annualTaxBps ?? now.result.recommendedBps) : now.result.recommendedBps;
  const changed = now.binding.pack.version !== b.pack.version || now.binding.knowledge !== b.knowledge || (bps !== undefined && bps !== basisReserveBps(v.taxBasis));
  if (!changed) return { changed: false };
  return { changed: true, reserveBps: bps, provisional: now.eligibility.reserve.provisional.some((c) => c !== 'vat' && c !== 'prepayment'), from: b, to: now.binding };
}

/** The provisional reserve a vault runs on, until the year's rules are published and the owner signs the new one. */
export const provisionalOf = (v: VaultInfo) => v.taxBasis?.parts?.find((p) => p.basis === 'provisional-confirmed')?.provisional ?? null;

/** Whether a vault was set up before tax profiles: its split was never backed by the service for the user's case. */
export const needsProfile = (v: VaultInfo) => !v.profile && !v.taxBasis;

/** The profile a vault's split is worked out from: the saved one, or what onboarding asked. */
export function vaultRequest(v: VaultInfo): Record<string, unknown> {
  const p = v.profile ?? v.taxBasis?.request;
  if (p) return p;
  const a = v.answers;
  return { jurisdiction: a.packId, activity: a.activity, client: a.client, revenue: a.revenue, ...(a.region ? { region: a.region } : {}), ...(v.presetId ? { presetId: v.presetId } : {}) };
}

/** Answers changed on a profile. Figures typed by hand take the place of the books that gave them (Spain). */
export function changeProfile(base: Record<string, unknown>, changes: Record<string, unknown>): Record<string, unknown> {
  const typed = ['revenue', 'expenses', 'withheld'].some((k) => changes[k] !== undefined && changes[k] !== base[k]);
  return { ...(typed ? withoutBooks(base) : base), ...changes };
}

/** Keeps the user's answers with the vault without changing its split (that needs a signed rule). */
export function saveProfile(v: VaultInfo, profile: Record<string, unknown>): VaultInfo {
  const next = { ...v, profile };
  saveVault(next);
  return next;
}

/** What the service could back for this vault now (nothing is used or signed): to compare with the current split. */
export async function previewTaxRule(chain: Chain, v: VaultInfo, request: Record<string, unknown>, less = false): Promise<{ assessment: TaxAssessment; instruction: ReserveInstruction | null; error?: string }> {
  const assessment = await taxAssess(request);
  const operation: TaxOperation = { kind: 'rule-update', network: networkOf(chain), owner: v.owner, vault: v.vault, current: v.rule };
  try {
    return { assessment, instruction: (await lookAt(request, assessment, { operation }, less)).instruction };
  } catch (e) {
    return { assessment, instruction: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Asks the user to accept an upper bound (a reserve that can only be too high); false keeps things as they are. */
export type ConfirmUpper = (pct: string) => Promise<boolean>;
export const confirmUpperDialog: ConfirmUpper = async (pct) => window.confirm(`${t('planUpperBound')} (${pct})\n\n${t('planUpperBoundSub')}\n\n${t('planConfirmUpperBound')}?`);

/** Spain: the owner accepts by name a reserve that is provisional because the year's rules are not all published. */
export type ConfirmYear = (p: NonNullable<InstructionPart['provisional']>, pct: string) => Promise<boolean>;
export const confirmYearDialog: ConfirmYear = async (p, pct) => window.confirm(`${t('provYearTitle', { year: String(p.year) })} (${pct})\n\n${t('provYearSub', { year: String(p.year), prev: String(p.rulesOf) })}\n\n${t('provYearConfirm', { year: String(p.year) })}?`);

/** The owner confirms the facts a VAT treatment without VAT charged rests on. */
export type ConfirmVat = (treatment: string, conditions: string[]) => Promise<boolean>;
export const confirmVatDialog: ConfirmVat = async (treatment, conditions) => window.confirm(`${t('vatConditionsTitle')} (${treatment})\n\n${conditions.map((c) => `• ${c}`).join('\n')}\n\n${t('vatConditionsConfirm')}?`);

/** For a part the service cannot back now that the vault sets aside: the owner keeps it, removes it, or stops (null). */
export type DecideBlocked = (part: 'vat' | 'reserve', currentPct: string, reason: string) => Promise<'keep' | 'remove' | null>;
export const decideBlockedDialog: DecideBlocked = async (part, pct, reason) => {
  const name = part === 'vat' ? t('vat') : t('incomeReserveShort');
  if (window.confirm(`${name}: ${t('blockedKeepQ')} (${pct})\n\n${reason}\n\n${t('blockedKeepSub')}`)) return 'keep';
  if (window.confirm(`${name}: ${t('blockedRemoveQ')} ${pct}?\n\n${t('blockedRemoveSub')}`)) return 'remove';
  return null;
};

export interface ChangeDecisions {
  confirmVat?: ConfirmVat;
  confirmYear?: ConfirmYear;
  /** Keep only the year's tax and its margin where the prepayments ask for more. */
  less?: boolean;
  decide?: DecideBlocked;
}

/**
 * The service's instruction for a change to an existing vault (or a new one when moving). A part
 * the service cannot back stops the change (a vault never loses its reserve because a figure is
 * provisional), unless the user chose partial; then what the vault sets aside now for that part
 * is kept or removed only by the owner's explicit decision. An upper bound, and VAT not charged
 * on stated facts, are used only once the user accepts them.
 */
async function changeInstruction(request: Record<string, unknown>, operation: TaxOperation, confirmUpper: ConfirmUpper, o: { partial?: boolean } & ChangeDecisions = {}): Promise<ReserveInstruction> {
  const a = await taxAssess(request);
  // A look first, without using anything: what the service could back and how. Keeping the
  // current parts here only shows what is blocked; the owner decides below.
  const { instruction: look, chosenReserveBps } = await lookAt(request, a, { operation, confirmVatConditions: true, onBlocked: { vat: 'keep', reserve: 'keep' } }, o.less);
  // Leaving parts out is only ever the user's explicit choice (a move with the verified parts only).
  if (look.blocked.length && !o.partial) throw new Error(`${t('planBlocked')}: ${look.blocked.map((b) => `${b.part === 'vat' ? t('vat') : t('incomeReserveShort')}: ${b.reason}`).join(' · ')}`);
  const upper = look.parts.find(isUpper);
  const waits = look.parts.find((p) => p.basis === 'provisional-confirmed');
  if (waits?.provisional && !(await (o.confirmYear ?? confirmYearDialog)(waits.provisional, `${(waits.bps / 100).toLocaleString()} %`))) throw new Error(t('provYearTitle', { year: String(waits.provisional.year) }));
  if (upper && !(await confirmUpper(`${(upper.bps / 100).toLocaleString()} %`))) throw new Error(t('planUpperBound'));
  const vatCond = look.parts.find((p) => p.part === 'vat' && p.basis === 'conditions-confirmed');
  if (vatCond && !(await (o.confirmVat ?? confirmVatDialog)(vatCond.vat?.treatment ?? '', vatCond.conditions ?? []))) throw new Error(t('vatConditionsTitle'));
  const onBlocked: NonNullable<InstructionOptions['onBlocked']> = {};
  for (const b of look.blocked.filter((x) => x.decision)) {
    const d = await (o.decide ?? decideBlockedDialog)(b.part, `${((b.current ?? 0) / 100).toLocaleString()} %`, b.reason);
    if (!d) throw new Error(t('planBlocked'));
    onBlocked[b.part] = d;
  }
  const open = look.blocked.some((x) => !x.decision);
  return reserveInstruction(request, a.token, {
    operation,
    ...(upper ? { confirmUpperBound: true } : {}),
    ...(vatCond ? { confirmVatConditions: true } : {}),
    ...(waits?.provisional ? { confirmProvisionalYear: waits.provisional.year } : {}),
    ...(chosenReserveBps !== undefined ? { chosenReserveBps } : {}),
    onBlocked,
    ...(o.partial && open ? { partial: true } : {}),
  });
}

/**
 * A new split for an existing vault, from the service only: the vault's profile with `changes`
 * (expenses recorded, a fixed fee, answers updated) is assessed again, the service backs each
 * part (a provisional one never), the instruction is checked once for this vault, owner and
 * network, and the owner signs exactly that rule. The vault applies it after its notice.
 */
export async function proposeTaxRule(chain: Chain, wallet: Wallet, v: VaultInfo, changes: Record<string, unknown>, confirmUpper: ConfirmUpper = confirmUpperDialog, o: { upgrade?: boolean; less?: boolean } = {}): Promise<{ hash: string; instruction: ReserveInstruction; vault: VaultInfo }> {
  // A vault from before tax profiles changes only through its upgrade, where the user sees and compares the new split.
  const base = v.profile ?? v.taxBasis?.request ?? (o.upgrade ? vaultRequest(v) : undefined);
  if (!base) throw new Error(t('profileNeeded'));
  const request = changeProfile(base, changes);
  const operation: TaxOperation = { kind: 'rule-update', network: networkOf(chain), owner: wallet.address, vault: v.vault, current: v.rule };
  // The choice to keep only the year's tax stays with the vault until the owner changes it.
  const less = o.less ?? v.taxBasis?.less ?? false;
  const instruction = await changeInstruction(request, operation, confirmUpper, { less });
  validateRule(instruction.rule);
  await verifyInstruction(instruction.token, operation, instruction.rule);
  const hash = rememberMine(v, await wallet.signAndSend(chain.client.proposeRuleOp(v.vault, instruction.rule)));
  const next: VaultInfo = { ...v, profile: request, taxBasis: { binding: instruction.binding, parts: instruction.parts, blocked: instruction.blocked, rule: instruction.rule, request, ...(less ? { less } : {}) } };
  saveVault(next);
  return { hash, instruction, vault: next };
}

export interface VaultInfo {
  vault: string;
  inbox: string;
  owner: string;
  answers: Answers;
  rule: Rule;
  /** The rule pack preset the vault was built from (its tax calendar). */
  presetId: string;
  createdAt: string;
  deployedAt: string;
  /** Tax office notices read into the vault: a due date (and amount) for a bucket over a tax year. */
  notices?: TaxNotice[];
  /** The payment address for clients abroad (an inbox the vault knows: no VAT), made on first use. */
  abroadInbox?: string;
  /** Wallets known to pay from abroad (seen paying the address for clients abroad, or confirmed by the user). */
  abroadPayers?: string[];
  /** Changes the owner proposed from this device (transaction hashes): the guardian does not flag them. */
  mine?: string[];
  /** Payments the user already settled (VAT taken back, or kept): their event ids. */
  settled?: string[];
  /** A change of country the owner planned or signed, until it takes effect. */
  move?: PendingMove;
  /** Vaults of earlier countries: they keep their reserves and pay those taxes on their dates. */
  previous?: VaultInfo[];
  /** Set while the app shows an earlier vault: the current one's address. */
  archivedOf?: string;
  /** Payment addresses for selling online (a shop or an x402 API): VAT bps → inbox. */
  shopInboxes?: Record<number, string>;
  /** The business's other wallets: what they receive is income of the same business. */
  wallets?: BusinessWallet[];
  /**
   * The assessment the reserve was set up from: profile, tax year, currency and rule version,
   * and whether its figures were actionable or a provisional figure the user confirmed. A later
   * law change or fix is detected against it; the vault is never changed without the user.
   */
  taxBasis?: {
    binding: TaxBinding;
    /** The parts the service backed (VAT, reserve) and how; a vault from before parts has only `reserveBps`. */
    parts?: ReserveInstruction['parts'];
    /** The owner keeps only the year's tax and its margin, not what the prepayments ask for. */
    less?: boolean;
    blocked?: ReserveInstruction['blocked'];
    rule?: Rule;
    reserveBps?: number;
    request: Record<string, unknown>;
  };
  /** The latest tax profile the user gave (the request assessed), even before a new rule is signed. */
  profile?: Record<string, unknown>;
  /** One payment address per client, each splitting with that client's VAT and withholding. */
  clients?: ClientAddress[];
  /** Public money (a CBDC, a government's digital dollar) the vault was asked to accept, and what it is worth like. */
  publicTokens?: PublicToken[];
}

export interface PublicToken {
  /** Its Stellar Asset Contract. */
  contract: string;
  code: string;
  issuer: string;
  /** Counted with the dollars or the euros. */
  peg: 'usd' | 'eur';
  name?: string;
}

export interface ClientAddress extends ClientProfile {
  id: string;
  name: string;
  inbox: string;
  /** The terms registered in the vault for this address. */
  terms: ClientTerms;
  /** The client's cross-border consumer sales were above the One-Stop Shop threshold when it was made. */
  oss?: boolean;
  createdAt: string;
  /** The last day the VIES check behind a reverse charge counts (none: no proven check). */
  termsValidUntil?: string;
  termsCheckedAt?: string;
}

export interface BusinessWallet {
  address: string;
  label?: string;
}

/**
 * A change of tax residence. Same calendar: the vault takes the new rule on the
 * day (`propose_rule_at`, signed ahead). Another calendar: a new vault, and the
 * same payment address moves to it after the notice (`propose_vault`), signed
 * from `signFrom` so the move lands on the day.
 */
export interface PendingMove {
  packId: string;
  region?: string;
  presetId: string;
  /** The split the plan showed; what is signed is the service's instruction at signing time. */
  rule: Rule;
  /** The tax profile in the new country, assessed again when the move is signed. */
  request?: Record<string, unknown>;
  /** The day the new residence starts, YYYY-MM-DD. */
  date: string;
  kind: 'rule' | 'vault';
  /** Unix seconds (as a string) from which the move can be signed (another calendar). */
  signFrom?: string;
  /** Unix seconds (as a string) when it takes effect, once signed. */
  readyAt?: string;
  newVault?: string;
  /** The vault followed the law's registry before (the move stops it). */
  wasFollowing?: boolean;
  /** The clients' terms in the new country (another calendar: registered in the new vault). */
  clientTerms?: Record<string, ClientTerms>;
  hashes?: string[];
  signedAt?: string;
}

export interface TaxNotice {
  bucket: string;
  fromPeriod: number;
  toPeriod: number;
  /** The due day, YYYY-MM-DD. */
  date: string;
  /** Amount to pay, in token units, as a string. */
  amount?: string;
  /** The tax year it is for (its first day, YYYY-MM-DD). */
  taxYear: string;
  readAt: string;
}

const key = (owner: string) => `kyros.vault.${owner}`;

export function saveVault(v: VaultInfo): void {
  if (v.archivedOf) {
    // An earlier vault is kept inside the current one's record.
    const raw = store.get(key(v.owner));
    if (!raw) return;
    const cur = JSON.parse(raw) as VaultInfo;
    const { archivedOf: _, ...prev } = v;
    cur.previous = (cur.previous ?? []).map((p) => (p.vault === v.vault ? prev : p));
    store.set(key(v.owner), JSON.stringify(cur));
    return;
  }
  store.set(key(v.owner), JSON.stringify(v));
}

/** The latest stored record of this vault (other code may have saved it since `v` was read). */
export function freshVault(v: VaultInfo): VaultInfo {
  if (v.archivedOf) return v;
  const raw = store.get(key(v.owner));
  if (!raw) return v;
  const s = JSON.parse(raw) as VaultInfo;
  return s.vault === v.vault ? s : v;
}

/** The current vault's record (when the app shows an earlier one). */
export function currentVault(v: VaultInfo): VaultInfo | null {
  if (!v.archivedOf) return v;
  const raw = store.get(key(v.owner));
  return raw ? (JSON.parse(raw) as VaultInfo) : null;
}

/** What the user typed for instalments: expenses so far, last year's tax, notified amounts (per tax year or deadline). */
export interface InstalmentInputsStore {
  expenses: Record<string, string>;
  previousYearTax: Record<string, string>;
  notice: Record<string, string>;
}
const inputsKey = (vault: string) => `kyros.instalments.${vault}`;
export function loadInputs(vault: string): InstalmentInputsStore {
  try {
    return { expenses: {}, previousYearTax: {}, notice: {}, ...JSON.parse(store.get(inputsKey(vault)) ?? '{}') };
  } catch {
    return { expenses: {}, previousYearTax: {}, notice: {} };
  }
}
export function saveInputs(vault: string, i: InstalmentInputsStore): void {
  store.set(inputsKey(vault), JSON.stringify(i));
}

/** Remembers a change the owner proposed from here, so the guardian knows it was theirs. */
export function rememberMine(v: VaultInfo, hash: string): string {
  v.mine = [...new Set([...(v.mine ?? []), hash])].slice(-50);
  saveVault(v);
  return hash;
}

const expensesKey = (vault: string) => `kyros.expenses.${vault}`;
/** Expenses the user recorded (expense agent), kept in this browser only. */
export function loadExpenses(vault: string): Expense[] {
  try {
    return JSON.parse(store.get(expensesKey(vault)) ?? '[]') as Expense[];
  } catch {
    return [];
  }
}
export function saveExpenses(vault: string, xs: Expense[]): void {
  store.set(expensesKey(vault), JSON.stringify(xs));
}

export function savedVault(owner: string, deployedAt: string): VaultInfo | null {
  const raw = store.get(key(owner));
  if (!raw) return null;
  const v = JSON.parse(raw) as VaultInfo;
  // A vault from an older testnet deployment (testnet resets) is not shown.
  return v.deployedAt === deployedAt ? v : null;
}

export async function createVault(chain: Chain, wallet: Wallet, plan: Plan, answers: Answers, onStep: (s: string) => void, o: { confirmUpperBound?: boolean; confirmVatConditions?: boolean; confirmProvisionalYear?: number; partial?: boolean } = {}): Promise<VaultInfo> {
  const cfg = chain.cfg;
  // The whole split (VAT and reserve) comes from the service's instruction for this assessment and
  // this owner: verified parts, an upper bound only if the user accepted it, never a provisional one.
  const operation = setupOp(chain, wallet.address);
  const instruction = await reserveInstruction(plan.request, plan.assessment.token, { operation, ...o, ...(plan.chosenReserveBps !== undefined ? { chosenReserveBps: plan.chosenReserveBps } : {}) });
  const confirmed = instruction.rule;
  validateRule(confirmed);
  const fp = chain.feePayer;
  onStep(t('stepFeePayer'));
  await chain.fundFeePayer(wallet, onStep);
  // The vault moves due dates past weekends and the holidays the registry publishes for the country.
  const terms = termsFromPack(plan.pack, plan.setup.presetId, new Date(), { holidayRegistry: cfg.registry || undefined });
  onStep(t('stepVault'));
  // Once, right before signing: the rule deployed is exactly the one the service authorized.
  await verifyInstruction(instruction.token, operation, confirmed);
  const vault = await chain.deployVault({
    owner: wallet.address,
    rule: confirmed,
    taxDestination: taxDestinationFor(cfg, wallet.address),
    // End-to-end test builds add one second of notice, so the public counter on the website leaves their vaults out.
    noticeSecs: BigInt(cfg.noticeSecs) + (import.meta.env.VITE_KYROS_E2E ? 1n : 0n),
    period: terms.period,
    dues: terms.dues,
    tokens: [...chain.dollarTokens, cfg.tokens.eur.contract],
  });
  onStep(t('stepInbox'));
  const inbox = await chain.deployInbox(vault.contractId);
  const info: VaultInfo = {
    vault: vault.contractId,
    inbox: inbox.contractId,
    owner: wallet.address,
    answers,
    rule: confirmed,
    presetId: plan.setup.presetId,
    createdAt: new Date().toISOString(),
    deployedAt: cfg.deployedAt,
    taxBasis: { binding: instruction.binding, parts: instruction.parts, blocked: instruction.blocked, rule: confirmed, request: plan.request, ...(plan.chosenReserveBps !== undefined ? { less: true } : {}) },
    profile: plan.request,
  };
  store.set(key(wallet.address), JSON.stringify(info));
  return info;
}

const UNIT = 10_000_000n;

/** A client (a test account in this browser, with test money) pays `gross` through the Router. */
export async function simulateClientPayment(chain: Chain, vault: string, gross: bigint, reference?: Uint8Array, operation = { payment: newPaymentId(), validUntil: paymentDeadline() }): Promise<string> {
  if (chain.cfg.network === 'mainnet') throw new Error(t('testnetOnly'));
  const client = localKey('test-client');
  const usd = chain.cfg.tokens.usd.contract;
  await chain.ensureAccount(client.publicKey());
  let balance = 0n;
  try {
    balance = await chain.client.balance(usd, client.publicKey());
  } catch {
    balance = 0n;
  }
  if (balance < gross) await chain.faucet(client, '20000');
  const ref = reference ?? globalThis.crypto.getRandomValues(new Uint8Array(32));
  return chain.sendAs(client, chain.client.payOp(chain.cfg.router, { from: client.publicKey(), vault, token: usd, amount: gross, reference: ref, ...operation }));
}

/** Whether the vault's rate already takes off what clients withhold (the service says so): an invoice does not take it off again. */
export const withholdingCounted = (v: VaultInfo) => (v.taxBasis?.parts ?? []).some((p) => p.obligation?.withholdingCounted === true);

/** The reserve of one invoice: the vault's rate, less what this client withholds unless the rate already counts it. */
export const invoiceReserveBps = (reserveBps: number, withholdingRate: number, counted: boolean) => (counted ? reserveBps : Math.max(0, reserveBps - Math.round(withholdingRate * 100)));

/** Registers an expected payment in the vault (owner-signed) and returns its reference. */
export async function expectPayment(chain: Chain, wallet: Wallet, vault: string, req: PaymentRequest, reserveBps: number, bucket: string, counted = false): Promise<{ hash: string; reference: Uint8Array }> {
  const reserve = invoiceReserveBps(reserveBps, req.withholding ? Number(req.withholding.rate) : 0, counted);
  const terms = requestTerms(req, reserve > 0 ? [{ name: bucket, bps: reserve }] : []);
  const reference = requestRef(req);
  const hash = await wallet.signAndSend(chain.client.expectInvoiceOp(vault, reference, terms));
  return { hash, reference };
}

/** What one bucket of one period holds in one token, and when it falls due. */
export interface Held {
  period: number;
  bucket: string;
  token: string;
  /** `usd` (KUSD or Circle's USDC) or `eur`. */
  which: 'usd' | 'eur';
  amount: bigint;
  /** Unix seconds from which it is past its due day and what is left can be released (the vault's own date). */
  dueAt: bigint;
  /** The end of the day to pay by: the legal date (or the notice's) moved the country's way for weekends and holidays. */
  payBy: bigint;
}

export interface Snapshot {
  spendable: { usd: bigint; eur: bigint };
  reserved: { usd: bigint; eur: bigint };
  /** Totals per bucket over every open period. */
  buckets: Record<string, { usd: bigint; eur: bigint }>;
  /** Every non-empty bucket of every period, oldest due first. */
  held: Held[];
  period: number;
  periodKind: PeriodKind | null;
  /** The next tax deadlines from the country's calendar (and the notices read). */
  deadlines: Deadline[];
  /** What each period recorded (income, withholding, income-tax reserve held and paid), dollars and euros together. */
  figures: PeriodFigures[];
  /** Open scheduled payments. */
  scheduled: ScheduledPayment[];
  pack: RulePack | null;
  /**
   * The income-tax buckets of the vault's preset, from the tax engine; null when the engine did
   * not answer: then nothing may be paid from the reserve by that classification.
   */
  incomeBuckets: string[] | null;
  holidays?: HolidayData;
  conversion: Awaited<ReturnType<Chain['client']['conversion']>>;
  pendingConversionAt: bigint | null;
  feed: Awaited<ReturnType<Chain['client']['feed']>>;
  events: VaultEventRow[];
  /** Tax being taken back, applied by itself once the notice has passed. */
  corrections: Correction[];
  /** Who paid each payment address lately (the address for clients abroad, if any; shop and client addresses by inbox). */
  transfers: { general: Transfer[]; abroad: Transfer[]; byInbox: Record<string, Transfer[]> };
  /** Where the net amount goes now (the owner unless changed), and a change waiting for its notice. */
  payout: string | null;
  pendingPayout: { payout: string; readyAt: bigint } | null;
  /** Fixed amounts set aside each period, and a change waiting for its notice. */
  fixed: Fixed[];
  pendingFixed: { fixed: Fixed[]; readyAt: bigint } | null;
  /** How much of each fixed amount the current period has set aside, per token. */
  fixedFilled: Record<string, Record<string, bigint>>;
  /** The tokens the vault accepts now, a new one waiting for its notice, and where tax payments go. */
  acceptedTokens: string[];
  pendingToken: { token: string; readyAt: bigint } | null;
  taxDestination: string | null;
  /** Pending changes the guardian flags (a new destination, rule, adapter, correction, inbox move). */
  guard: GuardAlert[];
  /** The rule the vault applies now (read from the chain). */
  rule: Rule | null;
  /** When each tax of a period falls due, as the vault has it. */
  dues: Dues | null;
}

const configs = new Map<string, { period: PeriodKind; dues: Dues }>();

export async function snapshot(chain: Chain, v: VaultInfo): Promise<Snapshot> {
  const c = chain.client;
  const { eur } = chain.cfg.tokens;
  const safe = async <T,>(f: () => Promise<T>, d: T): Promise<T> => {
    try {
      return await f();
    } catch {
      return d;
    }
  };
  // Dollars can be the test KUSD or Circle's USDC from another chain; the app shows them together.
  const dollars = [...chain.dollarTokens, ...publicOf(v, 'usd')];
  const euros = publicOf(v, 'eur');
  const none = { held: 0n, liquid: 0n, invested: 0n, surplus: 0n };
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
  // The country's rules are local files: they load while the network is read.
  const packP = safe(() => loadPack(v.answers.packId), null);
  const holidaysP = safe(() => loadHolidays(v.answers.packId), undefined);
  // Everything that does not depend on another read goes out at once.
  // The configuration is read every time: the rule changes when a proposal takes effect.
  const [live, sUsds, sEurs, pUsds, pEurs, period] = await Promise.all([
    safe(() => c.config(v.vault), null),
    Promise.all(dollars.map((d) => safe(() => c.balance(d, v.owner), 0n))),
    Promise.all([eur.contract, ...euros].map((d) => safe(() => c.balance(d, v.owner), 0n))),
    Promise.all(dollars.map((d) => safe(() => c.position(v.vault, d), none))),
    Promise.all([eur.contract, ...euros].map((d) => safe(() => c.position(v.vault, d), none))),
    safe(() => c.currentPeriod(v.vault), 0),
  ]);
  if (live) configs.set(v.vault, { period: live.period, dues: live.dues });
  const conf = configs.get(v.vault) ?? null;
  const sEur = sum(sEurs);
  const pEur = { held: sum(pEurs.map((p) => p.held)) };
  // Every period since the vault was created can still hold reserve (the income tax is due long after).
  const first = conf ? periodOf(conf.period, BigInt(Math.floor(new Date(v.createdAt).getTime() / 1000))) : period;
  const ids: number[] = [];
  for (let id = Math.max(first, period - 40); id <= period; id++) ids.push(id);
  const tokens: [string, 'usd' | 'eur'][] = [...dollars.map((d): [string, 'usd'] => [d, 'usd']), ...[eur.contract, ...euros].map((d): [string, 'eur'] => [d, 'eur'])];
  const states = await Promise.all(ids.flatMap((id) => tokens.map(([tk, which]) => safe(async () => ({ id, tk, which, p: await c.period(v.vault, id, tk) }), null))));
  const [pack, holidays] = await Promise.all([packP, holidaysP]);
  const workdays = pack?.calendar.workdays;
  const engineBuckets: string[] | null = pack && v.presetId ? await safe(() => incomeTaxBuckets(pack, v.presetId), null as string[] | null) : [];
  const incomeBuckets = engineBuckets ?? [];
  const notice = (bucket: string, id: number) => (v.notices ?? []).find((n) => n.bucket === bucket && n.fromPeriod <= id && id <= n.toPeriod);
  const held: Held[] = [];
  const buckets: Snapshot['buckets'] = {};
  const figs = new Map<number, PeriodFigures>();
  for (const st of states) {
    if (!st) continue;
    const f = figs.get(st.id) ?? { id: st.id, income: 0n, withheld: 0n, incomeHeld: 0n, incomePaid: 0n };
    f.income += st.p.income;
    f.withheld += st.p.withheld;
    for (const [b, x] of Object.entries(st.p.paidBuckets)) if (b !== 'vat' && (incomeBuckets.length === 0 || incomeBuckets.includes(b))) f.incomePaid += x;
    figs.set(st.id, f);
    for (const [bucket, amount] of Object.entries(st.p.buckets)) {
      if (amount <= 0n) continue;
      if (bucket !== 'vat' && (incomeBuckets.length === 0 || incomeBuckets.includes(bucket))) f.incomeHeld += amount;
      const n = notice(bucket, st.id);
      const legal = n ? (daysFromCivil(BigInt(n.date.slice(0, 4)), Number(n.date.slice(5, 7)), Number(n.date.slice(8))) + 1n) * 86_400n : conf ? dueAt(conf.period, st.id, dueOf(conf.dues, bucket)) : 0n;
      held.push({ period: st.id, bucket, token: st.tk, which: st.which, amount, dueAt: legal, payBy: legal ? payBy(legal, workdays, holidays) : 0n });
      (buckets[bucket] ??= { usd: 0n, eur: 0n })[st.which] += amount;
    }
  }
  // The vault's own date for each bucket (weekends, the registry's holidays and any notice applied on-chain).
  const locks = new Map<string, bigint>();
  await Promise.all(
    [...new Set(held.map((h) => `${h.period}|${h.bucket}`))].map(async (k) => {
      const [id, b] = k.split('|');
      const at = await safe(() => c.bucketDueDate(v.vault, Number(id), b), 0n);
      if (at) locks.set(k, at);
    }),
  );
  for (const h of held) h.dueAt = locks.get(`${h.period}|${h.bucket}`) ?? h.dueAt;
  held.sort((a, b) => (a.payBy < b.payBy ? -1 : a.payBy > b.payBy ? 1 : a.period - b.period));
  const fromNotices: Deadline[] = (v.notices ?? [])
    .filter((n) => n.date >= new Date().toISOString().slice(0, 10))
    .map((n) => {
      const legal = (daysFromCivil(BigInt(n.date.slice(0, 4)), Number(n.date.slice(5, 7)), Number(n.date.slice(8))) + 1n) * 86_400n;
      return { date: dayString(payBy(legal, workdays, holidays)), legal: n.date, lock: n.date, kind: 'income' as const, bucket: n.bucket, amount: { kind: 'notice' as const }, what: t('noticeDeadline', { year: n.taxYear.slice(0, 4) }) };
    });
  const deadlines = pack && v.presetId
    ? safe(async () => [...(await upcomingDeadlines(pack, v.presetId, new Date(), 400, holidays)), ...fromNotices].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), [] as Deadline[])
    : Promise.resolve([] as Deadline[]);
  const scheduled = safe(() => c.scheduledPayments(v.vault), [] as ScheduledPayment[]);
  const [conversion, pending, feed, dl, sch] = await Promise.all([
    safe(() => c.conversion(v.vault), null),
    safe(async () => {
      const n = scValToNative(await c.read(v.vault, 'pending_conversion')) as { ready_at: bigint } | null | undefined;
      return n ? BigInt(n.ready_at) : null;
    }, null),
    safe(() => c.feed(v.vault), null),
    deadlines,
    scheduled,
  ]);
  const latest = await safe(() => chain.server.getLatestLedger(), { sequence: 0 } as { sequence: number });
  const since = Math.max(latest.sequence - 17_000, 1);
  const allTokens = [...dollars, eur.contract, ...euros];
  const otherInboxes = [...Object.values(v.shopInboxes ?? {}), ...(v.clients ?? []).map((x) => x.inbox)];
  const [events, guardRows, corrections, general, abroad, moves, others, pendingPayout, pendingFixed, pendingToken] = await Promise.all([
    safe(() => vaultEvents(chain.server, v.vault, since), []),
    // Proposals asked for by topic: on a busy vault they would be lost among the payments.
    safe(() => vaultEvents(chain.server, v.vault, since, { kinds: GUARD_EVENT_KINDS }), []),
    safe(() => c.corrections(v.vault), [] as Correction[]),
    safe(() => transfersInto(chain.server, allTokens, v.inbox, since), [] as Transfer[]),
    v.abroadInbox ? safe(() => transfersInto(chain.server, allTokens, v.abroadInbox!, since), [] as Transfer[]) : Promise.resolve([] as Transfer[]),
    safe(() => inboxMoves(chain.server, v.inbox, since), []),
    Promise.all(otherInboxes.map(async (i) => [i, await safe(() => transfersInto(chain.server, allTokens, i, since), [] as Transfer[])] as const)),
    safe(() => c.pendingPayout(v.vault), null),
    safe(() => c.pendingFixed(v.vault), null),
    safe(() => c.pendingToken(v.vault), null),
  ]);
  const fixedFilled: Snapshot['fixedFilled'] = {};
  for (const st of states) if (st && st.id === period && Object.keys(st.p.fixed ?? {}).length) fixedFilled[st.tk] = st.p.fixed;
  // The guardian: anything pending that the owner did not propose from here, or that goes somewhere unknown.
  const known = new Set([...(chain.cfg.taxAccount ? [chain.cfg.taxAccount] : []), ...(v.owner ? [v.owner] : []), ...(chain.cfg.conversion ? [chain.cfg.conversion.swapper] : [])]);
  const guard = guardAlerts(guardRows, moves, {
    now: BigInt(Math.floor(Date.now() / 1000)),
    mine: new Set(v.mine ?? []),
    known,
    currentReserveBps: v.rule.buckets.reduce((a, b) => a + b.bps, 0),
    openCorrections: new Set(corrections.map((x) => x.id)),
  });
  return {
    spendable: { usd: sum(sUsds), eur: sEur },
    reserved: { usd: sum(pUsds.map((p) => p.held)), eur: pEur.held },
    buckets,
    held,
    period,
    periodKind: conf?.period ?? null,
    deadlines: dl,
    figures: [...figs.values()].sort((a, b) => a.id - b.id),
    scheduled: sch,
    pack,
    incomeBuckets: engineBuckets,
    holidays,
    conversion,
    pendingConversionAt: pending,
    feed,
    events: events.reverse(),
    corrections,
    transfers: { general, abroad, byInbox: Object.fromEntries(others) },
    payout: live?.payout ?? null,
    pendingPayout,
    fixed: live?.fixed ?? [],
    pendingFixed,
    fixedFilled,
    acceptedTokens: live?.tokens ?? [],
    pendingToken,
    taxDestination: live?.taxDestination ?? null,
    guard,
    rule: live?.rule ?? null,
    dues: conf?.dues ?? null,
  };
}

/** Owner: pays `amount` of one bucket of one period to the tax destination. */
export function payBucket(chain: Chain, wallet: Wallet, v: VaultInfo, h: Pick<Held, 'period' | 'token' | 'bucket'>, amount: bigint): Promise<string> {
  return wallet.signAndSend(chain.client.payTaxOp(v.vault, { period: h.period, token: h.token, bucket: h.bucket, amount }));
}

/** The periods of the tax year that starts on `start` (Unix seconds) for a vault's period kind. */
export function taxYearPeriods(kind: PeriodKind, pack: RulePack, start: bigint): { from: number; to: number } {
  const end = taxYearStart(pack.calendar.fiscalYearStart, start + 86_400n, 1);
  const from = periodOf(kind, start);
  let to = from;
  while (periodEnd(kind, to + 1) <= end && to - from < 23) to++;
  // A period that starts before the year (fiscal years not aligned with periods) is left out.
  return { from: periodStart(kind, from) < start ? from + 1 : from, to };
}

/**
 * Owner: sets the due date of the income-tax buckets for a tax year from the
 * tax office's notice (`set_due`), and remembers the notice in this browser.
 */
export async function applyNotice(chain: Chain, wallet: Wallet, v: VaultInfo, kind: PeriodKind, pack: RulePack, n: { date: string; amount?: bigint; taxYearStart: bigint }, onStep: (s: string) => void): Promise<string[]> {
  const { from, to } = taxYearPeriods(kind, pack, n.taxYearStart);
  const day = Number(daysFromCivil(BigInt(n.date.slice(0, 4)), Number(n.date.slice(5, 7)), Number(n.date.slice(8))));
  const hashes: string[] = [];
  const names = await incomeTaxBuckets(pack, v.presetId);
  for (const bucket of names) {
    onStep(t('settingDue', { what: bucket }));
    hashes.push(await wallet.signAndSend(chain.client.setDueOp(v.vault, { bucket, fromPeriod: from, toPeriod: to, day })));
  }
  const taxYear = dayString(n.taxYearStart + 86_400n);
  const kept = (v.notices ?? []).filter((x) => x.taxYear !== taxYear);
  v.notices = [...kept, ...names.map((bucket) => ({ bucket, fromPeriod: from, toPeriod: to, date: n.date, amount: n.amount?.toString(), taxYear, readAt: new Date().toISOString() }))];
  saveVault(v);
  return hashes;
}

/** Owner: schedules a payment to the tax destination that runs by itself on `at`. */
export function schedulePayment(chain: Chain, wallet: Wallet, v: VaultInfo, at: bigint, items: ScheduledItem[]): Promise<string> {
  return wallet.signAndSend(chain.client.scheduleOp(v.vault, { at, payments: items, to: taxDestinationFor(chain.cfg, wallet.address) }));
}

export function cancelScheduled(chain: Chain, wallet: Wallet, v: VaultInfo, id: number): Promise<string> {
  return wallet.signAndSend(chain.client.cancelScheduledOp(v.vault, id));
}

/** Anyone (here, this browser's fee payer): runs the scheduled payments whose date has come. */
export async function runDueScheduled(chain: Chain, s: Snapshot, v: VaultInfo): Promise<number> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  let n = 0;
  for (const p of s.scheduled.filter((x) => x.at <= now)) {
    await chain.sendAs(chain.feePayer, chain.client.runScheduledOp(v.vault, p.id));
    n++;
  }
  return n;
}

/** The text of a notice the user picked: a PDF (its text layer) or a text/email file. */
export async function noticeText(file: File): Promise<string> {
  if (!/pdf/i.test(file.type) && !file.name.toLowerCase().endsWith('.pdf')) return file.text();
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 12); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    parts.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  return parts.join('\n');
}

/** Owner: returns to the wallet what is left in the buckets of a period that are past their due date. */
export function releaseDue(chain: Chain, wallet: Wallet, v: VaultInfo, h: Pick<Held, 'period' | 'token'>): Promise<string> {
  return wallet.signAndSend(chain.client.releaseOp(v.vault, h.period, h.token));
}

/** Owner: keep the reserve in euros, through the deployment's swapper and Reflector's fiat oracle. */
export async function proposeEuroReserve(chain: Chain, wallet: Wallet, v: VaultInfo): Promise<string> {
  const conv = chain.cfg.conversion;
  if (!conv) throw new Error(t('errNoConversion'));
  const hash = await wallet.signAndSend(
    chain.client.proposeConversionOp(v.vault, {
      fromToken: chain.cfg.tokens.usd.contract,
      toToken: chain.cfg.tokens.eur.contract,
      swapper: conv.swapper,
      oracle: conv.oracle,
      fromPrice: { other: 'USD' },
      toPrice: { other: 'EUR' },
      maxSlippageBps: 100,
      // Testnet's oracle updates less often than mainnet's.
      maxAgeSecs: 86_400n,
    }),
  );
  return rememberMine(v, hash);
}

/** Anyone (here, the fee payer): swap the period's dollar reserve into euros. */
export function convertNow(chain: Chain, v: VaultInfo, period: number): Promise<string> {
  return chain.sendAs(chain.feePayer, chain.client.convertOp(v.vault, period));
}

/** Owner: follow the on-chain registry for the country's standard VAT. */
export function followLaw(chain: Chain, wallet: Wallet, v: VaultInfo, country: string): Promise<string> {
  return wallet.signAndSend(chain.client.followOp(v.vault, { registry: chain.cfg.registry, country, rate: 'standard', maxBps: 3000 }));
}

export function units(x: bigint): number {
  return Number(x) / Number(UNIT);
}

export const money = (x: bigint, cur: '€' | 'USDC' | 'EURC' | '' = '') =>
  `${fmtNumber(units(x), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ''}`;

export { Keypair };

// ---- Paying from another chain (Circle's CCTP) ----

/** A burn sent on another chain whose payment into the vault has not been made yet. */
export interface PendingCrossChain {
  vault: string;
  sourceDomain: number;
  chainName: string;
  burnTx: string;
  explorer: string;
}

const PENDING = 'kyros.cctp.pending';

export function pendingCrossChain(): PendingCrossChain | null {
  const raw = store.get(PENDING);
  try {
    return raw ? (JSON.parse(raw) as PendingCrossChain) : null;
  } catch {
    return null;
  }
}

/**
 * The client pays `amount` (Stellar units) into `vault` from an EVM chain:
 * their wallet approves and burns USDC there; once Circle attests the burn,
 * this browser's fee payer submits the mint-and-pay on Stellar.
 */
export async function payFromOtherChain(
  chain: Chain,
  evm: EvmWallet,
  from: EvmChain,
  p: { vault: string; reference?: Uint8Array; amount: bigint },
  onStep: (s: string) => void,
): Promise<{ burnTx: string; stellarTx: string }> {
  const cctp = chain.cfg.cctp;
  if (!cctp) throw new Error(t('noCrossChain'));
  // Asked before anything is burned: the mint on Stellar needs somebody to pay its fee.
  if (!(await chain.canPayFees())) throw new Error(t('xcNoFees'));
  onStep(t('xcSwitching', { chain: from.name }));
  await evm.useChain(from);
  const feeBps = await fastFeeBps(chain.cfg.network, from.domain);
  const calls = burnCalls(from, { receiver: cctp.receiver, vault: p.vault, reference: p.reference, amount: p.amount, feeBps, fast: true });
  const balance = await evm.read(from.usdc, balanceOfData(evm.address));
  if (balance < calls.amount) throw new Error(t(chain.cfg.network === 'mainnet' ? 'xcNoUsdcMainnet' : 'xcNoUsdc', { need: formatUnits6(calls.amount), have: formatUnits6(balance), chain: from.name }));
  if ((await evm.read(from.usdc, allowanceData(evm.address, from.tokenMessenger))) < calls.amount) {
    onStep(t('xcApprove'));
    await evm.send(calls.approve.to, calls.approve.data);
  }
  onStep(t('xcBurn'));
  const burnTx = await evm.send(calls.burn.to, calls.burn.data);
  const pending: PendingCrossChain = { vault: p.vault, sourceDomain: from.domain, chainName: from.name, burnTx, explorer: `${from.explorer}/tx/${burnTx}` };
  store.set(PENDING, JSON.stringify(pending));
  const stellarTx = await finishCrossChain(chain, pending, onStep);
  return { burnTx, stellarTx };
}

/** Waits for Circle's attestation of a burn and pays it into the vault. Safe to repeat. */
export async function finishCrossChain(chain: Chain, p: PendingCrossChain, onStep: (s: string) => void): Promise<string> {
  const cctp = chain.cfg.cctp;
  if (!cctp) throw new Error(t('noCrossChain'));
  onStep(t('xcAttest'));
  const a = await fetchAttestation(chain.cfg.network, p.sourceDomain, p.burnTx, { timeoutMs: 20 * 60_000, onWait: () => onStep(t('xcAttest')) });
  onStep(t('xcMint'));
  await chain.ensureAccount(chain.feePayer.publicKey());
  const hash = await chain.sendAs(chain.feePayer, mintAndPayOp(cctp.receiver, a));
  store.set(PENDING, '');
  return hash;
}

export const formatUnits6 = (x: bigint) => fmtNumber(Number(x) / 1e6, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Splits whatever has arrived at the user's payment address (the inbox):
 * anyone may call `sweep`, so this browser's fee payer does it as soon as
 * the app sees a balance there. Returns how many tokens were swept.
 */
export async function sweepInbox(chain: Chain, v: VaultInfo): Promise<number> {
  let n = 0;
  for (const inbox of [v.inbox, v.abroadInbox, ...Object.values(v.shopInboxes ?? {}), ...(v.clients ?? []).map((c) => c.inbox)].filter((x): x is string => !!x))
    for (const token of [...chain.dollarTokens, chain.cfg.tokens.eur.contract, ...(v.publicTokens ?? []).map((p) => p.contract)]) {
      let bal = 0n;
      try {
        bal = await chain.client.balance(token, inbox);
      } catch {
        continue;
      }
      if (bal <= 0n) continue;
      await chain.sendAs(chain.feePayer, chain.client.sweepOp(inbox, token));
      n++;
    }
  return n;
}

// ---- Clients abroad ----
//
// The chain does not say where a payer is. So the user has two payment
// addresses: the usual one (VAT reserved, the safe side) and one for clients
// abroad (no VAT), made the first time it is needed. Wallets that pay the
// second one are remembered; if one of them later pays the usual address, the
// app offers to take that VAT back (a correction that applies by itself after
// the vault's notice) and registers the wallet's terms in the vault, so its
// payments through a link or from another chain split right from then on.

/** Makes the address for clients abroad: a second inbox (fee payer) whose payments the vault books without VAT (owner signs). */
/**
 * The address for clients abroad splits with no VAT: that is right only for the supplies the
 * service says so (a business in another EU state, exports, services outside the scope), on
 * facts the owner confirms. The service gives the treatment and its conditions; nothing is
 * assumed from "abroad".
 */
async function confirmAbroad(v: VaultInfo, confirmVat: ConfirmVat = confirmVatDialog): Promise<void> {
  const pack = await loadPack(v.answers.packId);
  const s = await serviceClientTerms(pack, v.rule, { country: pack.country === 'DE' ? 'FR' : 'DE', business: true }, supplyOf(v));
  if (s.vatBps !== 0) throw new Error(`${t('clientVatUndecided')}: ${s.missing.join('; ') || s.treatment}`);
  if (!(await confirmVat(s.treatment, [...s.conditions, t('abroadOnlyThese')]))) throw new Error(t('vatConditionsTitle'));
}

export async function ensureAbroadInbox(chain: Chain, wallet: Wallet, v: VaultInfo, onStep: (s: string) => void): Promise<VaultInfo> {
  if (v.abroadInbox) return v;
  await confirmAbroad(v);
  const cfg = chain.cfg;
  onStep(t('stepInbox'));
  await chain.fundFeePayer(wallet, onStep);
  const inbox = await chain.deployInbox(v.vault);
  onStep(t('abroadSigning'));
  await wallet.signAndSend(chain.client.expectPayerOp(v.vault, inbox.contractId, abroadTerms(v.rule)));
  const next = { ...v, abroadInbox: inbox.contractId };
  saveVault(next);
  return next;
}

/** A payment from a wallet known to be abroad that came in with VAT reserved. */
export interface AbroadSuspect {
  id: string;
  from: string;
  token: string;
  period: number;
  gross: bigint;
  /** The VAT reserved for it that can still be taken back (at most what the bucket holds). */
  vat: bigint;
  at: string;
}

/** Remembers the wallets that paid the address for clients abroad. Returns whether anything changed. */
export function learnAbroadPayers(v: VaultInfo, s: Snapshot): boolean {
  const known = new Set(v.abroadPayers ?? []);
  const before = known.size;
  for (const x of s.transfers.abroad) known.add(x.from);
  if (known.size === before) return false;
  v.abroadPayers = [...known];
  saveVault(v);
  return true;
}

/** Payments from wallets known to be abroad that reserved VAT, not yet settled. */
export function abroadSuspects(v: VaultInfo, s: Snapshot): AbroadSuspect[] {
  const abroad = new Set([...(v.abroadPayers ?? []), ...s.transfers.abroad.map((x) => x.from)]);
  const settled = new Set(v.settled ?? []);
  if (!abroad.size || !s.periodKind || v.rule.vatBps === 0) return [];
  const kind = s.periodKind;
  const out: AbroadSuspect[] = [];
  // Held VAT left per period and token, so two suspects never ask for more than there is.
  const left = new Map<string, bigint>();
  for (const h of s.held) if (h.bucket === 'vat') left.set(`${h.period}|${h.token}`, (left.get(`${h.period}|${h.token}`) ?? 0n) + h.amount);
  for (const c of s.corrections) if (c.bucket === 'vat') left.set(`${c.period}|${c.token}`, (left.get(`${c.period}|${c.token}`) ?? 0n) - c.amount);
  const take = (id: string, from: string, token: string, period: number, gross: bigint, vat: bigint, at: string) => {
    if (settled.has(id) || vat <= 0n) return;
    const k = `${period}|${token}`;
    const avail = left.get(k) ?? 0n;
    const amount = vat < avail ? vat : avail;
    if (amount <= 0n) return;
    left.set(k, avail - amount);
    out.push({ id, from, token, period, gross, vat: amount, at });
  };
  // Sent straight to the usual address (the inbox splits it by the vault's rule).
  for (const x of s.transfers.general)
    if (abroad.has(x.from)) take(x.id, x.from, x.token, periodOf(kind, BigInt(Math.floor(new Date(x.closedAt).getTime() / 1000))), x.amount, split(v.rule, x.amount).vat, x.closedAt);
  // Paid through a link or the Router from that wallet.
  for (const e of s.events)
    if (e.kind === 'received' && e.from && abroad.has(e.from) && e.token && e.period !== undefined)
      take(`${e.txHash}:${e.from}`, e.from, e.token, e.period, e.gross ?? 0n, e.vat ?? 0n, e.closedAt);
  return out;
}

function settle(v: VaultInfo, id: string): void {
  v.settled = [...new Set([...(v.settled ?? []), id])].slice(-200);
  saveVault(v);
}

/** Owner: takes a suspect's VAT back (after the notice) and books that wallet's next payments without VAT. */
export async function reclaimAbroadVat(chain: Chain, wallet: Wallet, v: VaultInfo, x: AbroadSuspect, onStep: (s: string) => void): Promise<void> {
  // Taking VAT back from the reserve is right only if that payment really carried no VAT.
  await confirmAbroad(v);
  onStep(t('reclaiming'));
  rememberMine(v, await wallet.signAndSend(chain.client.proposeCorrectionOp(v.vault, { period: x.period, token: x.token, bucket: 'vat', amount: x.vat })));
  settle(v, x.id);
  let known = null;
  try {
    known = await chain.client.payerTerms(v.vault, x.from);
  } catch {
    known = null;
  }
  if (!known) {
    onStep(t('rememberClient'));
    await wallet.signAndSend(chain.client.expectPayerOp(v.vault, x.from, abroadTerms(v.rule)));
  }
  v.abroadPayers = [...new Set([...(v.abroadPayers ?? []), x.from])];
  saveVault(v);
}

/** The user says this payment did owe VAT: keep it, and stop treating that wallet as abroad. */
export function keepVat(v: VaultInfo, x: AbroadSuspect): void {
  v.abroadPayers = (v.abroadPayers ?? []).filter((a) => a !== x.from);
  settle(v, x.id);
}

/** Anyone (here, this browser's fee payer): applies the corrections whose notice has passed. */
export async function applyReadyCorrections(chain: Chain, s: Snapshot, v: VaultInfo): Promise<number> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  let n = 0;
  for (const c of s.corrections.filter((x) => x.readyAt <= now)) {
    await chain.sendAs(chain.feePayer, chain.client.applyCorrectionOp(v.vault, c.id));
    n++;
  }
  return n;
}

export function cancelCorrection(chain: Chain, wallet: Wallet, v: VaultInfo, id: number): Promise<string> {
  return wallet.signAndSend(chain.client.cancelCorrectionOp(v.vault, id));
}

// ---- Changing country ----

const sameRule = (a: Rule, b: Rule) => a.vatBps === b.vatBps && JSON.stringify(a.buckets.map((x) => [x.name, x.bps])) === JSON.stringify(b.buckets.map((x) => [x.name, x.bps]));
const nowSecs = () => BigInt(Math.floor(Date.now() / 1000));
const dayStart = (d: string) => BigInt(Math.floor(Date.parse(`${d}T00:00:00Z`) / 1000));

/**
 * What of a vault's profile still holds in another country: the activity and its figures. The
 * household, regime, withholdings and payments belong to the old country's tax and are asked again.
 */
function portableProfile(v: VaultInfo): Record<string, unknown> {
  const p = v.profile ?? v.taxBasis?.request ?? {};
  const keep = ['activity', 'client', 'revenue', 'expenses'];
  return Object.fromEntries(Object.entries(p).filter(([k]) => keep.includes(k)));
}

/** The vault's calendar as `scheduleMove` takes it. */
function calendarPeriod(k: PeriodKind): CalendarPeriod | 'Seconds' {
  return k.kind === 'Months' ? (`Months${k.months}` as CalendarPeriod) : k.kind;
}

/** What a move to `pack` on `date` means for this vault: the new rule and preset, and how it is done. */
export async function planMove(chain: Chain, v: VaultInfo, s: Snapshot, pack: RulePack, region: string | undefined, date: string, answersThere: Record<string, unknown> = {}): Promise<{ move: PendingMove; schedule: MoveSchedule; plan: Plan }> {
  const answers: Answers = { ...v.answers, packId: pack.id, region, profile: { ...portableProfile(v), ...answersThere } };
  // What the service can back in the new country for this owner; signing asks again.
  const plan = await makePlan(pack, answers, chain, v.owner);
  const conf = s.periodKind && s.dues ? { period: s.periodKind, dues: s.dues } : await chain.client.config(v.vault);
  const schedule = await scheduleMove(
    { period: calendarPeriod(conf.period), dues: conf.dues, following: !!s.feed, noticeSecs: BigInt(chain.cfg.noticeSecs) },
    { pack, presetId: plan.setup.presetId, reserves: (plan.preview?.rule ?? plan.rule).buckets },
    date,
  );
  const rule = schedule.plan.rule;
  const move: PendingMove = {
    packId: pack.id,
    region,
    presetId: plan.setup.presetId,
    rule,
    date,
    kind: schedule.plan.sameVault ? 'rule' : 'vault',
    // Another calendar: the payment address moves a notice after it is signed, so it is signed a notice before the day.
    ...(schedule.plan.sameVault ? {} : { signFrom: String(dayStart(date) - BigInt(chain.cfg.noticeSecs)) }),
    wasFollowing: !!s.feed,
    request: plan.request,
  };
  return { move, schedule, plan: { ...plan, rule } };
}

/** Whether the move can be signed now (another calendar: only from the notice before the day). */
export function canSignMove(m: PendingMove): boolean {
  return m.kind === 'rule' || BigInt(m.signFrom ?? '0') <= nowSecs();
}

/** Owner: signs the move. Same calendar: the rule for the day. Another calendar: a new vault and the payment address moving to it. */
export async function signMove(chain: Chain, wallet: Wallet, v: VaultInfo, move: PendingMove, onStep: (s: string) => void, confirmUpper: ConfirmUpper = confirmUpperDialog, o: { partial?: boolean } & ChangeDecisions = {}): Promise<VaultInfo> {
  let m = move;
  const hashes: string[] = [];
  const c = chain.client;
  // The split in the new country comes from the service now, for this vault (same calendar) or
  // for a new vault of this owner (another calendar): never the rule kept from the plan.
  const request = m.request ?? (v.profile || v.taxBasis ? { ...portableProfile(v), jurisdiction: m.packId, region: m.region, presetId: m.presetId } : undefined);
  if (!request) throw new Error(t('profileNeeded'));
  const operation: TaxOperation = m.kind === 'rule' ? { kind: 'rule-update', network: networkOf(chain), owner: wallet.address, vault: v.vault, current: v.rule } : setupOp(chain, wallet.address);
  const instruction = await changeInstruction(request, operation, confirmUpper, o);
  validateRule(instruction.rule);
  m = { ...m, rule: instruction.rule };
  await verifyInstruction(instruction.token, operation, instruction.rule);
  const next: VaultInfo = { ...v, move: { ...m }, profile: request, taxBasis: { binding: instruction.binding, parts: instruction.parts, blocked: instruction.blocked, rule: instruction.rule, request } };
  if (m.kind === 'rule') {
    if (m.wasFollowing) {
      onStep(t('moveStepUnfollow'));
      hashes.push(await wallet.signAndSend(c.unfollowOp(v.vault)));
    }
    onStep(t('moveStepRule'));
    hashes.push(rememberMine(next, await wallet.signAndSend(c.proposeRuleAtOp(v.vault, m.rule, dayStart(m.date)))));
    const at = dayStart(m.date);
    const earliest = nowSecs() + BigInt(chain.cfg.noticeSecs);
    next.move = { ...m, readyAt: String(at > earliest ? at : earliest), hashes, signedAt: new Date().toISOString() };
  } else {
    const pack = await loadPack(m.packId);
    const cfg = chain.cfg;
    const fp = chain.feePayer;
    onStep(t('stepFeePayer'));
    await chain.fundFeePayer(wallet, onStep);
    onStep(t('moveStepVault'));
    const terms = termsFromPack(pack, m.presetId, new Date(`${m.date}T00:00:00Z`), { holidayRegistry: cfg.registry || undefined });
    const nv = await chain.deployVault({
      owner: wallet.address,
      rule: m.rule,
      taxDestination: taxDestinationFor(cfg, wallet.address),
      noticeSecs: BigInt(cfg.noticeSecs),
      period: terms.period,
      dues: terms.dues,
      // The public money the old vault took comes along (issuer authorization permitting).
      tokens: [...chain.dollarTokens, cfg.tokens.eur.contract, ...(v.publicTokens ?? []).map((p) => p.contract)].slice(0, 8),
    });
    if (v.abroadInbox) {
      // The address for clients abroad keeps booking without VAT in the new vault.
      onStep(t('abroadSigning'));
      hashes.push(await wallet.signAndSend(c.expectPayerOp(nv.contractId, v.abroadInbox, abroadTerms(m.rule))));
    }
    // The addresses for selling online keep their VAT rate in the new vault.
    for (const [bps, inbox] of Object.entries(v.shopInboxes ?? {})) hashes.push(await wallet.signAndSend(shopInboxTermsOp(c, nv.contractId, inbox, Number(bps), m.rule)));
    // Each client's address splits with that client's VAT in the new country.
    const byClient: Record<string, ClientTerms> = {};
    for (const cl of v.clients ?? []) {
      byClient[cl.id] = onChainTerms(await clientTermsFor(pack, m.rule, v, cl));
      hashes.push(await wallet.signAndSend(clientTermsOp(c, nv.contractId, cl.inbox, byClient[cl.id])));
    }
    m = { ...m, clientTerms: byClient };
    onStep(t('moveStepInbox'));
    hashes.push(rememberMine(next, await wallet.signAndSend(c.proposeVaultOp(v.inbox, nv.contractId))));
    if (v.abroadInbox) hashes.push(rememberMine(next, await wallet.signAndSend(c.proposeVaultOp(v.abroadInbox, nv.contractId))));
    for (const inbox of Object.values(v.shopInboxes ?? {})) hashes.push(rememberMine(next, await wallet.signAndSend(c.proposeVaultOp(inbox, nv.contractId))));
    for (const cl of v.clients ?? []) hashes.push(rememberMine(next, await wallet.signAndSend(c.proposeVaultOp(cl.inbox, nv.contractId))));
    next.move = { ...m, newVault: nv.contractId, readyAt: String(nowSecs() + BigInt(cfg.noticeSecs)), hashes, signedAt: new Date().toISOString() };
  }
  saveVault(next);
  return next;
}

/** Saves a move that cannot be signed yet (another calendar, before the notice). */
export function keepMove(v: VaultInfo, m: PendingMove): VaultInfo {
  const next = { ...v, move: m };
  saveVault(next);
  return next;
}

/** Owner: withdraws a move before it takes effect (or forgets one not signed yet). */
export async function cancelMove(chain: Chain, wallet: Wallet, v: VaultInfo): Promise<VaultInfo> {
  const m = v.move;
  if (m?.signedAt) {
    if (m.kind === 'rule') await wallet.signAndSend(chain.client.cancelChangeOp(v.vault));
    else {
      await wallet.signAndSend(chain.client.cancelMoveOp(v.inbox));
      if (v.abroadInbox) await wallet.signAndSend(chain.client.cancelMoveOp(v.abroadInbox));
      for (const inbox of Object.values(v.shopInboxes ?? {})) await wallet.signAndSend(chain.client.cancelMoveOp(inbox));
      for (const cl of v.clients ?? []) await wallet.signAndSend(chain.client.cancelMoveOp(cl.inbox));
    }
  }
  const next = { ...v };
  delete next.move;
  saveVault(next);
  return next;
}

/**
 * Once a signed move has taken effect on chain, the app switches to it:
 * the new rule and country, or the new vault (the earlier one is kept, with
 * its reserves, under `previous`). Returns null while it has not.
 */
export async function finishMove(chain: Chain, v: VaultInfo, s: Snapshot): Promise<VaultInfo | null> {
  const m = v.move;
  if (!m?.signedAt || v.archivedOf || BigInt(m.readyAt ?? '0') > nowSecs()) return null;
  const answers = { ...v.answers, packId: m.packId, region: m.region };
  if (m.kind === 'rule') {
    if (!s.rule || !sameRule(s.rule, m.rule)) {
      console.info('[move] the vault does not apply the new rule yet');
      return null;
    }
    const next: VaultInfo = { ...v, answers, presetId: m.presetId, rule: m.rule };
    delete next.move;
    saveVault(next);
    return next;
  }
  const now = m.newVault ? await chain.client.inboxVault(v.inbox) : '';
  if (!m.newVault || now !== m.newVault) {
    console.info('[move] the payment address still pays into', now, 'not yet', m.newVault);
    return null;
  }
  const { previous = [], move: _m, ...old } = v;
  const next: VaultInfo = {
    vault: m.newVault,
    inbox: v.inbox,
    abroadInbox: v.abroadInbox,
    abroadPayers: v.abroadPayers,
    shopInboxes: v.shopInboxes,
    wallets: v.wallets,
    clients: (v.clients ?? []).map((cl) => ({ ...cl, terms: m.clientTerms?.[cl.id] ?? cl.terms })),
    owner: v.owner,
    answers,
    rule: m.rule,
    presetId: m.presetId,
    createdAt: new Date().toISOString(),
    deployedAt: v.deployedAt,
    mine: v.mine,
    previous: [{ ...old }, ...previous],
  };
  saveVault(next);
  return next;
}

/** The app shows an earlier vault (to pay its taxes and release what is left). */
export function viewPrevious(current: VaultInfo, prev: VaultInfo): VaultInfo {
  return { ...prev, archivedOf: current.vault };
}

// ---- Selling online (a shop or an x402 API) ----

/**
 * Makes the seller's payment addresses for selling online, one per VAT rate:
 * each an inbox (made by the fee payer) whose payments the vault splits with
 * that VAT and the vault's income-tax reserve (the owner signs once per rate).
 */
export async function addShopInboxes(chain: Chain, wallet: Wallet, v: VaultInfo, rates: number[], onStep: (s: string) => void): Promise<VaultInfo> {
  const next: VaultInfo = { ...v, shopInboxes: { ...(v.shopInboxes ?? {}) } };
  await chain.fundFeePayer(wallet, onStep);
  for (const [i, bps] of rates.filter((r) => !next.shopInboxes![r]).entries()) {
    onStep(t('shopStep', { pct: fmtNumber(bps / 100), i: i + 1 }));
    const inbox = await chain.deployInbox(v.vault);
    await wallet.signAndSend(shopInboxTermsOp(chain.client, v.vault, inbox.contractId, bps, v.rule));
    next.shopInboxes![bps] = inbox.contractId;
    saveVault(next);
  }
  return next;
}

/** What the seller pastes into the WooCommerce plugin or an x402 server. */
export function shopConfig(chain: Chain, v: VaultInfo): ShopConfig {
  const usd = chain.cfg.tokens.usd;
  return {
    // The plugins and x402 call Stellar's public network "pubnet".
    network: chain.cfg.network === 'mainnet' ? 'pubnet' : 'testnet',
    asset: { code: usd.code, issuer: usd.issuer, contract: usd.contract },
    inboxes: v.shopInboxes ?? {},
    vault: v.vault,
  };
}

// ---- The business's other wallets ----

// Kept per owner, not per vault: tax is per person, and a change of country makes a new vault.
const outsideKey = (owner: string) => `kyros.outside.${owner}`;
interface OutsideStore {
  payments: (Omit<WalletPayment, 'amount'> & { amount: string })[];
  notIncome: string[];
  /** Payments whose reserve was deposited into the vault. */
  setAside?: string[];
  readAt?: number;
}
function loadOutside(vault: string): OutsideStore {
  try {
    return { payments: [], notIncome: [], ...JSON.parse(store.get(outsideKey(vault)) ?? '{}') };
  } catch {
    return { payments: [], notIncome: [] };
  }
}
const saveOutside = (vault: string, o: OutsideStore) => store.set(outsideKey(vault), JSON.stringify(o));

export const horizonUrl = (chain: Chain) => (chain.cfg.network === 'testnet' ? 'https://horizon-testnet.stellar.org' : 'https://horizon.stellar.org');

/** The stablecoins the business is paid in. */
export function paidAssets(chain: Chain): PaidAsset[] {
  const t = chain.cfg.tokens;
  return [
    { code: t.usd.code, issuer: t.usd.issuer, contract: t.usd.contract },
    { code: t.eur.code, issuer: t.eur.issuer, contract: t.eur.contract },
    ...(chain.cfg.cctp ? [{ code: chain.cfg.cctp.usdc.code, issuer: chain.cfg.cctp.usdc.issuer, contract: chain.cfg.cctp.usdc.contract }] : []),
  ];
}

/** The business's own addresses: money between them, or from its Kyros vaults, is not income. */
export function ownAddresses(v: VaultInfo): string[] {
  const of = (x: VaultInfo): string[] => [x.owner, x.vault, x.inbox, ...(x.abroadInbox ? [x.abroadInbox] : []), ...Object.values(x.shopInboxes ?? {}), ...(x.clients ?? []).map((c) => c.inbox)];
  return [...new Set([...of(v), ...(v.previous ?? []).flatMap(of), ...(v.wallets ?? []).map((w) => w.address)])];
}

/** The start of the tax year that contains now, as an ISO date. */
export function taxYearFrom(pack: RulePack | null): string {
  const start = taxYearStart(pack?.calendar.fiscalYearStart, BigInt(Math.floor(Date.now() / 1000)));
  return new Date(Number(start) * 1000).toISOString();
}

/**
 * Reads what the business's other wallets received this tax year (Horizon for
 * accounts, the RPC's recent events for contract wallets) and keeps it on this
 * device. At most every five minutes unless `force`.
 */
export async function refreshOutside(chain: Chain, v: VaultInfo, pack: RulePack | null, force = false): Promise<void> {
  const wallets = v.wallets ?? [];
  if (!wallets.length) return;
  const o = loadOutside(v.owner);
  if (!force && o.readAt && Date.now() - o.readAt < 5 * 60_000) return;
  const since = taxYearFrom(pack);
  const assets = paidAssets(chain);
  const latest = await chain.server.getLatestLedger();
  const got: WalletPayment[] = [];
  for (const w of wallets) {
    try {
      got.push(...(w.address.startsWith('C') ? await walletPaymentsRpc(chain.server, w.address, assets, Math.max(latest.sequence - 17_000, 1)) : await walletPaymentsHorizon(horizonUrl(chain), w.address, assets, since)));
    } catch (e) {
      console.error('wallet', w.address, e);
    }
  }
  const byId = new Map(o.payments.map((p) => [p.id, p]));
  for (const p of got) byId.set(p.id, { ...p, amount: p.amount.toString() });
  saveOutside(v.owner, { ...o, payments: [...byId.values()].sort((a, b) => (a.at < b.at ? 1 : -1)), readAt: Date.now() });
}

export interface OutsideView {
  /** Every payment the other wallets received this tax year, with whether it counts as income and whether its reserve was set aside. */
  all: (WalletPayment & { income: boolean; setAside: boolean })[];
  total: bigint;
  /** What Kyros would have set aside from the income not set aside yet. */
  pending: { vat: bigint; reserve: bigint; total: bigint };
  /** The income payments whose reserve is not in the vault yet. */
  toSetAside: WalletPayment[];
}

/** This tax year's income in the business's other wallets, and what Kyros would have set aside from it. */
export function outsideOf(v: VaultInfo, pack: RulePack | null): OutsideView {
  const o = loadOutside(v.owner);
  const wallets = new Set((v.wallets ?? []).map((w) => w.address));
  const from = taxYearFrom(pack);
  const own = ownAddresses(v);
  const payments = o.payments.filter((p) => wallets.has(p.wallet) && p.at >= from && !own.includes(p.from)).map((p) => ({ ...p, amount: BigInt(p.amount) }));
  const inc = outsideIncome(payments, { own, notIncome: o.notIncome, from });
  const ids = new Set(inc.payments.map((p) => p.id));
  const done = new Set(o.setAside ?? []);
  const toSetAside = inc.payments.filter((p) => !done.has(p.id));
  return { all: payments.map((p) => ({ ...p, income: ids.has(p.id), setAside: done.has(p.id) })), total: inc.total, pending: pendingReserve(v.rule, toSetAside), toSetAside };
}

/** The user says a payment is (or is not) income of the business. */
export function setIncome(v: VaultInfo, id: string, income: boolean): void {
  const o = loadOutside(v.owner);
  const set = new Set(o.notIncome);
  if (income) set.delete(id);
  else set.add(id);
  saveOutside(v.owner, { ...o, notIncome: [...set] });
}

/** Adds (or renames) one of the business's wallets. */
export function addWallet(v: VaultInfo, address: string, label?: string): VaultInfo {
  const wallets = [...(v.wallets ?? []).filter((w) => w.address !== address), { address, ...(label ? { label } : {}) }];
  const next = { ...v, wallets };
  saveVault(next);
  const o = loadOutside(v.owner);
  saveOutside(v.owner, { ...o, readAt: undefined });
  return next;
}

export function removeWallet(v: VaultInfo, address: string): VaultInfo {
  const next = { ...v, wallets: (v.wallets ?? []).filter((w) => w.address !== address) };
  saveVault(next);
  return next;
}

/**
 * The vault's period figures plus the income the other wallets received,
 * each payment in the period it arrived (for the prepayments on profit).
 */
export function figuresWithOutside(s: Snapshot, v: VaultInfo): PeriodFigures[] {
  if (!s.periodKind) return s.figures;
  const kind = s.periodKind;
  const map = new Map(s.figures.map((f) => [f.id, { ...f }]));
  for (const p of outsideOf(v, s.pack).all.filter((x) => x.income)) {
    const id = periodOf(kind, BigInt(Math.floor(Date.parse(p.at) / 1000)));
    const f = map.get(id) ?? { id, income: 0n, withheld: 0n, incomeHeld: 0n, incomePaid: 0n };
    f.income += p.amount;
    map.set(id, f);
  }
  return [...map.values()].sort((a, b) => a.id - b.id);
}

// ---- One payment address per client ----

/** The supply the vault's activity makes, as the VAT layer reads it. */
const supplyOf = (v: VaultInfo) => {
  const activity = String((v.profile ?? v.taxBasis?.request ?? {}).activity ?? v.answers.activity ?? '');
  return { supplyKind: activity === 'ecommerce' ? ('goods' as const) : ('services' as const), art59: ['software', 'consulting', 'creative'].includes(activity) };
};
const TREATMENT: Record<string, ClientTerms['treatment']> = {
  'domestic-taxed': 'domestic',
  'reverse-charge': 'reverse-charge',
  'destination-taxed': 'oss-buyer-country',
  'export-exempt': 'outside-eu',
  'outside-scope': 'outside-eu',
};

/**
 * A client's terms from the tax service: the VAT of the place of supply (never the buyer's
 * country alone) and the reserve less what the client withholds. Undecided VAT stops here; VAT
 * not charged on stated facts needs the owner's confirmation.
 */
export type ClientTermsNow = ClientTerms & { status: string; legalBasis: string[]; obligations: string[]; validUntil?: string; viesUnavailable?: string };

/**
 * The VIES answer for a business client with a VAT number, signed by the service. Unreachable VIES
 * gives no evidence (the service then asks the owner to confirm the conditions); a negative answer
 * is passed on as it came, so the service charges VAT.
 */
async function viesFor(c: ClientProfile): Promise<{ vies?: ViesCheck; unavailable?: string }> {
  if (!c.business || !c.vatId || !c.country) return {};
  const a = await checkVatNumber(c.country, c.vatId).catch((e: unknown) => ({ unavailable: e instanceof Error ? e.message : 'VIES' }));
  if ('valid' in a) return { vies: a };
  if ('unavailable' in a) return { unavailable: a.unavailable };
  return {};
}

export async function clientTermsFor(pack: RulePack, rule: Rule, v: VaultInfo, c: ClientProfile & { oss?: boolean }, confirmVat: ConfirmVat | null = confirmVatDialog): Promise<ClientTermsNow> {
  const { vies, unavailable } = await viesFor(c);
  const s = await serviceClientTerms(pack, rule, { country: c.country, business: c.business, ...(c.vatId ? { vatId: c.vatId } : {}), ...(c.withholdingBps ? { withholdingBps: c.withholdingBps } : {}), ...(vies ? { vies } : {}) }, { ...supplyOf(v), ...(c.oss ? { ossOptIn: true } : {}) });
  if (s.vatBps === null) throw new Error(`${t('clientVatUndecided')}: ${s.missing.join('; ')}`);
  if (s.status === 'conditions' && confirmVat && !(await confirmVat(s.treatment, s.conditions))) throw new Error(t('vatConditionsTitle'));
  return {
    vatBps: s.vatBps,
    withholdingBps: s.withholdingBps,
    buckets: s.buckets,
    treatment: TREATMENT[s.treatment] ?? (s.treatment as ClientTerms['treatment']),
    evidence: s.evidence,
    status: s.status,
    legalBasis: s.legalBasis,
    obligations: s.obligations,
    ...(s.validUntil ? { validUntil: s.validUntil } : {}),
    ...(unavailable ? { viesUnavailable: unavailable } : {}),
  };
}

/** What the app keeps of a client's terms besides those registered on chain. */
const checkOf = (terms: ClientTermsNow) => ({ termsValidUntil: terms.validUntil, termsCheckedAt: new Date().toISOString() });
const onChainTerms = (terms: ClientTermsNow): ClientTerms => ({ vatBps: terms.vatBps, withholdingBps: terms.withholdingBps, buckets: terms.buckets, treatment: terms.treatment, evidence: terms.evidence });

/**
 * A reverse charge rests on a VIES check that only counts for a while. The address on chain keeps
 * splitting with the terms it was given (the contract does not read dates): the payments still
 * reach the owner's vault, but after this day nothing is set aside for VAT until the number is
 * checked again. `expired`: past the day; `unchecked`: a reverse charge with no recorded check.
 */
export function clientCheckState(c: ClientAddress, today = new Date().toISOString().slice(0, 10)): 'ok' | 'expired' | 'unchecked' {
  if (c.terms.treatment !== 'reverse-charge') return 'ok';
  if (!c.termsValidUntil) return 'unchecked';
  return today > c.termsValidUntil ? 'expired' : 'ok';
}


/**
 * Makes a client's own payment address: an inbox (made by the fee payer) whose
 * payments the vault splits with that client's VAT and withholding (the owner
 * signs once). The address says who paid, so clients with different VAT never
 * share one.
 */
export async function addClient(chain: Chain, wallet: Wallet, v: VaultInfo, pack: RulePack, c: ClientProfile & { name: string; oss?: boolean }, onStep: (s: string) => void): Promise<VaultInfo> {
  const terms = await clientTermsFor(pack, v.rule, v, c);
  await chain.fundFeePayer(wallet, onStep);
  onStep(t('stepInbox'));
  const inbox = await chain.deployInbox(v.vault);
  onStep(t('clientSigning'));
  await wallet.signAndSend(clientTermsOp(chain.client, v.vault, inbox.contractId, onChainTerms(terms)));
  const client: ClientAddress = { ...c, id: inbox.contractId, inbox: inbox.contractId, terms: onChainTerms(terms), ...checkOf(terms), createdAt: new Date().toISOString() };
  const next = { ...v, clients: [...(v.clients ?? []), client] };
  saveVault(next);
  return next;
}

/** The terms a client's address should have now (after a change of country or of the reserve). */
export function clientTermsNow(v: VaultInfo, pack: RulePack, c: ClientAddress, confirmVat: ConfirmVat | null = null): Promise<ClientTermsNow> {
  return clientTermsFor(pack, v.rule, v, c, confirmVat);
}

export const sameTerms = (a: ClientTerms, b: ClientTerms) =>
  a.vatBps === b.vatBps && a.withholdingBps === b.withholdingBps && JSON.stringify(a.buckets.map((x) => [x.name, x.bps])) === JSON.stringify(b.buckets.map((x) => [x.name, x.bps]));

/** Owner: registers a client's current terms again (signs once). */
export async function updateClient(chain: Chain, wallet: Wallet, v: VaultInfo, pack: RulePack, id: string): Promise<VaultInfo> {
  const clients = [...(v.clients ?? [])];
  const i = clients.findIndex((c) => c.id === id);
  if (i < 0) return v;
  const terms = await clientTermsNow(v, pack, clients[i], confirmVatDialog);
  // The same terms (a VIES check renewed): nothing to sign, only the new check is kept.
  if (!sameTerms(clients[i].terms, terms)) await wallet.signAndSend(clientTermsOp(chain.client, v.vault, clients[i].inbox, onChainTerms(terms)));
  clients[i] = { ...clients[i], terms: onChainTerms(terms), ...checkOf(terms) };
  const next = { ...v, clients };
  saveVault(next);
  return next;
}

// ---- Reserve added after the fact, input VAT, fixed amounts, payout address ----

const tokenCode = (chain: Chain, token: string): 'EURC' | 'USDC' => (token === chain.cfg.tokens.eur.contract ? 'EURC' : 'USDC');

/** The public money of a vault counted with the dollars or the euros. */
function publicOf(v: VaultInfo, peg: 'usd' | 'eur'): string[] {
  return (v.publicTokens ?? []).filter((p) => p.peg === peg).map((p) => p.contract);
}

/** Token units per unit of the pack's currency, when Kyros can tell (the same currency, or euros and dollars at the deployment's rate). */
export function perUnit(chain: Chain, token: string, currency: string): { perUnit: number; preferred: boolean } | null {
  const code = tokenCode(chain, token) === 'EURC' ? 'EUR' : 'USD';
  if (code === currency) return { perUnit: 1, preferred: true };
  const r = Number(chain.cfg.conversion?.eurUsdAtDeploy ?? NaN);
  if (!Number.isFinite(r) || r <= 0) return null;
  if (currency === 'EUR' && code === 'USD') return { perUnit: r, preferred: false };
  if (currency === 'USD' && code === 'EUR') return { perUnit: 1 / r, preferred: false };
  return null;
}

/** What the owner's main wallet holds of `token`. */
async function ownerBalance(chain: Chain, v: VaultInfo, token: string): Promise<bigint> {
  try {
    return await chain.client.balance(token, v.owner);
  } catch {
    return 0n;
  }
}

/** The period a late deposit goes to: the payment's own, unless that period's VAT is already past due (then the current one). */
function depositPeriod(s: Snapshot, at: string): number {
  if (!s.periodKind) return s.period;
  const id = periodOf(s.periodKind, BigInt(Math.floor(Date.parse(at) / 1000)));
  const due = s.dues ? dueAt(s.periodKind, id, dueOf(s.dues, 'vat')) : 0n;
  return due && due <= BigInt(Math.floor(Date.now() / 1000)) ? s.period : Math.min(id, s.period);
}

/** Owner: deposits each amount from the main wallet (one signature each). Refuses if the wallet holds too little. */
async function depositAll(chain: Chain, wallet: Wallet, v: VaultInfo, deps: ReserveDeposit[], onStep: (s: string) => void): Promise<string[]> {
  const need = new Map<string, bigint>();
  for (const d of deps) need.set(d.token, (need.get(d.token) ?? 0n) + d.amount);
  for (const [token, amount] of need) {
    const has = await ownerBalance(chain, v, token);
    if (has < amount) throw new Error(t('depositShort', { need: money(amount, tokenCode(chain, token)), has: money(has, tokenCode(chain, token)) }));
  }
  const hashes: string[] = [];
  for (const d of deps) {
    onStep(t('depositing', { amount: money(d.amount, tokenCode(chain, d.token)) }));
    hashes.push(await wallet.signAndSend(chain.client.depositOp(v.vault, { from: v.owner, token: d.token, period: d.period, bucket: d.bucket, amount: d.amount })));
  }
  return hashes;
}

/** Sets aside in the vault the reserve on income the other wallets received (from the main wallet; not income again). */
export async function setAsideOutside(chain: Chain, wallet: Wallet, v: VaultInfo, s: Snapshot, onStep: (s: string) => void): Promise<number> {
  const view = outsideOf(v, s.pack);
  const assets = paidAssets(chain);
  const deps = outsideDeposits(s.rule ?? v.rule, view.toSetAside, (at) => depositPeriod(s, at), (code) => assets.find((a) => a.code === code)?.contract);
  if (!deps.length) return 0;
  await depositAll(chain, wallet, v, deps, onStep);
  const o = loadOutside(v.owner);
  saveOutside(v.owner, { ...o, setAside: [...new Set([...(o.setAside ?? []), ...view.toSetAside.map((p) => p.id)])] });
  return deps.length;
}

/** The VAT the vault holds per period and token, minus what open corrections already take back. */
export function vatHeld(chain: Chain, s: Snapshot, currency: string): VatHeld[] {
  const out: VatHeld[] = [];
  for (const h of s.held) {
    if (h.bucket !== 'vat') continue;
    const u = perUnit(chain, h.token, currency);
    if (!u) continue;
    const taken = s.corrections.filter((c) => c.bucket === 'vat' && c.period === h.period && c.token === h.token).reduce((a, c) => a + c.amount, 0n);
    if (h.amount - taken > 0n) out.push({ period: h.period, token: h.token, available: h.amount - taken, ...u });
  }
  return out;
}

/** Input VAT on the year's expenses that the VAT reserve can give back now. */
export async function inputVatFor(chain: Chain, v: VaultInfo, s: Snapshot, list = loadExpenses(v.vault)): Promise<InputVatPlan | null> {
  if (!s.pack || !s.periodKind) return null;
  return inputVatPlan(list, vatHeld(chain, s, s.pack.currency), s.periodKind);
}

/** Owner: proposes the corrections of the plan (they apply by themselves after the notice) and marks the expenses. */
export async function reclaimInputVat(chain: Chain, wallet: Wallet, v: VaultInfo, s: Snapshot, onStep: (s: string) => void): Promise<Expense[]> {
  const list = loadExpenses(v.vault);
  const plan = await inputVatFor(chain, v, s, list);
  if (!plan || !plan.claims.length) return list;
  for (const c of plan.claims) {
    onStep(t('reclaimingInputVat', { amount: money(c.amount, tokenCode(chain, c.token)) }));
    rememberMine(v, await wallet.signAndSend(chain.client.proposeCorrectionOp(v.vault, { period: c.period, token: c.token, bucket: 'vat', amount: c.amount })));
  }
  const next = list.map((e, i) => {
    const got = plan.byExpense.find((x) => x.index === i)?.vat ?? 0;
    return got ? { ...e, vatReclaimed: Math.round(((e.vatReclaimed ?? 0) + got) * 100) / 100 } : e;
  });
  saveExpenses(v.vault, next);
  return next;
}

/** Every payment into the user's payment addresses lately, with the VAT each address splits with. */
export function addressPayments(v: VaultInfo, s: Snapshot): AddressPayment[] {
  const home = s.rule?.vatBps ?? v.rule.vatBps;
  const of = (to: string, vatBps: number, xs: Transfer[]) => xs.map((x) => ({ id: x.id, from: x.from, to, token: x.token, amount: x.amount, at: x.closedAt, vatBps }));
  const shops = Object.entries(v.shopInboxes ?? {}).flatMap(([bps, inbox]) => of(inbox, Number(bps), s.transfers.byInbox?.[inbox] ?? []));
  const clients = (v.clients ?? []).flatMap((c) => of(c.inbox, c.terms.vatBps, s.transfers.byInbox?.[c.inbox] ?? []));
  return [...of(v.inbox, home, s.transfers.general), ...(v.abroadInbox ? of(v.abroadInbox, 0, s.transfers.abroad) : []), ...shops, ...clients];
}

/** Wallets that paid an address with VAT and one without (one of the two was wrong for that client). */
export function mixedOf(v: VaultInfo, s: Snapshot): MixedPayer[] {
  const own = new Set(ownAddresses(v));
  return mixedPayers(
    addressPayments(v, s).filter((p) => !own.has(p.from)),
    s.rule?.vatBps ?? v.rule.vatBps,
    v.settled ?? [],
  );
}

function settleAll(v: VaultInfo, ids: string[]): void {
  v.settled = [...new Set([...(v.settled ?? []), ...ids])].slice(-400);
  saveVault(v);
}

/** The client pays with VAT: the VAT missing from its payments without VAT is set aside now (from the main wallet). */
export async function setAsideMissingVat(chain: Chain, wallet: Wallet, v: VaultInfo, s: Snapshot, m: MixedPayer, onStep: (s: string) => void): Promise<void> {
  const home = s.rule?.vatBps ?? v.rule.vatBps;
  const byKey = new Map<string, ReserveDeposit>();
  for (const p of m.withoutVat) {
    const period = depositPeriod(s, p.at);
    const vat = split({ vatBps: home, buckets: [] }, p.amount).vat;
    const k = `${period}|${p.token}`;
    const d = byKey.get(k) ?? { period, token: p.token, bucket: 'vat', amount: 0n };
    d.amount += vat;
    byKey.set(k, d);
  }
  await depositAll(chain, wallet, v, [...byKey.values()].filter((d) => d.amount > 0n), onStep);
  settleAll(v, [...m.withVat, ...m.withoutVat].map((p) => p.id));
}

/** The client pays without VAT: the VAT reserved on its payments with VAT is taken back (after the notice). */
export async function reclaimMixedVat(chain: Chain, wallet: Wallet, v: VaultInfo, s: Snapshot, m: MixedPayer, onStep: (s: string) => void): Promise<void> {
  if (!s.periodKind) return;
  const kind = s.periodKind;
  const left = new Map<string, bigint>();
  for (const h of s.held) if (h.bucket === 'vat') left.set(`${h.period}|${h.token}`, (left.get(`${h.period}|${h.token}`) ?? 0n) + h.amount);
  for (const c of s.corrections) if (c.bucket === 'vat') left.set(`${c.period}|${c.token}`, (left.get(`${c.period}|${c.token}`) ?? 0n) - c.amount);
  const claims = new Map<string, { period: number; token: string; amount: bigint }>();
  for (const p of m.withVat) {
    const period = periodOf(kind, BigInt(Math.floor(Date.parse(p.at) / 1000)));
    const k = `${period}|${p.token}`;
    const want = split({ vatBps: p.vatBps, buckets: [] }, p.amount).vat;
    const avail = left.get(k) ?? 0n;
    const amount = want < avail ? want : avail;
    if (amount <= 0n) continue;
    left.set(k, avail - amount);
    const c = claims.get(k) ?? { period, token: p.token, amount: 0n };
    c.amount += amount;
    claims.set(k, c);
  }
  for (const c of claims.values()) {
    onStep(t('reclaiming'));
    rememberMine(v, await wallet.signAndSend(chain.client.proposeCorrectionOp(v.vault, { ...c, bucket: 'vat' })));
  }
  settleAll(v, [...m.withVat, ...m.withoutVat].map((p) => p.id));
}

/** Owner: a fixed amount per month set aside from the first payments of each period (applies after the notice). */
export async function proposeFixedFee(chain: Chain, wallet: Wallet, v: VaultInfo, s: Snapshot, monthly: number, token: string): Promise<string> {
  if (!s.periodKind) throw new Error('period unknown');
  const fixed: Fixed[] = monthly > 0 ? [{ bucket: 'social', token, amount: fixedPerPeriod(monthly, s.periodKind) }] : [];
  return rememberMine(v, await wallet.signAndSend(chain.client.proposeFixedOp(v.vault, fixed)));
}

/** Owner: a new address for the net amount, releases and corrections (applies after the notice). */
export async function proposePayout(chain: Chain, wallet: Wallet, v: VaultInfo, address: string): Promise<string> {
  return rememberMine(v, await wallet.signAndSend(chain.client.proposePayoutOp(v.vault, address)));
}

/** Owner: withdraws every change still inside its notice (rule, destination, payout address, fixed amounts). */
export async function cancelPending(chain: Chain, wallet: Wallet, v: VaultInfo): Promise<string> {
  return wallet.signAndSend(chain.client.cancelChangeOp(v.vault));
}

// ---- Public money (CBDCs, a government's digital dollar) ----

export interface PublicTokenCheck {
  contract: string;
  /** The asset exists on this network. */
  exists: boolean;
  controls: IssuerControl[];
  /** Addresses the issuer must authorize before they can hold it (when it needs authorization). */
  toAuthorize: string[];
  accepted: boolean;
  /** On testnet, the app holds the test issuer's key and can authorize them itself. */
  canAuthorizeHere: boolean;
}

const inboxesOf = (v: VaultInfo) => [v.inbox, ...(v.abroadInbox ? [v.abroadInbox] : []), ...Object.values(v.shopInboxes ?? {}), ...(v.clients ?? []).map((c) => c.inbox)];

/** Looks an asset up: its contract, what its issuer can do in a vault, and who must be authorized. */
export async function inspectPublicToken(chain: Chain, v: VaultInfo, s: Snapshot | null, code: string, issuer: string): Promise<PublicTokenCheck> {
  const contract = assetContract(code, issuer, chain.cfg.networkPassphrase);
  const flags = await readIssuerFlags(horizonUrl(chain), code, issuer);
  const controls = flags ? issuerControls(flags) : [];
  const pm = chain.cfg.publicMoney;
  return {
    contract,
    exists: !!flags,
    controls,
    toAuthorize: controls.includes('authorization') ? holdersToAuthorize({ vault: v.vault, owner: v.owner, payout: s?.payout ?? undefined, inboxes: inboxesOf(v) }) : [],
    accepted: (s?.acceptedTokens ?? []).includes(contract),
    canAuthorizeHere: !!pm && pm.issuer === issuer && pm.code === code,
  };
}

/**
 * Owner: the vault accepts this public money after the notice. The owner's
 * wallet trusts the asset if it is an account; on testnet, for the test
 * digital dollar, the app authorizes the vault and its addresses with the
 * published test issuer key (elsewhere the issuer does it).
 */
export async function addPublicToken(chain: Chain, wallet: Wallet, v: VaultInfo, check: PublicTokenCheck, token: Omit<PublicToken, 'contract'>, onStep: (s: string) => void): Promise<VaultInfo> {
  const c = chain.client;
  if (v.owner.startsWith('G')) {
    let trusts = true;
    try {
      await c.balance(check.contract, v.owner);
    } catch {
      trusts = false;
    }
    if (!trusts && wallet.signClassic) {
      onStep(t('pmTrust'));
      await wallet.signClassic([Operation.changeTrust({ asset: new Asset(token.code, token.issuer) })]);
    }
  }
  const pm = chain.cfg.publicMoney;
  if (check.canAuthorizeHere && pm && check.toAuthorize.length) {
    onStep(t('pmAuthorizing'));
    const issuerKey = Keypair.fromSecret(pm.issuerSecret);
    for (const holder of check.toAuthorize) await chain.sendAs(issuerKey, c.authorizeHolderOp(check.contract, holder));
  }
  onStep(t('pmSigning'));
  rememberMine(v, await wallet.signAndSend(c.proposeTokenOp(v.vault, check.contract)));
  const next = { ...v, publicTokens: [...(v.publicTokens ?? []).filter((p) => p.contract !== check.contract), { ...token, contract: check.contract }] };
  saveVault(next);
  return next;
}

/** Testnet: a test client pays `gross` of the test digital dollar through the Router (the test issuer authorizes and funds it). */
export async function simulatePublicPayment(chain: Chain, v: VaultInfo, gross: bigint): Promise<string> {
  const pm = chain.cfg.publicMoney;
  if (!pm) throw new Error('no test public money on this deployment');
  const client = localKey('test-client');
  const issuerKey = Keypair.fromSecret(pm.issuerSecret);
  await chain.ensureAccount(client.publicKey());
  const asset = new Asset(pm.code, pm.issuer);
  let balance = -1n;
  try {
    balance = await chain.client.balance(pm.contract, client.publicKey());
  } catch {
    balance = -1n;
  }
  if (balance < 0n) {
    await chain.classicAs(client, [Operation.changeTrust({ asset })]);
    await chain.classicAs(issuerKey, [Operation.setTrustLineFlags({ trustor: client.publicKey(), asset, flags: { authorized: true } })]);
  }
  if (balance < gross) await chain.classicAs(issuerKey, [Operation.payment({ destination: client.publicKey(), asset, amount: '20000' })]);
  const ref = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return chain.sendAs(client, chain.client.payOp(chain.cfg.router, { from: client.publicKey(), vault: v.vault, token: pm.contract, amount: gross, reference: ref, payment: newPaymentId(), validUntil: paymentDeadline() }));
}

/** Owner: tax payments go straight to the tax office's own Stellar account, after the notice. */
export async function proposeTaxOffice(chain: Chain, wallet: Wallet, v: VaultInfo, address: string): Promise<string> {
  return rememberMine(v, await wallet.signAndSend(chain.client.proposeDestinationOp(v.vault, address)));
}
