/**
 * Germany, the year's expenses: the owner writes each expense with the facts its rule asks for and the assets, and the
 * tax service answers with what each one deducts, the depreciation and the reserve. The figures stay in this browser and
 * go only to the tax service. This screen files and pays nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { saveProfile, vaultRequest } from '../kyros';
import { germanTravelPlaces, taxAssess, TaxEngineUnavailable, type GermanAssetLine, type TaxAssessment } from '../tax-service';
import { emptyGermanBooks, germanAsset, germanBookFacts, germanExpense, loadGermanBooks, OPEN, saveGermanBooks, type GermanBooksForm } from '../books-de';
import { emptyYear, FormGap } from '../quarters';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { isBacked, YearNote } from '../backed';
import { t, type Key } from '../i18n';
import { Button, pct, Top, useApp } from '../ui';
import { Check, eur, Money, name, Rows } from './Quarters';
import { Line } from './Contributions';
import { Unbacked } from './VatDe';

const FORM = emptyYear();
const cents = (x: number) => eur(x / 100);

function Answer({ a, f }: { a: TaxAssessment; f: GermanBooksForm }) {
  const b = a.books?.expenses;
  if (!b) return null;
  const assets = (Array.isArray(b.depreciation) ? b.depreciation : []) as GermanAssetLine[];
  return (
    <section className="card" data-testid="gb-answer">
      <p style={{ fontWeight: 600 }}>{t('bkAnswer')}</p>
      {b.items.map((x, i) => (
        <Line key={x.id} id={`gb-expense-${i}`} label={String(f.expenses[i]?.xWhat || t(`qo_${String(f.expenses[i]?.xKind ?? '').replace(/-/g, '_')}` as Key))} value={cents(x.deductibleCents)} />
      ))}
      {assets.map((x, i) => <Line key={x.id} id={`gb-asset-${i}`} label={String(f.assets[i]?.xAsset ?? x.id)} value={cents(x.deductibleCents)} />)}
      {!!b.privateUseCents && <Line id="gb-private" label={t('gbPrivate')} value={`− ${cents(b.privateUseCents)}`} />}
      <Line id="gb-total" label={t('gbTotal')} value={cents(b.deductibleCents)} />
      {isBacked(a) && a.result?.recommendedBps !== undefined && <Line id="gb-reserve" label={t('qReserve')} value={pct(a.result.recommendedBps)} />}
      <YearNote a={a} />
      <Unbacked a={a} id="gb-unbacked" />
      {!!b.stated?.length && <p className="tiny muted" data-testid="gb-stated">{t('gbStated')}</p>}
    </section>
  );
}

export function GermanBooks() {
  const { vault, go, setVault } = useApp();
  const [f, setForm] = useState<GermanBooksForm>(() => (vault ? loadGermanBooks(vault.vault) : emptyGermanBooks()));
  const [facts, setFacts] = useState<Record<string, unknown> | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const year = vault ? Number(vaultRequest(vault).year ?? 2026) : 2026;
  const places = useEngine(() => germanTravelPlaces(year), [year]);
  const answer = useEngine(() => (facts ? taxAssess(facts) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const base = vaultRequest(vault);
  const list = places.data ?? [];
  const set = (x: Partial<GermanBooksForm>) => {
    const next = { ...f, ...x };
    setForm(next);
    saveGermanBooks(vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const work = () => {
    try {
      setFacts(germanBookFacts(f, base, list));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(t('qGap', { field: name(e.field) }));
    }
  };
  const money = (k: 'revenue' | 'invest' | 'investCost' | 'taken' | 'paidIn' | 'takenBefore', label: string, hint?: string) => <Money id={`gb-${k}`} label={name(label)} value={f[k]} hint={hint} onChange={(v) => set({ [k]: v })} />;
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('gbTitle')}</h1>
        <p className="muted small">{t('gbIntro')}</p>
        <section className="card" data-testid="gb-form">
          {money('revenue', 'xRevenue', typeof base.revenue === 'number' ? eur(base.revenue) : undefined)}
          <Rows id="gb-costs" title={t('bkExpenses')} fields={germanExpense(list)} rows={f.expenses} form={FORM} onChange={(expenses) => set({ expenses })} />
          <span className="tiny muted">{t('gbCarHint')}</span>
        </section>
        <section className="card">
          <Rows id="gb-assets" title={t('bkAssets')} fields={germanAsset(year)} rows={f.assets} form={FORM} onChange={(assets) => set({ assets })} />
          <span className="tiny muted">{t('gbAssetsHint')}</span>
        </section>
        <section className="card">
          <p className="small" style={{ fontWeight: 600 }}>{t('gbInvest')}</p>
          {money('invest', 'xInvest')}
          {f.invest.trim() !== '' && money('investCost', 'xInvestCost')}
          <Rows id="gb-open" title={t('gbOpen')} fields={OPEN} rows={f.investOpen} form={FORM} onChange={(investOpen) => set({ investOpen })} />
        </section>
        {f.expenses.some((r) => r.xKind === 'x-loan-interest') && (
          <section className="card">
            <p className="small" style={{ fontWeight: 600 }}>{t('gbTaken')}</p>
            {money('taken', 'xTaken')}
            {money('paidIn', 'xPaidIn')}
            {money('takenBefore', 'xTakenBefore')}
          </section>
        )}
        <section className="card">
          <Check id="gb-documented" label={name('documented')} on={f.documented} onChange={(documented) => set({ documented })} />
        </section>
        <div ref={end} />
        {gap && <div className="card warn small" data-testid="gb-gap">{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid="gb-error">{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} f={f} />}
      </div>
      <div className="footer">
        {answer.data?.token && facts && isBacked(answer.data) ? (
          <Button testid="gb-split" onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid="gb-work" disabled={answer.loading} onClick={work}>{t('bkWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, for a vault in Germany. */
export function GermanBooksLink() {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || vault.answers.packId !== 'de') return null;
  return (
    <button className="card link-card" data-testid="books-de-link" onClick={() => go('books-de')}>
      <div className="row spread">
        <b>{t('gbTitle')}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t('gbLink')}</span>
    </button>
  );
}
