import { useEffect, useState } from 'react';
import type { RulePack } from 'kyros';
import type { ProfileQuestion, TaxAssessment } from './tax-service';
import { t, type Key } from './i18n';
import { Button, regionName } from './ui';
import { firstFacts, firstFields } from './foral';
import { countryFacts, countryFields, covers, valueOf } from './france-portugal';
import { emptyYear, FormGap, type Row } from './quarters';
import { Input, Money, name, Rows } from './screens/Quarters';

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

/** Gains less losses: they can be below zero. */
const signed = (s: string): number | undefined => {
  const n = amount(s.trim().replace(/^-/, ''));
  return n === undefined ? undefined : s.trim().startsWith('-') ? -n : n;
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
  const [deKidsHere, setDeKidsHere] = useState(false);
  const [deNoPersonal, setDeNoPersonal] = useState(false);
  // Spain: an individual return, stated and never assumed.
  const [individual, setIndividual] = useState(false);
  // France and Portugal: one form for the whole year, kept as written until its regime changes; and what it still lacks.
  const [row, setRow] = useState<Row>({});
  const [gap, setGap] = useState<string | null>(null);
  useEffect(() => setRow({}), [assessment.binding.preset]);
  useEffect(() => {
    setText({});
    setNoFamily(false);
    setPeople({});
    setDeNoKids(false);
    setDeNoPersonal(false);
    setIndividual(false);
    setEsFlags({ reduced: false, noBonus: false });
  }, [assessment.token]);
  const country = assessment.questions.find((q) => covers(q.kind, assessment.binding.preset));
  const year = assessment.binding.taxYear ?? new Date().getFullYear();
  const revenue = Number(assessment.result?.revenue ?? 0);
  // Its form asks for the start of the activity and last year's turnover too.
  const qs = assessment.questions.filter((q) => !(country && q.field === 'activityStart') && !(q.field === 'lastYearTurnover' && country && !assessment.binding.preset.startsWith('reel')));
  if (qs.length === 0 && assessment.notModelled.length === 0) return null;
  const set = (k: string, v: string) => setText((x) => ({ ...x, [k]: v }));
  const asks = (q: ProfileQuestion, k: string) => q.missing?.includes(k) ?? true;
  /** Spain: whether the people of the household are still to be told. */
  const counts = (q: ProfileQuestion) => ['you', 'descendants', 'ascendants'].some((k) => asks(q, k));
  const label = (q: ProfileQuestion) => q.kind === 'other-income-de' ? name('hdOtherIncome') : t((q.kind === 'activity-es' && !asks(q, 'bonuses') ? 'pfSavings' : `q_${q.field}`) as Key);
  const option = (q: ProfileQuestion, o: string) => (q.field === 'region' ? regionName(pack, o) : t(`opt_${o.replace('-', '_')}` as Key));

  // Álava, Gipuzkoa and Navarra: their own profit and instalments.
  const region = String(lives ?? profile.region ?? '');
  const regime = text.regime || String(profile.regime ?? 'simplified');

  type Facts = Record<string, unknown>;
  const facts = (x: unknown): Facts => (x && typeof x === 'object' ? (x as Facts) : {});
  const home = facts(profile.household), spouseSaid = home.spouse as Facts | undefined, incomeSaid = facts(profile.otherIncome), deSaid = facts(profile.de);
  const typed = (k: string) => amount(text[k] ?? '');
  const put = (k: string, v: unknown): Facts => (v === undefined ? {} : { [k]: v });
  // Germany: with other income, or a spouse with income, its deductions and the personal ones decide what the activity adds.
  const joint = !!spouseSaid || text.dePartner === 'joint';
  const general = typed('otherIncome') ?? (incomeSaid.general as number | undefined) ?? 0;
  const spouseIncome = typed('deSpouseIncome') ?? (spouseSaid?.income as number | undefined);
  const besides = general > 0 || (joint && (spouseIncome ?? 0) > 0);
  const church = String(lives ?? profile.region ?? 'none').startsWith('church') || text.region?.startsWith('church') || spouseSaid?.church === true || text.deSpouseChurch === 'yes';
  const insurer = ['', 'statutory'].includes(text.deHealth || String(facts(deSaid.health).kind ?? ''));

  const collect = (): Record<string, unknown> | null => {
    setGap(null);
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
      } else if (q.kind === 'other-income-es') {
        const said = { ...put('general', typed('otherIncome')), ...put('rentas', typed('rentas')), ...put('wages', typed('wages')), ...put('art20', typed('art20')) };
        if (Object.keys(said).length) out.otherIncome = { ...incomeSaid, ...said };
      } else if (q.kind === 'other-income-de') {
        const said = { ...put('general', typed('otherIncome')), ...put('deductions', typed('otherDeductions')), ...put('otherProvisions', typed('otherInsurances')), ...put('exemptShares', typed('otherExempt')) };
        if (Object.keys(said).length) out.otherIncome = { ...incomeSaid, ...said };
      } else if (q.kind === 'household-es') {
        const age = amount(text.hhAge ?? '');
        const kids = ages(text.hhChildren ?? '');
        const parents = ages(text.hhParents ?? '');
        const more = (k: string) => {
          const p = people[k] ?? {};
          return { ...(p.disability ? { disability: p.disability } : {}), ...(p.disability && p.assistance ? { assistance: true } : {}), ...(p.alone ? { shared: false } : {}) };
        };
        const you = { ...(age !== undefined ? { age: Math.floor(age) } : {}), ...more('you') };
        if (Object.keys(you).length || kids.length || parents.length || individual || noFamily)
          out.household = {
            ...home,
            // Whoever was already stated stays: "nobody" answers only for what was not.
            ...(noFamily ? { descendants: home.descendants ?? [], ascendants: home.ascendants ?? [] } : {}),
            ...(individual || noFamily ? { joint: home.joint ?? { mode: 'individual' } } : {}),
            ...(Object.keys(you).length ? { you } : {}),
            ...(kids.length ? { descendants: kids.map((a, i) => ({ age: a, ...more(`child-${i}`) })) } : {}),
            ...(parents.length ? { ascendants: parents.map((a, i) => ({ age: a, ...more(`parent-${i}`) })) } : {}),
          };
      } else if (q.kind === 'household-de') {
        // Germany: the age (childless care surcharge), the children and the partner; what is not said stays unknown.
        const age = typed('hhAge');
        const kids = ages(text.hhChildren ?? '');
        const spouseChurch = text.deSpouseChurch === 'yes' ? true : text.deSpouseChurch === 'no' ? false : undefined;
        const cover = text.deSpouseHealth === 'statutory' ? { health: 'statutory' } : text.deSpouseHealth === 'private' && typed('deSpouseHealthIncome') !== undefined ? { health: 'private', healthIncome: typed('deSpouseHealthIncome') } : {};
        // Joint assessment (§§ 26, 26b EStG): only with the spouse's income stated, never assumed zero.
        const partner: Facts = joint
          ? spouseIncome === undefined ? {} : { spouse: { ...spouseSaid, income: spouseIncome, ...put('deductions', typed('deSpouseDeductions')), ...put('otherProvisions', typed('deSpouseInsurances')), ...put('church', spouseChurch), ...cover } }
          : text.dePartner === 'none' ? { partner: 'none' } : text.dePartner === 'separate' || (home.partner && Object.keys(cover).length) ? { partner: { ...facts(home.partner), ...cover } } : {};
        const said = { ...(age === undefined ? {} : { age: Math.floor(age) }), ...(kids.length ? { children: kids.map((a) => ({ age: a, ...(deKidsHere ? { outsideEu: false } : {}) })) } : deNoKids ? { children: [] } : {}), ...partner };
        if (Object.keys(said).length) out.household = { ...home, ...said };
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
          out.de = { ...deSaid, trade: trade === 'yes', ...(trade === 'yes' ? { multiplierPct: multiplier } : {}), health: h, pension: p };
        const insurances = typed('deInsurances');
        if (deNoPersonal || (insurances !== undefined && deSaid.personal)) out.de = { ...facts(out.de), personal: { ...facts(deSaid.personal), ...put('otherProvisions', insurances) } };
      } else if (q.kind === 'activity-es') {
        // Only what was answered: the alta counts as the year's alta when it falls in it.
        const year = typeof profile.year === 'number' ? profile.year : new Date().getFullYear();
        const alta = date(text.esAlta ?? '');
        const baja = date(text.esBaja ?? '');
        const monthly = amount(text.esMonthly ?? '');
        const reta: Record<string, unknown> = {};
        if (alta && Number(alta.slice(0, 4)) === year) reta.from = alta;
        if (baja && Number(baja.slice(0, 4)) === year) reta.to = baja;
        // The reduced fee needs its date and, as no rule in force gives its amount, the one of the receipt.
        if (esFlags.reduced && (!alta || monthly === undefined)) {
          setGap(t('qGap', { field: t(alta ? 'esMonthly' : 'esAlta') }));
          return null;
        }
        if (esFlags.reduced && alta) reta.reduced = { alta, ...(monthly !== undefined ? { monthly } : {}) };
        const yields = typed('esYields'), gains = signed(text.esGains ?? '');
        const savings = yields !== undefined && gains !== undefined ? { savings: { ...facts(facts(profile.es).savings), yieldsCents: Math.round(yields * 100), gainsCents: Math.round(gains * 100) } } : {};
        const es = { ...savings, ...(esFlags.noBonus ? { bonuses: 'none' } : {}), ...(Object.keys(reta).length ? { reta } : {}) };
        // The quarters and other facts already given for Spain stay.
        if (Object.keys(es).length) out.es = { ...((out.es as object | undefined) ?? {}), ...es };
      } else if (q.kind === 'foral-es') {
        const foral = firstFacts(text, region, regime);
        if (foral) out.es = { ...((out.es as object | undefined) ?? {}), foral };
      } else if (q === country && Object.keys(row).length) {
        // The whole form or nothing: a fact left out is said, and the figures stay as they were.
        try {
          const { facts: said, ...vat } = countryFacts(q.kind, assessment.binding.preset, row, year, revenue);
          Object.assign(out, vat, { [q.field]: { ...facts(profile[q.field]), ...said } });
          setGap(null);
        } catch (e) {
          if (!(e instanceof FormGap)) throw e;
          setGap(t('qGap', { field: name(e.field) }));
          return null;
        }
      }
    }
    return out;
  };

  const money = (id: string, k: string, field: string) => <Money id={id} label={name(field)} value={text[k] ?? ''} onChange={(v) => set(k, v)} />;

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
          {(q.kind === 'other-income-es' || q.kind === 'other-income-de') && asks(q, 'general') && (
            <input inputMode="decimal" data-testid="q-otherIncome" placeholder={t('profileUnknown')} value={text.otherIncome ?? ''} onChange={(e) => set('otherIncome', e.target.value)} />
          )}
          {q.kind === 'other-income-es' && (
            <>
              {asks(q, 'rentas') && money('q-other-rentas', 'rentas', region === 'NC' || region === 'VI' || region === 'SS' ? 'foRentas' : 'rentas')}
              {(q.missing?.includes('wages') || (typed('rentas') ?? 0) > 0) && money('q-other-wages', 'wages', 'wagesOf')}
              {(q.missing?.includes('art20') || (typed('rentas') ?? 0) > 0) && money('q-other-art20', 'art20', 'art20')}
            </>
          )}
          {q.kind === 'other-income-de' && (
            <>
              {(q.missing?.includes('deductions') || general > 0) && money('q-other-deductions', 'otherDeductions', 'hdOtherDeductions')}
              {(q.missing?.includes('deductions') || general > 0) && money('q-other-insurances', 'otherInsurances', 'hdInsurances')}
              {(q.missing?.includes('exemptShares') || (besides && church)) && money('q-other-exempt', 'otherExempt', 'hdExempt')}
            </>
          )}
          {q.kind === 'foral-es' && firstFields(text, region, regime).map((f) => <Input key={f.k} id={`q-${f.k}`} field={f} value={text[f.k]} onChange={(v) => set(f.k, v)} />)}
          {q === country && countryFields(q.kind, assessment.binding.preset, row, year).map((f) => f.type === 'rows'
            ? <Rows key={f.k} id={`q-${f.k}`} title={name(f.k)} fields={f.rows!} rows={(row[f.k] as Row[] | undefined) ?? []} form={emptyYear()} onChange={(v) => setRow((r) => ({ ...r, [f.k]: v }))} />
            : <Input key={f.k} id={`q-${f.k}`} field={f} value={valueOf(f, row)} onChange={(v) => setRow((r) => ({ ...r, [f.k]: v }))} />)}
          {q.kind === 'activity-es' && (asks(q, 'savings') || asks(q, 'savings.yieldsCents') || asks(q, 'savings.gainsCents')) && (
            <>
              {money('q-es-yields', 'esYields', 'savingsYields')}
              {money('q-es-gains', 'esGains', 'savingsGains')}
            </>
          )}
          {q.kind === 'activity-es' && asks(q, 'bonuses') && (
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
              {asks(q, 'age') && <input inputMode="numeric" data-testid="q-hh-age" placeholder={t('hhAge')} value={text.hhAge ?? ''} onChange={(e) => set('hhAge', e.target.value)} />}
              {asks(q, 'children') && (
                <>
                  <input data-testid="q-hh-children" placeholder={t('hhChildren')} value={text.hhChildren ?? ''} onChange={(e) => set('hhChildren', e.target.value)} />
                  <label className="row tiny">
                    <input type="checkbox" data-testid="q-de-nokids" checked={deNoKids} onChange={(e) => setDeNoKids(e.target.checked)} />
                    <span className="grow">{t('deNoChildren')}</span>
                  </label>
                  {ages(text.hhChildren ?? '').length > 0 && (
                    <label className="row tiny">
                      <input type="checkbox" data-testid="q-de-kids-here" checked={deKidsHere} onChange={(e) => setDeKidsHere(e.target.checked)} />
                      <span className="grow">{t('deKidsHere')}</span>
                    </label>
                  )}
                </>
              )}
              {asks(q, 'partner') && (
                <select data-testid="q-de-partner" aria-label={name('dePartner')} value={text.dePartner ?? ''} onChange={(e) => set('dePartner', e.target.value)}>
                  <option value="">{name('dePartner')}</option>
                  {['none', 'separate', 'joint'].map((o) => <option key={o} value={o}>{t(`dePartner_${o}` as Key)}</option>)}
                </select>
              )}
              {joint && (spouseSaid?.income === undefined || q.missing?.includes('spouse.income')) && money('q-de-spouse-income', 'deSpouseIncome', 'hdSpouseIncome')}
              {joint && (q.missing?.includes('spouse.deductions') || (spouseSaid?.deductions === undefined && (spouseIncome ?? 0) > 0)) && (
                <>
                  {money('q-de-spouse-deductions', 'deSpouseDeductions', 'hdSpouseDeductions')}
                  {money('q-de-spouse-insurances', 'deSpouseInsurances', 'hdInsurances')}
                </>
              )}
              {joint && spouseSaid?.church === undefined && (
                <select data-testid="q-de-spouse-church" aria-label={t('deSpouseChurch')} value={text.deSpouseChurch ?? ''} onChange={(e) => set('deSpouseChurch', e.target.value)}>
                  <option value="">{t('deSpouseChurch')}</option>
                  <option value="no">{t('deSpouseChurchNo')}</option>
                  <option value="yes">{t('deSpouseChurchYes')}</option>
                </select>
              )}
              {insurer && (text.dePartner === 'joint' || text.dePartner === 'separate' || q.missing?.some((x) => x.endsWith('.health'))) && (
                <>
                  <select data-testid="q-de-spouse-health" aria-label={name('spouseHealth')} value={text.deSpouseHealth ?? ''} onChange={(e) => set('deSpouseHealth', e.target.value)}>
                    <option value="">{name('spouseHealth')}</option>
                    <option value="statutory">{t('inHealthStatutory')}</option>
                    <option value="private">{t('inSpousePrivate')}</option>
                  </select>
                  {text.deSpouseHealth === 'private' && money('q-de-spouse-health-income', 'deSpouseHealthIncome', 'spouseHealthIncome')}
                </>
              )}
            </>
          )}
          {q.kind === 'activity-de' && ['trade', 'health', 'pension'].some((k) => asks(q, k)) && (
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
          {q.kind === 'activity-de' && (q.missing?.includes('personal') || (besides && deSaid.personal === undefined)) && (
            <>
              <label className="row tiny">
                <input type="checkbox" data-testid="q-de-nopersonal" checked={deNoPersonal} onChange={(e) => setDeNoPersonal(e.target.checked)} />
                <span className="grow">{t('deNoPersonal')}</span>
              </label>
              {deNoPersonal && money('q-de-insurances', 'deInsurances', 'hdInsurancesOwn')}
            </>
          )}
          {q.kind === 'household-es' && (
            <>
              {counts(q) && (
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
                </>
              )}
              {asks(q, 'joint') && !noFamily && (
                <label className="row tiny">
                  <input type="checkbox" data-testid="q-hh-individual" checked={individual} onChange={(e) => setIndividual(e.target.checked)} />
                  <span className="grow">{t('hhIndividual')}</span>
                </label>
              )}
              {counts(q) && (
                <label className="row tiny">
                  <input type="checkbox" data-testid="q-hh-none" checked={noFamily} onChange={(e) => setNoFamily(e.target.checked)} />
                  <span className="grow">{t(asks(q, 'joint') && asks(q, 'descendants') ? 'hhNone' : 'hhNobodyElse')}</span>
                </label>
              )}
            </>
          )}
        </div>
      ))}
      {assessment.notModelled.length > 0 && (
        <p className="tiny muted" data-testid="not-modelled">
          {t('notModelled')}: {assessment.notModelled.map((x) => t(`nm_${x.replace(/-/g, '_')}` as Key)).join(', ')}
        </p>
      )}
      {gap && <p className="card warn small" role="alert" data-testid="profile-gap">{gap}</p>}
      {qs.length > 0 && (
        <Button kind="secondary" small testid="profile-apply" onClick={() => {
            const said = collect();
            if (said) onApply(said);
          }}>
          {t('profileApply')}
        </Button>
      )}
    </div>
  );
}
