/**
 * Crypto-assets held privately: the owner writes each purchase, sale, exchange, reward and movement between wallets, and
 * the tax service answers with what is taxed, what it adds to the income tax and the contributions, and the reserve. The
 * figures stay in this browser and go only to the tax service. This screen moves, files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { isBacked, YearNote } from '../backed';
import { cryptoLedger, taxAssess, type CryptoLedger, type TaxAssessment } from '../tax-service';
import { emptyCrypto, germanCryptoFacts, hasFees, ledgerFacts, loadCrypto, MOVE, MOVE_ES, MOVE_FR, MOVE_PT, PENDING, YEAR_LOSS, incomeSaid, provisionsSaid, savingsSaid, saveCrypto, spanishCryptoFacts, type CryptoForm } from '../crypto';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { t, type Key } from '../i18n';
import { Button, pct, Technical, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';
import { Unbacked } from './VatDe';

const FORM = emptyYear();

function Answer({ a }: { a: TaxAssessment }) {
  const c = a.germany?.crypto, s = a.incomeTax?.savings;
  return (
    <section className="card" data-testid="cr-answer">
      {c && (
        <>
          <p style={{ fontWeight: 600 }}>{t('crAnswer')}</p>
          <Line id="cr-net" label={t('crNet')} value={eur(c.privateSalesNet)} />
          <Line id="cr-taxed" label={t('crTaxed')} value={eur(c.privateSales)} />
          <Line id="cr-rewards" label={t('crRewards')} value={eur(c.otherIncome)} />
          <Line id="cr-own" label={t('crOwn')} value={eur(c.ownTaxEur)} />
          <p className="tiny" data-testid="cr-order">{t(`crOrder_${c.order}` as Key)}</p>
          {c.ownTaxEur > 0 && <p className="card warn small" data-testid="cr-apart">{t('crApart', { amount: eur(c.ownTaxEur) })}</p>}
        </>
      )}
      {s && (
        <>
          <p style={{ fontWeight: 600 }}>{t('crAnswer')}</p>
          {s.ledger && <Line id="cr-es-gains" label={t('crEsGains')} value={eur(s.ledger.gainsCents / 100)} />}
          {s.ledger && <Line id="cr-es-yields" label={t('crEsYields')} value={eur(s.ledger.yieldsCents / 100)} />}
          {s.ledger && s.ledger.generalGainsCents > 0 && <Line id="cr-es-general" label={t('crEsGeneral')} value={eur(s.ledger.generalGainsCents / 100)} />}
          {!!s.ledger?.unclassifiedCents && <p className="card info small" data-testid="cr-lending">{t('crLending', { amount: eur(s.ledger.unclassifiedCents / 100) })}</p>}
          {s.ledger?.rewards?.some((r) => ['lending', 'pool', 'vault'].includes(r)) && <p className="card info small" data-testid="cr-deposits">{t('crDeposits')}</p>}
          {s.ledger && <p className="tiny muted" data-testid="cr-repurchase">{t('crRepurchase')}</p>}
          <Line id="cr-es-base" label={t('crEsBase')} value={eur(s.withActivity.baseCents / 100)} />
          <Line id="cr-es-tax" label={t('crEsTax')} value={eur(s.withActivity.taxCents.total / 100)} />
          {s.withActivity.taxCents.total > s.addedByActivityCents && <p className="card warn small" data-testid="cr-apart">{t('crApart', { amount: eur((s.withActivity.taxCents.total - s.addedByActivityCents) / 100) })}</p>}
        </>
      )}
      {isBacked(a) && a.result?.recommendedBps !== undefined && <Line id="cr-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      <Unbacked a={a} id="cr-unbacked" />
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

/** France and Portugal: the tax of the year on what was sold, apart from the activity, and which of the two ways is lower. */
function Ledger({ a }: { a: CryptoLedger }) {
  const { result: r } = a, option = a.scaleOption ?? a.aggregation, calc = a.eligibility.calculations[0];
  const net = r.balance?.net ?? r.net ?? 0, tax = option?.flatEur !== undefined && r.balance ? option.flatEur : r.balance ? r.balance.tax : r.tax?.total ?? undefined;
  const social = r.tax?.social ?? 0;
  return (
    <section className="card" data-testid="cr-answer">
      <p style={{ fontWeight: 600 }}>{t('crAnswer')}</p>
      <Line id="cr-net" label={t('crEsGains')} value={eur(net)} />
      {r.exempt && <p className="card info small" data-testid="cr-exempt">{t('crFrExempt')}</p>}
      {!!r.lostLoss && <p className="card info small">{t('crFrLost', { amount: eur(r.lostLoss) })}</p>}
      {tax === undefined ? <p className="card warn small" data-testid="cr-undetermined">{t('crUndetermined')}</p> : <Line id="cr-tax" label={t(r.balance ? 'crPtTax' : 'crFrTax')} value={eur(tax)} />}
      {option?.scaleEur !== undefined && option.flatEur !== undefined && (
        <>
          <Line id="cr-scale" label={t('crScale')} value={eur(option.scaleEur + social)} />
          <p className="tiny" data-testid="cr-lower">{t(`crLower_${option.lower ?? 'equal'}` as Key)}</p>
        </>
      )}
      {!!tax && <p className="card warn small" data-testid="cr-apart">{t('crApart', { amount: eur(tax) })}</p>}
      {r.activityIncome.total > 0 && <p className="card info small" data-testid="cr-activity">{t('crActivity', { amount: eur(r.activityIncome.total) })}</p>}
      {calc && calc.status !== 'verified' && calc.limitations.length > 0 && (
        <div data-testid="cr-limits">
          <p className="small">{t(calc.status === 'upper-bound' ? 'crAtMost' : 'crNotSettled')}</p>
          <Technical lines={calc.limitations.map((l) => l.what)} />
        </div>
      )}
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function Crypto() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<CryptoForm>(() => (vault ? loadCrypto(vault.vault) : emptyCrypto()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const apart = vault?.answers.packId === 'fr' || vault?.answers.packId === 'pt' ? vault.answers.packId : null;
  const answer = useEngine(() => (facts && !apart ? taxAssess(facts) : null), [facts]);
  const ledger = useEngine(() => (facts && apart ? cryptoLedger(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || ledger.data || answer.error !== undefined || ledger.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error, ledger.data, ledger.error]);
  if (!vault) return null;
  const base = vaultRequest(vault), spain = vault.answers.packId === 'es';
  const set = (x: Partial<CryptoForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveCrypto(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const money = (k: 'taxable' | 'otherGains' | 'otherSales' | 'otherServices' | 'priorLosses' | 'otherProvisions' | 'otherIncome' | 'savingsYields' | 'savingsGains', field: string) => <Money id={`cr-${k}`} label={name(field)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const work = () => {
    try {
      setFacts(apart ? ledgerFacts(f, base, apart) : (spain ? spanishCryptoFacts : germanCryptoFacts)(f, base));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(t('qGap', { field: name(e.field) }));
    }
  };
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('crTitle')}</h1>
        <p className="muted small">{t('crIntro')}</p>
        <section className="card" data-testid="cr-form">
          <Rows id="cr-moves" title={t('crMoves')} fields={apart === 'fr' ? MOVE_FR : apart === 'pt' ? MOVE_PT : spain ? MOVE_ES : MOVE} rows={f.moves} form={FORM} numbered onChange={(moves) => set({ moves })} />
          <span className="tiny muted">{t(apart === 'fr' ? 'crFrHint' : apart === 'pt' ? 'crPtHint' : spain ? 'crFifo' : 'crLotsHint')}</span>
        </section>
        {apart && f.moves.length > 0 && (
          <section className="card">
            {apart === 'fr' && <Check id="cr-complete" label={t('crComplete')} on={f.complete} onChange={(complete) => set({ complete })} />}
            {apart === 'pt' && <Check id="cr-cooperative" label={t('crCooperative')} on={f.cooperative} onChange={(cooperative) => set({ cooperative })} />}
            {money('taxable', 'cTaxable')}
            {apart === 'pt' && money('otherGains', 'cOtherGains')}
            {apart === 'pt' && <Rows id="cr-losses" title={t('crPending')} fields={YEAR_LOSS} rows={f.yearLosses} form={FORM} onChange={(yearLosses) => set({ yearLosses })} />}
          </section>
        )}
        {!apart && f.moves.length > 0 && (
          <section className="card">
            {hasFees(f) && (
              <>
                {!spain && <label className="tiny">
                  <span>{name('cFees')}</span>
                  <select className="input" data-testid="cr-fees" value={f.fees} onChange={(e) => set({ fees: e.target.value as CryptoForm['fees'] })}>
                    {(['', 'kept', 'withdrawn'] as const).map((o) => <option key={o} value={o}>{o ? t(`crFees_${o}` as Key) : t('trUnsaid')}</option>)}
                  </select>
                </label>}
                <Check id="cr-inRevenue" label={t('crInRevenue')} on={f.inRevenue} onChange={(inRevenue) => set({ inRevenue })} />
              </>
            )}
            {!incomeSaid(base) && money('otherIncome', spain ? 'otherIncome' : 'hdOtherIncome')}
            {spain && !savingsSaid(base) && money('savingsYields', 'savingsYields')}
            {spain && !savingsSaid(base) && money('savingsGains', 'savingsGains')}
            {!spain && money('otherSales', 'cOtherSales')}
            {!spain && money('otherServices', 'cOtherServices')}
            {!spain && money('priorLosses', 'cPriorLosses')}
            {!spain && !provisionsSaid(base) && money('otherProvisions', 'cOtherProvisions')}
          </section>
        )}
        {spain && (
          <section className="card">
            <Rows id="cr-pending" title={t('crPending')} fields={PENDING} rows={f.pending} form={FORM} onChange={(pending) => set({ pending })} />
          </section>
        )}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="cr-gap">{gap}</div>}
        {answer.error !== undefined &&
          <AnswerError error={answer.error} id="cr-error" />}
        {ledger.error !== undefined && <AnswerError error={ledger.error} id="cr-error" />}
        {answer.data && <Answer a={answer.data} />}
        {ledger.data && <Ledger a={ledger.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="cr-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="cr-work" disabled={answer.loading || ledger.loading || (!!apart && !f.moves.length)} onClick={work}>{t('crWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany, France or Portugal, or in Spain under the common income tax. */
export function CryptoLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || !(['de', 'fr', 'pt'].includes(vault.answers.packId) || (vault.answers.packId === 'es' && !['VI', 'BI', 'SS', 'NC'].includes(String(vaultRequest(vault).region ?? ''))))) return null;
  return (
    <button className="card link-card" data-testid="crypto-link" onClick={() => go('crypto')}>
      <div className="row spread">
        <b>{t('crTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('crLink')}</span>
    </button>
  );
}
