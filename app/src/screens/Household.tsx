/**
 * Germany, the household: joint or separate return, children, church, and the deductions of private life. The tax service
 * answers with the income tax, what a separate return would cost and the reserve. What is typed stays in this browser and
 * goes only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { isBacked, YearNote } from '../backed';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { AMOUNTS, AWAY, CARE, CHILDREN, DISABILITY, emptyHousehold, ENERGY, GIFTS, HOME, householdFacts, LAENDER, loadHousehold, PAID, saveHousehold, startHousehold, SUPPORT, type HouseholdForm } from '../household-de';
import { emptyYear, FormGap, toCents, type Field, type Row } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';

const LINES = ['einkommensteuer', 'solidaritaetszuschlag', 'kirchensteuer'];
const LAND_NAMES: Record<string, string> = { bw: 'Baden-Württemberg', by: 'Bayern', be: 'Berlin', bb: 'Brandenburg', hb: 'Bremen', hh: 'Hamburg', he: 'Hessen', mv: 'Mecklenburg-Vorpommern', ni: 'Niedersachsen', nw: 'Nordrhein-Westfalen', rp: 'Rheinland-Pfalz', sl: 'Saarland', sn: 'Sachsen', st: 'Sachsen-Anhalt', sh: 'Schleswig-Holstein', th: 'Thüringen' };
type Choice = [string, string][];

function Answer({ a }: { a: TaxAssessment }) {
  const w = a.germany?.withActivity;
  const c = a.germany?.filingComparison;
  const lines = (a.result?.lines ?? []).filter((l) => LINES.includes(l.name));
  const backed = isBacked(a);
  const missing = [...new Set(a.eligibility.calculations.filter((x) => x.calc === 'social' || x.calc === 'incomeTax').flatMap((x) => x.limitations.filter((l) => l.direction !== 'overestimates' && l.direction !== 'stated').map((l) => l.what)))];
  return (
    <section className="card" data-testid="hd-answer">
      <p style={{ fontWeight: 600 }}>{t('trAnswer')}</p>
      {w && <Line id="hd-taxable" label={t('hdTaxable')} value={eur(w.taxable)} />}
      {w && <p className="tiny muted" data-testid="hd-kids">{t(w.childAllowances ? 'hdAllowances' : 'hdBenefit')}</p>}
      {lines.map((l) => <Line key={l.name} id={`hd-${l.name}`} label={t(`hdLine_${l.name}` as Key)} value={eur(l.amount)} />)}
      {c && c.currentJointEur !== null && c.separateEur !== null && (
        <>
          <Line id="hd-joint" label={t('hdJoint')} value={eur(c.currentJointEur)} />
          <Line id="hd-separate" label={t('hdSeparate')} value={eur(c.separateEur)} />
          <p className="tiny muted" data-testid="hd-better">{t(c.separateEur < c.currentJointEur ? 'hdSeparateBetter' : 'hdJointBetter')}</p>
        </>
      )}
      {c && c.pending.length > 0 && <ul data-testid="hd-pending">{c.pending.map((p) => <li key={p} className="tiny muted">{p}</li>)}</ul>}
      {backed && a.result?.recommendedBps !== undefined && <Line id="hd-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      {!backed && (
        <div className="card warn small" data-testid="hd-unbacked">
          <p>{t('trUnbacked')}</p>
          <ul>{missing.map((x) => <li key={x} className="tiny">{x}</li>)}</ul>
        </div>
      )}
      <p className="tiny muted">{t('hdNotFiled')}</p>
    </section>
  );
}

const above = (v: string) => (toCents(v) ?? 0) > 0;

export function Household() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<HouseholdForm>(() => (vault ? startHousehold(loadHousehold(vault.vault), vaultRequest(vault)) : emptyHousehold()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const joint = f.filing === 'joint';
  const form = { ...emptyYear(), joint };
  const set = (x: Partial<HouseholdForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveHousehold(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const choose = (k: 'filing' | 'spouseChurch' | 'member' | 'land' | 'confession' | 'borneBy' | 'partnerHealth', label: string, options: Choice) => (
    <label className="tiny">
      <span>{label}</span>
      <select className="input" data-testid={`hd-${k}`} value={f[k]} onChange={(e) => set({ [k]: e.target.value })}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  const amount = (k: keyof HouseholdForm['amounts']) => <Money key={k} id={`hd-${k}`} label={name(`hd_${k}`)} value={f.amounts[k] ?? ''} onChange={(v) => set({ amounts: { ...f.amounts, [k]: v } })} />;
  const rows = (k: 'children' | 'childcare' | 'school' | 'disability' | 'care' | 'support' | 'away', fields: Field[]) => (
    <Rows id={`hd-${k}`} title={t(`hdRows_${k}` as Key)} fields={fields} rows={f[k]} form={form} onChange={(r: Row[]) => set({ [k]: r })} />
  );
  const YES: Choice = [['', t('trUnsaid')], ['yes', t('yes')], ['no', t('no')]];
  const church = f.member === 'yes' || (joint && f.spouseChurch === 'yes');
  const work = () => {
    try {
      setFacts(householdFacts(f, vaultRequest(vault)));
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
        <h1>{t('hdTitle')}</h1>
        <p className="muted small">{t('hdIntro')}</p>

        <section className="card" data-testid="hd-form">
          <Money id="hd-age" label={name('hdAge')} value={f.age} onChange={(age) => set({ age })} />
          {choose('filing', name('dePartner'), [['', t('trUnsaid')], ...['none', 'separate', 'joint'].map((o): [string, string] => [o, t(`dePartner_${o}` as Key)])])}
          {joint && (
            <>
              <Money id="hd-spouseIncome" label={name('hdSpouseIncome')} value={f.spouseIncome} onChange={(spouseIncome) => set({ spouseIncome })} />
              <Money id="hd-spouseDeductions" label={name('hdSpouseDeductions')} value={f.spouseDeductions} onChange={(spouseDeductions) => set({ spouseDeductions })} />
              <Money id="hd-spouseInsurances" label={name('hdInsurances')} value={f.spouseInsurances} onChange={(spouseInsurances) => set({ spouseInsurances })} />
            </>
          )}
          {(joint || f.filing === 'separate') && choose('partnerHealth', name('spouseHealth'), [['', t('trUnsaid')], ['statutory', t('inHealthStatutory')], ['private', t('inSpousePrivate')]])}
          {(joint || f.filing === 'separate') && f.partnerHealth === 'private' && <Money id="hd-partnerHealthIncome" label={name('spouseHealthIncome')} value={f.partnerHealthIncome} onChange={(partnerHealthIncome) => set({ partnerHealthIncome })} />}
          {!joint && <Check id="hd-singleParent" label={name('hdSingleParent')} on={f.singleParent} onChange={(singleParent) => set({ singleParent })} />}
          {rows('children', CHILDREN)}
          <p className="tiny muted">{t('listNone')}</p>
        </section>

        <section className="card">
          <Money id="hd-otherIncome" label={name('hdOtherIncome')} value={f.otherIncome} onChange={(otherIncome) => set({ otherIncome })} />
          {above(f.otherIncome) && (
            <>
              <Money id="hd-otherDeductions" label={name('hdOtherDeductions')} value={f.otherDeductions} onChange={(otherDeductions) => set({ otherDeductions })} />
              <Money id="hd-otherInsurances" label={name('hdInsurances')} value={f.otherInsurances} onChange={(otherInsurances) => set({ otherInsurances })} />
            </>
          )}
          {church && (above(f.otherIncome) || (joint && above(f.spouseIncome))) && <Money id="hd-exemptShares" label={name('hdExempt')} value={f.exemptShares} onChange={(exemptShares) => set({ exemptShares })} />}
        </section>

        <section className="card">
          <p className="small" style={{ fontWeight: 600 }}>{t('hdChurch')}</p>
          {choose('member', name('hdMember'), YES)}
          {joint && choose('spouseChurch', name('hdSpouseChurch'), YES)}
          {church && (
            <>
              {choose('land', name('hdLand'), [['', t('trUnsaid')], ...LAENDER.map((l): [string, string] => [l, LAND_NAMES[l]])])}
              {choose('confession', name('hdConfession'), ['hd-ev', 'hd-rk', 'hd-other'].map((o): [string, string] => [o, t(`qo_${o.replace(/-/g, '_')}` as Key)]))}
              <Money id="hd-churchMonths" label={name('hdChurchMonths')} value={f.churchMonths} onChange={(churchMonths) => set({ churchMonths })} />
              {joint && f.member !== f.spouseChurch && <Check id="hd-spouseOtherBody" label={name('hdSpouseOtherBody')} on={f.spouseOtherBody} onChange={(spouseOtherBody) => set({ spouseOtherBody })} />}
              <Check id="hd-capGranted" label={name('hdCapGranted')} on={f.capGranted} onChange={(capGranted) => set({ capGranted })} />
              {f.capGranted && <Money id="hd-capPct" label={name('hdCapPct')} value={f.capPct} onChange={(capPct) => set({ capPct })} />}
              {joint && f.member !== f.spouseChurch && !f.spouseOtherBody && <Check id="hd-noKirchgeld" label={name('hdNoKirchgeld')} on={f.noKirchgeld} onChange={(noKirchgeld) => set({ noKirchgeld })} />}
            </>
          )}
        </section>

        <section className="card">
          <p className="small" style={{ fontWeight: 600 }}>{t('hdDeductions')}</p>
          <p className="tiny muted">{t('hdDeductionsHint')}</p>
          {GIFTS.map(amount)}
          <details className="small" data-testid="hd-more">
            <summary>{t('hdProvisions')}</summary>
            {AMOUNTS.filter((k) => (joint || k !== 'spouseTraining') && k !== 'extraordinary').map(amount)}
            {(['exSpousePaid', 'exSpouseHealth', 'foundationPaid', 'foundationUsed'] as const).map(amount)}
            {rows('childcare', PAID)}
            {rows('school', PAID)}
          </details>
          <details className="small" data-testid="hd-burdens">
            <summary>{t('hdBurdens')}</summary>
            {amount('extraordinary')}
            {rows('disability', DISABILITY)}
            {rows('care', CARE)}
            {rows('support', SUPPORT)}
            {rows('away', AWAY)}
            <Money id="hd-survivors" label={name('hdSurvivors')} value={f.survivors} onChange={(survivors) => set({ survivors })} />
          </details>
          <details className="small" data-testid="hd-credits">
            <summary>{t('hdCredits')}</summary>
            {HOME.map(amount)}
            {ENERGY.map(amount)}
          </details>
          {joint && choose('borneBy', name('hdBorneBy'), [['', t('trUnsaid')], ['self', t('qo_hd_self')], ['spouse', t('qo_hd_spouse')]])}
        </section>

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="hd-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="hd-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="hd-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="hd-calculate" disabled={answer.loading} onClick={work}>{t('trWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function HouseholdLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
  return (
    <button className="card link-card" data-testid="hd-link" onClick={() => go('household-de')}>
      <div className="row spread">
        <b>{t('hdTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('hdLink')}</span>
    </button>
  );
}
