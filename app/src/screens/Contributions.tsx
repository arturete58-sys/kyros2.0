/**
 * Spain, the year's Social Security contributions: the owner writes the alta, the chosen bases, the bonuses and the rest
 * of their situation, and the tax service answers with each month's fee, what the regularisation will ask for or give
 * back, and the reserve that covers it. The figures stay in this browser and go only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { BASE, BENEFIT, BONUS, contributionFacts, emptyContributions, loadContributions, saveContributions, type ContributionsForm } from '../contributions';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { locale, t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';

const FORM = emptyYear();

export function Day({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="tiny">
      <span>{label}</span>
      <input className="input" type="date" data-testid={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Line({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <div className="row spread small">
      <span>{label}</span>
      <b className="num" data-testid={id}>{value}</b>
    </div>
  );
}

function Year({ a, year }: { a: TaxAssessment; year: number }) {
  const r = a.result?.reta;
  if (!r) return null;
  const end = r.regularisation;
  return (
    <section className="card" data-testid="contributions-year">
      <p style={{ fontWeight: 600 }}>{t('coAnswer')}</p>
      <Line id="contributions-annual" label={t('coAnnual')} value={eur(r.annual)} />
      {r.bonus > 0 && <Line id="contributions-bonus" label={t('coBonus')} value={eur(r.bonus)} />}
      {end && end.owed > 0 && <Line id="contributions-owed" label={t('coOwed')} value={eur(end.owed)} />}
      {end && !!end.refund && <Line id="contributions-refund" label={t('coRefund')} value={eur(end.refund)} />}
      {end && end.owed === 0 && end.refund === 0 && <p className="tiny muted" data-testid="contributions-within">{t('coWithin')}</p>}
      {!!r.pluriRefund && <Line id="contributions-pluri" label={t('coPluri')} value={eur(r.pluriRefund)} />}
      <details className="tiny">
        <summary>{t('coMonths')}</summary>
        {r.months.map((m) => (
          <div className="row spread" key={m.month}>
            <span>{new Date(year, m.month - 1, 1).toLocaleDateString(locale(), { month: 'long' })}</span>
            <span className="num" data-testid={`contributions-${m.month}`}>{eur(m.fee)}</span>
          </div>
        ))}
      </details>
      {a.result?.recommendedBps !== undefined && <Line id="contributions-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      <p className="tiny muted">{t('coNotPaid')}</p>
    </section>
  );
}

export function Contributions() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<ContributionsForm>(() => (vault ? loadContributions(vault.vault) : emptyContributions()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<ContributionsForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveContributions(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  type Text = 'alta' | 'baja' | 'monthly' | 'companyIncome' | 'retirementFrom' | 'employeeCommon' | 'lateUntil' | 'base2022';
  const day = (k: Text) => <Day id={`co-${k}`} label={name(k)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const money = (k: Text) => <Money id={`co-${k}`} label={name(k)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const check = (k: 'reduced' | 'second' | 'long' | 'noBonus' | 'employed' | 'itElsewhere') => <Check id={`co-${k}`} label={name(k)} on={f[k]} onChange={(v) => set({ [k]: v })} />;
  const work = () => {
    try {
      setFacts(contributionFacts(f, vaultRequest(vault)));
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
        <h1>{t('coTitle')}</h1>
        <p className="muted small">{t('coIntro')}</p>

        <section className="card" data-testid="contributions-form">
          {day('alta')}
          {day('baja')}
          {check('reduced')}
          {f.reduced && (
            <>
              {check('second')}
              {check('long')}
              {money('monthly')}
            </>
          )}
          <label className="tiny">
            <span>{t('coAs')}</span>
            <select className="input" data-testid="co-as" value={f.as} onChange={(e) => set({ as: e.target.value as ContributionsForm['as'] })}>
              {(['individual', 'company', 'family'] as const).map((o) => (
                <option key={o} value={o}>{t(`co_${o}` as Key)}</option>
              ))}
            </select>
          </label>
          {f.as === 'company' && money('companyIncome')}
          <Rows id="bases" title={t('coBases')} fields={BASE} rows={f.bases} form={FORM} onChange={(bases) => set({ bases })} />
          <span className="tiny muted">{t('coBasesHint')}</span>
          {f.bases.length > 0 && money('base2022')}
        </section>

        <section className="card" data-testid="contributions-more">
          <Rows id="bonuses" title={t('coBonuses')} fields={BONUS} rows={f.bonuses} form={FORM} onChange={(bonuses) => set({ bonuses })} />
          {f.bonuses.length === 0 && check('noBonus')}
          {check('employed')}
          {f.employed && (
            <>
              {money('employeeCommon')}
              {check('itElsewhere')}
            </>
          )}
          <label className="tiny">
            <span>{t('coRetirement')}</span>
            <select className="input" data-testid="co-retirement" value={f.retirement} onChange={(e) => set({ retirement: e.target.value as ContributionsForm['retirement'] })}>
              {(['none', 'active', 'age'] as const).map((o) => (
                <option key={o} value={o}>{t(`co_${o}` as Key)}</option>
              ))}
            </select>
          </label>
          {f.retirement !== 'none' && day('retirementFrom')}
          <Rows id="benefits" title={t('coBenefits')} fields={BENEFIT} rows={f.benefits} form={FORM} onChange={(benefits) => set({ benefits })} />
          {day('lateUntil')}
        </section>

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="contributions-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="contributions-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Year a={answer.data} year={Number(facts?.year ?? new Date().getFullYear())} />}
      </div>
      <div className="footer">
        {answer.data && facts ? (
          <Button
            testid="contributions-split"
            onClick={() => {
              setVault(saveProfile(vault, facts));
              go('profile');
            }}
          >
            {t('qSplit')}
          </Button>
        ) : (
          <Button testid="contributions-work" disabled={answer.loading} onClick={work}>{t('coWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Spain. */
export function ContributionsLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'es') return null;
  return (
    <button className="card link-card" data-testid="contributions-link" onClick={() => go('contributions')}>
      <div className="row spread">
        <b>{t('coTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('coLink')}</span>
    </button>
  );
}
