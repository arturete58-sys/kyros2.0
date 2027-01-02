/**
 * Spain, tax residence and the income tax of non-residents. The first is an answer to read; with the second the service
 * works out each form 210, 202 and 200 and the reserve that covers them. This screen files and pays nothing.
 */
import { spanishResidence, taxAssess, type SpanishResidence, type TaxAssessment } from '../tax-service';
import { ABOUT, isResidence, NON_RESIDENT, RESIDENCE, residenceFacts, TIE } from '../residence';
import { isBacked, YearNote } from '../backed';
import { t, type Key } from '../i18n';
import { pct } from '../ui';
import { eur } from './Quarters';
import { Line } from './Contributions';
import { Unbacked } from './VatDe';
import { day, Sheet, SheetLink } from './Sheet';

type Asked = { residence: SpanishResidence } | { tax: TaxAssessment };

function Answer({ a }: { a: Asked }) {
  if ('residence' in a) {
    const r = a.residence;
    return (
      <section className="card" data-testid="residence-answer">
        <p style={{ fontWeight: 600 }} data-testid="residence-status">{t(`re_${r.status.replace('-', '_')}` as Key, { year: r.year })}</p>
        {r.tax && <p className="small">{t(`reTax_${r.tax}` as Key)}</p>}
        {r.treaty?.decidedBy && <p className="small" data-testid="residence-treaty">{t(`reBy_${r.treaty.decidedBy.replace('-', '_')}` as Key)}</p>}
        {r.reasons.map((x, i) => <p key={i} className="tiny muted">{x}</p>)}
        {r.missing.map((x, i) => <p key={i} className="card warn tiny" data-testid="residence-missing">{x}</p>)}
        <p className="tiny muted">{t('reProof')}</p>
      </section>
    );
  }
  const n = a.tax.nonResident, r = a.tax.result;
  return (
    <section className="card" data-testid="residence-tax-answer">
      {n && (
        <>
          <p style={{ fontWeight: 600 }}>{t('neAnswer')}</p>
          {n.income.map((i, j) => <Line key={j} id={`irnr-income-${j}`} label={`${t('qQuarter', { n: i.quarter })}${i.payer ? ` · ${i.payer}` : ''} · ${t(`ne_${i.status.replace(/-/g, '_')}` as Key)}${i.capBps ? ` · ${t('neCap', { n: i.capBps / 100 })}` : ''}`} value={eur(i.tax)} />)}
          <Line id="irnr-tax" label={t('neTax')} value={eur(n.tax)} />
          {(r?.prepayment?.payments ?? []).map((p, j) => <Line key={j} id={`irnr-${p.form}-${j}`} label={`${p.form === 'instalment' || p.form === 'return' ? t(p.form === 'return' ? 'neYearReturn' : 'neInstalment') : t('qForm', { form: p.form })} · ${day(p.date)}`} value={eur(p.amount)} />)}
          {n.refund > 0 && <Line id="irnr-refund" label={t('neRefund')} value={eur(n.refund)} />}
          {n.treaty !== 'loaded' && <p className="card warn tiny" data-testid="irnr-no-treaty">{t(n.treaty === 'none' ? 'neNoTreaty' : 'neTreatyUnread')}</p>}
        </>
      )}
      {isBacked(a.tax) && r?.recommendedBps !== undefined && <Line id="irnr-reserve" label={t('qReserve')} value={pct(r.recommendedBps)} />}
      <YearNote a={a.tax} />
      <Unbacked a={a.tax} id="irnr-unbacked" />
      <p className="tiny muted">{t('qNotFiled')}</p>
    </section>
  );
}

export const Residence = () => (
  <Sheet<Asked>
    id="residence" title="reTitle" intro="reIntro"
    sections={(r, base) => [{ title: 'reAbout', fields: ABOUT }, ...((r.rAbout ?? 'ra-residence') === 'ra-residence' ? [{ title: 'reFacts' as Key, fields: RESIDENCE() }, { title: 'reTie' as Key, fields: TIE }] : [{ title: 'neFacts' as Key, fields: NON_RESIDENT(String(base.region ?? '')) }])]}
    body={residenceFacts} ask={async (b, r) => (isResidence(r) ? { residence: await spanishResidence(b) } : { tax: await taxAssess(b) })}
    Answer={Answer} reserve={(a) => ('tax' in a ? a.tax : undefined)}
  />
);
export const ResidenceLink = () => <SheetLink id="residence" screen="residence" title="reTitle" text="reLink" when={(v) => v.answers.packId === 'es'} />;
