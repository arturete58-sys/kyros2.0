/**
 * Germany, the business: what the work is (liberal profession or trade), the municipality with its multiplier, and what
 * the trade tax adds, takes off and carries. The tax service answers with the qualification, the trade tax, its credit
 * against the income tax and the reserve. The figures stay in this browser and go only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { germanMunicipalities, taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { isFreeActivity, isTrade, ACTIVITIES, ADJUSTMENT, COST, emptyTrade, ESTABLISHMENT, loadTrade, saveTrade, tradeFacts, type Municipality, type TradeForm } from '../trade';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();
const word = (k: string, v: string) => t(`${k}_${v.replace(/-/g, '_')}` as Key);
const isBacked = (a: TaxAssessment) => a.eligibility.calculations.find((c) => c.calc === 'incomeTax')?.actionable === true && a.eligibility.reserve.provisional.length === 0;

function Place({ place, onPick }: { place: Municipality | null; onPick: (m: Municipality | null) => void }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setAsked(q.trim().length >= 2 ? q.trim() : ''), 300);
    return () => clearTimeout(id);
  }, [q]);
  const found = useEngine(() => (asked ? germanMunicipalities(asked) : null), [asked]);
  if (place)
    return (
      <div className="field" data-testid="trade-place">
        <div className="row spread small">
          <b>{place.name}</b>
          <button className="link tiny" data-testid="trade-place-change" onClick={() => onPick(null)}>{t('trChange')}</button>
        </div>
        <span className="tiny muted" data-testid="trade-published">{t('trPublished', { pct: String(place.multiplierPct), year: String(place.year) })}</span>
      </div>
    );
  return (
    <div className="field">
      <label className="tiny">
        <span>{t('trPlace')}</span>
        <input className="input" data-testid="trade-search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {asked && found.data?.slice(0, 8).map((m) => (
        <button key={m.id} className="link small" style={{ textAlign: 'left' }} data-testid={`trade-pick-${m.id}`} onClick={() => onPick(m)}>{m.name} · {m.multiplierPct} % ({m.year})</button>
      ))}
      {asked && found.data?.length === 0 && <span className="tiny muted">{t('trNoPlace')}</span>}
    </div>
  );
}

function Answer({ a }: { a: TaxAssessment }) {
  const g = a.germany;
  if (!g) return null;
  const x = g.tradeTax, q = g.qualification;
  const backed = isBacked(a);
  const open = a.eligibility.calculations.find((c) => c.calc === 'incomeTax')?.limitations ?? [];
  return (
    <section className="card" data-testid="trade-answer">
      <p style={{ fontWeight: 600 }}>{t('trAnswer')}</p>
      {q && <p className="small" data-testid="trade-kind">{t(`trIs_${q.result}` as Key)} {word('trWhy', q.code)}</p>}
      {x && (
        <>
          <Line id="trade-base" label={t('trBase')} value={eur(x.base)} />
          {!!x.income?.lossUsed && <Line id="trade-loss-used" label={t('trLossUsed')} value={eur(x.income.lossUsed)} />}
          {!!x.income?.lossCarryForward && <Line id="trade-loss-left" label={t('trLossLeft')} value={eur(x.income.lossCarryForward)} />}
          <Line id="trade-tax" label={t('trTax')} value={eur(x.amount)} />
          {x.shares?.map((s, i) => <Line key={i} id={`trade-share-${i}`} label={t('trShare', { n: String(i + 1), pct: String(s.multiplierPct) })} value={eur(s.amount)} />)}
          <Line id="trade-credit" label={t('trCredit')} value={eur(g.withActivity.tradeCredit)} />
        </>
      )}
      <Line id="trade-income-tax" label={t('trIncomeTax')} value={eur(g.withActivity.incomeTax)} />
      <Line id="trade-total" label={t('trTotal')} value={eur(g.attributable)} />
      {backed && a.result?.recommendedBps !== undefined && <Line id="trade-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      {!backed && (
        <div className="card warn small" data-testid="trade-unbacked">
          <p>{t('trUnbacked')}</p>
          {a.eligibility.reserve.provisional.includes('social') && <p data-testid="trade-social">{t('trSocial')}</p>}
          <ul>{open.filter((l) => l.direction !== 'overestimates' && l.direction !== 'stated').map((l, i) => <li key={i} className="tiny">{l.what}</li>)}</ul>
        </div>
      )}
      <p className="tiny muted">{t('trNotPaid')}</p>
    </section>
  );
}

export function Trade() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<TradeForm>(() => (vault ? loadTrade(vault.vault) : emptyTrade()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<TradeForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveTrade(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const choose = (k: 'activity' | 'personal' | 'qualified' | 'comparableWork' | 'mixed' | 'decided', options: [string, string][]) => (
    <label className="tiny">
      <span>{name(k)}</span>
      <select className="input" data-testid={`trade-${k}`} value={f[k]} onChange={(e) => set({ [k]: e.target.value })}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  const YES: [string, string][] = [['', t('trUnsaid')], ['yes', t('yes')], ['no', t('no')]];
  const work = () => {
    try {
      setFacts(tradeFacts(f, vaultRequest(vault)));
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
        <h1>{t('trTitle')}</h1>
        <p className="muted small">{t('trIntro')}</p>

        <section className="card" data-testid="trade-form">
          {choose('decided', [['', t('trDecidedNo')], ['liberal', t('trDecidedLiberal')], ['trade', t('trDecidedTrade')]])}
          {!f.decided && (
            <>
              {choose('activity', [['', t('trUnsaid')], ...ACTIVITIES.map((a): [string, string] => [a, word('jb', a)])])}
              {!isTrade(f.activity) && choose('personal', YES)}
              {!isTrade(f.activity) && !isFreeActivity(f.activity) && choose('qualified', YES)}
              {f.activity === 'similar-profession' && choose('comparableWork', YES)}
              {choose('mixed', [['', t('trUnsaid')], ['none', t('trMixedNone')], ['separate', t('trMixedSeparate')], ['inseparable', t('trMixedWhole')]])}
            </>
          )}
        </section>

        {f.decided !== 'liberal' && (
          <>
            <section className="card">
              <p className="small" style={{ fontWeight: 600 }}>{t('trWhere')}</p>
              <Check id="trade-several" label={name('several')} on={f.several} onChange={(several) => set({ several })} />
              {f.several ? (
                <>
                  <Rows id="trade-establishments" title={t('trEstablishments')} fields={ESTABLISHMENT} rows={f.establishments} form={FORM} onChange={(establishments) => set({ establishments })} />
                  <span className="tiny muted">{t('trEstablishmentsHint')}</span>
                </>
              ) : (
                <>
                  <Place place={f.place} onPick={(place) => set({ place, multiplier: '' })} />
                  <Money id="trade-multiplier" label={name('multiplier')} value={f.multiplier} onChange={(multiplier) => set({ multiplier })} />
                  <span className="tiny muted">{t('trMultiplierHint')}</span>
                </>
              )}
            </section>
            <section className="card">
              <Rows id="trade-adjustments" title={t('trAdjustments')} fields={ADJUSTMENT} rows={f.adjustments} form={FORM} onChange={(adjustments) => set({ adjustments })} />
              {f.adjustments.length === 0 && <Check id="trade-noAdjustments" label={name('noAdjustments')} on={f.noAdjustments} onChange={(noAdjustments) => set({ noAdjustments })} />}
              {f.adjustments.some((r) => String(r.tradeAdjustment).startsWith('ga-gifts')) && <Money id="trade-turnoverAndWages" label={name('turnoverAndWages')} value={f.turnoverAndWages} onChange={(turnoverAndWages) => set({ turnoverAndWages })} />}
              <Rows id="trade-costs" title={t('trCosts')} fields={COST} rows={f.costs} form={FORM} onChange={(costs) => set({ costs })} />
              <span className="tiny muted">{t('trCostsHint')}</span>
              <Money id="trade-loss" label={name('tradeLoss')} value={f.loss} onChange={(loss) => set({ loss })} />
            </section>
          </>
        )}

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="trade-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="trade-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="trade-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="trade-work" disabled={answer.loading} onClick={work}>{t('trWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function TradeLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
  return (
    <button className="card link-card" data-testid="trade-link" onClick={() => go('trade')}>
      <div className="row spread">
        <b>{t('trTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('trLink')}</span>
    </button>
  );
}
