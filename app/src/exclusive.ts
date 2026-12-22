/**
 * One at a time by key: a Stellar account's transactions carry consecutive sequence numbers, so two built
 * at once from the same account take the same number and only one of them can ever land (the other ends as
 * txBadSeq or NOT_FOUND). This browser's fee payer signs both what the user approves and the automatic
 * steps (sweeps, scheduled payments), which run by themselves every few seconds: each waits for its turn.
 * With the Web Locks API the turn also holds across tabs, which share the same key.
 */
const last = new Map<string, Promise<unknown>>();

export function exclusive<T>(key: string, f: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(`kyros.account.${key}`, f) as Promise<T>;
  const run = (last.get(key) ?? Promise.resolve()).then(f, f);
  last.set(key, run.catch(() => undefined));
  return run;
}

/**
 * Whether a transaction refused as txBadSeq can no longer land and never did: its number was used by another
 * one (a key shared by several sessions, such as the test issuer). The refusal alone does not say it, because a
 * transaction that was applied is refused the same way. Nor does the RPC's history at the ledger it gave with the
 * refusal: that number is the RPC's own, and the node behind it, which is the one that refused, can already have
 * closed the next ledger. Proof is a history without the transaction LEDGER_MARGIN ledgers later, or one whose
 * last ledger closed after `maxTime` (Unix seconds, 0 for none), when no ledger can take it any more.
 */
export const LEDGER_MARGIN = 2;
export async function neverApplied(read: () => Promise<{ status: string; latestLedger?: number; latestLedgerCloseTime?: number }>, refusedAt: number, maxTime = 0, waitMs = 1000): Promise<boolean> {
  for (let i = 0; i < 25; i++) {
    const r = await read().catch(() => null);
    if (r && r.status !== 'NOT_FOUND') return false;
    if (r && refusedAt > 0 && (r.latestLedger ?? 0) >= refusedAt + LEDGER_MARGIN) return true;
    if (r && maxTime > 0 && Number(r.latestLedgerCloseTime ?? 0) > maxTime) return true;
    await new Promise((res) => setTimeout(res, waitMs));
  }
  return false;
}
