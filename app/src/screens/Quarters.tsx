/**
 * Spain, the year by quarters: the owner writes the income, expenses and VAT of each quarter, and the tax
 * service answers with the forms 130 and 303 (309, or 420 in Canarias) one by one and with the reserve that covers them. The figures
 * stay in this browser and go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, type TaxAssessment } from '../tax-service';
import { annualOpen, CASH_PURCHASE, chargesNone, emptyYear, fieldsOf, FormGap, GOOD, incomeOf, loadYear, placed, MARGIN, newRow, PURCHASE_309, PURCHASE_IGIC, saveYear, shown, yearFacts, yearOf, type Field, type QuarterForm, type Row, type YearForm } from '../quarters';
import { useEngine } from '../useEngine';
import { AnswerError } from '../EngineOff';
import { TaxEngineUnavailable } from '../tax-service';
import { fmtNumber, locale, t, type Key } from '../i18n';
import { Button, pct, Seg, Top, useApp } from '../ui';

export const name = (k: string) => t(`qf_${k.replace(/^[uj]_/, '').replace(/-/g, '_')}` as Key);
const option = (k: string, o: string) => (k === 'rateBps' ? pct(Number(o)) : t(`qo_${o.replace(/-/g, '_')}` as Key));
const monthName = (m: number) => new Date(2026, m - 1, 15).toLocaleDateString(locale(), { month: 'short' });
export const eur = (x: number) => `${fmtNumber(x, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** One field of a row, by its type. */
export function Input({ id, field: f, value: v, onChange }: { id: string; field: Field; value: string | Row[] | undefined; onChange: (v: string) => void }) {
  if (f.type === 'flag')
    return (
      <label className="row tiny" style={{ flexDirection: 'row' }}>
        <input type="checkbox" data-testid={id} checked={v === 'yes'} onChange={(e) => onChange(e.target.checked ? 'yes' : 'no')} />
        <span className="grow">{name(f.k)}</span>
      </label>
    );
  if (f.type === 'four') {
    const each = String(v ?? '').split('|');
    const labels = f.months ? f.months.map(monthName) : [1, 2, 3, 4].map((n) => t('qQuarter', { n }));
    return (
      <div className="tiny">
        <span>{name(f.k)}</span>
        <div className="row" style={f.months && f.months.length > 4 ? { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' } : undefined}>
          {labels.map((l, i) => (
            <input key={i} className="input" inputMode="decimal" data-testid={`${id}-${i + 1}`} aria-label={`${name(f.k)} · ${l}`} placeholder={l} style={{ minWidth: 0 }} value={each[i] ?? ''}
              onChange={(e) => onChange(labels.map((_, j) => (j === i ? e.target.value.replace(/\|/g, '') : each[j] ?? '')).join('|'))} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <label className="tiny">
      <span>{name(f.k)}</span>
      {f.type === 'choice' ? (
        <select className="input" data-testid={id} value={String(v ?? '')} onChange={(e) => onChange(e.target.value)}>
          {f.options!.map((o) => (
            <option key={o} value={o}>{f.names ? (f.names[o] ?? o) : option(f.k, o)}</option>
          ))}
        </select>
      ) : (
        <input className="input" data-testid={id} type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'int' ? 'numeric' : f.type === 'money' ? 'decimal' : undefined} value={String(v ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export function Rows({ id, title, fields, rows, form, numbered, add, head, onChange }: { id: string; title: string; /** In place of the button that adds an empty row. */ add?: ReactNode; /** What the row is, when it was chosen from a list. */ head?: (r: Row) => string | undefined; fields: Field[]; rows: Row[]; form: YearForm; /** Each row shows its number, to name it from another. */ numbered?: boolean; onChange: (r: Row[]) => void }) {
  const put = (i: number, k: string, v: string | Row[]) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="field" data-testid={id}>
      <span className="small" style={{ fontWeight: 600 }}>{title}</span>
      {rows.map((r, i) => (
        <div className="panel" key={i} data-testid={`${id}-${i}`}>
          {numbered && <b className="tiny">{i + 1}</b>}
          {head?.(r) && <b className="tiny">{head(r)}</b>}
          {shown(fields, r, form).map((f) => {
            const tid = `${id}-${i}-${f.k}`;
            const v = r[f.k];
            if (f.type === 'rows') return <Rows key={f.k} id={tid} title={name(f.k)} fields={f.rows!} rows={(v as Row[] | undefined) ?? []} form={form} onChange={(x) => put(i, f.k, x)} />;
            return <Input key={f.k} id={tid} field={f} value={v} onChange={(x) => put(i, f.k, x)} />;
          })}
          <button className="link tiny" data-testid={`${id}-${i}-remove`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>{t('qRemove')}</button>
        </div>
      ))}
      {add ?? <Button small kind="secondary" testid={`${id}-add`} onClick={() => onChange([...rows, newRow(fields)])}>{t('qAdd')}</Button>}
    </div>
  );
}

export function Money({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <label className="tiny">
      <span>{label}</span>
      <input className="input" inputMode="decimal" data-testid={id} value={value} placeholder={hint} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Check({ id, label, on, onChange }: { id: string; label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row tiny" style={{ flexDirection: 'row' }}>
      <input type="checkbox" data-testid={id} checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="grow">{label}</span>
    </label>
  );
}

/** The forms the service worked out, one quarter after another, and the split that covers them. */
function Forms({ a, foral }: { a: TaxAssessment; foral: boolean }) {
  const r = a.result;
  const vat = r?.vatReturns;
  return (
    <section className="card" data-testid="quarter-forms">
      <p style={{ fontWeight: 600 }}>{t('qForms')}</p>
      {[0, 1, 2, 3].map((i) => {
        const v = vat?.quarters?.[i];
        const p = r?.prepayment?.quarters?.[i];
        const boxes = Object.entries(v?.boxes ?? {});
        return (
          <div key={i} className="deadline" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }} data-testid={`forms-${i + 1}`}>
            <b className="small">{t('qQuarter', { n: i + 1 })}</b>
            {p && (
              <div className="row spread small">
                <span>{foral ? t('foInstalment') : t('qForm', { form: r?.prepayment?.form ?? '130' })}</span>
                <b className="num" data-testid={`form130-${i + 1}`}>{eur(p.payment)}</b>
              </div>
            )}
            {v && (
              <div className="row spread small">
                <span>{vat!.form === 'occasional' ? t('qOccasional') : vat!.form === 'IPSI' ? 'IPSI' : t('qForm', { form: vat!.form })}</span>
                <b className="num" data-testid={`form${vat!.form}-${i + 1}`}>{eur(v.toPayCents / 100)}</b>
              </div>
            )}
            {!!v?.creditCents && <span className="tiny muted">{t('qCredit', { amount: eur(v.creditCents / 100) })}</span>}
            {v?.recapitulative && <span className="tiny muted">{t('q349')}</span>}
            {boxes.length > 0 && (
              <details className="tiny">
                <summary>{t('qBoxes')}</summary>
                {boxes.map(([b, x]) => (
                  <div className="row spread" key={b}>
                    <span>{b}</span>
                    <span className="num">{eur(x / 100)}</span>
                  </div>
                ))}
              </details>
            )}
          </div>
        );
      })}
      {vat && vat.extraBps > 0 && <p className="tiny" data-testid="vat-extra">{t('qExtra', { pct: pct(vat.extraBps) })}</p>}
      {r?.recommendedBps !== undefined && (
        <div className="row spread small">
          <span>{t('qReserve')}</span>
          <b data-testid="quarters-reserve">{pct(r.recommendedBps)}</b>
        </div>
      )}
      <YearNote a={a} />
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function Quarters() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<YearForm>(() => (vault ? placed(loadYear(vault.vault), String(vaultRequest(vault).region ?? '')) : emptyYear()));
  const [q, setQ] = useState<'1' | '2' | '3' | '4'>('1');
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  // The answer comes under a long form: it is brought into view.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Partial<YearForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveYear(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const base = vaultRequest(vault), year = yearOf(base), filed = (k: string) => t(`qf_${k}` as Key, { y: year - 2 });
  const region = String(base.region ?? ''), place = fieldsOf(region), foral = ['VI', 'SS', 'BI', 'NC'].includes(region), none = chargesNone(f), ipsi = region === 'ML';
  const tables = (vaultRequest(vault).es as { objective?: object } | undefined)?.objective !== undefined;
  const i = Number(q) - 1;
  const now = f.quarters[i];
  const setQuarter = (x: Partial<QuarterForm>) => set({ quarters: f.quarters.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  const money = (k: 'revenue' | 'expenses' | 'withheld' | 'casilla05' | 'lateNet' | 'lateVat' | 'farmRevenue' | 'farmExpenses' | 'farmWithheld', hint?: string) => <Money id={`quarter-${k}`} label={name(k)} value={now[k]} hint={hint} onChange={(v) => setQuarter({ [k]: v })} />;
  const added = incomeOf(f, i);
  const work = () => {
    try {
      setFacts(yearFacts(f, vaultRequest(vault)));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(e.quarter ? t('qGapIn', { field: name(e.field), n: e.quarter }) : t('qGap', { field: name(e.field).replace('{y}', String(year - 2)) }));
    }
  };
  const off = answer.error instanceof TaxEngineUnavailable;
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('qTitle')}</h1>
        <p className="muted small">{t('qIntro')}</p>

        <section className="card" data-testid="quarters-year">
          <p style={{ fontWeight: 600 }}>{t('qYear')}</p>
          {ipsi && <p className="tiny muted" data-testid="quarters-ipsi">{t('qIpsiNote')}</p>}
          {!ipsi && <label className="tiny">
            <span>{t('qRegime')}</span>
            <select className="input" data-testid="vat-regime" value={f.regime} onChange={(e) => set({ regime: e.target.value as YearForm['regime'] })}>
              {(region === 'CN' ? (['general', 'cash', 'small-business', 'retail'] as const) : (['general', 'cash', 'surcharge'] as const)).map((o) => (
                <option key={o} value={o}>{t(`qr_${o.replace('-', '_')}` as Key)}</option>
              ))}
            </select>
          </label>}
          {f.regime === 'small-business' && <Money id="igic-prior" label={name('priorTurnover')} value={f.priorTurnover} onChange={(v) => set({ priorTurnover: v })} />}
          {!none && !ipsi && (
            <>
              <label className="tiny">
                <span>{t('qDeduct')}</span>
                <select className="input" data-testid="vat-deduct" value={f.deduct} onChange={(e) => set({ deduct: e.target.value as YearForm['deduct'] })}>
                  {(['full', 'general', 'special'] as const).map((o) => (
                    <option key={o} value={o}>{t(`qd_${o}`)}</option>
                  ))}
                </select>
              </label>
              {f.deduct !== 'full' && <Money id="vat-provisional" label={name('provisionalPct')} value={f.provisionalPct} onChange={(v) => set({ provisionalPct: v })} />}
              {f.deduct === 'general' && <Check id="vat-choose-special" label={t('qf_chooseSpecial')} on={f.chooseSpecial} onChange={(v) => set({ chooseSpecial: v })} />}
              {annualOpen(f, base) && <Check id="vat-annual" label={t('qf_annualVat')} on={f.annual} onChange={(v) => set({ annual: v })} />}
              {f.annual && annualOpen(f, base) && (
                <>
                  {!f.started && <Money id="annual-turnover" label={name('annualTurnover')} value={f.annualTurnover} onChange={(v) => set({ annualTurnover: v })} />}
                  {!f.started && <Money id="annual-last" label={name('annualLast')} value={f.annualLast} onChange={(v) => set({ annualLast: v })} />}
                  <p className="tiny muted">{t('qAnnualNote')}</p>
                </>
              )}
              <Money id="vat-carried" label={name('carried')} value={f.carried} onChange={(v) => set({ carried: v })} />
            </>
          )}
          {tables && <p className="tiny muted" data-testid="quarters-tables">{t('qTables')}</p>}
          {!foral && !tables && (
            <>
          <Money id="last-year-net" label={name('lastYearNet')} value={f.lastYearNet} onChange={(v) => set({ lastYearNet: v })} />
          <Money id="last-year-withheld" label={name('lastYearWithheldPct')} value={f.lastYearWithheldPct} onChange={(v) => set({ lastYearWithheldPct: v })} />
          {f.quarters.some((x) => x.farmRevenue.trim()) && <Money id="last-year-farm" label={name('oFarmWithheldPct')} value={f.lastYearFarmWithheldPct} onChange={(v) => set({ lastYearFarmWithheldPct: v })} />}
          {year >= 2027 && (
            <>
              <Money id="filed-turnover" label={filed('filedTurnover')} value={f.filedTurnover} hint={typeof base.filedTurnover === 'number' ? eur(base.filedTurnover) : undefined} onChange={(v) => set({ filedTurnover: v })} />
              <Money id="filed-settlement" label={filed('filedSettlement')} value={f.filedSettlement} onChange={(v) => set({ filedSettlement: v })} />
              <Money id="filed-instalments" label={filed('filedInstalments')} value={f.filedInstalments} onChange={(v) => set({ filedInstalments: v })} />
              <Money id="filed-average" label={filed('averageRatePct')} value={f.averageRatePct} onChange={(v) => set({ averageRatePct: v })} />
            </>
          )}
          <Check id="year-started" label={t('qf_started')} on={f.started} onChange={(v) => set({ started: v })} />
          <Check id="year-home" label={t('qf_homeLoan')} on={f.homeLoan} onChange={(v) => set({ homeLoan: v })} />
          <Check id="year-lapalma" label={t('qf_laPalma')} on={f.laPalma} onChange={(v) => set({ laPalma: v })} />
            </>
          )}
          {foral && <p className="tiny muted" data-testid="quarters-foral">{t('foElsewhere')}</p>}
          {!none && f.deduct !== 'full' && <Rows id="goods" title={t('qGoods')} fields={GOOD} rows={f.goods} form={f} onChange={(goods) => set({ goods })} />}
          {!none && !ipsi && region !== 'CN' && <Rows id="margins" title={t('qMargins')} fields={MARGIN} rows={f.margins} form={f} onChange={(margins) => set({ margins })} />}
          {f.regime === 'cash' && (
            <>
              <Rows id="cash-sales" title={t('qCashSales')} fields={place.CASH_SALE} rows={f.cashSales} form={f} onChange={(cashSales) => set({ cashSales })} />
              <Rows id="cash-purchases" title={t('qCashPurchases')} fields={CASH_PURCHASE} rows={f.cashPurchases} form={f} onChange={(cashPurchases) => set({ cashPurchases })} />
            </>
          )}
        </section>

        <Seg value={q} options={(['1', '2', '3', '4'] as const).map((n) => [n, t('qQuarter', { n })])} onChange={setQ} />
        <section className="card" data-testid="quarter">
          {money('revenue', now.revenue === '' && added !== undefined ? eur(added) : undefined)}
          {!tables && money('expenses')}
          {!tables && money('withheld')}
          {i > 0 && !foral && !tables && money('casilla05')}
          {!foral && !tables && money('farmRevenue')}
          {!foral && !tables && now.farmRevenue.trim() !== '' && money('farmExpenses')}
          {!foral && !tables && now.farmRevenue.trim() !== '' && money('farmWithheld')}
          {none ? (
            <Rows id="purchases" title={t(f.regime === 'surcharge' ? 'qPurchases309' : 'qPurchasesIgic')} fields={f.regime === 'surcharge' ? PURCHASE_309 : PURCHASE_IGIC} rows={now.purchases} form={f} onChange={(purchases) => setQuarter({ purchases })} />
          ) : (
            <>
              <Rows id="sales" title={t('qSales')} fields={place.SALE} rows={now.sales} form={f} onChange={(sales) => setQuarter({ sales })} />
              <Rows id="purchases" title={t(ipsi ? 'qPurchasesIpsi' : 'qPurchases')} fields={place.PURCHASE} rows={now.purchases} form={f} onChange={(purchases) => setQuarter({ purchases })} />
              {!ipsi && <Rows id="corrections" title={t('qCorrections')} fields={place.CORRECTION} rows={now.corrections} form={f} onChange={(corrections) => setQuarter({ corrections })} />}
              {!ipsi && <Rows id="schemes" title={t('qSchemes')} fields={place.SCHEME} rows={now.schemes} form={f} onChange={(schemes) => setQuarter({ schemes })} />}
              {(f.regime === 'general' || ipsi) && (
                <>
                  <span className="tiny muted">{t('qLate')}</span>
                  {money('lateNet')}
                  {money('lateVat')}
                </>
              )}
            </>
          )}
        </section>

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="quarters-gap">{gap}</div>}
        {answer.error !== undefined && <AnswerError error={answer.error} id="quarters-error" />}
        {answer.data && <Forms a={answer.data} foral={foral} />}
      </div>
      <div className="footer">
        {answer.data && facts ? (
          <Button
            testid="quarters-split"
            onClick={() => {
              setVault(saveProfile(vault, facts));
              go('profile');
            }}
          >
            {t('qSplit')}
          </Button>
        ) : (
          <Button testid="quarters-work" disabled={answer.loading} onClick={work}>{t('qWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Spain. */
export function QuartersLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'es') return null;
  return (
    <button className="card link-card" data-testid="quarters-link" onClick={() => go('quarters')}>
      <div className="row spread">
        <b>{t('qTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('qLink')}</span>
    </button>
  );
}
