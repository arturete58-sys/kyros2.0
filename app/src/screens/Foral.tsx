/**
 * Álava, Gipuzkoa and Navarra: the income tax and the instalments of the owner's own territory. The tax service answers
 * with what each reduction and deduction takes off, each instalment on its days and the reserve that covers them. The
 * figures stay in this browser and go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { emptyForal, filled, FORAL, foralFacts, loadForal, relatives, saveForal, sectionFields, SECTIONS, type ForalForm } from '../foral';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { fmtDate, t } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { eur, Input, name, Rows } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();
const day = (d: string) => fmtDate(new Date(`${d}T12:00:00`));
/** The income tax is backed and the instalments are known: the split can be asked for. */
const ready = (a: TaxAssessment) => a.eligibility.calculations.find((c) => c.calc === 'incomeTax')?.actionable === true && !a.instalments?.needs;

function Answer({ a }: { a: TaxAssessment }) {
  const x = a.incomeTax, f = x?.foral, r = a.result;
  if (!x || !f) return null;
  return (
    <section className="card" data-testid="foral-answer">
      <p style={{ fontWeight: 600 }}>{t('foAnswer', { law: f.law })}</p>
      {f.withActivity.reductions.filter((l) => l.amount > 0).map((l) => <Line key={l.id} id={`foral-reduction-${l.id}`} label={`${t('faReduction')} · ${l.article}`} value={eur(l.amount)} />)}
      <Line id="foral-quota" label={t('foQuota')} value={eur(f.withActivity.quota)} />
      {f.withActivity.deductions.map((l) => <Line key={l.id} id={`foral-deduction-${l.id}`} label={`${t('faDeduction')} · ${l.article}`} value={eur(l.amount)} />)}
      {x.joint && (
        <>
          <Line id="foral-individual" label={t('faApart')} value={eur(x.joint.individual)} />
          <Line id="foral-joint" label={t('faTogether')} value={eur(x.joint.joint)} />
          <p className="small" data-testid="foral-better">{t(x.joint.chosen === 'joint' ? 'faBetterJoint' : 'faBetterApart', { amount: eur(Math.abs(x.joint.savingByJoint)) })}</p>
        </>
      )}
      <Line id="foral-tax" label={t('faTax')} value={eur(x.attributable)} />
      <p className="small" style={{ fontWeight: 600 }}>{t('foInstalments')}</p>
      {(a.instalments?.instalments ?? []).map((q) => <Line key={q.quarter} id={`foral-instalment-${q.quarter}`} label={t('foWindow', { n: String(q.quarter), from: day(q.from), until: day(q.until) })} value={eur(q.payment)} />)}
      {a.instalments?.by === 'authority' && <p className="tiny muted" data-testid="foral-by-authority">{t('foByAuthority')}</p>}
      {r?.prepayment?.assumed === 'even-quarters' && <p className="tiny muted" data-testid="even-quarters">{t('evenQuarters')}</p>}
      {r?.recommendedBps !== undefined && <Line id="foral-reserve" label={t('qReserve')} value={pct(r.recommendedBps)} />}
      <YearNote a={a} />
      <p className="tiny muted">{t('faRests')}</p>
      {!ready(a) && <p className="card warn small" data-testid="foral-unbacked">{t('foUnbacked')}</p>}
      <p className="tiny muted">{t('faNotFiled')}</p>
    </section>
  );
}

export function Foral() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<ForalForm>(() => (vault ? loadForal(vault.vault) : emptyForal()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault), region = String(base.region ?? '');
  const row = filled(f.row, region);
  const set = (x: Partial<ForalForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveForal(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const work = () => {
    try {
      setFacts(foralFacts(f, base));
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
        <h1>{t('foTitle')}</h1>
        <p className="muted small">{t('foIntro')}</p>
        {SECTIONS.map((s) => (
          <section className="card" key={s.title} data-testid={`foral-${s.title}`}>
            <p className="small" style={{ fontWeight: 600 }}>{t(s.title)}</p>
            {sectionFields(s.fields, row).map((x) => <Input key={x.k} id={`fo-${x.k}`} field={x} value={row[x.k]} onChange={(v) => set({ row: { ...f.row, [x.k]: v } })} />)}
            {s.title === 'faYou' && (
              <>
                <Rows id="fo-children" title={t('faChildren')} fields={relatives(region)} rows={f.children} form={FORM} onChange={(children) => set({ children })} />
                <Rows id="fo-parents" title={t('faParents')} fields={relatives(region)} rows={f.parents} form={FORM} onChange={(parents) => set({ parents })} />
                <p className="tiny muted">{t('listNone')}</p>
              </>
            )}
          </section>
        ))}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="foral-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="foral-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && ready(answer.data) ? (
          <Button testid="foral-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="foral-work" disabled={answer.loading} onClick={work}>{t('faWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Álava, Gipuzkoa or Navarra. */
export function ForalLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'es' || !FORAL.includes(String(vaultRequest(vault).region ?? ''))) return null;
  return (
    <button className="card link-card" data-testid="foral-link" onClick={() => go('foral')}>
      <div className="row spread">
        <b>{t('foTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('foLink')}</span>
    </button>
  );
}
