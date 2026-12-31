/**
 * Portugal, a couple: one joint return or two separate ones. The tax service works out both with the same rules; the choice is
 * made on the return, never here. The figures stay in this browser and go only to the tax service.
 */
import { useEffect, useRef, useState } from 'react';
import { vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, type TaxAssessment } from '../tax-service';
import { COUPLE_FIELDS, coupleFacts, emptyCouple, loadCouple, saveCouple, type CoupleForm } from '../couple-pt';
import { emptyYear, FormGap, shown } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { t } from '../i18n';
import { Button, Top, useApp } from '../ui';
import { eur, Input, name } from './Quarters';
import { Line } from './Contributions';

const FORM = emptyYear();
const cents = (x: number) => eur(x / 100);

function Answer({ a, kids }: { a: TaxAssessment; kids: boolean }) {
  const f = a.portugal?.filing;
  if (!f) return null;
  const s = f.separate, [low, high] = s.range ?? [s.totalCents ?? 0, s.totalCents ?? 0];
  return (
    <section className="card" data-testid="cp-answer">
      <p style={{ fontWeight: 600 }}>{t('trAnswer')}</p>
      <Line id="cp-joint" label={t('hdJoint')} value={cents(f.jointCents)} />
      <Line id="cp-separate" label={t('hdSeparate')} value={low === high ? cents(low) : `${cents(low)} – ${cents(high)}`} />
      <p className="small" data-testid="cp-better">{t(high < f.jointCents ? 'cpApart' : low > f.jointCents ? 'cpJoint' : low === high ? 'cpSame' : 'cpUnsure', { amount: cents(Math.min(Math.abs(f.jointCents - low), Math.abs(f.jointCents - high))) })}</p>
      <YearNote a={a} />
      {kids && <p className="small" data-testid="cp-no-minimo">{t('cpNoMinimo')}</p>}
      <p className="tiny muted">{t('cpNotCounted')}</p>
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function CouplePt() {
  const { vault, go } = useApp();
  const [f, setForm] = useState<CoupleForm>(() => (vault ? loadCouple(vault.vault) : emptyCouple()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (who: keyof CoupleForm, k: string, v: string) => {
    const next = { ...f, [who]: { ...f[who], [k]: v } };
    setForm(next);
    saveCouple(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const work = () => {
    try {
      setFacts(coupleFacts(f, vaultRequest(vault)));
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
        <h1>{t('cpTitle')}</h1>
        <p className="muted small">{t('cpIntro')}</p>
        {([['me', 'cpMe'], ['partner', 'cpPartner'], ['kids', 'cpKids']] as const).map(([who, title]) => (
          <section className="card" key={who} data-testid={`cp-${who}`}>
            <p style={{ fontWeight: 600 }}>{t(title)}</p>
            {shown(COUPLE_FIELDS[who], f[who], FORM).map((x) => <Input key={x.k} id={`cp-${who}-${x.k}`} field={x} value={f[who][x.k]} onChange={(v) => set(who, x.k, v)} />)}
          </section>
        ))}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="cp-gap">{gap}</div>}
        {answer.error !== undefined && <AnswerError error={answer.error} id="cp-error" />}
        {answer.data && <Answer a={answer.data} kids={Number(String(f.kids.ptKidsIncome ?? '').replace(',', '.')) > 0 && f.kids.ptKidsNoIncome !== 'yes'} />}
      </div>
      <div className="footer">
        <Button testid="cp-work" disabled={answer.loading} onClick={work}>{t('gvWork')}</Button>
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Portugal. */
export function CouplePtLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'pt') return null;
  return (
    <button className="card link-card" data-testid="couple-pt-link" onClick={() => go('couple-pt')}>
      <div className="row spread">
        <b>{t('cpTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('cpLink')}</span>
    </button>
  );
}
