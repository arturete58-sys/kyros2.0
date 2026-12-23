/**
 * Crypto-assets held privately: the owner writes each purchase, sale, exchange, reward and movement between wallets, and
 * the tax service answers with what is taxed, what it adds to the income tax and the contributions, and the reserve. The
 * figures stay in this browser and go only to the tax service. This screen moves, files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { emptyCrypto, germanCryptoFacts, hasFees, loadCrypto, MOVE, provisionsSaid, saveCrypto, type CryptoForm } from '../crypto';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';
import { isBacked, Unbacked } from './VatDe';

const FORM = emptyYear();

function Answer({ a }: { a: TaxAssessment }) {
  const c = a.germany?.crypto;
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
      {isBacked(a) && a.result?.recommendedBps !== undefined && <Line id="cr-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <Unbacked a={a} id="cr-unbacked" />
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function Crypto() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<CryptoForm>(() => (vault ? loadCrypto(vault.vault) : emptyCrypto()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault);
  const set = (x: Partial<CryptoForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveCrypto(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const money = (k: 'otherSales' | 'otherServices' | 'priorLosses' | 'otherProvisions', field: string) => <Money id={`cr-${k}`} label={name(field)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const work = () => {
    try {
      setFacts(germanCryptoFacts(f, base));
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
          <Rows id="cr-moves" title={t('crMoves')} fields={MOVE} rows={f.moves} form={FORM} numbered onChange={(moves) => set({ moves })} />
          <span className="tiny muted">{t('crLotsHint')}</span>
        </section>
        {f.moves.length > 0 && (
          <section className="card">
            {hasFees(f) && (
              <>
                <label className="tiny">
                  <span>{name('cFees')}</span>
                  <select className="input" data-testid="cr-fees" value={f.fees} onChange={(e) => set({ fees: e.target.value as CryptoForm['fees'] })}>
                    {(['', 'kept', 'withdrawn'] as const).map((o) => <option key={o} value={o}>{o ? t(`crFees_${o}` as Key) : t('trUnsaid')}</option>)}
                  </select>
                </label>
                <Check id="cr-inRevenue" label={t('crInRevenue')} on={f.inRevenue} onChange={(inRevenue) => set({ inRevenue })} />
              </>
            )}
            {money('otherSales', 'cOtherSales')}
            {money('otherServices', 'cOtherServices')}
            {money('priorLosses', 'cPriorLosses')}
            {!provisionsSaid(base) && money('otherProvisions', 'cOtherProvisions')}
          </section>
        )}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="cr-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="cr-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="cr-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="cr-work" disabled={answer.loading} onClick={work}>{t('crWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function CryptoLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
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
