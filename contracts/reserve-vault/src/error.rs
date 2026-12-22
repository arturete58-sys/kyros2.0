//! The vault's errors.
use crate::*;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    /// The rule is invalid (VAT over 100%, buckets over the base, duplicate or reserved names, too many buckets).
    InvalidRule = 1,
    InvalidAmount = 2,
    /// The vault does not accept this token.
    TokenNotAccepted = 3,
    /// The period's due date has not passed yet.
    NotDue = 4,
    NothingToRelease = 5,
    /// More than the bucket holds.
    ExceedsReserve = 6,
    NoPendingChange = 7,
    /// The notice period has not passed yet.
    ChangeNotReady = 8,
    UnknownBucket = 9,
    NoTokens = 10,
    /// The change has already taken effect.
    AlreadyInForce = 11,
    /// The vault is not following a rate registry.
    NotFollowing = 12,
    /// The registry's advance notice is shorter than the vault's.
    RegistryNoticeTooShort = 13,
    /// The registry does not list this rate.
    UnknownRate = 14,
    /// The registry's rate today differs from the vault's VAT, or is above the ceiling:
    /// align the rule first, so following changes nothing today.
    RateMismatch = 15,
    /// No reserve currency conversion is set.
    NoConversion = 16,
    /// The conversion is invalid (a token the vault does not accept, the same token twice, tolerance over 100%).
    InvalidConversion = 17,
    /// The oracle has no price, or its price is older than allowed.
    PriceUnavailable = 18,
    /// The swap returned less than the oracle price minus the owner's tolerance.
    SwapBelowFloor = 19,
    /// The period holds nothing in that token.
    NothingToConvert = 20,
    /// No yield strategy is set.
    NoStrategy = 21,
    /// The strategy does not work for this vault, holds a token the vault does not accept,
    /// or its share is over 100%.
    InvalidStrategy = 22,
    /// A strategy is already set: stop it first.
    StrategyInUse = 23,
    /// Not enough liquid reserve, even after withdrawing from the strategy.
    Illiquid = 24,
    /// A muxed destination whose account is not the tax destination.
    WrongDestination = 25,
    /// Invoice terms whose withholding and buckets together exceed the base.
    InvalidTerms = 26,
    /// No terms are registered for that invoice reference.
    UnknownInvoice = 27,
    /// A period kind that cannot be used (`Months(n)` with n not dividing 12).
    InvalidPeriod = 28,
    /// A due rule that cannot be used (a month or day out of range).
    InvalidDue = 29,
    /// An earlier due date must still be at least the notice period away.
    DueTooSoon = 30,
    /// No scheduled payment with that id.
    UnknownPayment = 31,
    /// A scheduled payment's date has not come yet.
    NotYet = 32,
    /// Too many payments or periods in one call.
    TooMany = 33,
    /// No terms registered for that payer.
    UnknownPayer = 34,
    /// No pending correction with that id.
    UnknownCorrection = 35,
    /// Fixed amounts that cannot be used (too many, not positive, the `vat`
    /// bucket, a token the vault does not accept, the same bucket twice).
    InvalidFixed = 36,
    /// A deposit into a period that has not started.
    FuturePeriod = 37,
    /// The vault already accepts that token.
    AlreadyAccepted = 38,
    /// A payout address that cannot hold one of the vault's tokens, or a tax
    /// destination that can hold none (a Stellar account without the
    /// trustline): every payment to it would fail.
    CannotHold = 39,
    /// An amount or a date beyond what the vault can represent (i128 amounts,
    /// u64 seconds). No real payment reaches it; the operation is refused
    /// whole and nothing changes.
    MathOverflow = 40,
    /// A price or a scale of zero where one is needed to divide.
    DivisionByZero = 41,
    /// A notice period longer than `MAX_NOTICE_SECS`, or shorter than
    /// `MIN_MAINNET_NOTICE_SECS` on Stellar's public network.
    InvalidNotice = 42,
    /// On Stellar's public network, the reserve of one token would pass
    /// `MAINNET_BETA_MAX_HELD`, the beta's limit per vault. The payment or
    /// deposit is refused whole and nothing changes.
    OverBetaCap = 43,
    /// This payment operation was already counted: a retry books and moves nothing.
    PaymentAlreadyProcessed = 44,
    /// The payment operation's `valid_until` has passed.
    PaymentExpired = 45,
    /// The payment operation is valid further ahead than `MAX_PAYMENT_WINDOW_SECS`.
    InvalidPaymentWindow = 46,
    /// The payment is more than what is still authorized for its invoice.
    InvoiceOverpaid = 47,
    /// The invoice's authorized amount has expired: the owner authorizes it again.
    InvoiceExpired = 48,
    /// The invoice's amount is authorized in another token.
    InvoiceTokenMismatch = 49,
    /// The invoice's amount is authorized for another payer.
    InvoicePayerMismatch = 50,
    /// The all-zero reference names no invoice (inbox sweeps carry it): it takes no authorized amount.
    InvalidReference = 51,
}
