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
 * transaction that was applied is refused the same way, and the RPC's history can be behind the ledger that
 * refused it: only a history read at that ledger or later, without the transaction in it, proves it.
 */
export async function neverApplied(read: () => Promise<{ status: string; latestLedger?: number }>, refusedAt: number, waitMs = 1000): Promise<boolean> {
  for (let i = 0; i < 15; i++) {
    const r = await read().catch(() => null);
    if (r && r.status !== 'NOT_FOUND') return false;
    if (r && refusedAt > 0 && (r.latestLedger ?? 0) >= refusedAt) return true;
    await new Promise((res) => setTimeout(res, waitMs));
  }
  return false;
}
