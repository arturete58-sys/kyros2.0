//! Money in: payments split on arrival, and deposits.
use crate::*;

#[contractimpl]
impl ReserveVault {
    /// Pulls `gross` of `token` from `from` (who must authorize the transfers):
    /// the net amount to the payout address, the reserve into the vault, booked to the
    /// current period. Called by the Router (the payer authorizes) and by the
    /// user's Inbox (the inbox contract authorizes).
    pub fn receive(
        e: Env,
        from: Address,
        token: Address,
        gross: i128,
        reference: BytesN<32>,
        payment: BytesN<32>,
        valid_until: u64,
    ) -> Result<Split, VaultError> {
        from.require_auth();
        if gross <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        // The same operation twice, or an expired one, is refused before anything is read or moved.
        let ttl = check_payment(&e, &from, &payment, valid_until)?;
        let mut c = effective(&e);
        if !c.tokens.contains(&token) {
            return Err(VaultError::TokenNotAccepted);
        }
        let due = charge_invoice(&e, &from, &reference, &token, gross)?;
        let (rule, mut s) = split_for(&e, &c.rule, &from, &reference, gross)?;
        c.rule = rule;
        let id = period_of(&c.period, now(&e));
        let mut p = load_period(&e, id, &token);
        // The period's fixed amounts come first, out of the net amount.
        for (bucket, take) in fixed_takes(&e, &c, &token, &p, s.net)?.iter() {
            credit(&mut p.buckets, &bucket, take)?;
            credit(&mut p.fixed, &bucket, take)?;
            s.fixed = add(s.fixed, take)?;
        }
        s.net = sub(s.net, s.fixed)?;
        s.reserve = add(s.reserve, s.fixed)?;
        // Books first, transfers last: every amount is checked before any
        // token moves (the host also refuses re-entry into the vault).
        credit(&mut p.buckets, &vat_symbol(&e), s.vat)?;
        for (b, part) in c.rule.buckets.iter().zip(s.parts.iter()) {
            credit(&mut p.buckets, &b.name, part)?;
        }
        p.reserved = add(p.reserved, s.reserve)?;
        p.income = add(p.income, s.base)?;
        // What the client withheld and paid to the tax office itself.
        p.withheld = add(p.withheld, sub(add(s.base, s.vat)?, s.gross)?)?;
        save_period(&e, id, &token, &p);
        add_held(&e, &token, s.reserve)?;
        if let Some(d) = due {
            save_invoice_due(&e, &reference, &d);
        }
        record_payment(&e, &from, &payment, ttl);
        bump_instance(&e);
        let t = token::Client::new(&e, &token);
        if s.net > 0 {
            t.transfer(&from, &c.payout, &s.net);
        }
        if s.reserve > 0 {
            t.transfer(&from, e.current_contract_address(), &s.reserve);
        }
        Received {
            token,
            period: id,
            from,
            reference,
            payment,
            gross,
            net: s.net,
            vat: s.vat,
            parts: s.parts.clone(),
            fixed: s.fixed,
            reserve: s.reserve,
        }
        .publish(&e);
        Ok(s)
    }

    /// Adds `amount` of `token` from `from` to `bucket` of `period` (the
    /// current one or an earlier one), e.g. the VAT and income-tax reserve on
    /// income received in another wallet. It is reserve like any other
    /// (locked until the bucket's due date, payable to the tax destination)
    /// but not income: the period's income does not change.
    pub fn deposit(
        e: Env,
        from: Address,
        token: Address,
        period: u32,
        bucket: Symbol,
        amount: i128,
    ) -> Result<(), VaultError> {
        from.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let c = active(&e);
        if !c.tokens.contains(&token) {
            return Err(VaultError::TokenNotAccepted);
        }
        if period > period_of(&c.period, now(&e)) {
            return Err(VaultError::FuturePeriod);
        }
        if !Self::bucket_names(&e, &c).contains(&bucket) {
            return Err(VaultError::UnknownBucket);
        }
        let mut p = load_period(&e, period, &token);
        credit(&mut p.buckets, &bucket, amount)?;
        p.reserved = add(p.reserved, amount)?;
        p.deposited = add(p.deposited, amount)?;
        save_period(&e, period, &token, &p);
        add_held(&e, &token, amount)?;
        bump_instance(&e);
        token::Client::new(&e, &token).transfer(&from, e.current_contract_address(), &amount);
        Deposited {
            token,
            period,
            from,
            bucket,
            amount,
        }
        .publish(&e);
        Ok(())
    }
}
