/**
 * Spain, the owner's family and deductions: who gives a minimum, the joint return, the reductions of the base, the
 * deductions of the State and those of the community, each with its conditions. The tax service answers with the tax,
 * what each thing takes off and the reserve. The figures stay in this browser and go only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { regionalCatalogue, taxAssess, TaxEngineUnavailable, type RegionalDeduction, type TaxAssessment } from '../tax-service';
import { CARRIED, CHILD, DEDUCTION, DISABILITY, emptyFamily, FAMILY, familyFacts, loadFamily, MATERNITY, newRegional, PARENT, REDUCTION, regionalFields, saveFamily, startFamily, unitFields, type FamilyForm, type RegionalForm } from '../family';
import { FORAL } from '../foral';
import { emptyYear, FormGap, shown, toCents, type Row } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { isBacked, YearNote } from '../backed';
import { getLang, t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Input, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();
/** Communities with their own income tax: the deductions of the common regime are not theirs. */
const COMMON = ['AN', 'AR', 'AS', 'IB', 'CN', 'CB', 'CM', 'CL', 'CT', 'EX', 'GA', 'MD', 'MC', 'RI', 'VC'];

function Claim({ d, c, index, onChange, onRemove }: { d: RegionalDeduction; c: RegionalForm; index: number; onChange: (c: RegionalForm) => void; onRemove: () => void }) {
  const id = `regional-${index}`;
  const flip = (k: 'ticks' | 'options', x: string, on: boolean) => onChange({ ...c, [k]: on ? [...c[k], x] : c[k].filter((y) => y !== x) });
  const carries = d.inputs.claim.includes('carried') || d.inputs.optional.includes('carried');
  return (
    <div className="panel" data-testid={id}>
      <b className="small">{d.title}</b>
      <p className="tiny muted">{t('faConditions')}</p>
      {d.requires.map((x) => <Check key={x.id} id={`${id}-tick-${x.id}`} label={x.text} on={c.ticks.includes(x.id)} onChange={(v) => flip('ticks', x.id, v)} />)}
      {(d.optional ?? []).map((x) => <Check key={x.id} id={`${id}-tick-${x.id}`} label={`${t('faOnlyIf')} ${x.text}`} on={c.ticks.includes(x.id)} onChange={(v) => flip('ticks', x.id, v)} />)}
      {(d.options ?? []).filter((x) => x.on !== 'unit').map((x) => <Check key={x.id} id={`${id}-option-${x.id}`} label={`${t('faOnlyIf')} ${x.text}`} on={c.options.includes(x.id)} onChange={(v) => flip('options', x.id, v)} />)}
      {shown(regionalFields(d), c.data, FORM).map((f) => <Input key={f.k} id={`${id}-${f.k}`} field={f} value={c.data[f.k]} onChange={(v) => onChange({ ...c, data: { ...c.data, [f.k]: v } })} />)}
      {d.inputs.units && <Rows id={`${id}-units`} title={t('faUnits')} fields={unitFields(d)} rows={c.units} form={FORM} onChange={(units) => onChange({ ...c, units })} />}
      {carries && <Rows id={`${id}-carried`} title={t('faCarried')} fields={CARRIED} rows={c.carried} form={FORM} onChange={(carried) => onChange({ ...c, carried })} />}
      <button className="link tiny" data-testid={`${id}-remove`} onClick={onRemove}>{t('qRemove')}</button>
    </div>
  );
}


function Answer({ a, feesFirst, go }: { a: TaxAssessment; feesFirst: boolean; go: (s: 'contributions') => void }) {
  const x = a.incomeTax;
  if (!x) return null;
  const reductions = (x.baseReductions?.withActivity ?? []).flatMap((r) => r.lines).filter((l) => l.amount > 0);
  const kept = [...(x.baseReductions?.withActivity ?? []).flatMap((r) => r.carried), ...(x.deductions?.withActivity.carried ?? [])].filter((l) => l.amount > 0);
  const rests = a.eligibility.calculations.find((c) => c.calc === 'incomeTax')?.conditions ?? [];
  const backed = isBacked(a);
  return (
    <section className="card" data-testid="family-answer">
      <p style={{ fontWeight: 600 }}>{t('faAnswer')}</p>
      <Line id="family-minimum" label={t('faMinimum')} value={eur(x.withActivity.minimum.state)} />
      {reductions.map((l, i) => <Line key={i} id={`family-reduction-${l.id}`} label={`${t('faReduction')} · ${l.article}`} value={eur(l.amount)} />)}
      {kept.map((l, i) => <p className="tiny muted" key={i}>{t('faKept', { amount: eur(l.amount), year: String(l.until) })}</p>)}
      {(x.deductions?.withActivity.lines ?? []).map((l, i) => (
        <div key={i}>
          <Line id={`family-deduction-${l.id}`} label={`${t('faDeduction')} · ${l.article}`} value={eur(l.applied)} />
          {l.amount > l.applied && <p className="tiny muted">{t('faPartly')}</p>}
        </div>
      ))}
      {!!x.donations && <Line id="family-donations" label={t('faDonations')} value={eur(x.donations.withActivity.applied)} />}
      {!!x.donations && x.donations.withActivity.deduction > x.donations.withActivity.applied && <p className="tiny muted" data-testid="family-donations-partly">{t('faPartly')}</p>}
      {(x.regional?.withActivity.lines ?? []).map((l) => (
        <div key={l.id}>
          <Line id={`family-regional-${l.id}`} label={l.title} value={eur(l.applied)} />
          {l.computed === 0 && <p className="tiny muted">{t('faNoRight')}</p>}
          {l.computed > l.applied && !l.pending?.length && <p className="tiny muted">{t('faCapped')}</p>}
          {(l.pending ?? []).map((p, i) => <p className="tiny muted" key={i}>{t('faKept', { amount: eur(p.amountEur), year: String(p.until) })}</p>)}
        </div>
      ))}
      {!!x.stateDeductions && <Line id="family-state" label={t('faState')} value={eur(x.stateDeductions.applied.withActivity)} />}
      {x.joint && (
        <>
          <Line id="family-individual" label={t('faApart')} value={eur(x.joint.individual)} />
          <Line id="family-joint" label={t('faTogether')} value={eur(x.joint.joint)} />
          <p className="small" data-testid="family-better">{t(x.joint.chosen === 'joint' ? 'faBetterJoint' : 'faBetterApart', { amount: eur(Math.abs(x.joint.savingByJoint)) })}</p>
        </>
      )}
      <Line id="family-tax" label={t('faTax')} value={eur(x.attributable)} />
      {a.result?.recommendedBps !== undefined && <Line id="family-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      {rests.length > 0 && <p className="tiny muted" data-testid="family-rests">{t('faRests')}</p>}
      {!backed && <p className="card warn small" data-testid="family-unbacked">{t('faUnbacked')}{feesFirst && <> {t('faFeesFirst')} <button className="link small" data-testid="family-fees" onClick={() => go('contributions')}>{t('coTitle')}</button></>}</p>}
      <p className="tiny muted">{t('faNotFiled')}</p>
    </section>
  );
}

export function Family() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<FamilyForm>(() => (vault ? startFamily(loadFamily(vault.vault), vaultRequest(vault)) : emptyFamily()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const base = vault ? vaultRequest(vault) : {};
  const said = (base.es ?? {}) as { reta?: unknown; bonuses?: unknown };
  const region = String(base.region ?? ''), year = Number(base.year ?? new Date().getFullYear());
  const list = useEngine(() => (COMMON.includes(region) ? regionalCatalogue(region, year, getLang()) : null), [region, year]);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<FamilyForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveFamily(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  type Text = { [K in keyof FamilyForm]: FamilyForm[K] extends string ? K : never }[keyof FamilyForm];
  type Flag = { [K in keyof FamilyForm]: FamilyForm[K] extends boolean ? K : never }[keyof FamilyForm];
  const money = (k: Text, field: string = k) => <Money id={`fa-${k}`} label={name(field)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const check = (k: Flag) => <Check id={`fa-${k}`} label={name(k)} on={f[k]} onChange={(v) => set({ [k]: v })} />;
  const choose = (k: Text, label: string, options: [string, string][]) => (
    <label className="tiny">
      <span>{label}</span>
      <select className="input" data-testid={`fa-${k}`} value={f[k]} onChange={(e) => set({ [k]: e.target.value })}>
        {options.map(([o, text]) => <option key={o} value={o}>{text}</option>)}
      </select>
    </label>
  );
  const degrees = DISABILITY.map((d): [string, string] => [d, t(`qo_dis_${d}` as Key)]);
  const rows = (k: 'children' | 'parents' | 'reductions' | 'spReductions' | 'deductions' | 'spDeductions' | 'maternity' | 'family', title: Key, fields: typeof CHILD) => (
    <Rows id={`fa-${k}`} title={t(title)} fields={fields} rows={f[k]} form={FORM} onChange={(x: Row[]) => set({ [k]: x })} />
  );
  const needsWork = (x: Row[]) => x.some((r) => /^r-(pension|pension-self|employer|group-dependency|athletes|pending)$/.test(String(r.kind_)));
  const chosen = f.regional.map((c) => list.data?.find((d) => d.id === c.id));
  const asks = (k: string) => chosen.some((d) => d?.inputs.household.includes(k));
  const work = () => {
    try {
      if (COMMON.includes(region) && !list.data) throw new FormGap('regionalGone');
      setFacts(familyFacts(f, base, list.data));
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
        <h1>{t('faTitle')}</h1>
        <p className="muted small">{t('faIntro')}</p>

        <section className="card" data-testid="family-form">
          <p className="small" style={{ fontWeight: 600 }}>{t('faYou')}</p>
          {money('age')}
          {choose('disability', name('fDisability'), degrees)}
          {f.disability === '33' && check('assistance')}
          {money('otherIncome')}
          {money('rentas')}
          {(toCents(f.rentas) ?? 0) > 0 && <>{money('wages', 'wagesOf')}{money('art20')}</>}
          {money('savingsYields')}
          {money('savingsGains')}
        </section>

        <section className="card">
          {rows('children', 'faChildren', CHILD)}
          {rows('parents', 'faParents', PARENT)}
          <p className="tiny muted">{t('listNone')}</p>
          {money('childMaintenance')}
        </section>

        <section className="card">
          {choose('joint', t('faJoint'), [['', t('trUnsaid')], ['individual', t('faIndividual')], ['biparental', t('faBiparental')], ['monoparental', t('faMonoparental')]])}
          {(f.joint === 'biparental' || f.joint === 'monoparental') && check('unit')}
          {f.joint === 'monoparental' && check('livesWithOtherParent')}
          {f.joint === 'biparental' && (
            <>
              {money('spAge')}
              {choose('spDisability', name('fDisability'), degrees)}
              {f.spDisability === '33' && check('spAssistance')}
              {money('spIncome')}
              {money('spYields')}
              {money('spGains')}
            </>
          )}
        </section>

        <section className="card">
          {rows('reductions', 'faReductions', REDUCTION)}
          {needsWork(f.reductions) && money('netWork')}
          {f.joint === 'biparental' && rows('spReductions', 'faSpReductions', REDUCTION)}
          {f.joint === 'biparental' && needsWork(f.spReductions) && money('spNetWork')}
          <details className="tiny">
            <summary>{t('faIrregular')}</summary>
            {money('irregular')}
            {money('artistic')}
            {f.artistic.trim() !== '' && <>{money('artistic1')}{money('artistic2')}{money('artistic3')}</>}
          </details>
        </section>

        <section className="card">
          {rows('deductions', 'faDeductions', DEDUCTION)}
          {f.joint === 'biparental' && rows('spDeductions', 'faSpDeductions', DEDUCTION)}
          {f.deductions.length + f.spDeductions.length > 0 && check('met')}
        </section>

        <section className="card">
          {rows('maternity', 'faMaternity', MATERNITY)}
          {f.maternity.length > 0 && money('maternityAdvance')}
          {rows('family', 'faFamily', FAMILY)}
          {f.family.length > 0 && (
            <>
              {money('altaFrom')}
              {money('altaTo')}
              {money('contributions')}
              {money('famBenefitFrom')}
              {money('famBenefitTo')}
              {money('familyAdvance')}
            </>
          )}
          {f.maternity.length + f.family.length > 0 && choose('withoutActivity', name('withoutActivity'), [['', t('bkPick')], ['none', t('faOnlyActivity')], ['same', t('faAlsoWithout')]])}
        </section>

        {COMMON.includes(region) && (
          <section className="card" data-testid="family-regional">
            <p className="small" style={{ fontWeight: 600 }}>{t('faRegional')}</p>
            {list.error !== undefined && <EngineOff />}
            {f.regional.map((c, i) => {
              const d = chosen[i];
              const remove = () => set({ regional: f.regional.filter((_, j) => j !== i) });
              if (!d) return list.data ? <p className="small warn" key={c.id}>{name('regionalGone')} <button className="link tiny" onClick={remove}>{t('qRemove')}</button></p> : null;
              return <Claim key={c.id} d={d} c={c} index={i} onRemove={remove} onChange={(x) => set({ regional: f.regional.map((y, j) => (j === i ? x : y)) })} />;
            })}
            {list.data && (
              <>
                <select className="input" data-testid="regional-pick" aria-label={t('faRegional')} value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">{t('faPickRegional', { n: String(list.data.length) })}</option>
                  {list.data.filter((d) => !f.regional.some((c) => c.id === d.id)).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <Button small kind="secondary" testid="regional-add" disabled={!pick} onClick={() => { const d = list.data!.find((x) => x.id === pick); if (d) set({ regional: [...f.regional, newRegional(d)] }); setPick(''); }}>{t('qAdd')}</Button>
              </>
            )}
            {asks('familyBaseEur') && money('othersBases')}
            {asks('familyMembers') && money('members')}
          </section>
        )}

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="family-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="family-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} go={go} feesFirst={!said.reta && said.bonuses === undefined} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="family-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="family-work" disabled={answer.loading} onClick={work}>{t('faWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Spain; Álava, Gipuzkoa and Navarra have their own screen. */
export function FamilyLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'es' || FORAL.includes(String(vaultRequest(vault).region ?? ''))) return null;
  return (
    <button className="card link-card" data-testid="family-link" onClick={() => go('family')}>
      <div className="row spread">
        <b>{t('faTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('faLink')}</span>
    </button>
  );
}
