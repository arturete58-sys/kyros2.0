/**
 * Portugal: the simplified regime or organised accounting over several years, and how far each payment on account may be
 * lowered. The tax service works them out; the choice is made with the tax office, never here.
 */
import { useEffect, useRef, useState } from 'react';
import { vaultRequest } from '../kyros';
import { portugueseRegimes, taxAssess, type PortugueseRegimes } from '../tax-service';
import { comparable, REGIME_FIELDS, regimeFacts } from '../regime-pt';
import { emptyYear, FormGap, type Row } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { t } from '../i18n';
import { Button, Top, useApp } from '../ui';
import { eur, Input, name, Rows } from './Quarters';
import { day } from './Sheet';
import { Line } from './Contributions';

const FORM = emptyYear();

function Answer({ r }: { r: PortugueseRegimes }) {
  return (
    <section className="card" data-testid="rg-answer">
      <p style={{ fontWeight: 600 }}>{t('trAnswer')}</p>
      {r.organized.years.map((y, i) => (
        <div key={y.year}>
          <p className="small" style={{ fontWeight: 600 }}>{y.year}</p>
          {r.simplified && <Line id={`rg-simple-${y.year}`} label={t('qo_pt_simplified')} value={eur(r.simplified.years[i].totalEur)} />}
          <Line id={`rg-books-${y.year}`} label={t('qo_pt_organized')} value={eur(y.totalEur)} />
        </div>
      ))}
      {r.simplified && r.differenceEur !== null
        ? <p className="small" data-testid="rg-better">{t(r.lower === 'simplified' ? 'rgSimpleLess' : r.lower === 'organized' ? 'rgBooksLess' : 'cpSame', { amount: eur(r.differenceEur) })}</p>
        : <p className="small" data-testid="rg-ends">{t('rgEnds', { year: r.simplifiedEnds?.year ?? '' })}</p>}
      <p className="tiny muted">{t('rgNote')}</p>
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function RegimePt() {
  const { vault, go } = useApp();
  const [f, setForm] = useState<Row>({});
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? portugueseRegimes(facts) : null), [facts]);
  const now = useEngine(() => (vault ? taxAssess(vaultRequest(vault)) : null), [vault?.vault]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault), can = comparable(base) !== undefined, choice = now.data?.portugal?.paymentsOnAccountChoice;
  const set = (k: string, v: string | Row[]) => { setForm({ ...f, [k]: v }); setFacts(null); setGap(null); };
  const work = () => {
    try {
      setFacts(regimeFacts(f, base));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(e.field === 'yCountry' ? t('fvFirst') : t('qGap', { field: name(e.field) }));
    }
  };
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('rgTitle')}</h1>
        {choice && (
          <section className="card" data-testid="rg-on-account">
            <p style={{ fontWeight: 600 }}>{t('rgOnAccount')}</p>
            {choice.payments.map((p) => <Line key={p.due} id={`rg-pay-${p.due}`} label={t('rgLeast', { date: day(p.due), asked: eur(p.askedCents / 100) })} value={eur(p.leastCents / 100)} />)}
            <p className="tiny muted">{t('rgOnAccountNote', { amount: eur(choice.interestAboveCents / 100) })}</p>
          </section>
        )}
        <p className="muted small">{t(can ? 'rgIntro' : 'rgCannot')}</p>
        {can && (
          <section className="card" data-testid="rg-form">
            {REGIME_FIELDS.map((x) => (x.type === 'rows'
              ? <Rows key={x.k} id={`rg-${x.k}`} title={name(x.k)} fields={x.rows!} rows={(f[x.k] as Row[] | undefined) ?? []} form={FORM} onChange={(v) => set(x.k, v)} />
              : <Input key={x.k} id={`rg-${x.k}`} field={x} value={f[x.k]} onChange={(v) => set(x.k, v)} />))}
          </section>
        )}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="rg-gap">{gap}</div>}
        {answer.error !== undefined && <AnswerError error={answer.error} id="rg-error" />}
        {answer.data && <Answer r={answer.data} />}
      </div>
      {can && <div className="footer"><Button testid="rg-work" disabled={answer.loading} onClick={work}>{t('gvWork')}</Button></div>}
    </>
  );
}

/** Settings: the way in, for a vault in Portugal. */
export function RegimePtLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'pt') return null;
  return (
    <button className="card link-card" data-testid="regime-pt-link" onClick={() => go('regime-pt')}>
      <div className="row spread">
        <b>{t('rgTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('rgLink')}</span>
    </button>
  );
}
