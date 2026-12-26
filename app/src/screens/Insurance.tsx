/**
 * Germany, the insurance: who has to be in the pension insurance, the Künstlersozialkasse, the health fund with its own
 * add-on rate or the private premium. The tax service answers with each contribution and the reserve. What is typed stays
 * in this browser and goes only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { germanHealthFunds, taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { asksEmployee, CHANGES, emptyInsurance, insuranceFacts, loadInsurance, REPORTED, saveInsurance, WORK, type Fund, type InsuranceForm } from '../insurance';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { isBacked, YearNote } from '../backed';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();
const LINES = ['krankenversicherung', 'zusatzbeitrag', 'pflegeversicherung', 'private_insurance', 'rentenversicherung'];
type Choice = [string, string][];

function FundSearch({ fund, onPick }: { fund: Fund | null; onPick: (f: Fund | null) => void }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setAsked(q.trim().length >= 2 ? q.trim() : ''), 300);
    return () => clearTimeout(id);
  }, [q]);
  const found = useEngine(() => (asked ? germanHealthFunds(asked) : null), [asked]);
  if (fund)
    return (
      <div className="field" data-testid="ins-fund">
        <div className="row spread small">
          <b>{fund.name}</b>
          <button className="link tiny" data-testid="ins-fund-change" onClick={() => onPick(null)}>{t('trChange')}</button>
        </div>
        <span className="tiny muted" data-testid="ins-fund-rate">{t('inFundRate', { pct: pct(fund.addOnBps), date: fund.asOf })}</span>
      </div>
    );
  return (
    <div className="field">
      <label className="tiny">
        <span>{t('inFund')}</span>
        <input className="input" data-testid="ins-search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {asked && found.data?.funds.slice(0, 8).map((f, i) => (
        <button key={f.name} className="link small" style={{ textAlign: 'left' }} data-testid={`ins-pick-${i}`} onClick={() => onPick({ name: f.name, addOnBps: f.addOnBps, asOf: found.data!.asOf })}>{f.name} · {pct(f.addOnBps)}</button>
      ))}
      {asked && found.data?.funds.length === 0 && <span className="tiny muted">{t('inNoFund')}</span>}
    </div>
  );
}

function Answer({ a }: { a: TaxAssessment }) {
  const duty = a.germany?.pensionDuty;
  const lines = (a.result?.lines ?? []).filter((l) => LINES.includes(l.name));
  const social = lines.reduce((s, l) => s + Math.round(l.amount * 100), 0) / 100;
  const backed = isBacked(a);
  const calcs = a.eligibility.calculations.filter((c) => c.calc === 'social' || c.calc === 'incomeTax');
  const missing = [...new Set(calcs.flatMap((c) => c.limitations.filter((l) => l.direction !== 'overestimates' && l.direction !== 'stated').map((l) => l.what)))];
  return (
    <section className="card" data-testid="ins-answer">
      <p style={{ fontWeight: 600 }}>{t('trAnswer')}</p>
      {duty && <p className="small" data-testid="ins-duty">{t(`inIs_${duty.result}` as Key)}{duty.mayApply ? ` ${t('inMayApply')}` : ''}</p>}
      {lines.map((l) => <Line key={l.name} id={`ins-${l.name}`} label={t(`inLine_${l.name}` as Key)} value={eur(l.amount)} />)}
      <Line id="ins-total" label={t('inTotal')} value={eur(social)} />
      {backed && a.result?.recommendedBps !== undefined && <Line id="ins-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      {!backed && (
        <div className="card warn small" data-testid="ins-unbacked">
          <p>{t('trUnbacked')}</p>
          <ul>{missing.map((w) => <li key={w} className="tiny">{w}</li>)}</ul>
        </div>
      )}
      <p className="tiny muted">{t('inNotPaid')}</p>
    </section>
  );
}

export function Insurance() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<InsuranceForm>(() => (vault ? loadInsurance(vault.vault) : emptyInsurance()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const home = vaultRequest(vault).household as { spouse?: unknown; partner?: unknown } | undefined;
  // The insurance of the husband, wife or partner counts in either kind of return (§ 240 (5) SGB V).
  const joint = !!home?.spouse || (!!home?.partner && home.partner !== 'none');
  const set = (x: Partial<InsuranceForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveInsurance(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const choose = (k: 'work' | 'employee' | 'oneClient' | 'pensionBase' | 'health' | 'spouseHealth', label: string, options: Choice) => (
    <label className="tiny">
      <span>{label}</span>
      <select className="input" data-testid={`ins-${k}`} value={f[k]} onChange={(e) => set({ [k]: e.target.value })}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  const text = (k: 'startYear' | 'assessedIncome' | 'assessedYear' | 'acceptedIncome' | 'pensionPaid' | 'addOn' | 'premium' | 'basicPremium' | 'carePremium' | 'subsidy' | 'spouseHealthIncome' | 'kidsCommon' | 'kidsCommonFamily' | 'kidsSpouse' | 'kidsSpouseFamily') => (
    <Money id={`ins-${k}`} label={name(k)} value={f[k]} onChange={(v) => set({ [k]: v })} />
  );
  const check = (k: 'pensionExempt' | 'pensioner' | 'kskHealthExempt' | 'sickPay' | 'careParent') => <Check id={`ins-${k}`} label={name(k)} on={f[k]} onChange={(on) => set({ [k]: on })} />;
  const YES: Choice = [['', t('trUnsaid')], ['yes', t('yes')], ['no', t('no')]];
  const artist = f.work === 'artist';
  const work = () => {
    try {
      setFacts(insuranceFacts(f, vaultRequest(vault)));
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
        <h1>{t('inTitle')}</h1>
        <p className="muted small">{t('inIntro')}</p>

        <section className="card" data-testid="ins-form">
          <p className="small" style={{ fontWeight: 600 }}>{t('inPension')}</p>
          {choose('work', name('insuredWork'), [['', t('trUnsaid')], ...WORK.map((w): [string, string] => [w, t(`inWork_${w.replace(/-/g, '_')}` as Key)])])}
          {asksEmployee(f.work) && choose('employee', name('employee'), YES)}
          {f.work === 'other' && choose('oneClient', name('oneClient'), YES)}
          {check('pensionExempt')}
          {check('pensioner')}
          {f.work && !artist && (
            <>
              {choose('pensionBase', name('pensionBase'), ['', 'regular', 'starter', 'assessed', 'accepted', 'billed', 'voluntary'].map((v): [string, string] => [v, v ? t(`inBase_${v}` as Key) : t('inBaseNone')]))}
              {f.pensionBase === 'starter' && text('startYear')}
              {f.pensionBase === 'assessed' && <>{text('assessedIncome')}{text('assessedYear')}</>}
              {f.pensionBase === 'accepted' && text('acceptedIncome')}
              {(f.pensionBase === 'billed' || f.pensionBase === 'voluntary') && text('pensionPaid')}
            </>
          )}
        </section>

        {artist && (
          <section className="card">
            <Rows id="ins-reported" title={t('inReported')} fields={REPORTED} rows={f.reported} form={FORM} onChange={(reported) => set({ reported })} />
            <span className="tiny muted">{t('inReportedHint')}</span>
            {check('kskHealthExempt')}
          </section>
        )}

        <section className="card">
          <p className="small" style={{ fontWeight: 600 }}>{t('inHealth')}</p>
          {choose('health', name('healthKind'), [['', t('trUnsaid')], ['statutory', t('inHealthStatutory')], ['private', t('inHealthPrivate')], ['employee', t('inHealthEmployee')]])}
          {f.health === 'statutory' && (
            <>
              <FundSearch fund={f.fund} onPick={(fund) => set({ fund, addOn: '' })} />
              {(!f.fund || f.addOnChanges.length > 0) && text('addOn')}
              <Rows id="ins-changes" title={t('inChanges')} fields={CHANGES} rows={f.addOnChanges} form={FORM} onChange={(addOnChanges) => set({ addOnChanges })} />
              {(!artist || f.kskHealthExempt) && check('sickPay')}
              {check('careParent')}
            </>
          )}
          {f.health === 'private' && <>{text('premium')}{text('basicPremium')}{text('carePremium')}</>}
          {artist && f.kskHealthExempt && f.health !== 'employee' && text('subsidy')}
        </section>

        {joint && f.health === 'statutory' && !(artist && !f.kskHealthExempt) && (
          <section className="card">
            {choose('spouseHealth', name('spouseHealth'), [['', t('trUnsaid')], ['statutory', t('inHealthStatutory')], ['private', t('inSpousePrivate')]])}
            {f.spouseHealth === 'private' && <>{text('spouseHealthIncome')}{text('kidsCommon')}{text('kidsCommonFamily')}{text('kidsSpouse')}{text('kidsSpouseFamily')}</>}
          </section>
        )}

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="ins-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="ins-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="ins-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="ins-calculate" disabled={answer.loading} onClick={work}>{t('trWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function InsuranceLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
  return (
    <button className="card link-card" data-testid="ins-link" onClick={() => go('insurance')}>
      <div className="row spread">
        <b>{t('inTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('inLink')}</span>
    </button>
  );
}
