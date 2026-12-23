/**
 * Spain, estimación objetiva (módulos): the owner looks up their activity in the official tables and writes its units;
 * the tax service answers with the yield, the form 131 of each quarter, the simplified VAT and the reserve. The figures
 * stay in this browser and go only to the tax service. This screen files and pays nothing.
 */
import { useState } from 'react';
import { vaultRequest } from '../kyros';
import { spanishObjectiveActivities, taxAssess, type ObjectiveCatalogue, type TaxAssessment } from '../tax-service';
import { activityRow, LIMITS, objectiveFacts, WORK, YEAR } from '../objective';
import type { Row } from '../quarters';
import { useEngine } from '../useEngine';
import { isBacked, YearNote } from '../backed';
import { t } from '../i18n';
import { Button, pct, useApp } from '../ui';
import { eur } from './Quarters';
import { Line } from './Contributions';
import { Unbacked } from './VatDe';
import { Sheet, SheetLink } from './Sheet';

const NONE: ObjectiveCatalogue = { activities: [], farmProducts: [], farmVatKinds: [] };
const FORAL = ['VI', 'BI', 'SS', 'NC'];

function Search({ onPick }: { onPick: (r: Row) => void }) {
  const { vault } = useApp();
  const region = vault ? String(vaultRequest(vault).region ?? '') : undefined;
  const [q, setQ] = useState(''), [asked, setAsked] = useState('');
  const found = useEngine(() => (asked ? spanishObjectiveActivities(asked) : null), [asked]);
  return (
    <div className="field">
      <label className="tiny">
        <span>{t('obSearch')}</span>
        <input className="input" data-testid="objective-search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Button small kind="secondary" testid="objective-find" disabled={!q.trim()} onClick={() => setAsked(q.trim())}>{t('obFind')}</Button>
      {found.data && found.data.activities.length === 0 && <span className="tiny" data-testid="objective-none">{t('obNone')}</span>}
      {found.data?.activities.slice(0, 12).map((a) => (
        <button key={a.id} className="link tiny" style={{ textAlign: 'left' }} data-testid={`objective-pick-${a.id}`} onClick={() => { onPick(activityRow(a, region)); setAsked(''); setQ(''); }}>{`${a.iae} · ${a.name}`}</button>
      ))}
    </div>
  );
}

function Answer({ a }: { a: TaxAssessment }) {
  const o = a.objective, r = a.result, v = r?.vatReturns;
  return (
    <section className="card" data-testid="objective-answer">
      {o && (
        <>
          <p style={{ fontWeight: 600 }}>{t('obAnswer')}</p>
          {[...o.activities, ...o.farms].map((x, i) => <Line key={i} id={`objective-net-${i}`} label={x.name} value={eur(x.net)} />)}
          <Line id="objective-net" label={t('obNet')} value={eur(o.net)} />
        </>
      )}
      {a.incomeTax && <Line id="objective-tax" label={t('faTax')} value={eur(a.incomeTax.attributable)} />}
      {(r?.prepayment?.quarters ?? []).map((q) => <Line key={q.quarter} id={`form131-${q.quarter}`} label={`${t('qQuarter', { n: q.quarter })} · ${t('qForm', { form: '131' })}`} value={eur(q.payment)} />)}
      {(v?.quarters ?? []).map((q) => <Line key={q.quarter} id={`objective-vat-${q.quarter}`} label={`${t('qQuarter', { n: q.quarter })} · ${v!.form === 'IPSI' ? 'IPSI' : t('qForm', { form: v!.form })}`} value={eur(q.toPayCents / 100)} />)}
      {isBacked(a) && r?.recommendedBps !== undefined && <Line id="objective-reserve" label={t('qReserve')} value={pct(r.recommendedBps)} />}
      <YearNote a={a} />
      <Unbacked a={a} id="objective-unbacked" />
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export function Objective() {
  // The names of the farm products and of what the simplified VAT of farming tells apart.
  const { vault } = useApp();
  const all = useEngine(() => spanishObjectiveActivities(''), []).data ?? NONE;
  // The order of Canarias has fewer kinds than that of the State.
  const c = vault && vaultRequest(vault).region === 'CN' ? { ...all, farmVatKinds: all.farmVatKinds.filter((x) => x.igic) } : all;
  return (
    <Sheet
      id="objective" title="obTitle" intro="obIntro"
      sections={() => [{ title: 'obWork', fields: WORK(c) }, { title: 'qYear', fields: YEAR }, { title: 'obLimits', fields: LIMITS }]}
      lists={{ oActivities: { add: (put) => <Search onPick={put} />, head: (r) => String(r.name) } }}
      body={(r, base) => objectiveFacts(r, base, c)} ask={taxAssess} Answer={Answer} reserve={(a) => a}
    />
  );
}
export const ObjectiveLink = () => <SheetLink id="objective" screen="objective" title="obTitle" text="obLink" when={(v) => v.answers.packId === 'es' && !FORAL.includes(String(vaultRequest(v).region ?? ''))} />;
