/**
 * Germany, the VAT of the year and the prepayments: the owner writes the sales and purchases of each month or quarter
 * and the notices, and the tax service answers with each return, every payment on its day and the reserve that covers
 * them. The figures stay in this browser and go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { emptyGermanVat, GERMAN_GOOD, GERMAN_PURCHASE, GERMAN_SALE, germanVatFacts, LAST_EU, loadGermanVat, periodsOf, saveGermanVat, type GermanPeriod, type GermanVatForm } from '../vat-de';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { fmtDate, locale, t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Day, Line } from './Contributions';

const FORM = emptyYear();
const cents = (x: number) => eur(x / 100);
const date = (d: string) => fmtDate(new Date(`${d}T12:00:00Z`));
/** In Spain, quarters not given are only supposed even: the plan says so before signing (LaunchNotice), and it is no gap of the tax. */
export const isBacked = (a: TaxAssessment) => a.eligibility.calculations.find((c) => c.calc === 'incomeTax')?.actionable === true && (a.binding.jurisdiction === 'es' || a.eligibility.reserve.provisional.length === 0);

/** What the reserve still lacks, as the service says it. */
export function Unbacked({ a, id }: { a: TaxAssessment; id: string }) {
  if (isBacked(a)) return null;
  const open = a.eligibility.calculations.filter((c) => c.calc !== 'vat').flatMap((c) => c.limitations ?? []).filter((l) => l.direction !== 'overestimates' && l.direction !== 'stated');
  return (
    <div className="card warn small" data-testid={id}>
      <p>{t('trUnbacked')}</p>
      <ul>{open.map((l, i) => <li key={i} className="tiny">{l.what}</li>)}</ul>
    </div>
  );
}

function Answer({ a }: { a: TaxAssessment }) {
  const r = a.result, v = r?.vatReturns;
  const dates = [
    ...(v?.payments ?? []).map((p) => ({ due: p.due, label: `${t(`gv_${p.what.replace(/-/g, '_')}` as Key)} ${p.period}`, value: cents(p.cents) })),
    ...(v?.recapitulative ?? []).map((p) => ({ due: p.due, label: `${t('gv_recapitulative')} ${p.period}`, value: cents(p.goodsCents + p.servicesCents + (p.triangularCents ?? 0)) })),
    ...(r?.prepayment?.dates ?? []).map((p) => ({ due: p.due, label: t(`gv_${p.what.replace(/-/g, '_')}` as Key), value: eur(p.amount) })),
  ].sort((x, y) => x.due.localeCompare(y.due));
  return (
    <>
      <section className="card" data-testid="gv-calendar">
        <p style={{ fontWeight: 600 }}>{t('gvCalendar')}</p>
        {v?.frequency && <p className="small" data-testid="gv-frequency">{t(`gvEvery_${v.frequency}` as Key)}</p>}
        {v?.small?.endedOn && <p className="card warn small" data-testid="gv-ended">{t('gvEnded', { day: date(v.small.endedOn) })}</p>}
        {dates.map((d, i) => <Line key={i} id={`gv-date-${i}`} label={`${date(d.due)} · ${d.label}`} value={d.value} />)}
        {dates.length === 0 && <p className="small" data-testid="gv-nothing">{t('gvNothing')}</p>}
        <p className="tiny muted">{t('gvHolidays')}</p>
      </section>
      {!!v?.returns?.length && (
        <section className="card" data-testid="gv-returns">
          <p style={{ fontWeight: 600 }}>{t('gvReturns')}</p>
          {v.returns.map((x) => (
            <details key={x.period} className="small" data-testid={`gv-return-${x.period}`}>
              <summary className="row spread">
                <span>{x.period}</span>
                <b className="num" data-testid={`gv-result-${x.period}`}>{cents(x.resultCents)}</b>
              </summary>
              {x.lines.map((l) => (
                <div className="row spread tiny" key={l.line}>
                  <span>{t('gvLine', { n: String(l.line) })}{l.baseEur !== undefined ? ` · ${eur(l.baseEur)}` : ''}</span>
                  <span className="num">{l.cents !== undefined ? cents(l.cents) : ''}</span>
                </div>
              ))}
            </details>
          ))}
          {v.annual && <Line id="gv-annual" label={t('gvAnnual')} value={cents(v.annual.balanceCents)} />}
        </section>
      )}
      <section className="card" data-testid="gv-answer">
        {!!v?.extraBps && <p className="tiny" data-testid="gv-extra">{t('qExtra', { pct: pct(v.extraBps) })}</p>}
        {r?.prepayment?.adjustment && r.prepayment.adjustment.difference < 0 && <p className="tiny" data-testid="gv-lower">{t('gvLower', { amount: eur(-r.prepayment.adjustment.difference), day: date(r.prepayment.adjustment.canBeAskedUntil) })}</p>}
        {isBacked(a) && r?.recommendedBps !== undefined && <Line id="gv-reserve" label={t('qReserve')} value={pct(r.recommendedBps)} />}
        <Unbacked a={a} id="gv-unbacked" />
        <p className="tiny muted">{t('qNotFiled')}</p>
      </section>
    </>
  );
}

export function GermanVat() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<GermanVatForm>(() => (vault ? loadGermanVat(vault.vault) : emptyGermanVat()));
  const [i, setI] = useState(0);
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<GermanVatForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveGermanVat(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const all = periodsOf(f);
  const now = all[i];
  const label = (n: number) => (f.every === 'month' ? new Intl.DateTimeFormat(locale(), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, n, 15))) : t('qQuarter', { n: String(n + 1) }));
  const setPeriod = (x: Partial<GermanPeriod>) => set({ periods: f.periods.map((p, j) => (j === i ? { ...p, ...x } : p)) });
  const pick = <K extends 'regime' | 'taxation' | 'every' | 'income' | 'trade'>(k: K, options: GermanVatForm[K][]) => (
    <label className="tiny">
      <span>{t(`gv_${k}` as Key)}</span>
      <select className="input" data-testid={`gv-${k}`} value={f[k]} onChange={(e) => { if (k === 'every') setI(0); set({ [k]: e.target.value }); }}>
        {options.map((o) => <option key={o} value={o}>{t(`gv_${k}_${o}` as Key)}</option>)}
      </select>
    </label>
  );
  const money = (k: 'lastTurnover' | 'lastTax' | 'lastMonths' | 'expectedTax' | 'waivedFrom' | 'lastPrepayments' | 'lastIncome' | 'lastTrade', field: string) => <Money id={`gv-${k}`} label={name(field)} value={f[k]} onChange={(v) => set({ [k]: v })} />;
  const notice = (k: 'incomeNotice' | 'tradeNotice', days: string[]) => days.map((d, q) => <Money key={d} id={`gv-${k}-${q}`} label={date(d)} value={f[k][q]} onChange={(v) => set({ [k]: f[k].map((x, j) => (j === q ? v : x)) })} />);
  const standard = f.regime === 'standard';
  const work = () => {
    try {
      setFacts(germanVatFacts(f, vaultRequest(vault)));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(e.quarter ? t('gvGapIn', { field: name(e.field), period: label(e.quarter - 1) }) : t('qGap', { field: name(e.field) }));
    }
  };
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('gvTitle')}</h1>
        <p className="muted small">{t('gvIntro')}</p>
        <section className="card" data-testid="gv-form">
          {pick('regime', ['standard', 'small'])}
          {!standard && <span className="tiny muted" data-testid="gv-small-goods">{t('gvSmallGoods')}</span>}
          {pick('taxation', ['received', 'agreed'])}
          {f.taxation === 'received' && standard && <Check id="gv-liberal" label={t('gv_liberal')} on={f.liberal} onChange={(liberal) => set({ liberal })} />}
          <Day id="gv-started" label={t('gv_started')} value={f.started} onChange={(started) => set({ started })} />
          {!f.started && money('lastTurnover', 'yLastTurnover')}
          {standard && !f.started && money('lastTax', 'yLastTax')}
          {standard && !f.started && money('lastMonths', 'yLastMonths')}
          {standard && f.started && money('expectedTax', 'yExpectedTax')}
          {pick('every', ['quarter', 'month'])}
          {standard && <Check id="gv-extension" label={t('gv_extension')} on={f.extension} onChange={(extension) => set({ extension })} />}
          {standard && f.extension && f.every === 'month' && money('lastPrepayments', 'yLastPrepayments')}
          {standard && <Check id="gv-byChoice" label={t('gv_byChoice')} on={f.byChoice} onChange={(byChoice) => set({ byChoice })} />}
          {standard && <Check id="gv-released" label={t('gv_released')} on={f.released} onChange={(released) => set({ released })} />}
          {money('waivedFrom', 'yWaivedFrom')}
          {standard && <Rows id="gv-lastEu" title={t('gvLastEu')} fields={LAST_EU} rows={f.lastEuGoods} form={FORM} onChange={(lastEuGoods) => set({ lastEuGoods })} />}
        </section>
        <section className="card" data-testid="gv-period">
          <label className="tiny">
            <span>{t('gvPeriod')}</span>
            <select className="input" data-testid="gv-pick" value={i} onChange={(e) => setI(Number(e.target.value))}>
              {all.map((_, n) => <option key={n} value={n}>{label(n)}</option>)}
            </select>
          </label>
          <Rows id="gv-sales" title={t('qSales')} fields={GERMAN_SALE} rows={now.sales} form={FORM} onChange={(sales) => setPeriod({ sales })} />
          <Rows id="gv-purchases" title={t('qPurchases')} fields={GERMAN_PURCHASE} rows={now.purchases} form={FORM} onChange={(purchases) => setPeriod({ purchases })} />
          <span className="tiny muted">{t('qLate')}</span>
          <Money id="gv-lateNet" label={name('lateNet')} value={now.lateNet} onChange={(lateNet) => setPeriod({ lateNet })} />
          <Money id="gv-lateVat" label={name('lateVat')} value={now.lateVat} onChange={(lateVat) => setPeriod({ lateVat })} />
          <Button small kind="secondary" testid="gv-copy" onClick={() => set({ periods: f.periods.map((p, j) => (j > i && j < all.length ? { ...structuredClone(now) } : p)) })}>{t('gvCopy')}</Button>
        </section>
        {standard && (
          <section className="card">
            <Rows id="gv-goods" title={t('gvGoods')} fields={GERMAN_GOOD} rows={f.goods} form={FORM} onChange={(goods) => set({ goods })} />
          </section>
        )}
        <section className="card" data-testid="gv-prepayments">
          <p className="small" style={{ fontWeight: 600 }}>{t('gvPrepayments')}</p>
          {pick('income', ['none', 'notice', 'last'])}
          {f.income === 'notice' && notice('incomeNotice', ['2026-03-10', '2026-06-10', '2026-09-10', '2026-12-10'])}
          {f.income === 'last' && money('lastIncome', 'yLastIncome')}
          {pick('trade', ['none', 'notice', 'last'])}
          {f.trade === 'notice' && notice('tradeNotice', ['2026-02-15', '2026-05-15', '2026-08-15', '2026-11-15'])}
          {f.trade === 'last' && money('lastTrade', 'yLastTrade')}
        </section>
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="gv-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="gv-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="gv-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="gv-work" disabled={answer.loading} onClick={work}>{t('gvWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function GermanVatLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
  return (
    <button className="card link-card" data-testid="vat-de-link" onClick={() => go('vat-de')}>
      <div className="row spread">
        <b>{t('gvTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('gvLink')}</span>
    </button>
  );
}
