/**
 * France: how the income tax of a micro-entreprise is paid, and micro-entreprise or actual profit, side by side. The tax
 * service works out both of each with the facts of the profile; the owner chooses, with the tax office, never here.
 */
import { useEffect, useRef, useState } from 'react';
import { vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, type TaxAssessment } from '../tax-service';
import { choiceFacts, choiceFields } from '../choices-fr';
import { emptyYear, FormGap, shown, type Row } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { t } from '../i18n';
import { Button, Top, useApp } from '../ui';
import { eur, Input, name } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();

function Answers({ payment, regime }: { payment?: TaxAssessment; regime: TaxAssessment }) {
  const p = payment?.alternatives?.incomeTax, r = regime.alternatives?.regime;
  const scale = p?.householdTotalCents?.progressive, flat = p?.householdTotalCents?.versementLiberatoire;
  return (
    <>
      {payment && (
        <section className="card" data-testid="ch-payment">
          <p style={{ fontWeight: 600 }}>{t('chPayment')}</p>
          {scale !== undefined && flat !== undefined ? (
            <>
              <Line id="ch-scale" label={t('chScale')} value={eur(scale / 100)} />
              <Line id="ch-flat" label={t('chFlat')} value={eur(flat / 100)} />
              <p className="small" data-testid="ch-payment-better">{t(scale < flat ? 'chScaleLess' : flat < scale ? 'chFlatLess' : 'cpSame', { amount: eur(Math.abs(scale - flat) / 100) })}</p>
              <p className="tiny muted">{t('chWhenFlat')}</p>
            </>
          ) : <p className="small" data-testid="ch-no-flat">{t(p?.versementLiberatoire?.state === 'not-applicable' ? 'chNoFlat' : 'chUnknown')}</p>}
        </section>
      )}
      <section className="card" data-testid="ch-regime">
        <p style={{ fontWeight: 600 }}>{t('chRegime')}</p>
        {r?.micro ? (
          <>
            <Line id="ch-micro" label={t('chMicro')} value={eur(r.micro.totalEur)} />
            <Line id="ch-reel" label={t('chReel')} value={eur(r.actualProfit.totalEur)} />
            <p className="small" data-testid="ch-regime-better">{t(r.lower === 'micro' ? 'chMicroLess' : r.lower === 'actual-profit' ? 'chReelLess' : 'cpSame', { amount: eur(r.differenceEur ?? 0) })}</p>
            <p className="tiny muted">{t('chRegimeNote')}</p>
          </>
        ) : <p className="small" data-testid="ch-no-regime">{t('chUnknown')}</p>}
        <YearNote a={regime} />
        <p className="tiny muted">{t('qNotFiled')}</p>
      </section>
    </>
  );
}

export function ChoicesFr() {
  const { vault, go } = useApp();
  const [f, setForm] = useState<Row>({});
  const [facts, setFacts] = useState<ReturnType<typeof choiceFacts> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? Promise.all([facts.payment ? taxAssess(facts.payment) : undefined, taxAssess(facts.regime)]) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault);
  const work = () => {
    try {
      setFacts(choiceFacts(f, base));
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
        <h1>{t('chTitle')}</h1>
        <p className="muted small">{t('chIntro')}</p>
        <section className="card" data-testid="ch-form">
          {shown(choiceFields(base), f, FORM).map((x) => <Input key={x.k} id={`ch-${x.k}`} field={x} value={f[x.k]} onChange={(v) => { setForm({ ...f, [x.k]: v }); setFacts(null); setGap(null); }} />)}
        </section>
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="ch-gap">{gap}</div>}
        {answer.error !== undefined && <AnswerError error={answer.error} id="ch-error" />}
        {answer.data && <Answers payment={answer.data[0]} regime={answer.data[1]} />}
      </div>
      <div className="footer">
        <Button testid="ch-work" disabled={answer.loading} onClick={work}>{t('gvWork')}</Button>
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in France. */
export function ChoicesFrLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'fr') return null;
  return (
    <button className="card link-card" data-testid="choices-fr-link" onClick={() => go('choices-fr')}>
      <div className="row spread">
        <b>{t('chTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('chLink')}</span>
    </button>
  );
}
