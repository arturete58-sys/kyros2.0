# Kyros internal security audit, December 2026

**This is an internal audit, done by the Kyros team. No external firm has
audited Kyros yet.** It records what we checked before the mainnet beta,
how, and what we found, so anyone can verify it. An external audit will
follow when the project is funded.

| | |
| --- | --- |
| Date | 2 December 2026 |
| Commit | `92899a4` (main), contracts version 0.1.0 plus the mainnet beta cap |
| Scope | The contracts in [AUDIT_SCOPE.md](AUDIT_SCOPE.md): Reserve Vault, shared types, Router, Inbox, CCTP receiver, Rate Registry, Soroswap swapper, Blend strategy |
| Result | No open critical, high or medium finding in the code that runs on mainnet at launch. Five low or informational findings, each accepted or mitigated below. |

## How to read this

The beta on Stellar's public network is limited on purpose, so that a bug
we did not find can only do limited harm:

- **500 per vault.** A vault holds at most 500 of each reserve token
  (500 USDC or 500 EURC). The contract enforces it on mainnet
  (`MAINNET_BETA_MAX_HELD`, error `OverBetaCap`).
- **A notice period of at least one day** on every change that could
  redirect the reserve. The contract refuses to deploy a mainnet vault
  without it (`MIN_MAINNET_NOTICE_SECS`).
- **Only the core at launch.** Payments, the split, the reserve, tax
  payments and releases. Yield, currency conversion, cross-chain payments,
  passkey wallets and public money stay off on mainnet until later.

## Methods and evidence

Every line below links to something anyone can rerun or open.

| Method | What it checks | Evidence |
| --- | --- | --- |
| Unit and adversarial tests | 162 tests across the contracts, including one test per threat for every contract ([threat model](../threat-model.md)) | [CI](https://github.com/arturete58-sys/kyros2.0/actions/workflows/ci.yml), run on every change |
| Property tests | The invariants of each contract checked after every step of random scenarios (proptest) | Same CI run; `contracts/test-suites/src/scenarios` |
| Fuzzing | Six cargo-fuzz targets (the split, the CCTP message parser, vault, inbox, router and registry operations), ten minutes each every night | [Nightly fuzz](https://github.com/arturete58-sys/kyros2.0/actions/workflows/nightly-fuzz.yml); last run before this audit: [1 Dec 2026](https://github.com/arturete58-sys/kyros2.0/actions/runs/46726165741), no crash |
| Mutation testing | Whether the tests notice a change to the code, one operator at a time (cargo-mutants) | Score 90.3% ([weekly run](https://github.com/arturete58-sys/kyros2.0/actions/workflows/mutants.yml), last on [29 Nov 2026](https://github.com/arturete58-sys/kyros2.0/actions/runs/46260288767)) |
| Coverage | Lines of contract code the tests run | 95.0% ([badge](../../contracts/README.md)) |
| Static analysis | Clippy with every warning as an error, checked arithmetic enforced by lint | Clean on the audited commit |
| Dependencies | RustSec advisories for every crate in the contracts' graph | `cargo audit`: no vulnerability; warnings in finding F1 |
| Manual review | Five passes, line by line, of every contract | [security-review.md](../security-review.md) |
| Reproducible builds | Each release's wasm hashes and GitHub build attestations | [release.yml](../../.github/workflows/release.yml), [AUDIT_SCOPE.md](AUDIT_SCOPE.md) |

## Mainnet checks done for this audit

| Check | Result |
| --- | --- |
| A mainnet vault cannot be deployed without a notice period of at least a day | Enforced in the constructor; test `a_mainnet_vault_without_notice_is_refused` |
| The beta cap stops payments and deposits past 500 per token, and never stops money leaving | Enforced in `add_held`; tests `on_mainnet_the_beta_caps_each_tokens_reserve_at_500` and `test_networks_have_no_beta_cap` |
| Nobody but the owner controls a vault | No admin and no upgrade path in the vault ([migration.md](../migration.md)); the deployer key holds no power over vaults once they exist |
| The Router holds nothing | Stateless; the payer signs exact transfers (adversarial suite `router.rs`) |
| The Rate Registry cannot move money or surprise a vault | It moves no money; a change applies only after its notice, only to vaults that chose to follow it, and never above the vault's own ceiling (suite `registry.rs`) |
| Mainnet tokens are the real ones | Circle's USDC (`GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`) and EURC (`GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2`), from `sdk/src/assets.ts` |
| Features with more moving parts are off at launch | Yield, conversion, cross-chain payments, passkey wallets and public money are not offered on mainnet |

## Findings

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| F1 | Informational | `cargo audit` lists nine "unsound" advisories in `heapless` 0.8 (RUSTSEC-2026-0574 to -0582) and two unmaintained crates (`chrono`, `paste`). `heapless` reaches the wasm through `soroban-sdk` → `stellar-strkey`, which uses only `heapless::String`; the advisories concern other types (`Deque`, `IndexMap`, `SortedLinkedList`, `Spsc`, the Treiber stack) and unwinding, and the contracts are built with `panic = "abort"`. `chrono` and `paste` are used only by the native test host and macros. | Accepted until `soroban-sdk` moves to `heapless` 0.9 |
| F2 | Low | About 10% of mutants survive. Most are exact bounds in the CCTP receiver, the strategy and change proposals, the registry's date ranges and the calendar. | Mitigated: the CCTP receiver and strategies are off on mainnet at launch; the rest is the next test work list |
| F3 | Low | No external audit yet. | Mitigated by the 500 cap, the one-day notice and the reduced feature set; an external audit follows funding |
| F4 | Informational | Scout (CoinFabrik's Soroban analyser) could not run: its build is broken upstream. | Recorded; the workflow `scout.yml` is ready to run when it is fixed |
| F5 | Informational | Circle can freeze USDC and EURC held anywhere, and Stellar's validators can freeze ledger entries by consensus (CAP-77). | Accepted risks of the network and the issuer, disclosed in the terms |

## What this means for users

Kyros on mainnet is a beta. Use small amounts: the contract will not hold
more than 500 of each currency per vault. The reserve is yours and you can
always pay it or release it once it is due; Kyros cannot touch it. If you
find a problem, report it privately as described in
[SECURITY.md](../../SECURITY.md).
