/**
 * Spain, the year's books: the owner writes the invoices by client, the expenses and the assets, and the tax service
 * answers with what each one deducts, what each client should withhold, the year by quarter and the reserve. The figures
 * stay in this browser and go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { loadExpenses, saveProfile, vaultRequest } from '../kyros';
import { YearNote } from '../backed';
import { taxAssess, TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { assetFields, bookFacts, emptyBooks, EXPENSE, FORECAST, fromExpenses, INCOME, loadBooks, saveBooks, type BooksForm } from '../books';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Day, Line } from './Contributions';

const FORM = emptyYear();
const cents = (x: number) => eur(x / 100);

function Answer({ a, f }: { a: TaxAssessment; f: BooksForm }) {
  const b = a.books;
  if (!b) return null;
  const instalments = a.result?.prepayment?.quarters;
  const depreciation = b.expenses?.depreciation && !Array.isArray(b.expenses.depreciation) ? b.expenses.depreciation.items : [];
  return (
    <>
      <section className="card" data-testid="books-year">
        <p style={{ fontWeight: 600 }}>{t('bkAnswer')}</p>
        {b.quarters?.map((q) => (
          <div className="panel" key={q.quarter} data-testid={`books-q${q.quarter}`}>
            <b className="small">{t(`qo_${q.quarter}` as Key)}</b>
            <Line id={`books-q${q.quarter}-revenue`} label={t('bkRevenue')} value={cents(q.revenueCents)} />
            <Line id={`books-q${q.quarter}-expenses`} label={t('bkDeductible')} value={cents(q.expensesCents)} />
            {q.withheldCents > 0 && <Line id={`books-q${q.quarter}-withheld`} label={name('withheld')} value={cents(q.withheldCents)} />}
            {q.inputVatCents > 0 && <Line id={`books-q${q.quarter}-vat`} label={t('bkInputVat')} value={cents(q.inputVatCents)} />}
            {instalments?.[q.quarter - 1] && <Line id={`books-q${q.quarter}-130`} label={t('bkInstalment')} value={eur(instalments[q.quarter - 1].payment)} />}
          </div>
        ))}
        {a.result?.recommendedBps !== undefined && <Line id="books-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
        <YearNote a={a} />
        {a.token === undefined && <p className="card warn small" data-testid="books-unsigned">{t('bkUnsigned')}</p>}
      </section>
      {!!b.income?.clients.length && (
        <section className="card" data-testid="books-clients">
          <p style={{ fontWeight: 600 }}>{t('bkClients')}</p>
          {b.income.clients.map((c, i) => (
            <div key={c.client}>
              <Line id={`books-client-${i}`} label={c.client} value={cents(c.withheldCents)} />
              {c.withheldCents < c.legalCents - 1 && c.creditCents < c.legalCents - 1 && <p className="tiny warn" data-testid={`books-client-${i}-short`}>{t('bkShort', { amount: cents(c.legalCents) })}</p>}
            </div>
          ))}
        </section>
      )}
      {!!b.expenses && (b.expenses.items.length > 0 || depreciation.length > 0) && (
        <section className="card" data-testid="books-each">
          <p style={{ fontWeight: 600 }}>{t('bkEach')}</p>
          {b.expenses.items.map((x, i) => (
            <Line key={x.id} id={`books-expense-${i}`} label={t(`qo_${String(f.expenses[i]?.expense ?? '').replace(/-/g, '_')}` as Key)} value={t('bkOf', { part: cents(x.deductibleCents), whole: cents(x.bookCents) })} />
          ))}
          {depreciation.map((x, i) => <Line key={x.id} id={`books-asset-${i}`} label={String(f.assets[i]?.assetName ?? x.id)} value={eur(x.amount)} />)}
        </section>
      )}
    </>
  );
}

export function Books() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<BooksForm>(() => {
    if (!vault) return emptyBooks();
    const saved = loadBooks(vault.vault);
    const mode = vaultRequest(vault).regime;
    return saved.regime || (mode !== 'simplified' && mode !== 'normal') ? saved : { ...saved, regime: mode };
  });
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault);
  const year = Number(base.year ?? new Date().getFullYear());
  const set = (x: Partial<BooksForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveBooks(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const kept = fromExpenses(loadExpenses(vault.vault), f.expenses, year);
  const work = () => {
    try {
      setFacts(bookFacts(f, base));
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
        <h1>{t('bkTitle')}</h1>
        <p className="muted small">{t('bkIntro')}</p>

        <section className="card" data-testid="books-form">
          <label className="tiny">
            <span>{t('bkMode')}</span>
            <select className="input" data-testid="books-regime" value={f.regime} onChange={(e) => set({ regime: e.target.value as BooksForm['regime'], assets: [] })}>
              {!f.regime && <option value="">{t('bkPick')}</option>}
              <option value="simplified">{t('bk_simplified')}</option>
              <option value="normal">{t('bk_normal')}</option>
            </select>
          </label>
          <Money id="books-turnover" label={name('lastYearTurnover')} value={f.lastYearTurnover} onChange={(v) => set({ lastYearTurnover: v })} />
          {f.lastYearTurnover.trim() !== '' && <Money id="books-months" label={name('lastYearMonths')} value={f.lastYearMonths} onChange={(v) => set({ lastYearMonths: v })} />}
          <Day id="books-start" label={name('activityStart')} value={f.activityStart} onChange={(v) => set({ activityStart: v })} />
          {f.activityStart && <Check id="books-noEarlier" label={name('noEarlier')} on={f.noEarlier} onChange={(v) => set({ noEarlier: v })} />}
          <Money id="books-vatRight" label={name('vatRightPct')} value={f.vatRightPct} onChange={(v) => set({ vatRightPct: v })} />
        </section>

        <section className="card">
          <Rows id="income" title={t('bkIncome')} fields={INCOME} rows={f.income} form={FORM} onChange={(income) => set({ income })} />
        </section>
        <section className="card">
          <Rows id="costs" title={t('bkExpenses')} fields={EXPENSE} rows={f.expenses} form={FORM} onChange={(expenses) => set({ expenses })} />
          {kept.length > 0 && <Button small kind="secondary" testid="books-bring" onClick={() => set({ expenses: [...f.expenses, ...kept] })}>{t('bkBring')}</Button>}
        </section>
        {f.regime && (
          <section className="card">
            <Rows id="assets" title={t('bkAssets')} fields={assetFields(f.regime, year)} rows={f.assets} form={FORM} onChange={(assets) => set({ assets })} />
            <span className="tiny muted">{t('bkAssetsHint')}</span>
          </section>
        )}
        <section className="card">
          <Rows id="forecast" title={t('bkForecast')} fields={FORECAST} rows={f.forecast} form={FORM} onChange={(forecast) => set({ forecast })} />
          <Check id="books-documented" label={name('documented')} on={f.documented} onChange={(v) => set({ documented: v })} />
        </section>

        <div ref={end} />
        {gap && <div className="card warn small" data-testid="books-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="books-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} f={f} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts ? (
          <Button
            testid="books-split"
            onClick={() => {
              // The income the book gives, for the screens that show it; the service checks that it is the same.
              const income = answer.data?.books?.income;
              setVault(saveProfile(vault, income ? { ...facts, revenue: income.revenueCents / 100 } : facts));
              go('profile');
            }}
          >
            {t('qSplit')}
          </Button>
        ) : (
          <Button testid="books-work" disabled={answer.loading} onClick={work}>{t('bkWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Spain. */
export function BooksLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'es') return null;
  return (
    <button className="card link-card" data-testid="books-link" onClick={() => go('books')}>
      <div className="row spread">
        <b>{t('bkTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('bkLink')}</span>
    </button>
  );
}
