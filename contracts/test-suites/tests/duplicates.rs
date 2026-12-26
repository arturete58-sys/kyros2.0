//! Adversarial review of the payment operations of contracts 0.2.0: what a third party can do
//! with someone else's operation id, invoice or inbox. Findings D1-D7 in docs/duplicate-payments.md.
#![allow(clippy::arithmetic_side_effects)] // test code: amounts are small and known
use kyros_inbox::{Inbox, InboxClient};
use kyros_reserve_vault::VaultError;
use kyros_test_suites::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{Address, BytesN};

const HOUR: u64 = 3_600;

fn b32(w: &World, n: u8) -> BytesN<32> {
    BytesN::from_array(&w.e, &[n; 32])
}

fn payer(w: &World, amount: i128) -> Address {
    let a = Address::generate(&w.e);
    w.mint(&a, amount);
    a
}

/// D1. A third party who sees a payer's operation id (it is public once submitted) pays one unit
/// with it first. The payer's own payment must still go through.
#[test]
fn a_third_party_cannot_use_up_someone_elses_operation_id() {
    let w = World::new();
    let until = w.e.ledger().timestamp() + HOUR;
    let (client, attacker) = (payer(&w, 121 * UNIT), payer(&w, UNIT));
    w.v.receive(&attacker, &w.token, &1, &b32(&w, 9), &b32(&w, 1), &until);
    let s = w.v.receive(
        &client,
        &w.token,
        &(121 * UNIT),
        &b32(&w, 7),
        &b32(&w, 1),
        &until,
    );
    assert_eq!((s.net, s.reserve), (80 * UNIT, 41 * UNIT));
}

/// D2. A sweep's operation id can be worked out by anyone (the inbox and its count): using it
/// first, for one unit, must not stop the inbox from being swept.
#[test]
fn a_third_party_cannot_block_an_inbox_with_its_next_operation_id() {
    let w = World::new();
    let i = InboxClient::new(&w.e, &w.e.register(Inbox, (w.v.address.clone(),)));
    let attacker = payer(&w, UNIT);
    let mut b = i.address.clone().to_xdr(&w.e);
    b.extend_from_array(&i.sweeps().to_be_bytes());
    let next = w.e.crypto().sha256(&b).to_bytes();
    let until = w.e.ledger().timestamp() + 7 * 24 * HOUR;
    w.v.receive(&attacker, &w.token, &1, &b32(&w, 0), &next, &until);
    w.mint(&i.address, 121 * UNIT);
    let s = i.sweep(&w.token);
    assert_eq!((s.net, s.reserve), (80 * UNIT, 41 * UNIT));
}

/// D3. The same payer's retry is still refused, and only theirs is recorded.
#[test]
fn a_retry_is_refused_by_payer() {
    let w = World::new();
    let until = w.e.ledger().timestamp() + HOUR;
    let (a, b) = (payer(&w, 10 * UNIT), payer(&w, 10 * UNIT));
    w.v.receive(&a, &w.token, &UNIT, &b32(&w, 7), &b32(&w, 1), &until);
    assert!(w.v.payment_processed(&a, &b32(&w, 1)));
    assert!(!w.v.payment_processed(&b, &b32(&w, 1)));
    assert_eq!(
        w.v.try_receive(&a, &w.token, &UNIT, &b32(&w, 8), &b32(&w, 1), &until),
        Err(Ok(VaultError::PaymentAlreadyProcessed))
    );
}

/// D4. Dust from a third party on an authorized invoice makes the client's full payment an
/// overpayment. Without a payer the vault cannot tell them apart (the outstanding amount says what
/// is left); naming the client keeps everybody else out.
#[test]
fn dust_on_an_invoice_blocks_its_full_payment_unless_the_owner_names_the_payer() {
    let w = World::new();
    let t = w.e.ledger().timestamp();
    let until = t + HOUR;
    let (client, attacker) = (payer(&w, 500 * UNIT), payer(&w, UNIT));
    let invoice = b32(&w, 7);
    // Open to anyone: one unit of dust, and the full amount no longer fits; what is left does.
    w.v.authorize_invoice(&invoice, &w.token, &(121 * UNIT), &(t + 24 * HOUR), &None);
    w.v.receive(&attacker, &w.token, &1, &invoice, &b32(&w, 1), &until);
    assert_eq!(
        w.v.try_receive(
            &client,
            &w.token,
            &(121 * UNIT),
            &invoice,
            &b32(&w, 2),
            &until
        ),
        Err(Ok(VaultError::InvoiceOverpaid))
    );
    let left = w.v.invoice_due(&invoice).unwrap().outstanding;
    assert_eq!(left, 121 * UNIT - 1);
    w.v.receive(&client, &w.token, &left, &invoice, &b32(&w, 2), &until);
    // For one payer only: nobody else can touch it.
    let named = b32(&w, 8);
    w.v.authorize_invoice(
        &named,
        &w.token,
        &(121 * UNIT),
        &(t + 24 * HOUR),
        &Some(client.clone()),
    );
    assert_eq!(
        w.v.try_receive(&attacker, &w.token, &1, &named, &b32(&w, 3), &until),
        Err(Ok(VaultError::InvoicePayerMismatch))
    );
    w.v.receive(
        &client,
        &w.token,
        &(121 * UNIT),
        &named,
        &b32(&w, 4),
        &until,
    );
    assert_eq!(w.v.invoice_due(&named).unwrap().outstanding, 0);
}

/// D5. The zero reference is the one every sweep carries: a limit on it would freeze every inbox
/// of the vault, so it is refused and the inbox keeps working.
#[test]
fn a_limit_on_the_empty_reference_cannot_freeze_the_inboxes() {
    let w = World::new();
    let i = InboxClient::new(&w.e, &w.e.register(Inbox, (w.v.address.clone(),)));
    let t = w.e.ledger().timestamp();
    assert_eq!(
        w.v.try_authorize_invoice(&b32(&w, 0), &w.token, &0, &(t + HOUR), &None),
        Err(Ok(VaultError::InvalidReference))
    );
    w.mint(&i.address, 121 * UNIT);
    assert_eq!(i.sweep(&w.token).reserve, 41 * UNIT);
}

/// D6. A known limit: money sent straight to the inbox carries no invoice, so it does not lower what
/// is authorized for one. The same invoice paid to the inbox and through the Router is taken twice;
/// the owner sees both and authorizes 0 (or refunds).
#[test]
fn an_invoice_paid_to_the_inbox_still_shows_as_due() {
    let w = World::new();
    let i = InboxClient::new(&w.e, &w.e.register(Inbox, (w.v.address.clone(),)));
    let t = w.e.ledger().timestamp();
    let client = payer(&w, 121 * UNIT);
    let invoice = b32(&w, 7);
    w.v.authorize_invoice(&invoice, &w.token, &(121 * UNIT), &(t + 24 * HOUR), &None);
    w.mint(&i.address, 121 * UNIT);
    i.sweep(&w.token);
    assert_eq!(w.v.invoice_due(&invoice).unwrap().outstanding, 121 * UNIT);
    // Closing it by hand is what stops a second payment.
    w.v.authorize_invoice(&invoice, &w.token, &0, &(t + 24 * HOUR), &None);
    assert_eq!(
        w.v.try_receive(
            &client,
            &w.token,
            &(121 * UNIT),
            &invoice,
            &b32(&w, 1),
            &(t + HOUR)
        ),
        Err(Ok(VaultError::InvoiceOverpaid))
    );
}

/// D7. A known limit: `deposit` (the owner's top-up of a reserve) carries no operation id, so one sent
/// twice is taken twice. Nothing is lost: both are the owner's reserve, never income, and what is not
/// used for tax comes back on the due date like the rest.
#[test]
fn a_deposit_sent_twice_is_taken_twice_and_stays_the_owners() {
    let w = World::new();
    let owner = payer(&w, 40 * UNIT);
    let q = w.v.current_period();
    w.v.deposit(&owner, &w.token, &q, &w.irpf(), &(20 * UNIT));
    w.v.deposit(&owner, &w.token, &q, &w.irpf(), &(20 * UNIT));
    let p = w.v.period(&q, &w.token);
    assert_eq!(
        (p.deposited, p.reserved, p.income),
        (40 * UNIT, 40 * UNIT, 0)
    );
    assert_eq!(p.buckets.get(w.irpf()).unwrap(), 40 * UNIT);
}
