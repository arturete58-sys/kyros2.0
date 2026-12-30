/**
 * The payment operation of a payment link, kept in this browser until its window ends: the client who
 * reloads the page after a timeout, not knowing whether the payment went through, retries the same
 * operation, and the vault refuses it if it did (a new id would pay the invoice twice).
 */
import { newPaymentId, paymentDeadline } from 'kyros';
import { store } from './chain';

export interface PaymentOperation {
  payment: Uint8Array;
  validUntil: bigint;
}

/** `now` in milliseconds, as Date.now() and the SDK's paymentDeadline(). */
export function linkOperation(link: { vault: string; refHex: string; amount: bigint }, now = Date.now()): PaymentOperation {
  const key = `kyros.payop.${link.vault}.${link.refHex}.${link.amount}`;
  try {
    const x = JSON.parse(store.get(key) ?? 'null') as { payment: string; validUntil: string } | null;
    // Still inside its window: the same operation. Past it the vault refuses the old one, so a new one is safe.
    if (x && /^[0-9a-f]{64}$/.test(x.payment) && BigInt(x.validUntil) * 1000n >= BigInt(now)) return { payment: Buffer.from(x.payment, 'hex'), validUntil: BigInt(x.validUntil) };
  } catch {
    // An unreadable record: a new operation.
  }
  const op = { payment: newPaymentId(), validUntil: paymentDeadline(86_400, now) };
  store.set(key, JSON.stringify({ payment: Buffer.from(op.payment).toString('hex'), validUntil: op.validUntil.toString() }));
  return op;
}
