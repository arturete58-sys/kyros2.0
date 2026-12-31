/** Spain, the other returns of the year: which ones, with what and by which day. Nothing is filed, paid or reserved here. */
import { Technical } from '../ui';
import { vaultRequest } from '../kyros';
import { spanishFilings, type SpanishFilings } from '../tax-service';
import { about, ABROAD, filingsFacts, PAID, PARTIES, SCHEMES } from '../filings';
import { t, type Key } from '../i18n';
import { eur } from './Quarters';
import { Line } from './Contributions';
import { day, Sheet, SheetLink } from './Sheet';

const FORAL = ['VI', 'BI', 'SS', 'NC'];

function Answer({ a }: { a: SpanishFilings }) {
  return (
    <section className="card" data-testid="filings-answer">
      <p style={{ fontWeight: 600 }}>{t('fiAnswer')}</p>
      {a.filings.map((f, i) => (
        <div key={i}>
          <Line id={`filing-${f.form}-${f.period}`} label={`${t('fiForm', { form: f.form })} · ${f.period}`} value={`${day(f.date)}${f.amount !== undefined ? ` · ${eur(f.amount)}` : ''}`} />
          {(f.lines ?? []).filter((l) => l.party).map((l, j) => <span key={j} className="tiny muted" style={{ display: 'block' }} data-testid={`filing-${f.form}-${f.period}-${l.party}`}>{`${l.party}: ${eur(l.total ?? l.base ?? l.paid ?? 0)}`}</span>)}
        </div>
      ))}
      {a.filings.length === 0 && <p className="small" data-testid="filings-nothing">{t('fiNothing')}</p>}
      {a.excused.map((f, i) => <p key={i} className="tiny muted" data-testid={`filing-excused-${f.form}`}>{t('fiExcused', { form: f.form, why: f.why })}</p>)}
      <p className="small" style={{ fontWeight: 600 }}>{t('fiBooks')}</p>
      <ul>{a.books.map((b) => <li key={b} className="tiny" data-testid={`book-${b}`}>{t(`fb_${b.replace(/-/g, '_')}` as Key)}</li>)}</ul>
      {a.eligibility.calculations.some((c) => c.limitations.length > 0) && (
        <div className="card warn tiny">
          <p>{t('answerLimits')}</p>
          <Technical lines={a.eligibility.calculations.flatMap((c) => c.limitations).map((l) => `${l.what}. ${l.effect}`)} />
        </div>
      )}
      <p className="tiny muted">{t('fiOwn')}</p>
    </section>
  );
}

export const Filings = () => (
  <Sheet
    id="filings" title="fiTitle" intro="fiIntro"
    sections={(_row, base) => [{ title: 'fiAbout', fields: about(base) }, { title: 'fiSchemes', fields: SCHEMES }, { title: 'fiParties', fields: PARTIES }, { title: 'fiAbroad', fields: ABROAD }, { title: 'fiPaid', fields: PAID }]}
    body={filingsFacts} ask={spanishFilings} Answer={Answer}
  />
);
export const FilingsLink = () => <SheetLink id="filings" screen="filings" title="fiTitle" text="fiLink" when={(v) => v.answers.packId === 'es' && !!vaultRequest(v).region && !FORAL.includes(String(vaultRequest(v).region))} />;
