//! Each payment operation counted once, and invoices never paid beyond what the owner authorized.
//!
//! Four things are kept apart:
//! - The invoice (`reference`, sha256 of the invoice number): several payments may settle one invoice
//!   (partial payments, payments from different transactions or wallets). It is never closed after its
//!   first payment.
//! - The payment operation (`payment`, 32 random bytes the payer's app chooses once per intended payment and
//!   reuses on every retry): a second `receive` with the same operation from the same payer is refused, so a
//!   retry after a timeout, of a payment that in fact went through, books and moves nothing. Different
//!   operations of the same invoice are different payments. An operation belongs to its payer, whose signature
//!   `receive` needs: nobody else can use it up first (an id is public once submitted, and an inbox's next
//!   one can be worked out).
//! - The window of an operation (`valid_until`, at most `MAX_PAYMENT_WINDOW_SECS` ahead): the record of an
//!   operation lives in temporary storage for at least that long, counting one second per ledger (ledgers
//!   close every five seconds or so), so it cannot expire while the operation is still accepted; after
//!   `valid_until` the operation is refused anyway.
//! - The amount authorized for an invoice (optional, `authorize_invoice`): payments in its token reduce what
//!   is outstanding, and one above it (an overpayment, or a second full payment of the same invoice) is refused
//!   whole. It may name the only payer it accepts: without one, anyone who knows the invoice's reference can
//!   pay part of it (their money, to the owner), and a full payment sent after that is above what is left. A credit note lowers it and a refund to the payer may raise it, both by authorizing the new amount;
//!   money already received is never reversed here (refunds leave from the owner's payout address).
//!
//! Nothing personal or fiscal is stored: hashes, a token, amounts and times, which the events already publish.
use crate::*;

/// Furthest ahead a payment operation may be valid.
pub const MAX_PAYMENT_WINDOW_SECS: u64 = 7 * 86_400;
/// Extra ledgers an operation's record outlives its window.
const PAYMENT_TTL_MARGIN: u32 = 17_280;

/// What the owner authorized to be received for an invoice, in one token.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceDue {
    pub token: Address,
    /// What can still be received, in the token's smallest unit.
    pub outstanding: i128,
    /// Unix seconds after which no payment of the invoice is accepted until the owner authorizes again.
    pub valid_until: u64,
    /// The only payer accepted, if the owner names one.
    pub payer: Option<Address>,
}

/// The ledgers an operation's record must live: one per second of its window, plus a margin.
fn payment_ttl(e: &Env, valid_until: u64) -> Result<u32, VaultError> {
    let t = now(e);
    let Some(window) = valid_until.checked_sub(t) else {
        return Err(VaultError::PaymentExpired);
    };
    if window > MAX_PAYMENT_WINDOW_SECS {
        return Err(VaultError::InvalidPaymentWindow);
    }
    // window <= 604,800, so the sum fits a u32.
    let ledgers = (window as u32).saturating_add(PAYMENT_TTL_MARGIN);
    if ledgers > e.storage().max_ttl() {
        return Err(VaultError::InvalidPaymentWindow);
    }
    Ok(ledgers)
}

/// Refuses an operation already counted, expired, or valid too far ahead. Changes nothing.
pub(crate) fn check_payment(
    e: &Env,
    from: &Address,
    payment: &BytesN<32>,
    valid_until: u64,
) -> Result<u32, VaultError> {
    let ttl = payment_ttl(e, valid_until)?;
    if e.storage()
        .temporary()
        .has(&Key::PaymentDone(from.clone(), payment.clone()))
    {
        return Err(VaultError::PaymentAlreadyProcessed);
    }
    Ok(ttl)
}

/// Records the operation as counted, for its whole window.
pub(crate) fn record_payment(e: &Env, from: &Address, payment: &BytesN<32>, ttl: u32) {
    let k = Key::PaymentDone(from.clone(), payment.clone());
    let store = e.storage().temporary();
    store.set(&k, &true);
    store.extend_ttl(&k, ttl, ttl);
}

/// The invoice's authorized amount after a payment of `gross` in `token`, if one is authorized.
/// Refuses another token or payer, an expired authorization, and any amount above what is outstanding.
pub(crate) fn charge_invoice(
    e: &Env,
    from: &Address,
    reference: &BytesN<32>,
    token: &Address,
    gross: i128,
) -> Result<Option<InvoiceDue>, VaultError> {
    let Some(mut d) = e
        .storage()
        .persistent()
        .get::<Key, InvoiceDue>(&Key::InvoiceDue(reference.clone()))
    else {
        return Ok(None);
    };
    if d.token != *token {
        return Err(VaultError::InvoiceTokenMismatch);
    }
    if d.payer.as_ref().is_some_and(|p| p != from) {
        return Err(VaultError::InvoicePayerMismatch);
    }
    if now(e) > d.valid_until {
        return Err(VaultError::InvoiceExpired);
    }
    if gross > d.outstanding {
        return Err(VaultError::InvoiceOverpaid);
    }
    d.outstanding = sub(d.outstanding, gross)?;
    Ok(Some(d))
}

pub(crate) fn save_invoice_due(e: &Env, reference: &BytesN<32>, d: &InvoiceDue) {
    let k = Key::InvoiceDue(reference.clone());
    e.storage().persistent().set(&k, d);
    e.storage()
        .persistent()
        .extend_ttl(&k, TTL_THRESHOLD, PERIOD_TTL);
}

#[contractimpl]
impl ReserveVault {
    /// Authorizes what can still be received for an invoice, in one token, until `valid_until`: payments
    /// above it are refused. Authorizing again replaces it (a credit note lowers it, a refund may raise it);
    /// an amount of 0 accepts no further payment. `payer`, if given, is the only one accepted. The owner signs.
    pub fn authorize_invoice(
        e: Env,
        reference: BytesN<32>,
        token: Address,
        outstanding: i128,
        valid_until: u64,
        payer: Option<Address>,
    ) -> Result<(), VaultError> {
        let c = stored_config(&e);
        c.owner.require_auth();
        // Every sweep of every inbox carries the zero reference: a limit on it would stop them all.
        if reference == BytesN::from_array(&e, &[0; 32]) {
            return Err(VaultError::InvalidReference);
        }
        if outstanding < 0 {
            return Err(VaultError::InvalidAmount);
        }
        if !c.tokens.contains(&token) {
            return Err(VaultError::TokenNotAccepted);
        }
        if valid_until <= now(&e) {
            return Err(VaultError::InvoiceExpired);
        }
        let d = InvoiceDue {
            token,
            outstanding,
            valid_until,
            payer,
        };
        save_invoice_due(&e, &reference, &d);
        InvoiceAuthorized {
            reference,
            token: d.token,
            outstanding,
            payer: d.payer,
            valid_until,
        }
        .publish(&e);
        Ok(())
    }

    /// What can still be received for an invoice, if an amount is authorized.
    pub fn invoice_due(e: Env, reference: BytesN<32>) -> Option<InvoiceDue> {
        e.storage().persistent().get(&Key::InvoiceDue(reference))
    }

    /// Removes an invoice's authorized amount: its payments are then not limited. The owner signs.
    pub fn forget_invoice_due(e: Env, reference: BytesN<32>) {
        stored_config(&e).owner.require_auth();
        e.storage().persistent().remove(&Key::InvoiceDue(reference));
    }

    /// Whether a payer's operation was already counted (within its window).
    pub fn payment_processed(e: Env, payer: Address, payment: BytesN<32>) -> bool {
        e.storage()
            .temporary()
            .has(&Key::PaymentDone(payer, payment))
    }
}
