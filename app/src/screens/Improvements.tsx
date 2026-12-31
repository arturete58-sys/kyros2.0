/**
 * Spain and Germany: what could make the owner pay less, one proposal at a time, and the questions still open. The tax
 * service works out every figure and says what to ask; this screen paints it and keeps the answers in this browser.
 */
import { useState } from 'react';
import { vaultRequest } from '../kyros';
import { taxImprovements, type ImprovementAnswer, type ImprovementField, type ImprovementProposal, type ImprovementQuestion } from '../tax-service';
import { toCents } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { getLang, t } from '../i18n';
import { Button, Seg, Technical, Top, useApp } from '../ui';
import { eur } from './Quarters';
import { Line } from './Contributions';

type Answers = Record<string, ImprovementAnswer>;
const key = (vault: string) => `kyros.improve.${vault}`;
function load(vault: string): Answers {
  try {
    return (JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Answers) ?? {};
  } catch {
    return {};
  }
}

/** A typed value as the service takes it; undefined when it is empty or not that kind of value. */
function read(f: ImprovementField, v: string): string | number | boolean | undefined {
  if (f.type === 'yesno') return v === '' ? undefined : v === 'yes';
  if (f.type === 'money') {
    const c = toCents(v);
    return c === undefined ? undefined : c / 100;
  }
  if (f.type === 'int') return /^\d{1,4}$/.test(v.trim()) ? Number(v) : undefined;
  return v || undefined;
}

function Ask({ q, onAnswer }: { q: ImprovementQuestion; onAnswer: (a: ImprovementAnswer) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [gap, setGap] = useState(false);
  const id = `im-q-${q.id}`;
  const send = () => {
    const out: Record<string, string | number | boolean> = {};
    for (const f of q.fields!) {
      const raw = values[f.key] ?? '', v = read(f, raw);
      if (v !== undefined) out[f.key] = v;
      else if (raw.trim() || !f.optional) return setGap(true);
    }
    onAnswer(out);
  };
  return (
    <details className="panel" data-testid={id}>
      <summary className="small" style={{ fontWeight: 600 }}>{q.title}</summary>
      {q.asks.map((a) => <p className="tiny" key={a}>{a}</p>)}
      <p className="tiny muted">{q.norm}</p>
      {q.fields?.map((f) =>
        f.type === 'yesno' ? (
          <div className="tiny" key={f.key} data-testid={`${id}-${f.key}`}>
            <span>{f.label}</span>
            <Seg value={values[f.key] ?? ''} options={[['yes', t('yes')], ['no', t('no')]]} onChange={(v) => setValues({ ...values, [f.key]: v })} />
          </div>
        ) : (
          <label className="tiny" key={f.key}>
            <span>{f.label}</span>
            {f.choices ? (
              <select className="input" data-testid={`${id}-${f.key}`} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                <option value="" />
                {f.choices.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            ) : (
              <input className="input" data-testid={`${id}-${f.key}`} type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'date' ? undefined : 'decimal'} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            )}
          </label>
        ),
      )}
      {gap && <p className="tiny" role="alert" data-testid={`${id}-gap`}>{t('imGap')}</p>}
      {!q.fields && <p className="tiny muted" data-testid={`${id}-elsewhere`}>{t('imElsewhere')}</p>}
      <div className="row">
        {q.fields && <Button small testid={`${id}-send`} onClick={send}>{t('imSend')}</Button>}
        {q.canSayNo && <Button small kind="secondary" testid={`${id}-no`} onClick={() => onAnswer('no')}>{t('imNo')}</Button>}
      </div>
    </details>
  );
}

function Proposal({ p, next, onUndo }: { p: ImprovementProposal; next?: boolean; onUndo?: () => void }) {
  const saving = next ? p.nextYearEur : p.kind === 'deferral' ? p.deferredEur : p.netSavingEur;
  return (
    <section className="card" data-testid={`im-p-${p.id}`}>
      <div className="row spread">
        <b className="small">{p.title}</b>
        <b style={{ whiteSpace: 'nowrap' }} data-testid={`im-p-${p.id}-eur`}>{saving === null ? '—' : eur(saving)}</b>
      </div>
      <p className="tiny muted">{t(next ? 'imNextYear' : p.kind === 'deferral' ? 'imDeferral' : p.kind === 'trade-off' ? 'imTradeOff' : 'imPermanent')}</p>
      {!next && <Line id={`im-${p.id}-tax`} label={t('imTax')} value={eur(p.taxEur ?? 0)} />}
      {!next && <Line id={`im-${p.id}-fee`} label={t('imContributions')} value={eur(p.contributionsEur ?? 0)} />}
      {p.costEur > 0 && <Line id={`im-${p.id}-cost`} label={t('imCost')} value={eur(p.costEur)} />}
      {p.vatEur !== undefined && <Line id={`im-${p.id}-vat`} label={t('imVat')} value={eur(p.vatEur)} />}
      <details className="tiny">
        <summary>{t('imMore')}</summary>
        <p>{p.detail}</p>
        <p><b>{t('imNorm')}</b>: {p.norm}</p>
        {p.requirements.length > 0 && <p><b>{t('imConditions')}</b>: {p.requirements.join(' ')}</p>}
        <p><b>{t('imWhen')}</b>: {p.deadline}</p>
        <p><b>{t('imRisk')}</b>: {p.risk}</p>
        <p><b>{t('imLater')}</b>: {p.laterYears}</p>
      </details>
      {onUndo && <button className="link tiny" data-testid={`im-p-${p.id}-undo`} onClick={onUndo}>{t('imUndo')}</button>}
    </section>
  );
}

export function Improvements() {
  const { vault, go } = useApp();
  const [answers, setAnswers] = useState<Answers>(() => (vault ? load(vault.vault) : {}));
  const lang = getLang();
  const q = useEngine(() => (vault ? taxImprovements(vaultRequest(vault), answers, lang) : null), [vault?.vault, answers, lang]);
  if (!vault) return null;
  const keep = (next: Answers) => {
    localStorage.setItem(key(vault.vault), JSON.stringify(next));
    setAnswers(next);
  };
  const undo = (id: string) => (answers[id] === undefined ? undefined : () => keep(Object.fromEntries(Object.entries(answers).filter(([k]) => k !== id))));
  const r = q.data;
  return (
    <div className="content">
      <Top onBack={() => go('settings')} />
      <h1>{t('imTitle')}</h1>
      <p className="small muted">{t('imIntro')}</p>
      {q.loading && <p className="small muted" role="status">{t('imWorking')}</p>}
      {q.error !== undefined && <AnswerError error={q.error} id="im-error" />}
      {q.error !== undefined && Object.keys(answers).length > 0 && <button className="link small" data-testid="im-reset" onClick={() => keep({})}>{t('imReset')}</button>}
      {r && !r.available && <div className="card warn small" data-testid="im-unavailable">{r.message}</div>}
      {r?.available && (
        <>
          <section className={`card${r.verdict === 'missing-data' ? ' warn' : ''}`} data-testid="im-verdict">
            <p style={{ fontWeight: 600 }}>{r.headline}</p>
            {!!r.plan.netSavingEur && <Line id="im-plan" label={t('imPlan')} value={eur(r.plan.netSavingEur)} />}
            {r.plan.titles.length > 0 && <p className="tiny">{r.plan.titles.join(' · ')}</p>}
            {r.verdict === 'missing-data' && <Button small testid="im-profile" onClick={() => go('profile')}>{t('profileTitle')}</Button>}
            <Technical lines={[...r.missing, ...r.notCompared]} />
            <p className="tiny muted">{r.note}</p>
          </section>
          {r.improves.map((p) => <Proposal key={p.id} p={p} onUndo={undo(p.id)} />)}
          {r.nextYear.map((p) => <Proposal key={p.id} p={p} next onUndo={undo(p.id)} />)}
          {r.questions.length > 0 && (
            <section className="card" data-testid="im-questions">
              <b className="small">{t('imQuestions', { n: r.questions.length })}</b>
              {r.lawLanguage !== lang && <p className="tiny muted">{t('imLawLanguage')}</p>}
              {r.questions.map((x) => <Ask key={x.id} q={x} onAnswer={(a) => keep({ ...answers, [x.id]: a })} />)}
            </section>
          )}
          {r.rest.length > 0 && (
            <details className="card" data-testid="im-rest">
              <summary className="small" style={{ fontWeight: 600 }}>{t('imRest', { n: r.rest.length })}</summary>
              {r.rest.map((x) => (
                <div className="tiny" key={x.id} data-testid={`im-r-${x.id}`}>
                  <b>{x.title}</b>: {x.status}. {x.why}{' '}
                  {undo(x.id) && <button className="link tiny" onClick={undo(x.id)}>{t('imUndo')}</button>}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** Settings: the way in, for a vault in Spain or Germany. */
export function ImprovementsLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || !['es', 'de'].includes(vault.answers.packId)) return null;
  return (
    <button className="card link-card" data-testid="improvements-link" onClick={() => go('improvements')}>
      <div className="row spread">
        <b>{t('imTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('imLink')}</span>
    </button>
  );
}
