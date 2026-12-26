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

The vault records an operation for its payer: the pair (payer, `payment`).
The id is public once a transaction is submitted, so an id on its own could be
used up by somebody else (finding D1 below).

## What happens in each case

| Case | What the vault does |
| --- | --- |
| A retry of a payment that went through (same payer, same `payment`) | Refuses it with `PaymentAlreadyProcessed` (44). Nothing moves, nothing is booked. |
| A retry of a payment that did not go through | Accepts it: nothing was recorded, because a failed transaction changes nothing. |
| The same payment submitted twice at once | Soroban applies the two transactions one after the other (they write the same entry); the second is refused. |
| An invoice paid in parts | Each part is its own operation with its own `payment`: all are accepted. The invoice is never closed by its first payment. |
| Several transactions for one invoice (from different payers or wallets) | Accepted, each split by the invoice's terms. |
| A payment after its `valid_until` | Refused with `PaymentExpired` (45). The app asks for a new payment. |
| A window longer than 7 days | Refused with `InvalidPaymentWindow` (46). |
| An overpayment | Refused with `InvoiceOverpaid` (47) when the owner authorized what is still owed (`authorize_invoice`); partial payments count down from it. Without an authorization a vault does not know an invoice's total, and accepts the payment. |
| A credit note (abono) | The owner authorizes the lower amount still owed; payments above it are refused. |
| A refund (devolución) | Made outside the vault, from the owner's payout address: the vault never sends money back to a payer. If the invoice is to be paid again, the owner authorizes the amount again. |
| A payment by somebody else on an invoice authorized for one payer | Refused with `InvoicePayerMismatch` (50), when the owner named the client in `authorize_invoice`. |
| An authorization for the empty reference | Refused with `InvalidReference` (51): every inbox sweep carries it. |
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
  101,360 bytes, below the 131,072-byte limit.

## Adversarial review of 0.2.0

Each finding has a test that reproduces it, in
`contracts/test-suites/tests/duplicates.rs` unless another file is named.

| | Finding | Result | Test |
| --- | --- | --- | --- |
| D1 | A third party saw a client's operation id and paid one unit with it first: the client's payment was refused with 44 | Fixed: operations are recorded by payer | `a_third_party_cannot_use_up_someone_elses_operation_id` |
| D2 | The next id of an inbox sweep can be worked out by anyone; using it up stopped the inbox | Fixed, as D1 | `a_third_party_cannot_block_an_inbox_with_its_next_operation_id` |
| D3 | The same payer's retry | Still refused | `a_retry_is_refused_by_payer` |
| D4 | One unit paid by anyone on an authorized invoice makes the client's full payment an overpayment | Mitigated: the owner can name the payer. Without one, the client pays what `invoice_due` says is left | `dust_on_an_invoice_blocks_its_full_payment_unless_the_owner_names_the_payer` |
| D5 | An authorization on the empty reference froze every inbox of the vault | Fixed: refused with 51 | `a_limit_on_the_empty_reference_cannot_freeze_the_inboxes` |
| D6 | Money sent straight to an inbox names no invoice, so an authorized one still shows as due | Known limit: the owner closes it by authorizing 0 | `an_invoice_paid_to_the_inbox_still_shows_as_due` |
| D7 | `deposit`, the owner's own top-up, has no operation id: sent twice, it is taken twice | Known limit: both are the owner's reserve and come back on the due date | `a_deposit_sent_twice_is_taken_twice_and_stays_the_owners` |
| D8 | The payment page made a new id each time it was opened, so a client who reloaded it after a timeout could pay twice | Fixed: the page keeps the id until its window ends | `app/e2e/passkey-flow.spec.ts`, "a payment link keeps its payment operation across reloads" |

Two inbox sweeps prepared at the same count: the second fails and is prepared
again; the inbox's money is swept once.

If the tax service is down, payments keep arriving and are split by the rule
the vault already has: no contract calls the service. What stops is setting a
new rule, because the app never works one out by itself. The end-to-end test
of the app cuts the service off and pays (`a freelancer signs up`).

## Compatibility and upgrade

This changes the `receive` and `pay` interfaces (two arguments), the Router's
`Payout` and three events; `authorize_invoice` takes the payer (or none), and
`payment_processed` takes the payer. Contracts here cannot be upgraded in place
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
