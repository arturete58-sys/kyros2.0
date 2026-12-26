/**
 * Talking to the Kyros contracts over Stellar RPC: deploy, pay, sweep, pay
 * tax, release, propose changes, and read state. Every write returns a
 * transaction the right party signs (the payer for `pay`, the owner for money
 * out); `send` signs and submits with a Keypair for scripts and services.
 */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  hash,
  Keypair,
  Networks,
  Operation,
  rpc,
  scValToNative,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import type { Dues, PeriodKind } from './periods.js';
import type { ScheduledItem } from './scval.js';
import {
  addr,
  bytes32,
  conversionFromNative,
  conversionToScVal,
  i128,
  invoiceTermsToScVal,
  payoutsToScVal,
  periodKindFromNative,
  duesFromNative,
  duesToScVal,
  scheduledItemsToScVal,
  periodKindToScVal,
  ruleFromNative,
  ruleToScVal,
  fixedFromNative,
  fixedToScVal,
  splitFromScVal,
  u32,
  u64,
  type Conversion,
  type Payout,
} from './scval.js';
import type { Fixed, Rule, Split } from './split.js';

export interface KyrosClientOptions {
  rpcUrl: string;
  networkPassphrase: string;
  /** Any existing account, used as the source for read-only simulations. */
  readAs?: string;
  /** Fee per transaction in stroops before resource fees (default BASE_FEE). */
  fee?: string;
  /** Wait before sending again after a stale sequence or an on-chain failure, times the attempt (default 2000 ms). */
  retryDelayMs?: number;
}

export interface VaultConfig {
  owner: string;
  /** Where the net amount, releases and corrections go (the owner unless changed). */
  payout: string;
  rule: Rule;
  /** Fixed amounts set aside each period before the net amount goes out. */
  fixed: Fixed[];
  taxDestination: string;
  noticeSecs: bigint;
  period: PeriodKind;
  /** When each tax of a period falls due. */
  dues: Dues;
  tokens: string[];
}

export interface PeriodState {
  /** Reserve still held per bucket, `vat` included. */
  buckets: Record<string, bigint>;
  reserved: bigint;
  paid: bigint;
  released: bigint;
  /** Swapped out of this token into the reserve currency. */
  converted: bigint;
  /** Taxable income booked to the period (the base of every payment). */
  income: bigint;
  /** Income tax the clients withheld and paid themselves. */
  withheld: bigint;
  /** Paid to the tax destination, per bucket. */
  paidBuckets: Record<string, bigint>;
  /** How much of each fixed amount the period's payments have set aside. */
  fixed: Record<string, bigint>;
  /** Reserve added with `deposit` (not income). */
  deposited: bigint;
}

/** A payment to the tax destination that anyone can run from `at` on. */
export interface ScheduledPayment {
  id: number;
  at: bigint;
  payments: ScheduledItem[];
  /** The destination strkey (M... when it carries an anchor memo). */
  to: string;
}

/** The shortest notice period the SDK deploys on mainnet: every change and correction waits this long. */
export const MIN_MAINNET_NOTICE_SECS = 86_400n;

/** Tax taken back from a bucket, applied by anyone from `readyAt`. */
export interface Correction {
  id: number;
  period: number;
  token: string;
  bucket: string;
  amount: bigint;
  readyAt: bigint;
}

/** A vault's yield strategy. */
export interface Strategy {
  adapter: string;
  token: string;
  maxBps: number;
}

/** Where the reserve in one token is: `surplus` is the owner's yield (negative after a loss). */
export interface Position {
  held: bigint;
  liquid: bigint;
  invested: bigint;
  surplus: bigint;
}

export interface Sent {
  hash: string;
  returnValue?: xdr.ScVal;
}

export class KyrosError extends Error {}

/** Network failures worth trying again: the RPC was briefly unreachable or overloaded. */
const TRANSIENT = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network|status code (429|502|503|504)|Bad Gateway|Service Unavailable|Gateway Time-?out|TRY_AGAIN_LATER|queue full/i;

/**
 * Runs `f`, retrying transient network failures (and, when `alsoIf` says so,
 * other errors such as an account friendbot has just created but the RPC does
 * not show yet). Contract and simulation errors are never retried.
 */
export async function retrying<T>(f: () => Promise<T>, o: { attempts?: number; alsoIf?: (e: Error) => boolean } = {}): Promise<T> {
  const attempts = o.attempts ?? 5;
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      const err = e as Error;
      const again = !(err instanceof KyrosError) && (TRANSIENT.test(String(err?.message ?? err)) || (o.alsoIf?.(err) ?? false));
      if (!again || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** (i - 1), 8000)));
    }
  }
}

const notFoundYet = (e: Error) => /Account not found/i.test(e.message);

export class KyrosClient {
  readonly server: rpc.Server;
  /** The ledger of the last transaction this client saw applied: reads wait until the RPC has it. */
  private seenLedger = 0;
  constructor(readonly o: KyrosClientOptions) {
    this.server = new rpc.Server(o.rpcUrl, { allowHttp: o.rpcUrl.startsWith('http://') });
  }

  // ---- low level ----

  /** Builds and simulates (prepares) a transaction with one operation, ready to sign. */
  async prepare(source: string, op: xdr.Operation): Promise<Transaction> {
    const account = await retrying(() => this.server.getAccount(source), { alsoIf: notFoundYet });
    const tx = new TransactionBuilder(account, { fee: this.o.fee ?? BASE_FEE, networkPassphrase: this.o.networkPassphrase })
      .addOperation(op)
      .setTimeout(120)
      .build();
    try {
      return await retrying(() => this.server.prepareTransaction(tx));
    } catch (e) {
      // Simulation failures carry the contract error, e.g. Error(Contract, #4) for NotDue.
      throw new KyrosError(`simulation failed: ${(e as Error).message}`);
    }
  }

  /** Signs with `signer` and submits; throws on failure. */
  async submit(tx: Transaction, signer: Keypair): Promise<Sent> {
    tx.sign(signer);
    // Sending the same signed transaction again is safe: it has one hash and can only apply once.
    const sent = await retrying(async () => {
      const r = await this.server.sendTransaction(tx);
      if (r.status === 'TRY_AGAIN_LATER') throw new Error('TRY_AGAIN_LATER');
      return r;
    });
    if (sent.status === 'ERROR') {
      const e = new KyrosError(`rejected: ${sent.errorResult?.toXDR('base64') ?? 'unknown'}`);
      // The RPC handed out a sequence number one ledger behind: nothing was applied.
      if (sent.errorResult?.result().switch().name === 'txBadSeq') (e as KyrosError & { badSeq?: boolean }).badSeq = true;
      throw e;
    }
    // On a busy network a transaction can be dropped before it is included: send it again
    // (same hash, it can only apply once) until it lands or its time bounds expire.
    const deadline = Number(tx.timeBounds?.maxTime ?? 0) * 1000 || Date.now() + 120_000;
    let done = await retrying(() => this.server.pollTransaction(sent.hash, { attempts: 30 }));
    while (done.status === 'NOT_FOUND' && Date.now() < deadline) {
      await retrying(() => this.server.sendTransaction(tx));
      done = await retrying(() => this.server.pollTransaction(sent.hash, { attempts: 30 }));
    }
    if (done.status !== 'SUCCESS') {
      // Why it failed, when the result says (e.g. invokeHostFunctionResourceLimitExceeded, invokeHostFunctionTrapped).
      let why = '';
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = (done as any).resultXdr?.result();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const op = r?.results?.()?.[0]?.tr?.();
        why = op?.invokeHostFunctionResult?.().switch().name ?? r?.switch().name ?? '';
      } catch {
        why = '';
      }
      const e = new KyrosError(`transaction ${sent.hash} ${done.status}${why ? ` (${why})` : ''}`);
      // Failed when applied: nothing changed, so a fresh simulation can try again.
      if (done.status === 'FAILED') (e as KyrosError & { failedOnChain?: boolean }).failedOnChain = true;
      throw e;
    }
    this.seenLedger = Math.max(this.seenLedger, (done as rpc.Api.GetSuccessfulTransactionResponse).ledger ?? 0);
    return { hash: sent.hash, returnValue: (done as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
  }

  /** prepare + submit, signed by `signer` as the source account. */
  async send(signer: Keypair, op: xdr.Operation): Promise<Sent> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.submit(await this.prepare(signer.publicKey(), op), signer);
      } catch (e) {
        // A stale sequence number from a lagging RPC: build it again with a fresh one.
        // A transaction that failed when applied (state moved after its simulation, or its
        // resources were estimated too low) changed nothing: simulate and send once more.
        const x = e as { badSeq?: boolean; failedOnChain?: boolean };
        const again = (x.badSeq && attempt < 3) || (x.failedOnChain && attempt < 1);
        if (!again) throw e;
        await new Promise((r) => setTimeout(r, (this.o.retryDelayMs ?? 2_000) * (attempt + 1)));
      }
    }
  }

  /** Simulates a read-only call and returns its value. */
  async read(contractId: string, method: string, ...args: xdr.ScVal[]): Promise<xdr.ScVal> {
    const source = this.o.readAs ? await retrying(() => this.server.getAccount(this.o.readAs!), { alsoIf: notFoundYet }) : new Account(Keypair.random().publicKey(), '0');
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.o.networkPassphrase })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(60)
      .build();
    let sim = await retrying(() => this.server.simulateTransaction(tx));
    // A load-balanced RPC can answer from a node a ledger behind our last transaction: ask again.
    for (let i = 0; i < 8 && sim.latestLedger < this.seenLedger; i++) {
      await new Promise((r) => setTimeout(r, 1_000));
      sim = await retrying(() => this.server.simulateTransaction(tx));
    }
    if (rpc.Api.isSimulationError(sim)) throw new KyrosError(`${method} failed: ${sim.error}`);
    return (sim as rpc.Api.SimulateTransactionSuccessResponse).result!.retval;
  }

  // ---- deployment ----

  /** Uploads a contract wasm; returns its hash. */
  async upload(deployer: Keypair, wasm: Buffer): Promise<Buffer> {
    await this.send(deployer, Operation.uploadContractWasm({ wasm }));
    return hash(wasm);
  }

  private async create(deployer: Keypair, wasmHash: Buffer, args: xdr.ScVal[]): Promise<{ contractId: string; hash: string }> {
    const op = Operation.createCustomContract({ address: new Address(deployer.publicKey()), wasmHash, salt: Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))), constructorArgs: args });
    const done = await this.send(deployer, op);
    return { contractId: scValToNative(done.returnValue!) as string, hash: done.hash };
  }

  deployRouter(deployer: Keypair, wasmHash: Buffer) {
    return this.create(deployer, wasmHash, []);
  }

  deployVault(
    deployer: Keypair,
    wasmHash: Buffer,
    v: { owner: string; rule: Rule; taxDestination: string; noticeSecs: bigint; period: PeriodKind; dues: Dues; tokens: string[] },
  ) {
    // The notice is what protects the reserve if the owner's key is stolen: on mainnet it is at least a day.
    if (this.o.networkPassphrase === Networks.PUBLIC && v.noticeSecs < MIN_MAINNET_NOTICE_SECS)
      throw new KyrosError(`A mainnet vault needs a notice period of at least ${MIN_MAINNET_NOTICE_SECS} seconds (one day).`);
    return this.create(deployer, wasmHash, [
      addr(v.owner),
      ruleToScVal(v.rule),
      addr(v.taxDestination),
      u64(v.noticeSecs),
      periodKindToScVal(v.period),
      duesToScVal(v.dues),
      xdr.ScVal.scvVec(v.tokens.map(addr)),
    ]);
  }

  deployInbox(deployer: Keypair, wasmHash: Buffer, vault: string) {
    return this.create(deployer, wasmHash, [addr(vault)]);
  }

  /** A swapper over the Soroswap router (holds nothing, no admin). */
  deploySwapper(deployer: Keypair, wasmHash: Buffer, router: string) {
    return this.create(deployer, wasmHash, [addr(router)]);
  }

  /** A Blend yield strategy for one vault: only `vault` can move what it lends. */
  deployBlendYield(deployer: Keypair, wasmHash: Buffer, s: { vault: string; pool: string; asset: string }) {
    return this.create(deployer, wasmHash, [addr(s.vault), addr(s.pool), addr(s.asset)]);
  }

  /** The CCTP receiver: Circle's MessageTransmitter and TokenMessengerMinter on this network. */
  deployCctpPay(deployer: Keypair, wasmHash: Buffer, s: { transmitter: string; minter: string }) {
    return this.create(deployer, wasmHash, [addr(s.transmitter), addr(s.minter)]);
  }

  /** A Rate Registry; `minNoticeSecs` is fixed for its lifetime. */
  deployRegistry(deployer: Keypair, wasmHash: Buffer, admin: string, minNoticeSecs: bigint) {
    return this.create(deployer, wasmHash, [addr(admin), u64(minNoticeSecs)]);
  }

  // ---- operations (unsigned) ----

  /**
   * The Router payment the payer signs: split inside the payer's own transaction.
   * `payment` names this payment operation (`newPaymentId()`): keep it and send the same one
   * if the payment is retried, and the vault refuses the second one, so it is never paid twice.
   * The vault refuses it after `validUntil` (`paymentDeadline()`, at most 7 days ahead).
   */
  payOp(
    router: string,
    p: { from: string; vault: string; token: string; amount: bigint; reference: Uint8Array; payment: Uint8Array; validUntil: bigint },
  ): xdr.Operation {
    return new Contract(router).call(
      'pay',
      addr(p.from),
      addr(p.vault),
      addr(p.token),
      i128(p.amount),
      bytes32(p.reference),
      bytes32(p.payment),
      u64(p.validUntil),
    );
  }

  /**
   * A platform's payout run (payroll, bounties, grants): one signature pays
   * every vault, each split by its own rule. All or nothing. Keep a run to
   * a few dozen payments so it fits one transaction's resource limits.
   */
  payManyOp(router: string, p: { from: string; token: string; payouts: Payout[] }): xdr.Operation {
    return new Contract(router).call('pay_many', addr(p.from), addr(p.token), payoutsToScVal(p.payouts));
  }

  sweepOp(inbox: string, token: string): xdr.Operation {
    return new Contract(inbox).call('sweep', addr(token));
  }

  payTaxOp(vault: string, p: { period: number; token: string; bucket: string; amount: bigint }): xdr.Operation {
    return new Contract(vault).call('pay_tax', u32(p.period), addr(p.token), xdr.ScVal.scvSymbol(p.bucket), i128(p.amount));
  }

  /**
   * Pays tax to the destination with an anchor's memo: `to` is the
   * destination account with the memo as muxed id (an M... address, see
   * `anchor.ts`). The vault refuses any other account.
   */
  payTaxToOp(vault: string, p: { period: number; token: string; bucket: string; amount: bigint; to: string }): xdr.Operation {
    return new Contract(vault).call('pay_tax_to', u32(p.period), addr(p.token), xdr.ScVal.scvSymbol(p.bucket), i128(p.amount), addr(p.to));
  }

  /**
   * Sets a bucket's due date for a range of periods to `day` (days since
   * 1970-01-01), e.g. from the tax office's notice. Later applies at once;
   * earlier must still be the vault's notice away.
   */
  setDueOp(vault: string, p: { bucket: string; fromPeriod: number; toPeriod: number; day: number }): xdr.Operation {
    return new Contract(vault).call('set_due', xdr.ScVal.scvSymbol(p.bucket), u32(p.fromPeriod), u32(p.toPeriod), u32(p.day));
  }

  /** Schedules a payment to the destination `to` (or its muxed M... form) that anyone can run from `at`. */
  scheduleOp(vault: string, p: { at: bigint; payments: ScheduledItem[]; to: string }): xdr.Operation {
    return new Contract(vault).call('schedule', u64(p.at), scheduledItemsToScVal(p.payments), addr(p.to));
  }

  runScheduledOp(vault: string, id: number): xdr.Operation {
    return new Contract(vault).call('run_scheduled', u32(id));
  }

  cancelScheduledOp(vault: string, id: number): xdr.Operation {
    return new Contract(vault).call('cancel_scheduled', u32(id));
  }

  /** Publishes a country's holidays for a year to a Rate Registry (its admin signs). */
  setHolidaysOp(registry: string, country: string, year: number, days: number[]): xdr.Operation {
    return new Contract(registry).call('set_holidays', xdr.ScVal.scvSymbol(country), u32(year), xdr.ScVal.scvVec(days.map((d) => u32(d))));
  }

  async holidays(registry: string, country: string, year: number): Promise<number[]> {
    return (scValToNative(await this.read(registry, 'holidays', xdr.ScVal.scvSymbol(country), u32(year))) as number[]).map(Number);
  }

  releaseOp(vault: string, period: number, token: string): xdr.Operation {
    return new Contract(vault).call('release', u32(period), addr(token));
  }

  proposeRuleOp(vault: string, rule: Rule): xdr.Operation {
    return new Contract(vault).call('propose_rule', ruleToScVal(rule));
  }

  /** A rule that takes effect at `effectiveAt` (UNIX seconds), or after the notice if later; see `vatUpdatePlan`. */
  proposeRuleAtOp(vault: string, rule: Rule, effectiveAt: bigint): xdr.Operation {
    return new Contract(vault).call('propose_rule_at', ruleToScVal(rule), u64(effectiveAt));
  }

  proposeDestinationOp(vault: string, destination: string): xdr.Operation {
    return new Contract(vault).call('propose_destination', addr(destination));
  }

  /** Owner: a new address for the net amount, releases and corrections; applies after the notice. */
  proposePayoutOp(vault: string, payout: string): xdr.Operation {
    return new Contract(vault).call('propose_payout', addr(payout));
  }

  /** Owner: a token for the vault to accept from now on (a CBDC, a government's digital dollar); applies after the notice. */
  proposeTokenOp(vault: string, token: string): xdr.Operation {
    return new Contract(vault).call('propose_token', addr(token));
  }

  /** Issuer (the SAC admin) of an asset that needs authorization: lets `holder` (a vault or an inbox) hold it. */
  authorizeHolderOp(sac: string, holder: string, authorized = true): xdr.Operation {
    return new Contract(sac).call('set_authorized', addr(holder), xdr.ScVal.scvBool(authorized));
  }

  /** Owner: the fixed amounts set aside each period (empty removes them); apply after the notice. */
  proposeFixedOp(vault: string, fixed: Fixed[]): xdr.Operation {
    return new Contract(vault).call('propose_fixed', fixedToScVal(fixed));
  }

  /**
   * `from` adds `amount` of reserve to `bucket` of `period` (current or
   * earlier), e.g. the VAT on income received in another wallet. Not income.
   */
  depositOp(vault: string, p: { from: string; token: string; period: number; bucket: string; amount: bigint }): xdr.Operation {
    return new Contract(vault).call('deposit', addr(p.from), addr(p.token), u32(p.period), xdr.ScVal.scvSymbol(p.bucket), i128(p.amount));
  }

  /** Owner: cancel the pending rule and destination changes still inside their notice. */
  cancelChangeOp(vault: string): xdr.Operation {
    return new Contract(vault).call('cancel');
  }

  applyPendingOp(vault: string): xdr.Operation {
    return new Contract(vault).call('apply_pending');
  }

  // VAT that follows the law: a vault reads its VAT from a Rate Registry.

  /** Owner: follow `country`/`rate` in `registry`; refused unless today's rate equals the vault's VAT. */
  followOp(vault: string, f: { registry: string; country: string; rate: string; maxBps: number }): xdr.Operation {
    return new Contract(vault).call('follow', addr(f.registry), xdr.ScVal.scvSymbol(f.country), xdr.ScVal.scvSymbol(f.rate), u32(f.maxBps));
  }

  /** Owner: stop following, at once; the vault keeps the VAT in force as its own. */
  unfollowOp(vault: string): xdr.Operation {
    return new Contract(vault).call('unfollow');
  }

  /** Publisher: the rate in force today for a rate the registry does not list yet. */
  seedRateOp(registry: string, country: string, rate: string, bps: number): xdr.Operation {
    return new Contract(registry).call('seed', xdr.ScVal.scvSymbol(country), xdr.ScVal.scvSymbol(rate), u32(bps));
  }

  /** Publisher: a rate applying from `from` (UNIX seconds), at least the registry's notice ahead. */
  publishRateOp(registry: string, country: string, rate: string, from: bigint, bps: number): xdr.Operation {
    return new Contract(registry).call('publish', xdr.ScVal.scvSymbol(country), xdr.ScVal.scvSymbol(rate), u64(from), u32(bps));
  }

  /** Publisher: withdraw a future entry (e.g. a reform voted down). */
  withdrawRateOp(registry: string, country: string, rate: string, from: bigint): xdr.Operation {
    return new Contract(registry).call('withdraw', xdr.ScVal.scvSymbol(country), xdr.ScVal.scvSymbol(rate), u64(from));
  }

  // Invoices: payments carrying an invoice's reference split by its own terms.

  /**
   * Owner: register how an invoice's payments split (its VAT, what the
   * client withholds, the reserve buckets). `reference` is `invoiceReference(number)`.
   */
  expectInvoiceOp(vault: string, reference: Uint8Array, t: { vatBps: number; withholdingBps: number; buckets: Rule['buckets'] }): xdr.Operation {
    return new Contract(vault).call('expect_invoice', bytes32(reference), invoiceTermsToScVal(t));
  }

  forgetInvoiceOp(vault: string, reference: Uint8Array): xdr.Operation {
    return new Contract(vault).call('forget_invoice', bytes32(reference));
  }

  /**
   * Owner: what can still be received for an invoice, in one token, until `validUntil`; payments above it
   * are refused (partial payments add up to it). Authorizing again replaces it: lower it for a credit note,
   * raise it after a refund. 0 accepts no further payment. `payer`: the only one accepted; name it when it
   * is known, or anyone who knows the reference can pay a part and leave the full payment above what is due.
   */
  authorizeInvoiceOp(vault: string, reference: Uint8Array, p: { token: string; outstanding: bigint; validUntil: bigint; payer?: string }): xdr.Operation {
    return new Contract(vault).call('authorize_invoice', bytes32(reference), addr(p.token), i128(p.outstanding), u64(p.validUntil), p.payer ? addr(p.payer) : xdr.ScVal.scvVoid());
  }

  /** Owner: removes an invoice's authorized amount, so its payments are no longer limited. */
  forgetInvoiceDueOp(vault: string, reference: Uint8Array): xdr.Operation {
    return new Contract(vault).call('forget_invoice_due', bytes32(reference));
  }

  // Clients with their own terms: payments from a payer address (a client's
  // wallet, or a second inbox for clients abroad) split by its terms.

  /** Owner: payments from `payer` without invoice terms split by `t` (e.g. a client abroad: VAT 0). */
  expectPayerOp(vault: string, payer: string, t: { vatBps: number; withholdingBps: number; buckets: Rule['buckets'] }): xdr.Operation {
    return new Contract(vault).call('expect_payer', addr(payer), invoiceTermsToScVal(t));
  }

  forgetPayerOp(vault: string, payer: string): xdr.Operation {
    return new Contract(vault).call('forget_payer', addr(payer));
  }

  async payerTerms(vault: string, payer: string): Promise<{ vatBps: number; withholdingBps: number; buckets: Rule['buckets'] } | null> {
    const n = scValToNative(await this.read(vault, 'payer', addr(payer))) as { vat_bps: number; withholding_bps: number; buckets: { name: string; bps: number }[] } | null | undefined;
    return n ? { vatBps: Number(n.vat_bps), withholdingBps: Number(n.withholding_bps), buckets: n.buckets.map((b) => ({ name: String(b.name), bps: Number(b.bps) })) } : null;
  }

  // Corrections: tax a payment did not owe goes back to the owner after the notice.

  /** Owner: take `amount` of a period's bucket back; anyone applies it after the vault's notice. */
  proposeCorrectionOp(vault: string, c: { period: number; token: string; bucket: string; amount: bigint }): xdr.Operation {
    return new Contract(vault).call('propose_correction', u32(c.period), addr(c.token), xdr.ScVal.scvSymbol(c.bucket), i128(c.amount));
  }

  /** Anyone, once the correction's notice has passed: pays it to the owner. */
  applyCorrectionOp(vault: string, id: number): xdr.Operation {
    return new Contract(vault).call('apply_correction', u32(id));
  }

  cancelCorrectionOp(vault: string, id: number): xdr.Operation {
    return new Contract(vault).call('cancel_correction', u32(id));
  }

  // Reserve in the tax's currency: swap reserve received in USDC into EURC.

  /** Owner: how to convert (swapper, oracle, tolerance); applies after the notice. */
  proposeConversionOp(vault: string, c: Conversion): xdr.Operation {
    return new Contract(vault).call('propose_conversion', conversionToScVal(c));
  }

  /** Owner: stop converting, at once. */
  stopConversionOp(vault: string): xdr.Operation {
    return new Contract(vault).call('stop_conversion');
  }

  /** Anyone (the keeper): swap what `period` holds in the from-token. */
  convertOp(vault: string, period: number): xdr.Operation {
    return new Contract(vault).call('convert', u32(period));
  }

  // Yield: lend part of the reserve through a strategy the owner chose.

  /** Owner: a strategy that may hold up to `maxBps` of the reserve; applies after the notice. */
  proposeStrategyOp(vault: string, adapter: string, maxBps: number): xdr.Operation {
    return new Contract(vault).call('propose_strategy', addr(adapter), u32(maxBps));
  }

  /** Owner: stop at once and bring everything back. */
  stopStrategyOp(vault: string): xdr.Operation {
    return new Contract(vault).call('stop_strategy');
  }

  /** Anyone (the keeper): move liquid reserve into the strategy up to its share. */
  investOp(vault: string): xdr.Operation {
    return new Contract(vault).call('invest');
  }

  /** Owner: take what the reserve has earned. */
  harvestOp(vault: string, token: string): xdr.Operation {
    return new Contract(vault).call('harvest', addr(token));
  }

  // Moving country: the inbox (the user's payment address) moves to a new vault after the notice.

  /** Owner: move the inbox to `newVault` (same owner) after the current vault's notice. */
  proposeVaultOp(inbox: string, newVault: string): xdr.Operation {
    return new Contract(inbox).call('propose_vault', addr(newVault));
  }

  cancelMoveOp(inbox: string): xdr.Operation {
    return new Contract(inbox).call('cancel_move');
  }

  /** A plain SEP-41 transfer, e.g. a payment into an inbox. */
  transferOp(token: string, from: string, to: string, amount: bigint): xdr.Operation {
    return new Contract(token).call('transfer', addr(from), addr(to), i128(amount));
  }

  // ---- reads ----

  async quote(vault: string, gross: bigint): Promise<Split> {
    return splitFromScVal(await this.read(vault, 'quote', i128(gross)));
  }

  /** What can still be received for an invoice, if its owner authorized an amount. */
  async invoiceDue(vault: string, reference: Uint8Array): Promise<{ token: string; outstanding: bigint; validUntil: bigint; payer?: string } | undefined> {
    const v = scValToNative(await this.read(vault, 'invoice_due', bytes32(reference))) as { token: string; outstanding: bigint; valid_until: bigint; payer?: string | null } | null | undefined;
    return v ? { token: v.token, outstanding: BigInt(v.outstanding), validUntil: BigInt(v.valid_until), ...(v.payer ? { payer: v.payer } : {}) } : undefined;
  }

  /** Whether the vault already counted this payer's operation (while its window lasts). */
  async paymentProcessed(vault: string, payer: string, payment: Uint8Array): Promise<boolean> {
    return scValToNative(await this.read(vault, 'payment_processed', addr(payer), bytes32(payment))) === true;
  }

  /** Exactly what `receive` will do now for a payment from `from` in `token` (fixed amounts included). */
  async quoteIn(vault: string, p: { from: string; token: string; reference?: Uint8Array; gross: bigint }): Promise<Split> {
    return splitFromScVal(await this.read(vault, 'quote_in', addr(p.from), addr(p.token), bytes32(p.reference ?? new Uint8Array(32)), i128(p.gross)));
  }

  async payout(vault: string): Promise<string> {
    return String(scValToNative(await this.read(vault, 'payout')));
  }

  async pendingPayout(vault: string): Promise<{ payout: string; readyAt: bigint } | null> {
    const n = scValToNative(await this.read(vault, 'pending_payout')) as { payout: string; ready_at: bigint } | null | undefined;
    return n ? { payout: String(n.payout), readyAt: BigInt(n.ready_at) } : null;
  }

  async pendingToken(vault: string): Promise<{ token: string; readyAt: bigint } | null> {
    const n = scValToNative(await this.read(vault, 'pending_token')) as { token: string; ready_at: bigint } | null | undefined;
    return n ? { token: String(n.token), readyAt: BigInt(n.ready_at) } : null;
  }

  async accepts(vault: string, token: string): Promise<boolean> {
    return Boolean(scValToNative(await this.read(vault, 'accepts', addr(token))));
  }

  async pendingFixed(vault: string): Promise<{ fixed: Fixed[]; readyAt: bigint } | null> {
    const n = scValToNative(await this.read(vault, 'pending_fixed')) as { fixed: unknown; ready_at: bigint } | null | undefined;
    return n ? { fixed: fixedFromNative(n.fixed), readyAt: BigInt(n.ready_at) } : null;
  }

  async config(vault: string): Promise<VaultConfig> {
    const n = scValToNative(await this.read(vault, 'config')) as Record<string, unknown>;
    return {
      owner: String(n.owner),
      payout: String(n.payout ?? n.owner),
      fixed: fixedFromNative(n.fixed),
      rule: ruleFromNative(n.rule as Record<string, unknown>),
      taxDestination: String(n.tax_destination),
      noticeSecs: BigInt(n.notice_secs as bigint),
      period: periodKindFromNative(n.period),
      dues: duesFromNative(n.dues),
      tokens: (n.tokens as string[]).map(String),
    };
  }

  async currentPeriod(vault: string): Promise<number> {
    return Number(scValToNative(await this.read(vault, 'current_period')));
  }

  /** When all of a period's reserve can be released (the latest bucket due date). */
  async dueDate(vault: string, period: number): Promise<bigint> {
    return BigInt(scValToNative(await this.read(vault, 'due_date', u32(period))) as bigint);
  }

  /** When one bucket of a period falls due (`vat`, `irpf`...). */
  async bucketDueDate(vault: string, period: number, bucket: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(vault, 'bucket_due_date', u32(period), xdr.ScVal.scvSymbol(bucket))) as bigint);
  }

  async period(vault: string, period: number, token: string): Promise<PeriodState> {
    const n = scValToNative(await this.read(vault, 'period', u32(period), addr(token))) as Record<string, unknown>;
    const map = (x: unknown) => {
      const out: Record<string, bigint> = {};
      for (const [k, v] of Object.entries((x ?? {}) as Record<string, bigint>)) out[k] = BigInt(v);
      return out;
    };
    return {
      buckets: map(n.buckets),
      reserved: BigInt(n.reserved as bigint),
      paid: BigInt(n.paid as bigint),
      released: BigInt(n.released as bigint),
      converted: BigInt((n.converted as bigint | undefined) ?? 0n),
      income: BigInt((n.income as bigint | undefined) ?? 0n),
      withheld: BigInt((n.withheld as bigint | undefined) ?? 0n),
      paidBuckets: map(n.paid_buckets),
      fixed: map(n.fixed),
      deposited: BigInt((n.deposited as bigint | undefined) ?? 0n),
    };
  }

  /** Open scheduled payments of a vault. */
  async scheduledPayments(vault: string): Promise<ScheduledPayment[]> {
    const ids = (scValToNative(await this.read(vault, 'scheduled_ids')) as number[]).map(Number);
    const out: ScheduledPayment[] = [];
    for (const id of ids) {
      const s = scValToNative(await this.read(vault, 'scheduled', u32(id))) as { at: bigint; payments: { period: number; token: string; bucket: string; amount: bigint }[]; to: string } | null;
      if (s) out.push({ id, at: BigInt(s.at), to: String(s.to), payments: s.payments.map((p) => ({ period: Number(p.period), token: String(p.token), bucket: String(p.bucket), amount: BigInt(p.amount) })) });
    }
    return out;
  }

  /** Open corrections of a vault. */
  async corrections(vault: string): Promise<Correction[]> {
    const ids = (scValToNative(await this.read(vault, 'correction_ids')) as number[]).map(Number);
    const out: Correction[] = [];
    for (const id of ids) {
      const c = scValToNative(await this.read(vault, 'correction', u32(id))) as { period: number; token: string; bucket: string; amount: bigint; ready_at: bigint } | null;
      if (c) out.push({ id, period: Number(c.period), token: String(c.token), bucket: String(c.bucket), amount: BigInt(c.amount), readyAt: BigInt(c.ready_at) });
    }
    return out;
  }

  /** The conversion in force, or null. */
  async conversion(vault: string): Promise<Conversion | null> {
    const n = scValToNative(await this.read(vault, 'conversion')) as Record<string, unknown> | null | undefined;
    return n ? conversionFromNative(n) : null;
  }

  /** The yield strategy in force, or null. */
  async strategy(vault: string): Promise<Strategy | null> {
    const n = scValToNative(await this.read(vault, 'strategy')) as Record<string, unknown> | null | undefined;
    return n ? { adapter: String(n.adapter), token: String(n.token), maxBps: Number(n.max_bps) } : null;
  }

  /** The reserve in `token` due within two weeks (or past due), which `invest` keeps in the vault. */
  async dueSoon(vault: string, token: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(vault, 'due_soon', addr(token))) as bigint);
  }

  /** Whether a stopped strategy is still bringing its reserve back (`invest` finishes it). */
  async stopping(vault: string): Promise<boolean> {
    return scValToNative(await this.read(vault, 'stopping')) as boolean;
  }

  /** What `invest` would move now: positive into the strategy, negative back to the vault. */
  async investPreview(vault: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(vault, 'invest')) as bigint);
  }

  /** Where the reserve in `token` is and what it has earned. */
  async position(vault: string, token: string): Promise<Position> {
    const n = scValToNative(await this.read(vault, 'position', addr(token))) as Record<string, bigint>;
    return { held: BigInt(n.held), liquid: BigInt(n.liquid), invested: BigInt(n.invested), surplus: BigInt(n.surplus) };
  }

  /** The registry a vault follows for its VAT, or null. */
  async feed(vault: string): Promise<{ registry: string; country: string; rate: string; maxBps: number } | null> {
    const n = scValToNative(await this.read(vault, 'feed')) as Record<string, unknown> | null | undefined;
    if (!n) return null;
    return { registry: String(n.registry), country: String(n.country), rate: String(n.rate), maxBps: Number(n.max_bps) };
  }

  /** A registry's dated entries for one rate, oldest first. */
  async rateSchedule(registry: string, country: string, rate: string): Promise<{ from: bigint; bps: number }[]> {
    const n = scValToNative(await this.read(registry, 'schedule', xdr.ScVal.scvSymbol(country), xdr.ScVal.scvSymbol(rate))) as { from: bigint; bps: number }[];
    return (n ?? []).map((x) => ({ from: BigInt(x.from), bps: Number(x.bps) }));
  }

  async registryMinNotice(registry: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(registry, 'min_notice')) as bigint);
  }

  /** The vault an inbox pays into now. */
  async inboxVault(inbox: string): Promise<string> {
    return String(scValToNative(await this.read(inbox, 'vault')));
  }

  async balance(token: string, holder: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(token, 'balance', addr(holder))) as bigint);
  }
}

/** Longest payment window the vault accepts, in seconds (7 days). */
export const MAX_PAYMENT_WINDOW_SECS = 7 * 86_400;

/**
 * A new payment-operation id: 32 random bytes, no personal data. Make it once per payment
 * and reuse it when that payment is retried; a new payment of the same invoice gets a new one.
 */
export function newPaymentId(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32));
}

/** Unix seconds until which a payment may land: `seconds` from `now` (1 hour by default, at most 7 days). */
export function paymentDeadline(seconds = 3_600, now = Date.now()): bigint {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > MAX_PAYMENT_WINDOW_SECS) throw new KyrosError(`payment window must be 0 to ${MAX_PAYMENT_WINDOW_SECS} seconds`);
  return BigInt(Math.floor(now / 1000) + seconds);
}

/**
 * The id of one line of a payout run: sha256(run id ‖ line number ‖ reference), so the same run
 * retried gets the same ids and pays nothing twice. `run` is 32 bytes, made once per run (`newPaymentId()`).
 */
export function payoutPaymentId(run: Uint8Array, line: number, reference: Uint8Array): Uint8Array {
  if (run.length !== 32) throw new KyrosError('the run id must be 32 bytes');
  const n = Buffer.alloc(4);
  n.writeUInt32BE(line);
  return new Uint8Array(hash(Buffer.concat([Buffer.from(run), n, Buffer.from(reference)])));
}

/** A 32-byte invoice reference: sha256 of the invoice number (only the hash goes onchain). */
export function invoiceReference(invoiceNumber: string): Uint8Array {
  return new Uint8Array(hash(Buffer.from(invoiceNumber, 'utf8')));
}
