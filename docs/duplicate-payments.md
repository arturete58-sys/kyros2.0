# Duplicate payments

A payment that went through must never be paid again because a wallet, a
shop or an agent retried it. An invoice, though, can be paid in parts, by
several transactions, and a credit note or a refund can change what is still
owed. The Reserve Vault keeps the two apart.

## Invoice reference and payment operation

| | What it names | Who chooses it | Onchain |
| --- | --- | --- | --- |
| `reference` | The invoice: sha256 of its number | The invoice | 32-byte hash, in the events |
| `payment` | One payment operation: this transfer of this amount | The payer's app, once per payment (`newPaymentId()`), kept for retries | 32-byte random id, a temporary entry while its window lasts |
| `valid_until` | Until when that payment may land | The payer's app (`paymentDeadline()`, at most 7 days ahead) | Checked against the ledger time |

Neither carries personal data: the reference is a hash, the operation id is
random bytes (or, for a payout run, a hash of the run's random id, the line
number and the reference).

## What happens in each case

| Case | What the vault does |
| --- | --- |
| A retry of a payment that went through (same `payment`) | Refuses it with `PaymentAlreadyProcessed` (44). Nothing moves, nothing is booked. |
| A retry of a payment that did not go through | Accepts it: nothing was recorded, because a failed transaction changes nothing. |
| The same payment submitted twice at once | Soroban applies the two transactions one after the other (they write the same entry); the second is refused. |
| An invoice paid in parts | Each part is its own operation with its own `payment`: all are accepted. The invoice is never closed by its first payment. |
| Several transactions for one invoice (from different payers or wallets) | Accepted, each split by the invoice's terms. |
| A payment after its `valid_until` | Refused with `PaymentExpired` (45). The app asks for a new payment. |
| A window longer than 7 days | Refused with `InvalidPaymentWindow` (46). |
| An overpayment | Refused with `InvoiceOverpaid` (47) when the owner authorized what is still owed (`authorize_invoice`); partial payments count down from it. Without an authorization a vault does not know an invoice's total, and accepts the payment. |
| A credit note (abono) | The owner authorizes the lower amount still owed; payments above it are refused. |
| A refund (devolución) | Made outside the vault, from the owner's payout address: the vault never sends money back to a payer. If the invoice is to be paid again, the owner authorizes the amount again. |
| A payment in the wrong currency for an authorized invoice | Refused with `InvoiceTokenMismatch` (49). |
| An authorized invoice past its date | Refused with `InvoiceExpired` (48). |
| Inbox sweeps and CCTP mints | Each gets its own id: the Inbox hashes itself and its sweep count, both stored values (never the ledger or the time, which a transaction can only read once it is applied, so an id built from them falls outside the footprint the simulation recorded and the sweep fails on chain: the first testnet run found it, unit tests could not); the CCTP receiver hashes Circle's message, which can only be minted once. |

`quote_in` applies the same invoice checks, so an app sees an overpayment
before it asks the payer to sign.

## Storage, expiry and cost

- The operation record is temporary storage, extended for the window plus a
  day counted at one ledger per second. Ledgers close every five seconds or
  so, so the record outlives its window several times over. The window is
  checked by ledger time, so a payment cannot be replayed once its record
  has expired. Test:
  `the_record_of_an_operation_outlives_its_window_even_at_one_ledger_a_second`.
- The authorized amount is persistent storage, extended like the vault's
  other entries. An archived entry is restored by the transaction that
  needs it (Protocol 23), so it fails closed, never open.
- A payment writes one more small entry (32-byte key, a unit value) and, if
  the invoice is authorized, reads and writes one more. Its cost still does
  not grow with the number of payments, and the heaviest vault still fits
  mainnet's limits (`ttl_and_limits`, `the_heaviest_vault_stays_within_the_network_limits`).
- The vault's wasm, built with `stellar contract build` (CLI 28.1.0), is
  100,616 bytes, below the 131,072-byte limit.

## Compatibility and upgrade

This changes the `receive` and `pay` interfaces (two arguments), the Router's
`Payout` and three events. Contracts here cannot be upgraded in place
(`docs/migration.md`): it is a new major version with a new vault wasm and a
new Router. Vaults already deployed keep the old interface and the old
Router; their owners move to a new vault as described in `docs/migration.md`.
The SDK, the app and the demo use the new interface. Plugins that pay into
an Inbox with plain transfers do not change.

Only Stellar testnet runs this version. Mainnet deployment is not
authorized.

## Tests

- Vault: `a_retried_payment_operation_books_and_moves_nothing`,
  `one_invoice_can_be_paid_in_parts_by_different_operations`,
  `an_operation_is_refused_after_its_window_or_with_a_window_too_long`,
  `the_record_of_an_operation_outlives_its_window_even_at_one_ledger_a_second`,
  `an_invoice_with_an_authorized_amount_is_never_paid_beyond_it`,
  `an_invoice_amount_is_in_one_token_and_expires`,
  `only_the_owner_authorizes_an_invoice_amount`.
- Router: `a_router_payment_retried_with_the_same_operation_is_paid_once`,
  `a_batch_repeating_an_operation_pays_nothing`.
- SDK: the operation's arguments, the payment window and the stable ids of
  a payout run.
- Testnet (`sdk/src/demo/testnet.ts`): a retried payment refused with #44
  and nothing moved; an invoice of 220 paid in two parts and a third
  payment refused with #47.
