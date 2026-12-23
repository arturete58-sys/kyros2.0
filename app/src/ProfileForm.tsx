import { useEffect, useState } from 'react';
import type { RulePack } from 'kyros';
import type { ProfileQuestion, TaxAssessment } from './tax-service';
import { t, type Key } from './i18n';
import { Button } from './ui';
import { firstFacts, firstFields } from './foral';
import { Input } from './screens/Quarters';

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

/** A date from a date input (YYYY-MM-DD), or nothing: the service checks it is a real date. */
const date = (s: string): string | undefined => (/^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : undefined);

/**
 * The questions of the tax profile the service still has for this jurisdiction and regime. Only
 * what the user answers is sent: an empty field stays unknown, never zero, and the question stays.
 * Applying the answers asks the service again for the whole assessment.
 */
export function ProfileForm({ pack, assessment, profile, region: lives, onApply }: { pack: RulePack; assessment: TaxAssessment; profile: Record<string, unknown>; region?: string; onApply: (p: Record<string, unknown>) => void }) {
  const [text, setText] = useState<Record<string, string>>({});
  const [noFamily, setNoFamily] = useState(false);
  // Spain: disability, help needed and children only the user claims, by person (`you`, `child-0`, `parent-0`).
  const [people, setPeople] = useState<Record<string, { disability?: number; assistance?: boolean; alone?: boolean }>>({});
  const [esFlags, setEsFlags] = useState({ reduced: false, noBonus: false });
  const [deNoKids, setDeNoKids] = useState(false);
  const [deJoint, setDeJoint] = useState(false);
  useEffect(() => {
    setText({});
    setNoFamily(false);
    setPeople({});
    setDeNoKids(false);
    setEsFlags({ reduced: false, noBonus: false });
  }, [assessment.token]);
  const qs = assessment.questions;
  if (qs.length === 0 && assessment.notModelled.length === 0) return null;
  const set = (k: string, v: string) => setText((x) => ({ ...x, [k]: v }));
  const label = (q: ProfileQuestion) => t(`q_${q.field}` as Key);
  const option = (q: ProfileQuestion, o: string) => (q.field === 'region' ? pack.regions?.find((r) => r.id === o)?.name ?? o : t(`opt_${o.replace('-', '_')}` as Key));

  // Álava, Gipuzkoa and Navarra: their own profit and instalments.
  const region = String(lives ?? profile.region ?? '');
  const regime = text.regime || String(profile.regime ?? 'simplified');

  const collect = (): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...profile };
    for (const q of qs) {
      if (q.kind === 'amount') {
        const n = amount(text[q.field] ?? '');
        if (n !== undefined) out[q.field] = n;
      } else if (q.kind === 'choice') {
        if (text[q.field]) out[q.field] = text[q.field];
      } else if (q.kind === 'date') {
        const d = date(text[q.field] ?? '');
        if (d) out[q.field] = d;
      } else if (q.kind === 'other-income-es' || q.kind === 'other-income-de') {
        const n = amount(text.otherIncome ?? '');
        if (n !== undefined) out.otherIncome = { general: n };
      } else if (q.kind === 'household-es') {
        const age = amount(text.hhAge ?? '');
        const kids = ages(text.hhChildren ?? '');
        const parents = ages(text.hhParents ?? '');
        const more = (k: string) => {
          const p = people[k] ?? {};
          return { ...(p.disability ? { disability: p.disability } : {}), ...(p.disability && p.assistance ? { assistance: true } : {}), ...(p.alone ? { shared: false } : {}) };
        };
        const you = { ...(age !== undefined ? { age: Math.floor(age) } : {}), ...more('you') };
        if (Object.keys(you).length || kids.length || parents.length)
          out.household = {
            ...(Object.keys(you).length ? { you } : {}),
            ...(kids.length ? { descendants: kids.map((a, i) => ({ age: a, ...more(`child-${i}`) })) } : {}),
            ...(parents.length ? { ascendants: parents.map((a, i) => ({ age: a, ...more(`parent-${i}`) })) } : {}),
          };
        // Stated, not assumed: an individual return with nobody in the household to count.
        else if (noFamily) out.household = {};
      } else if (q.kind === 'household-de') {
        // Germany: the age (childless care surcharge) and the children; with none, an individual return.
        const age = amount(text.hhAge ?? '');
        const kids = ages(text.hhChildren ?? '');
        // Joint assessment (§§ 26, 26b EStG): only with the spouse's income stated, never assumed zero.
        const spouseIncome = amount(text.deSpouseIncome ?? '');
        // The spouse's church (church tax on their share, special Kirchgeld): only as stated; unknown stays absent.
        const spouseChurch = text.deSpouseChurch === 'yes' ? true : text.deSpouseChurch === 'no' ? false : undefined;
        if (age !== undefined && (kids.length || deNoKids) && (!deJoint || spouseIncome !== undefined))
          out.household = { age: Math.floor(age), ...(kids.length ? { children: kids.map((a) => ({ age: a })) } : { children: [] }), ...(deJoint ? { spouse: { income: spouseIncome, ...(spouseChurch === undefined ? {} : { church: spouseChurch }) } } : {}) };
      } else if (q.kind === 'activity-de') {
        // Only a complete answer is sent: the service refuses a health or pension kind without its amounts.
        const trade = text.deTrade;
        const multiplier = amount(text.deMultiplier ?? '');
        const health = text.deHealth;
        const addOn = amount(text.deAddOn ?? '');
        const premium = amount(text.dePremium ?? '');
        const basic = amount(text.deBasic ?? '');
        const pension = text.dePension;
        const pensionAmount = amount(text.dePensionAmount ?? '');
        const h =
          health === 'statutory' ? { kind: 'statutory', ...(addOn !== undefined ? { addOnBps: Math.round(addOn * 100) } : {}) }
          : health === 'private' && premium !== undefined ? { kind: 'private', premium, ...(basic !== undefined ? { basic } : {}) }
          : health === 'employee' ? { kind: 'employee' } : undefined;
        const p = pension === 'none' ? { kind: 'none' } : pension === 'compulsory' ? { kind: 'compulsory' } : pension === 'voluntary' && pensionAmount !== undefined ? { kind: 'voluntary', amount: pensionAmount } : undefined;
        if ((trade === 'no' || (trade === 'yes' && multiplier !== undefined)) && h && p)
          out.de = { trade: trade === 'yes', ...(trade === 'yes' ? { multiplierPct: multiplier } : {}), health: h, pension: p };
      } else if (q.kind === 'activity-es') {
        // Only what was answered: the alta counts as the year's alta when it falls in it.
        const year = typeof profile.year === 'number' ? profile.year : new Date().getFullYear();
        const alta = date(text.esAlta ?? '');
        const baja = date(text.esBaja ?? '');
        const monthly = amount(text.esMonthly ?? '');
        const reta: Record<string, unknown> = {};
        if (alta && Number(alta.slice(0, 4)) === year) reta.from = alta;
        if (baja && Number(baja.slice(0, 4)) === year) reta.to = baja;
        if (esFlags.reduced && alta) reta.reduced = { alta, ...(monthly !== undefined ? { monthly } : {}) };
        const es = { ...(esFlags.noBonus ? { bonuses: 'none' } : {}), ...(Object.keys(reta).length ? { reta } : {}) };
        // The quarters and other facts already given for Spain stay.
        if (Object.keys(es).length) out.es = { ...((out.es as object | undefined) ?? {}), ...es };
      } else if (q.kind === 'foral-es') {
        const foral = firstFacts(text, region, regime);
        if (foral) out.es = { ...((out.es as object | undefined) ?? {}), foral };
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
          {q.kind === 'date' && (
            <input type="date" data-testid={`q-${q.field}`} aria-label={label(q)} value={text[q.field] ?? ''} onChange={(e) => set(q.field, e.target.value)} />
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
          {(q.kind === 'other-income-es' || q.kind === 'other-income-de') && (
            <input inputMode="decimal" data-testid="q-otherIncome" placeholder={t('profileUnknown')} value={text.otherIncome ?? ''} onChange={(e) => set('otherIncome', e.target.value)} />
          )}
          {q.kind === 'foral-es' && firstFields(text, region, regime).map((f) => <Input key={f.k} id={`q-${f.k}`} field={f} value={text[f.k]} onChange={(v) => set(f.k, v)} />)}
          {q.kind === 'activity-es' && (
            <>
              <input type="date" data-testid="q-es-alta" aria-label={t('esAlta')} title={t('esAlta')} value={text.esAlta ?? ''} onChange={(e) => set('esAlta', e.target.value)} />
              <span className="tiny muted">{t('esAlta')}</span>
              <input type="date" data-testid="q-es-baja" aria-label={t('esBaja')} title={t('esBaja')} value={text.esBaja ?? ''} onChange={(e) => set('esBaja', e.target.value)} />
              <span className="tiny muted">{t('esBaja')}</span>
              <label className="row tiny">
                <input type="checkbox" data-testid="q-es-reduced" checked={esFlags.reduced} onChange={(e) => setEsFlags((f) => ({ ...f, reduced: e.target.checked }))} />
                <span className="grow">{t('esReduced')}</span>
              </label>
              {esFlags.reduced && (
                <input inputMode="decimal" data-testid="q-es-monthly" placeholder={t('esMonthly')} value={text.esMonthly ?? ''} onChange={(e) => set('esMonthly', e.target.value)} />
              )}
              <label className="row tiny">
                <input type="checkbox" data-testid="q-es-nobonus" checked={esFlags.noBonus} onChange={(e) => setEsFlags((f) => ({ ...f, noBonus: e.target.checked }))} />
                <span className="grow">{t('esNoBonus')}</span>
              </label>
            </>
          )}
          {q.kind === 'household-de' && (
            <>
              <input inputMode="numeric" data-testid="q-hh-age" placeholder={t('hhAge')} value={text.hhAge ?? ''} onChange={(e) => set('hhAge', e.target.value)} />
              <input data-testid="q-hh-children" placeholder={t('hhChildren')} value={text.hhChildren ?? ''} onChange={(e) => set('hhChildren', e.target.value)} />
              <label className="row tiny">
                <input type="checkbox" data-testid="q-de-nokids" checked={deNoKids} onChange={(e) => setDeNoKids(e.target.checked)} />
                <span className="grow">{t('deNoChildren')}</span>
              </label>
              <label className="row tiny">
                <input type="checkbox" data-testid="q-de-joint" checked={deJoint} onChange={(e) => setDeJoint(e.target.checked)} />
                <span className="grow">{t('deJoint')}</span>
              </label>
              {deJoint && <input inputMode="decimal" data-testid="q-de-spouse-income" placeholder={t('deSpouseIncome')} value={text.deSpouseIncome ?? ''} onChange={(e) => set('deSpouseIncome', e.target.value)} />}
              {deJoint && (
                <select data-testid="q-de-spouse-church" aria-label={t('deSpouseChurch')} value={text.deSpouseChurch ?? ''} onChange={(e) => set('deSpouseChurch', e.target.value)}>
                  <option value="">{t('deSpouseChurch')}</option>
                  <option value="no">{t('deSpouseChurchNo')}</option>
                  <option value="yes">{t('deSpouseChurchYes')}</option>
                </select>
              )}
            </>
          )}
          {q.kind === 'activity-de' && (
            <>
              <select data-testid="q-de-trade" aria-label={t('deTrade')} value={text.deTrade ?? ''} onChange={(e) => set('deTrade', e.target.value)}>
                <option value="">{t('deTrade')}</option>
                <option value="no">{t('deTradeNo')}</option>
                <option value="yes">{t('deTradeYes')}</option>
              </select>
              {text.deTrade === 'yes' && (
                <input inputMode="decimal" data-testid="q-de-multiplier" placeholder={t('deMultiplier')} value={text.deMultiplier ?? ''} onChange={(e) => set('deMultiplier', e.target.value)} />
              )}
              <select data-testid="q-de-health" aria-label={t('deHealth')} value={text.deHealth ?? ''} onChange={(e) => set('deHealth', e.target.value)}>
                <option value="">{t('deHealth')}</option>
                <option value="statutory">{t('deHealthStatutory')}</option>
                <option value="private">{t('deHealthPrivate')}</option>
                <option value="employee">{t('deHealthEmployee')}</option>
              </select>
              {text.deHealth === 'statutory' && (
                <input inputMode="decimal" data-testid="q-de-addon" placeholder={t('deAddOn')} value={text.deAddOn ?? ''} onChange={(e) => set('deAddOn', e.target.value)} />
              )}
              {text.deHealth === 'private' && (
                <>
                  <input inputMode="decimal" data-testid="q-de-premium" placeholder={t('dePremium')} value={text.dePremium ?? ''} onChange={(e) => set('dePremium', e.target.value)} />
                  <input inputMode="decimal" data-testid="q-de-basic" placeholder={t('deBasic')} value={text.deBasic ?? ''} onChange={(e) => set('deBasic', e.target.value)} />
                </>
              )}
              <select data-testid="q-de-pension" aria-label={t('dePension')} value={text.dePension ?? ''} onChange={(e) => set('dePension', e.target.value)}>
                <option value="">{t('dePension')}</option>
                <option value="none">{t('dePensionNone')}</option>
                <option value="compulsory">{t('dePensionCompulsory')}</option>
                <option value="voluntary">{t('dePensionVoluntary')}</option>
              </select>
              {text.dePension === 'voluntary' && (
                <input inputMode="decimal" data-testid="q-de-pension-amount" placeholder={t('dePensionVoluntary')} value={text.dePensionAmount ?? ''} onChange={(e) => set('dePensionAmount', e.target.value)} />
              )}
            </>
          )}
          {q.kind === 'household-es' && (
            <>
              <input inputMode="numeric" data-testid="q-hh-age" placeholder={t('hhAge')} value={text.hhAge ?? ''} onChange={(e) => set('hhAge', e.target.value)} />
              <input data-testid="q-hh-children" placeholder={t('hhChildren')} value={text.hhChildren ?? ''} onChange={(e) => set('hhChildren', e.target.value)} />
              <input data-testid="q-hh-parents" placeholder={t('hhParents')} value={text.hhParents ?? ''} onChange={(e) => set('hhParents', e.target.value)} />
              {[
                { k: 'you', name: t('hhYou') },
                ...ages(text.hhChildren ?? '').map((a, i) => ({ k: `child-${i}`, name: t('hhChildOf', { age: String(a) }) })),
                ...ages(text.hhParents ?? '').map((a, i) => ({ k: `parent-${i}`, name: t('hhParentOf', { age: String(a) }) })),
              ].map(({ k, name }) => {
                const p = people[k] ?? {};
                const change = (x: typeof p) => setPeople((all) => ({ ...all, [k]: { ...p, ...x } }));
                return (
                  <div key={k}>
                    <label className="row tiny">
                      <span className="grow">{name}</span>
                      <select data-testid={`q-hh-disability-${k}`} value={p.disability ?? 0} onChange={(e) => change({ disability: Number(e.target.value) })}>
                        <option value={0}>{t('hhNoDisability')}</option>
                        <option value={33}>{t('hhDisability33')}</option>
                        <option value={65}>{t('hhDisability65')}</option>
                      </select>
                    </label>
                    {!!p.disability && (
                      <label className="row tiny">
                        <input type="checkbox" data-testid={`q-hh-help-${k}`} checked={!!p.assistance} onChange={(e) => change({ assistance: e.target.checked })} />
                        <span className="grow">{t('hhHelp')}</span>
                      </label>
                    )}
                    {k !== 'you' && (
                      <label className="row tiny">
                        <input type="checkbox" data-testid={`q-hh-alone-${k}`} checked={!!p.alone} onChange={(e) => change({ alone: e.target.checked })} />
                        <span className="grow">{t('hhAlone')}</span>
                      </label>
                    )}
                  </div>
                );
              })}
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
