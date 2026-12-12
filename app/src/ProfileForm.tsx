import { useEffect, useState } from 'react';
import type { RulePack } from 'kyros';
import type { ProfileQuestion, TaxAssessment } from './tax-service';
import { t, type Key } from './i18n';
import { Button } from './ui';

/** A list of ages typed as "34, 7": the numbers given, nothing assumed for the rest. */
const ages = (s: string) =>
  s
    .split(/[,;\s]+/)
    .filter((x) => x.trim() !== '')
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 130);

const amount = (s: string): number | undefined => {
  const x = s.trim().replace(',', '.');
  if (x === '') return undefined;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * The questions of the tax profile the service still has for this jurisdiction and regime. Only
 * what the user answers is sent: an empty field stays unknown, never zero, and the question stays.
 * Applying the answers asks the service again for the whole assessment.
 */
export function ProfileForm({ pack, assessment, profile, onApply }: { pack: RulePack; assessment: TaxAssessment; profile: Record<string, unknown>; onApply: (p: Record<string, unknown>) => void }) {
  const [text, setText] = useState<Record<string, string>>({});
  const [noFamily, setNoFamily] = useState(false);
  useEffect(() => {
    setText({});
    setNoFamily(false);
  }, [assessment.token]);
  const qs = assessment.questions;
  if (qs.length === 0 && assessment.notModelled.length === 0) return null;
  const set = (k: string, v: string) => setText((x) => ({ ...x, [k]: v }));
  const label = (q: ProfileQuestion) => t(`q_${q.field}` as Key);
  const option = (q: ProfileQuestion, o: string) => (q.field === 'region' ? pack.regions?.find((r) => r.id === o)?.name ?? o : t(`opt_${o.replace('-', '_')}` as Key));

  const collect = (): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...profile };
    for (const q of qs) {
      if (q.kind === 'amount') {
        const n = amount(text[q.field] ?? '');
        if (n !== undefined) out[q.field] = n;
      } else if (q.kind === 'choice') {
        if (text[q.field]) out[q.field] = text[q.field];
      } else if (q.kind === 'other-income-es') {
        const n = amount(text.otherIncome ?? '');
        if (n !== undefined) out.otherIncome = { general: n };
      } else if (q.kind === 'household-es') {
        const age = amount(text.hhAge ?? '');
        const kids = ages(text.hhChildren ?? '');
        const parents = ages(text.hhParents ?? '');
        if (age !== undefined || kids.length || parents.length)
          out.household = {
            ...(age !== undefined ? { you: { age: Math.floor(age) } } : {}),
            ...(kids.length ? { descendants: kids.map((a) => ({ age: a })) } : {}),
            ...(parents.length ? { ascendants: parents.map((a) => ({ age: a })) } : {}),
          };
        // Stated, not assumed: an individual return with nobody in the household to count.
        else if (noFamily) out.household = {};
      }
    }
    return out;
  };

  return (
    <div className="card" data-testid="profile-form">
      <p className="small" style={{ fontWeight: 600 }}>{t('profileTitle')}</p>
      <p className="tiny muted">{t('profileSub')}</p>
      {qs.map((q) => (
        <div key={q.field} className="field">
          <label className="small">
            {label(q)}
            {q.optional ? <span className="tiny muted"> · {t('profileOptional')}</span> : null}
          </label>
          {q.kind === 'amount' && (
            <input inputMode="decimal" data-testid={`q-${q.field}`} placeholder={t('profileUnknown')} value={text[q.field] ?? ''} onChange={(e) => set(q.field, e.target.value)} />
          )}
          {q.kind === 'choice' && (
            <select data-testid={`q-${q.field}`} value={text[q.field] ?? ''} onChange={(e) => set(q.field, e.target.value)}>
              <option value="">{t('profileUnknown')}</option>
              {(q.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {option(q, o)}
                </option>
              ))}
            </select>
          )}
          {q.kind === 'other-income-es' && (
            <input inputMode="decimal" data-testid="q-otherIncome" placeholder={t('profileUnknown')} value={text.otherIncome ?? ''} onChange={(e) => set('otherIncome', e.target.value)} />
          )}
          {q.kind === 'household-es' && (
            <>
              <input inputMode="numeric" data-testid="q-hh-age" placeholder={t('hhAge')} value={text.hhAge ?? ''} onChange={(e) => set('hhAge', e.target.value)} />
              <input data-testid="q-hh-children" placeholder={t('hhChildren')} value={text.hhChildren ?? ''} onChange={(e) => set('hhChildren', e.target.value)} />
              <input data-testid="q-hh-parents" placeholder={t('hhParents')} value={text.hhParents ?? ''} onChange={(e) => set('hhParents', e.target.value)} />
              <label className="row tiny">
                <input type="checkbox" data-testid="q-hh-none" checked={noFamily} onChange={(e) => setNoFamily(e.target.checked)} />
                <span className="grow">{t('hhNone')}</span>
              </label>
            </>
          )}
        </div>
      ))}
      {assessment.notModelled.length > 0 && (
        <p className="tiny muted" data-testid="not-modelled">
          {t('notModelled')}: {assessment.notModelled.map((x) => t(`nm_${x.replace(/-/g, '_')}` as Key)).join(', ')}
        </p>
      )}
      {qs.length > 0 && (
        <Button kind="secondary" small testid="profile-apply" onClick={() => onApply(collect())}>
          {t('profileApply')}
        </Button>
      )}
    </div>
  );
}
