/**
 * What the owner writes in Germany about their household, their personal deductions and their church, and how it is sent
 * to the tax service. Nothing is worked out here: which child counts, every limit, the tax of a couple and the reserve are
 * its answer.
 */
import { FormGap, toCents, type Field, type Row } from './quarters';

export const AMOUNTS = ['basisPension', 'otherProvisions', 'childHealth', 'training', 'spouseTraining', 'annuities', 'equalisation', 'parties', 'voterGroups', 'extraordinary'] as const;
export const HOME = ['minijob', 'services', 'trades'] as const;
export const ENERGY = ['first', 'third', 'adviser', 'used'] as const;
export const GIFTS = ['donations', 'carry', 'churchPaid', 'churchRefund', 'turnoverPayroll'] as const;
export const LAENDER = ['bw', 'by', 'be', 'bb', 'hb', 'hh', 'he', 'mv', 'ni', 'nw', 'rp', 'sl', 'sn', 'st', 'sh', 'th'];
type AmountKey = (typeof AMOUNTS)[number] | (typeof HOME)[number] | (typeof ENERGY)[number] | (typeof GIFTS)[number] | 'exSpousePaid' | 'exSpouseHealth' | 'foundationPaid' | 'foundationUsed';

export interface HouseholdForm {
  age: string;
  filing: string;
  singleParent: boolean;
  spouseIncome: string;
  spouseDeductions: string;
  spouseChurch: string;
  spouseOtherBody: boolean;
  /** Who bore the deductions, to compare with separate returns. */
  borneBy: string;
  children: Row[];
  member: string;
  land: string;
  confession: string;
  churchMonths: string;
  capGranted: boolean;
  capPct: string;
  noKirchgeld: boolean;
  amounts: Partial<Record<AmountKey, string>>;
  childcare: Row[];
  school: Row[];
  disability: Row[];
  care: Row[];
  support: Row[];
  away: Row[];
  survivors: string;
}
export const emptyHousehold = (): HouseholdForm => ({
  age: '', filing: 'single', singleParent: false, spouseIncome: '', spouseDeductions: '', spouseChurch: '', spouseOtherBody: false, borneBy: '', children: [], member: '', land: '', confession: 'hd-ev', churchMonths: '', capGranted: false, capPct: '', noKirchgeld: false,
  amounts: {}, childcare: [], school: [], disability: [], care: [], support: [], away: [], survivors: '',
});

const adult = (r: Row) => r.hdAdult !== 'hd-minor' && r.hdAdult !== undefined;
const studying = (r: Row) => ['hd-training', 'hd-gap', 'hd-no-place', 'hd-volunteer'].includes(String(r.hdAdult));
export const CHILDREN: Field[] = [
  { k: 'hdBorn', type: 'date' },
  { k: 'hdParent', type: 'choice', options: ['hd-both', 'hd-self', 'hd-spouse'], when: (_r, f) => (f as { joint?: boolean }).joint === true },
  { k: 'hdShare', type: 'choice', options: ['hd-half', 'hd-whole', 'hd-care-whole'], when: (r, f) => (f as { joint?: boolean }).joint !== true || String(r.hdParent ?? 'hd-both') !== 'hd-both' },
  { k: 'hdAdult', type: 'choice', options: ['hd-minor', 'hd-training', 'hd-gap', 'hd-no-place', 'hd-volunteer', 'hd-job-seeking', 'hd-disability', 'hd-none'] },
  { k: 'hdFrom', type: 'int', optional: true, when: (r) => adult(r) && r.hdAdult !== 'hd-none' },
  { k: 'hdTo', type: 'int', optional: true, when: (r) => adult(r) && r.hdAdult !== 'hd-none' },
  { k: 'hdFirstDone', type: 'flag', when: studying },
  { k: 'hdHours', type: 'int', when: (r) => studying(r) && r.hdFirstDone === 'yes' },
  { k: 'hdRegistered', type: 'flag', when: (r) => r.hdAdult === 'hd-job-seeking' },
  { k: 'hdBefore25', type: 'flag', when: (r) => r.hdAdult === 'hd-disability' },
];
const paid: Field = { k: 'hdPaid', type: 'money' };
const whole: Field = { k: 'hdWhole', type: 'flag' };
export const PAID: Field[] = [paid, whole];
export const DISABILITY: Field[] = [
  { k: 'hdWho', type: 'choice', options: ['hd-self', 'hd-spouse', 'hd-child'] },
  { k: 'hdDegree', type: 'int', optional: true, when: (r) => r.hdHelpless !== 'yes' },
  { k: 'hdHelpless', type: 'flag' },
  { k: 'hdMark', type: 'choice', options: ['hd-no-mark', 'hd-g', 'hd-ag'], when: (r) => r.hdHelpless !== 'yes' },
  { ...whole, when: (r) => r.hdWho === 'hd-child' },
];
export const CARE: Field[] = [{ k: 'hdGrade', type: 'choice', options: ['hd-2', 'hd-3', 'hd-4', 'hd-5', 'hd-helpless'] }, { k: 'hdCarers', type: 'int', optional: true }];
export const SUPPORT: Field[] = [paid, { k: 'hdMonths', type: 'int', optional: true }, { k: 'hdOwnIncome', type: 'money', optional: true }, { k: 'hdGrants', type: 'money', optional: true }, { k: 'hdSharePct', type: 'int', optional: true }];
export const AWAY: Field[] = [{ k: 'hdMonths', type: 'int' }, whole];

const cut = (v: unknown) => String(v ?? '').replace(/^hd-/, '');
const euros = (v: unknown, field: string): number => {
  const c = toCents(String(v ?? ''));
  if (c === undefined || c < 0) throw new FormGap(field);
  return c / 100;
};
const int = (v: unknown, field: string): number => {
  if (!/^\d{1,3}$/.test(String(v ?? '').trim())) throw new FormGap(field);
  return Number(v);
};
const said = (v: unknown) => String(v ?? '').trim() !== '';
const opt = <K extends string>(k: K, v: unknown, f: (v: unknown) => number): Partial<Record<K, number>> => (said(v) ? ({ [k]: f(v) } as Record<K, number>) : {});

function child(r: Row, joint: boolean): Record<string, unknown> {
  if (!/^\d{4}-\d\d-\d\d$/.test(String(r.hdBorn ?? ''))) throw new FormGap('hdBorn');
  const parent = joint ? cut(r.hdParent ?? 'both') || 'both' : undefined;
  const share = parent === 'both' ? '' : cut(r.hdShare);
  const what = cut(r.hdAdult ?? 'minor') || 'minor';
  return {
    born: r.hdBorn, ...(parent ? { parent } : {}), ...(share === 'whole' ? { shared: false } : share === 'care-whole' ? { careWhole: true } : {}),
    ...(what === 'none' ? { taxChild: false } : what === 'minor' ? {} : {
      adult: {
        reason: what, ...opt('from', r.hdFrom, (v) => int(v, 'hdFrom')), ...opt('to', r.hdTo, (v) => int(v, 'hdTo')),
        ...(studying(r) ? { firstDone: r.hdFirstDone === 'yes', ...(r.hdFirstDone === 'yes' ? { weeklyHours: int(r.hdHours, 'hdHours') } : {}) } : {}),
        ...(what === 'job-seeking' ? { registered: r.hdRegistered === 'yes' } : {}), ...(what === 'disability' ? { before25: r.hdBefore25 === 'yes' } : {}),
      },
    }),
  };
}
const list = (k: string, rows: Row[], f: (r: Row) => Record<string, unknown>) => (rows.length ? { [k]: rows.map(f) } : {});
const flag = (r: Row) => (r.hdWhole === 'yes' ? { whole: true } : {});
const filled = (o: Record<string, unknown>) => Object.keys(o).length > 0;

/** The profile's facts for the tax service, with the household, the deductions and the church as written here. */
export function householdFacts(f: HouseholdForm, base: Record<string, unknown>): Record<string, unknown> {
  const joint = f.filing === 'joint';
  const { special: _s, personal: _p, church: _c, ...de } = (base.de as Record<string, unknown> | undefined) ?? {};
  const before = (base.household as Record<string, unknown> | undefined) ?? {};
  if (!f.member) throw new FormGap('hdMember');
  if (joint && !f.spouseChurch) throw new FormGap('hdSpouseChurch');
  const church = f.member === 'yes' || (joint && f.spouseChurch === 'yes');
  if (church && !f.land) throw new FormGap('hdLand');
  const a = (k: AmountKey) => opt(k, f.amounts[k], (v) => euros(v, `hd_${k}`));
  const of = (keys: readonly AmountKey[]) => Object.assign({}, ...keys.map(a)) as Record<string, number>;
  const v = (k: AmountKey) => euros(f.amounts[k] || '0', `hd_${k}`);
  const home = of(HOME), energy = of(ENERGY);
  const personal = {
    ...of(AMOUNTS.filter((k) => joint || k !== 'spouseTraining')),
    ...(said(f.amounts.exSpousePaid) ? { exSpouse: { paid: v('exSpousePaid'), ...opt('health', f.amounts.exSpouseHealth, (x) => euros(x, 'hd_exSpouseHealth')) } } : {}),
    ...(said(f.amounts.foundationPaid) ? { foundation: { paid: v('foundationPaid'), used: v('foundationUsed') } } : {}),
    ...list('childcare', f.childcare, (r) => ({ paid: euros(r.hdPaid, 'hdPaid'), ...flag(r) })),
    ...list('school', f.school, (r) => ({ paid: euros(r.hdPaid, 'hdPaid'), ...flag(r) })),
    ...list('disability', f.disability, (r) => ({ who: cut(r.hdWho) || 'self', ...(r.hdHelpless === 'yes' ? { helpless: true } : { degree: int(r.hdDegree, 'hdDegree'), ...(cut(r.hdMark) === 'g' ? { mark: 'G' } : cut(r.hdMark) === 'ag' ? { mark: 'aG' } : {}) }), ...(cut(r.hdWho) === 'child' ? flag(r) : {}) })),
    ...list('care', f.care, (r) => ({ ...(cut(r.hdGrade) === 'helpless' ? { helpless: true } : { grade: Number(cut(r.hdGrade) || '2') }), ...opt('carers', r.hdCarers, (x) => int(x, 'hdCarers')) })),
    ...list('support', f.support, (r) => ({ paid: euros(r.hdPaid, 'hdPaid'), ...opt('months', r.hdMonths, (x) => int(x, 'hdMonths')), ...opt('ownIncome', r.hdOwnIncome, (x) => euros(x, 'hdOwnIncome')), ...opt('grants', r.hdGrants, (x) => euros(x, 'hdGrants')), ...opt('share', r.hdSharePct, (x) => int(x, 'hdSharePct') / 100) })),
    ...list('studentsAway', f.away, (r) => ({ months: int(r.hdMonths, 'hdMonths'), ...flag(r) })),
    ...opt('survivors', f.survivors, (x) => int(x, 'hdSurvivors')),
    ...(filled(home) ? { household: home } : {}),
    ...(filled(energy) ? { energy } : {}),
  };
  const gifts = GIFTS.some((k) => k !== 'turnoverPayroll' && said(f.amounts[k]));
  if (gifts && !said(f.amounts.turnoverPayroll) && (said(f.amounts.donations) || said(f.amounts.carry))) throw new FormGap('hd_turnoverPayroll');
  const deductions = gifts || filled(personal);
  const { spouse: s, children: _k, singleParent: _g, borneBy: _b, compareEligible: _e, ...rest } = before;
  const spouse = joint
    ? { ...((s as Record<string, unknown> | undefined) ?? {}), income: euros(f.spouseIncome, 'hdSpouseIncome'), ...opt('deductions', f.spouseDeductions, (x) => euros(x, 'hdSpouseDeductions')), church: f.spouseChurch === 'yes' }
    : undefined;
  return {
    ...base,
    region: f.member === 'yes' ? (f.land === 'by' || f.land === 'bw' ? 'church-by-bw' : 'church-other') : 'none',
    otherIncome: { general: 0, deductions: 0, ...((base.otherIncome as Record<string, unknown> | undefined) ?? {}) },
    household: {
      ...rest, age: int(f.age || rest.age, 'hdAge'), children: f.children.map((r) => child(r, joint)),
      ...(!joint && f.singleParent ? { singleParent: true } : {}),
      ...(spouse ? { spouse, compareEligible: true, ...(deductions && f.borneBy ? { borneBy: f.borneBy } : {}) } : {}),
    },
    de: {
      ...de, personal,
      ...(gifts ? { special: { donations: v('donations'), carry: v('carry'), churchPaid: v('churchPaid'), churchRefund: v('churchRefund'), activityTurnoverPayroll: v('turnoverPayroll'), otherTurnoverPayroll: 0, confirmed: true } } : {}),
      ...(church ? { church: { land: f.land, confession: cut(f.confession), ...opt('months', f.churchMonths, (x) => int(x, 'hdChurchMonths')), ...(joint && f.spouseOtherBody ? { spouseOtherBody: true } : {}), ...(f.capGranted ? { capGranted: true, ...opt('capPct', f.capPct, (x) => euros(x, 'hdCapPct')) } : {}), ...(joint && f.noKirchgeld ? { kirchgeld: false } : {}) } } : {}),
    },
  };
}

const key = (vault: string) => `kyros.household-de.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadHousehold(vault: string): HouseholdForm {
  try {
    return { ...emptyHousehold(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<HouseholdForm>) };
  } catch {
    return emptyHousehold();
  }
}
export function saveHousehold(vault: string, f: HouseholdForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
