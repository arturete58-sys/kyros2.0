/**
 * Talking to Stellar testnet from the browser. Fees are paid by a "fee
 * payer": a throwaway testnet account created in this browser and funded by
 * friendbot. It pays network fees and deploys contracts; it never owns the
 * user's money (the vault's owner is the user's wallet).
 */
import { exclusive, neverApplied } from './exclusive';
import { Asset, BASE_FEE, Keypair, Networks, Operation, rpc, Transaction, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { t } from './i18n';
import { KyrosClient, retrying } from 'kyros';
import type { AppConfig } from './config';

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: keys live for this session only */
    }
  },
};
export { store };

const memory = new Map<string, Keypair>();

/** A testnet keypair kept in this browser under `name`. */
export function localKey(name: string): Keypair {
  const k = `kyros.key.${name}`;
  const saved = store.get(k);
  if (saved) return Keypair.fromSecret(saved);
  const kp = memory.get(k) ?? Keypair.random();
  memory.set(k, kp);
  store.set(k, kp.secret());
  return kp;
}

/**
 * A public RPC under load answers "preflight queue full; retry later" or a 503: its reads and simulations,
 * which change nothing, are asked again for up to half a minute. Sending a transaction is not here: see submit().
 */
export function patient(server: rpc.Server): rpc.Server {
  const simulate = server.simulateTransaction.bind(server);
  const account = server.getAccount.bind(server);
  server.simulateTransaction = (...a) => retrying(() => simulate(...a), { attempts: 7 });
  server.getAccount = (...a) => retrying(() => account(...a), { attempts: 7 });
  return server;
}

export class Chain {
  readonly server: rpc.Server;
  readonly client: KyrosClient;
  constructor(readonly cfg: AppConfig) {
    // Keys kept in the browser and a published faucet key are for testnet only:
    // this build refuses to run against the public network.
    if (cfg.networkPassphrase === Networks.PUBLIC) throw new Error('This build of Kyros is for testnet only.');
    this.server = patient(new rpc.Server(cfg.rpcUrl));
    this.client = new KyrosClient({ rpcUrl: cfg.rpcUrl, networkPassphrase: cfg.networkPassphrase });
  }

  get feePayer(): Keypair {
    return localKey('fee-payer');
  }

  /** Funds a testnet account with friendbot if it does not exist yet. On mainnet nothing is funded for free: see fundFeePayer. */
  async ensureAccount(pub: string): Promise<void> {
    try {
      await this.server.getAccount(pub);
      return;
    } catch {
      /* not created yet */
    }
    if (this.cfg.network === 'mainnet') throw new Error(t('errNoAccountMainnet'));
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(pub)}`).catch(() => null);
      if (r && (r.ok || r.status === 400)) break;
      await new Promise((res) => setTimeout(res, 2500));
    }
    for (let i = 0; i < 10; i++) {
      try {
        await this.server.getAccount(pub);
        return;
      } catch {
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
    throw new Error(t('errFriendbot'));
  }

  /**
   * Submits a signed transaction and waits for it. Returns its hash.
   *
   * Only the same signed transaction is ever sent again (one hash: it can apply at most once), and
   * only while it can still be included (its time bound): a TRY_AGAIN_LATER answer, or a transaction
   * dropped before inclusion, is not a failure of the payment. Before reporting one, the status is
   * read once more. What was seen (send answers, last status, ledgers) goes to the console as
   * `[tx]` lines, as evidence for intermittent failures.
   */
  async submit(tx: Transaction): Promise<string> {
    const hash = tx.hash().toString('hex');
    const trace: string[] = [];
    const log = (x: string) => trace.push(`${new Date().toISOString().slice(11, 19)} ${x}`);
    const maxTime = Number(tx.timeBounds?.maxTime ?? 0);
    const until = (maxTime > 0 ? Math.min(maxTime + 10, Math.floor(Date.now() / 1000) + 180) : Math.floor(Date.now() / 1000) + 40) * 1000;
    let badSeqAt = 0;
    // Once the network took it, a refusal no longer says it did not apply: only the ledger does.
    let taken = false;
    const send = async () => {
      const r = await this.server.sendTransaction(tx);
      const why = r.status === 'ERROR' ? (r.errorResult?.result().switch().name ?? 'error') : '';
      log(`send ${r.status}${why ? ` ${why}` : ''}${r.latestLedger ? ` ledger ${r.latestLedger}` : ''}`);
      if (why === 'txBadSeq') badSeqAt = r.latestLedger;
      if (r.status === 'ERROR') throw Object.assign(new Error(t('errRejected', { why })), { badSeq: why === 'txBadSeq' && !taken });
      if (r.status !== 'TRY_AGAIN_LATER') taken = true;
      return r.status;
    };
    let status: string = await send().catch((e) => {
      console.error(`[tx] ${hash} ${trace.join(' | ')}`);
      throw e;
    });
    let last = 'NOT_FOUND';
    while (Date.now() < until) {
      // Not accepted yet (busy RPC): the same transaction, a little later.
      if (status === 'TRY_AGAIN_LATER') {
        await new Promise((r) => setTimeout(r, 2000));
        status = await send().catch((e) => {
          if (!taken) throw e;
          return 'ERROR';
        });
        if (status !== 'ERROR') continue;
      }
      const done = await this.server.pollTransaction(hash, { attempts: 15, sleepStrategy: () => 1000 });
      last = String(done.status);
      if (done.status === 'SUCCESS') return hash;
      if (done.status === 'FAILED') {
        log(`FAILED ledger ${(done as { ledger?: number }).ledger ?? '?'}`);
        break;
      }
      // Still not found after 15 s: it may have been dropped; the same transaction again.
      log(`poll NOT_FOUND latest ${(done as { latestLedger?: number }).latestLedger ?? '?'}`);
      // A rejection now (e.g. txBadSeq) can mean it was already applied: keep reading its status.
      status = await send().catch(() => 'ERROR');
      if (status === 'DUPLICATE') status = 'PENDING';
      // ...or that another transaction took its number: once the ledger proves it, there is nothing to wait for.
      if (badSeqAt && (await neverApplied(() => this.server.getTransaction(hash), badSeqAt, maxTime))) {
        log('never applied: its sequence number was used by another transaction');
        console.warn(`[tx] ${hash} ${trace.join(' | ')}`);
        throw Object.assign(new Error(t('errRejected', { why: 'txBadSeq' })), { badSeq: true });
      }
    }
    // One last read: it may have been included while waiting.
    const final = await this.server.getTransaction(hash).catch(() => null);
    if (final?.status === 'SUCCESS') return hash;
    last = final ? String(final.status) : last;
    log(`final ${last}`);
    // Evidence, not a guess: whether the source account's sequence moved past this transaction's.
    const src = tx.source;
    const seq = await this.server
      .getAccount(src)
      .then((a) => a.sequenceNumber())
      .catch(() => '?');
    log(`seq account ${seq} tx ${tx.sequence} fee ${tx.fee}`);
    console.error(`[tx] ${hash} ${trace.join(' | ')}`);
    throw new Error(t('errTxStatus', { tx: hash.slice(0, 8), status: last }));
  }

  /**
   * Builds, signs and submits a transaction of a key kept in this browser: every one goes through here, one at
   * a time by account. `submit` reports `badSeq` only for a transaction that never applied (refused at the
   * door, or its number proven to be used by another), so building it again with the account's current number
   * cannot do anything twice. It happens when the RPC still reports the number from before the account's last
   * transaction, or when another session uses the same key (the test issuer).
   */
  async sendFrom(kp: Keypair, build: () => Promise<Transaction>): Promise<string> {
    await this.ensureAccount(kp.publicKey());
    return exclusive(kp.publicKey(), async () => {
      for (let attempt = 0; ; attempt++) {
        const tx = await build();
        tx.sign(kp);
        try {
          return await this.submit(tx);
        } catch (e) {
          if (attempt >= 4 || !(e as { badSeq?: boolean }).badSeq) throw e;
          await new Promise((res) => setTimeout(res, 3000));
        }
      }
    });
  }

  /** One operation signed and paid by a local keypair. */
  sendAs(kp: Keypair, op: xdr.Operation): Promise<string> {
    return this.sendFrom(kp, () => this.client.prepare(kp.publicKey(), op));
  }

  /** A new inbox of a vault, paid by this browser's fee payer. */
  deployInbox(vault: string) {
    return exclusive(this.feePayer.publicKey(), () => this.client.deployInbox(this.feePayer, Buffer.from(this.cfg.wasm.inbox, 'hex'), vault));
  }

  /** A new vault, paid by this browser's fee payer. */
  deployVault(o: Parameters<KyrosClient['deployVault']>[2]) {
    return exclusive(this.feePayer.publicKey(), () => this.client.deployVault(this.feePayer, Buffer.from(this.cfg.wasm.vault, 'hex'), o));
  }

  /** Classic operations (trustlines, payments) signed by a local keypair. */
  classicAs(kp: Keypair, ops: xdr.Operation[]): Promise<string> {
    return this.sendFrom(kp, async () => {
      const b = new TransactionBuilder(await this.server.getAccount(kp.publicKey()), { fee: BASE_FEE, networkPassphrase: this.cfg.networkPassphrase });
      ops.forEach((o) => b.addOperation(o));
      return b.setTimeout(60).build();
    });
  }

  asset(which: 'usd' | 'eur' | 'usdc'): Asset {
    const t = which === 'usdc' ? this.cfg.cctp!.usdc : this.cfg.tokens[which];
    return new Asset(t.code, t.issuer);
  }

  /** Every dollar token a vault takes: KUSD and Circle's USDC from other chains on testnet; Circle's USDC on mainnet (one token). */
  get dollarTokens(): string[] {
    return [...new Set([this.cfg.tokens.usd.contract, ...(this.cfg.cctp ? [this.cfg.cctp.usdc.contract] : [])])];
  }

  /** XLM the fee key keeps on mainnet: it pays network fees for the vault's automatic steps, never touches the money. */
  static readonly FEE_KEY_XLM = 3;

  /**
   * Mainnet: the user's wallet funds this device's fee key once (a few XLM), so the
   * vault's automatic steps (scheduled payments, sweeps, conversions) can run.
   * Kyros sends nothing and holds nothing: the key only pays fees.
   */
  async fundFeePayer(wallet: { address: string; signAndSend(op: xdr.Operation): Promise<string> }, onStep?: (s: string) => void): Promise<void> {
    if (this.cfg.network !== 'mainnet') return this.ensureAccount(this.feePayer.publicKey());
    const fp = this.feePayer.publicKey();
    let xlm = -1;
    try {
      const acct = await this.server.getAccount(fp);
      void acct;
      const h = await fetch(`https://horizon.stellar.org/accounts/${fp}`).then((r) => (r.ok ? r.json() : null));
      const native = (h?.balances as { asset_type: string; balance: string }[] | undefined)?.find((b) => b.asset_type === 'native');
      xlm = native ? Number(native.balance) : 0;
    } catch {
      xlm = -1;
    }
    if (xlm >= 1.5) return;
    onStep?.(t('stepFundFees', { xlm: String(Chain.FEE_KEY_XLM) }));
    const amount = String(Chain.FEE_KEY_XLM);
    await wallet.signAndSend(xlm < 0 ? Operation.createAccount({ destination: fp, startingBalance: amount }) : Operation.payment({ destination: fp, asset: Asset.native(), amount }));
  }

  /** Test money from the faucet (the test tokens' issuer) to a classic account that trusts them. */
  async faucet(to: Keypair, amount: string): Promise<void> {
    if (!this.cfg.faucetSecret) throw new Error(t('testnetOnly'));
    await this.classicAs(to, [Operation.changeTrust({ asset: this.asset('usd') })]);
    const issuer = Keypair.fromSecret(this.cfg.faucetSecret!);
    await this.classicAs(issuer, [Operation.payment({ destination: to.publicKey(), asset: this.asset('usd'), amount })]);
  }

  explorerTx(hash: string): string {
    return `https://stellar.expert/explorer/${this.cfg.network === 'mainnet' ? 'public' : 'testnet'}/tx/${hash}`;
  }
}
