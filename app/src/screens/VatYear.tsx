/**
 * France and Portugal, the VAT returns of the year: the owner writes the sales and purchases of each month, and the tax
 * service answers with each return, every payment on its day and the reserve that covers them. The figures stay in this
 * browser and go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { isBacked, YearNote } from '../backed';
import { taxAssess, type TaxAssessment, type VatYearReturns } from '../tax-service';
import { asksUse, emptyVatYear, loadVatYear, PT_GOOD, purchaseFields, REGIMES_OF, REGIONS_OF, saleFields, saveVatYear, vatYearFacts, type VatCountry, type VatMonth, type VatYearForm } from '../vat-fr-pt';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { fmtDate, locale, t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Day, Line } from './Contributions';
import { Unbacked } from './VatDe';

const FORM = emptyYear();
const cents = (x: number) => eur(x / 100);
const date = (d: string) => fmtDate(new Date(`${d}T12:00:00Z`));
/** The month and the year alone: the service may take fewer months to a year of activity. */
const monthName = (n: number) => new Intl.DateTimeFormat(locale(), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, n, 15)));

function Answer({ a }: { a: TaxAssessment }) {
  const r = a.result, v = r?.vatReturns as unknown as VatYearReturns | undefined;
  if (!v) return null;
  const ended = v.franchise?.endedOn ?? v.exemption?.endedOn;
  const dates = [
    ...v.payments.map((p) => ({ due: p.due, label: `${t(`fv_${p.what.replace(/-/g, '_')}` as Key)} ${p.period.replace('-coefficient', ' (prorata)')}`, value: cents(p.cents) })),
    ...v.statements.map((p) => ({ due: p.legal, label: `${t('gv_recapitulative')} ${p.period}`, value: cents(p.goodsCents + p.servicesCents) })),
  ].sort((x, y) => x.due.localeCompare(y.due));
  return (
    <>
      <section className="card" data-testid="fv-calendar">
        <p style={{ fontWeight: 600 }}>{t('gvCalendar')}</p>
        <p className="small" data-testid="fv-frequency">{t(v.frequency === 'year' ? 'fvEvery_year' : v.frequency === 'month' ? 'gvEvery_month' : 'gvEvery_quarter')}</p>
        {ended && <p className="card warn small" data-testid="fv-ended">{t('gvEnded', { day: date(ended) })}</p>}
        {dates.map((d, i) => <Line key={i} id={`fv-date-${i}`} label={`${date(d.due)} · ${d.label}`} value={d.value} />)}
        {dates.length === 0 && <p className="small" data-testid="fv-nothing">{t('gvNothing')}</p>}
      </section>
      {v.returns.length > 0 && (
        <section className="card" data-testid="fv-returns">
          <p style={{ fontWeight: 600 }}>{t('gvReturns')}</p>
          {v.returns.map((x) => {
            const pay = x.toPayEur ?? (x.toPayCents ?? 0) / 100, credit = x.creditEur ?? (x.creditCents ?? 0) / 100;
            return (
              <details key={x.period} className="small" data-testid={`fv-return-${x.period}`}>
                <summary className="row spread">
                  <span>{x.period}</span>
                  <b className="num" data-testid={`fv-result-${x.period}`}>{credit > 0 ? t('fvCredit', { amount: eur(credit) }) : eur(pay)}</b>
                </summary>
                {x.taxCents !== undefined && <div className="row spread tiny"><span>{t('fvCharged')}</span><span className="num">{cents(x.taxCents)}</span></div>}
                {x.deductibleCents !== undefined && <div className="row spread tiny"><span>{t('fvDeducted')}</span><span className="num">{cents(x.deductibleCents)}</span></div>}
                {(x.lines ?? []).map((l) => (
                  <div className="row spread tiny" key={l.line}>
                    <span>{t('gvLine', { n: l.line })}{l.baseEur !== undefined ? ` · ${eur(l.baseEur)}` : ''}</span>
                    <span className="num">{l.taxEur !== undefined ? eur(l.taxEur) : ''}</span>
                  </div>
                ))}
              </details>
            );
          })}
        </section>
      )}
      <section className="card" data-testid="fv-answer">
        {v.capitalGoods?.map((g) => <Line key={g.id} id={`fv-good-${g.id.split(' ')[0]}`} label={g.id} value={cents(g.cents)} />)}
        {!!v.refundable?.length && <p className="small" data-testid="fv-refund">{t('fvRefund', { amount: cents(v.refundable[v.refundable.length - 1].cents), period: v.refundable[v.refundable.length - 1].period })}</p>}
        {!!v.extraBps && <p className="tiny" data-testid="fv-extra">{t('qExtra', { pct: pct(v.extraBps) })}</p>}
        {isBacked(a) && r?.recommendedBps !== undefined && <Line id="fv-reserve" label={t('qReserve')} value={pct(r.recommendedBps)} />}
        <YearNote a={a} />
        <Unbacked a={a} id="fv-unbacked" />
        <p className="tiny muted">{t('qNotFiled')}</p>
      </section>
    </>
  );
}

export function VatYear() {
  const { vault, go, setVault } = useApp();
  const cc: VatCountry = vault?.answers.packId === 'pt' ? 'pt' : 'fr';
  const place = vault ? (vaultRequest(vault).pt as { invoiceVatPlace?: string } | undefined)?.invoiceVatPlace : undefined;
  const [f, setForm] = useState<VatYearForm>(() => (vault ? loadVatYear(vault.vault, cc, place) : emptyVatYear(cc)));
  const [i, setI] = useState(0);
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<VatYearForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveVatYear(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const now = f.periods[i], year = Number(vaultRequest(vault).year ?? new Date().getFullYear()), starting = f.started.startsWith(`${year}-`);
  const setMonth = (x: Partial<VatMonth>) => set({ periods: f.periods.map((p, j) => (j === i ? { ...p, ...x } : p)) });
  const pick = (k: 'regime' | 'region', options: string[]) => (
    <label className="tiny">
      <span>{t(k === 'regime' ? 'gv_regime' : 'fvRegion')}</span>
      <select className="input" data-testid={`fv-${k}`} value={f[k]} onChange={(e) => set({ [k]: e.target.value })}>
        {options.map((o) => <option key={o} value={o}>{t(`fv_${o}` as Key)}</option>)}
      </select>
    </label>
  );
  const money = (k: 'lastTurnover' | 'lastServices' | 'lastTax' | 'lastMonths' | 'day' | 'credit' | 'lastEuGoods' | 'proRata', field: string) => <Money id={`fv-${k}`} label={name(field)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const work = () => {
    try {
      setFacts(vatYearFacts(cc, f, vaultRequest(vault)));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(e.field === 'yCountry' ? t('fvFirst') : e.quarter ? t('gvGapIn', { field: name(e.field), period: monthName(e.quarter - 1) }) : t('qGap', { field: name(e.field) }));
    }
  };
  const exempt = f.regime === 'franchise' || f.regime === 'exempt';
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('fvTitle')}</h1>
        <p className="muted small">{t('fvIntro')}</p>
        <section className="card" data-testid="fv-form">
          {pick('regime', REGIMES_OF[cc])}
          {pick('region', REGIONS_OF[cc])}
          <Day id="fv-started" label={t('gv_started')} value={f.started} onChange={(started) => set({ started })} />
          {!starting && money('lastTurnover', 'yLastTurnover')}
          {!starting && cc === 'fr' && money('lastServices', 'yLastServices')}
          {!starting && cc === 'fr' && !exempt && money('lastTax', 'yLastTax')}
          {!starting && money('lastMonths', 'yLastMonths')}
          {money('credit', 'yCredit')}
          {exempt && money('lastEuGoods', 'yLastEuGoods')}
          {cc === 'fr' && money('day', 'yReturnDay')}
          {!exempt && asksUse(cc, f) && money('proRata', 'yProRata')}
          {!exempt && f.regime !== 'simplified' && <Check id="fv-byChoice" label={t('fvByChoice')} on={f.byChoice} onChange={(byChoice) => set({ byChoice })} />}
        </section>
        <section className="card" data-testid="fv-period">
          <label className="tiny">
            <span>{t('fvMonth')}</span>
            <select className="input" data-testid="fv-pick" value={i} onChange={(e) => setI(Number(e.target.value))}>
              {f.periods.map((_, n) => <option key={n} value={n}>{monthName(n)}</option>)}
            </select>
          </label>
          <Rows id="fv-sales" title={t('qSales')} fields={saleFields(cc, f.region)} rows={now.sales} form={FORM} onChange={(sales) => setMonth({ sales })} />
          <Rows id="fv-purchases" title={t('qPurchases')} fields={purchaseFields(cc, f.region, asksUse(cc, f))} rows={now.purchases} form={FORM} onChange={(purchases) => setMonth({ purchases })} />
          <span className="tiny muted">{t('qLate')}</span>
          <Money id="fv-lateNet" label={name('lateNet')} value={now.lateNet} onChange={(lateNet) => setMonth({ lateNet })} />
          <Money id="fv-lateVat" label={name('lateVat')} value={now.lateVat} onChange={(lateVat) => setMonth({ lateVat })} />
          <Button small kind="secondary" testid="fv-copy" onClick={() => set({ periods: f.periods.map((p, j) => (j > i ? structuredClone(now) : p)) })}>{t('gvCopy')}</Button>
        </section>
        {cc === 'pt' && !exempt && (
          <section className="card" data-testid="fv-assets">
            <Rows id="fv-goods" title={t('fvGoods')} fields={PT_GOOD} rows={f.goods} form={FORM} onChange={(goods) => set({ goods })} />
          </section>
        )}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="fv-gap">{gap}{gap === t('fvFirst') && <Button small kind="secondary" testid="fv-first" onClick={() => go('profile')}>{t('qSplit')}</Button>}</div>}
        {answer.error !== undefined && <AnswerError error={answer.error} id="fv-error" />}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="fv-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="fv-work" disabled={answer.loading} onClick={work}>{t('gvWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in France or Portugal. */
export function VatYearLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || !['fr', 'pt'].includes(vault.answers.packId)) return null;
  return (
    <button className="card link-card" data-testid="vat-year-link" onClick={() => go('vat-year')}>
      <div className="row spread">
        <b>{t('fvTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('fvLink')}</span>
    </button>
  );
}
