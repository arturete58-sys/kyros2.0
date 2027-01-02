/**
 * Álava, Gipuzkoa, Bizkaia and Navarra: what the owner writes for the income tax and the instalments of their own territory.
 * Nothing is worked out here: the profit, the reductions, the deductions, the instalments and the reserve are the
 * service's answer. What a territory does not have is not asked.
 */
import { emptyYear, FormGap, send, shown, toCents, type Field, type Row } from './quarters';

export const FORAL = ['VI', 'SS', 'BI', 'NC'];
/** The fields of each part, all in one row; `region_` says the territory. */
export type ForalForm = { row: Row; children: Row[]; parents: Row[] };
export const emptyForal = (): ForalForm => ({ row: {}, children: [], parents: [] });

type When = (r: Row) => boolean;
const at = (...v: string[]): When => (r) => v.includes(String(r.region_));
const on = (k: string): When => (r) => r[k] === 'yes';
const all = (...w: When[]): When => (r) => w.every((x) => x(r));
const said = (k: string): When => (r) => (toCents(String(r[k] ?? '')) ?? 0) > 0;
const BASQUE = at('VI', 'SS', 'BI'), NC = at('NC'), VI = at('VI'), SS = at('SS'), BI = at('BI');
const not = (w: When): When => (r) => !w(r);
/** The method chosen, in the field of the territory. */
const methodOf = (r: Row) => String(NC(r) ? r.foMethodNc : BI(r) ? r.foMethodBi : r.foMethod);
const PAST = (r: Row) => r.started !== 'yes' && r.foStartYears !== 'yes' && r.foCurrent !== 'yes' && r.foExceptional !== 'yes';
const noProfit = (r: Row) => { const v = toCents(String(r.foBefore ?? '')); return v !== undefined && v !== null && v <= 0; };
const DEGREES = ['dep-0', 'dis-33', 'dis-65', 'dep-1', 'dep-2', 'dep-3'];
const degree = (k: string, when: When = () => true): Field[] => [
  { k, type: 'choice', options: DEGREES, when: all(BASQUE, when) },
  { k: `${k}Nc`, type: 'choice', options: ['dis-0', 'dis-33', 'dis-65'], when: all(NC, when) },
];

export const SECTIONS: { title: 'faYou' | 'foActivity' | 'foPaid' | 'foHome' | 'foInstalments'; fields: Field[] }[] = [
  {
    title: 'faYou',
    fields: [
      { k: 'age', type: 'int' },
      ...degree('foDegree'),
      // Asked even when there is none: with any of them the activity owes more.
      { k: 'foWages', type: 'money' },
      { k: 'foOther', type: 'money' },
      { k: 'foRentas', type: 'money' },
      { k: 'savingsYields', type: 'money' },
      { k: 'savingsGains', type: 'money' },
      { k: 'foJoint', type: 'choice', options: ['j-unsaid', 'j-none', 'j-spouse', 'j-children'] },
      { k: 'unit', type: 'flag', when: (r) => r.foJoint === 'j-spouse' || r.foJoint === 'j-children' },
      { k: 'livesWithOtherParent', type: 'flag', when: (r) => r.foJoint === 'j-children' },
      { k: 'spAge', type: 'int', when: (r) => r.foJoint === 'j-spouse' },
      ...degree('foSpDegree', (r) => r.foJoint === 'j-spouse'),
      { k: 'foSpWages', type: 'money', when: (r) => r.foJoint === 'j-spouse' },
      { k: 'foSpOther', type: 'money', when: (r) => r.foJoint === 'j-spouse' },
      { k: 'spYields', type: 'money', when: (r) => r.foJoint === 'j-spouse' },
      { k: 'spGains', type: 'money', when: (r) => r.foJoint === 'j-spouse' },
    ],
  },
  {
    title: 'foActivity',
    fields: [
      { k: 'foMethod', type: 'choice', options: ['m-simplified', 'm-normal'], when: at('VI', 'SS') },
      { k: 'foMethodBi', type: 'choice', options: ['m-simplified', 'm-normal', 'm-farming', 'm-haulage', 'm-artist'], when: BI },
      { k: 'foMethodNc', type: 'choice', options: ['m-simplified', 'm-normal', 'm-retail', 'm-farming', 'm-haulage'], when: NC },
      { k: 'foExcluded', type: 'money', when: (r) => (BASQUE(r) ? methodOf(r) !== 'm-normal' : /^m-(retail|farming|haulage)$/.test(methodOf(r))) },
      { k: 'foPrevious', type: 'money', when: (r) => BI(r) && methodOf(r) === 'm-simplified' },
      { k: 'foSubsidies', type: 'money', optional: true, when: (r) => NC(r) && /^m-(retail|farming|haulage)$/.test(String(r.foMethodNc)) },
      { k: 'foAssets', type: 'money', optional: true, when: BASQUE },
      { k: 'foIrregular', type: 'money', optional: true },
      { k: 'foOver5', type: 'flag', when: all(BASQUE, said('foIrregular')) },
      { k: 'foNew', type: 'choice', options: ['n-none', 'n-man', 'n-woman'], when: BASQUE },
      { k: 'foDependent', type: 'flag', when: NC },
      { k: 'foZone', type: 'flag', when: VI },
    ],
  },
  {
    title: 'foPaid',
    fields: [
      { k: 'foPension', type: 'money', optional: true },
      { k: 'foScheme', type: 'money', optional: true },
      { k: 'foEmployer', type: 'money', optional: true, when: BASQUE },
      { k: 'foSpPension', type: 'money', optional: true },
      { k: 'foSpPensionIncome', type: 'money', when: said('foSpPension') },
      { k: 'foCompensatory', type: 'money', optional: true },
      { k: 'foAlimony', type: 'money', optional: true },
      { k: 'foAlimonyChildren', type: 'int', when: said('foAlimony') },
      { k: 'foAlimonyDisabled', type: 'int', optional: true, when: all(NC, said('foAlimony')) },
      { k: 'foCarer', type: 'money', optional: true },
    ],
  },
  {
    title: 'foHome',
    fields: [
      { k: 'foRent', type: 'money', optional: true },
      { k: 'foRentRaised', type: 'flag', when: said('foRent') },
      { k: 'foBuy', type: 'money', optional: true, when: BASQUE },
      { k: 'foBuyRaised', type: 'flag', when: all(BASQUE, said('foBuy')) },
      { k: 'foBuyUsed', type: 'money', when: all(BASQUE, said('foBuy')) },
      { k: 'foSmallTown', type: 'flag', when: VI },
      { k: 'foNucleus', type: 'flag', when: VI },
    ],
  },
  {
    title: 'foInstalments',
    fields: [
      { k: 'started', type: 'flag', when: not(BI) },
      { k: 'foStartYears', type: 'flag', when: BI },
      { k: 'foStartedOn', type: 'date', when: all(not(BI), on('started')) },
      { k: 'foCurrent', type: 'flag', when: (r) => NC(r) },
      { k: 'foBefore', type: 'money', when: PAST },
      { k: 'foBeforeWithheld', type: 'money', when: PAST },
      { k: 'foBeforeRevenue', type: 'money', when: all(BI, PAST, noProfit) },
      { k: 'foWholesale', type: 'flag', when: all(BI, PAST, noProfit) },
      { k: 'foBeforeStarted', type: 'date', optional: true, when: all(BI, PAST, said('foBefore')) },
      { k: 'foShareWithheld', type: 'money', optional: true, when: BI },
      { k: 'foFarming', type: 'flag' },
      { k: 'foExceptional', type: 'flag', when: SS },
      { k: 'foLastWithheld', type: 'money', optional: true, when: SS },
      { k: 'foNotified', type: 'money', optional: true, when: VI },
    ],
  },
];

const RIGHT: Field = { k: 'fRight', type: 'choice', options: ['right-both', 'right-you', 'right-spouse'] };
const LIVES: Field[] = [
  { k: 'fHasIncome', type: 'flag' },
  { k: 'fGeneral', type: 'money', when: on('fHasIncome') },
  { k: 'fFiles', type: 'flag', when: on('fHasIncome') },
];
/** Children and parents living with the owner, by territory. */
export const relatives = (region: string): Field[] => [{ k: 'fAge', type: 'int' }, RIGHT, { k: 'foDegree', type: 'choice', options: region === 'NC' ? ['dis-0', 'dis-33', 'dis-65'] : DEGREES }, ...LIVES];

type Read = Record<string, string & number & boolean>;
/** A row as the service takes it, its amounts in euros. */
const read = (fields: Field[], r: Row): Read => {
  const money = new Set(fields.filter((f) => f.type === 'money').map((f) => f.k));
  return Object.fromEntries(Object.entries(send(fields, r, emptyYear())).map(([k, v]) => [k, money.has(k) ? (v as number) / 100 : v])) as Read;
};
const clean = <T extends object>(o: T): T | undefined => {
  const kept = Object.entries(o).filter(([, v]) => v !== undefined && v !== false);
  return kept.length ? (Object.fromEntries(kept) as T) : undefined;
};
const degreeOf = (v: string | undefined) => (!v || v.endsWith('-0') ? {} : v.startsWith('dep-') ? { dependence: Number(v.slice(4)) } : { disability: Number(v.slice(4)) });

/** The first value of each choice, for the fields not touched. */
export const filled = (r: Row, region: string): Row => ({ ...Object.fromEntries(SECTIONS.flatMap((s) => s.fields).filter((f) => f.type === 'choice').map((f) => [f.k, f.options![0]])), ...r, region_: region });

/** The profile's facts for the tax service, with what this form says in place of what was said before about the same. */
export function foralFacts(f: ForalForm, base: Record<string, unknown>): Record<string, unknown> {
  const region = String(base.region), row = filled(f.row, region), year = Number(base.year ?? new Date().getFullYear());
  const x = Object.assign({}, ...SECTIONS.map((s) => read(s.fields, row))) as Read;
  const negative = ([k, v]: [string, unknown]) => typeof v === 'number' && v < 0 && !['savingsYields', 'savingsGains', 'spYields', 'spGains', 'foAssets', 'foBefore', 'foPrevious'].includes(k);
  const bad = Object.entries(x).find(negative);
  if (bad) throw new FormGap(bad[0]);
  if (String(x.foJoint) === 'j-unsaid') throw new FormGap('foJoint');
  const joint = x.foJoint === 'j-none' ? undefined : String(x.foJoint).slice(2);
  if (joint && !x.unit) throw new FormGap('unit');
  if (x.foStartedOn && !String(x.foStartedOn).startsWith(`${year}-`)) throw new FormGap('foStartedOn');
  if (x.foBeforeStarted && !String(x.foBeforeStarted).startsWith(`${year - 2}-`)) throw new FormGap('foBeforeStarted');
  const cents = (v?: number) => Math.round((v ?? 0) * 100);
  const sum = (...v: (number | undefined)[]) => Math.round(v.reduce<number>((a, y) => a + (y ?? 0), 0) * 100) / 100;
  const relative = (r: Row) => {
    const y = read(relatives(region), r);
    return { age: y.fAge, ...(y.fRight === 'right-both' ? { shared: true } : { shared: false, of: y.fRight === 'right-you' ? 'you' : 'spouse' }), ...degreeOf(y.foDegree), ...(y.fHasIncome ? { income: { general: y.fGeneral, files: y.fFiles } } : {}) };
  };
  const household = {
    you: { age: x.age, ...degreeOf(x.foDegree ?? x.foDegreeNc) },
    // An empty list states that there is nobody, as the screen says.
    descendants: f.children.map(relative),
    ascendants: f.parents.map(relative),
    ...(joint ? {} : { joint: { mode: 'individual' } }),
    ...(joint === 'children' ? { joint: { mode: 'monoparental', unit: true, livesWithOtherParent: !!x.livesWithOtherParent } } : {}),
    ...(joint === 'spouse'
      ? { joint: { mode: 'biparental', unit: true, spouse: { age: x.spAge, ...degreeOf(x.foSpDegree ?? x.foSpDegreeNc), general: sum(x.foSpWages, x.foSpOther), ...(region === 'NC' ? { wages: x.foSpWages ?? 0 } : {}), savings: { yieldsCents: cents(x.spYields), gainsCents: cents(x.spGains) } } } }
      : {}),
    ...(x.foDependent ? { dependentActivity: true } : {}),
  };
  const method = String(x.foMethod ?? x.foMethodBi ?? x.foMethodNc).slice(2), special = ['retail', 'farming', 'haulage', 'artist'].includes(method);
  const foral = clean({
    excludedExpenses: x.foExcluded, previousYearNet: x.foPrevious, subsidies: x.foSubsidies, assetGains: x.foAssets,
    irregular: x.foIrregular ? clean({ eur: x.foIrregular, over5: x.foOver5 }) : undefined,
    newActivity: x.foNew && x.foNew !== 'n-none' ? String(x.foNew).slice(2) : undefined, special: special ? method : undefined, zoneActivity: x.foZone, smallMunicipality: x.foSmallTown, nucleus: x.foNucleus,
    compensatory: x.foCompensatory, carer: x.foCarer,
    pension: clean({ own: x.foPension, scheme: x.foScheme, employer: x.foEmployer, spouse: x.foSpPension, spouseIncome: x.foSpPensionIncome }),
    childAlimony: x.foAlimony ? clean({ paid: x.foAlimony, children: x.foAlimonyChildren, disabledChildren: x.foAlimonyDisabled }) : undefined,
    rent: x.foRent ? clean({ paid: x.foRent, raised: x.foRentRaised }) : undefined,
    home: x.foBuy ? clean({ paid: x.foBuy, raised: x.foBuyRaised, used: x.foBuyUsed }) : undefined,
    instalments: clean({ penultimateNet: x.foBefore, penultimateWithheld: x.foBeforeWithheld, started: x.foStartedOn, farming: x.foFarming, exceptional: x.foExceptional, current: x.foCurrent, lastYearWithheldPct: x.foLastWithheld, notified: x.foNotified, startYears: x.foStartYears, penultimateRevenue: x.foBeforeRevenue, wholesale: x.foWholesale, penultimateStarted: x.foBeforeStarted, withheldPct: x.foShareWithheld }),
  });
  // Of what was said for the common system, only what is also true here stays: contributions, VAT and the quarters.
  const { reta, bonuses, vat, prepayment } = (base.es as Record<string, unknown> | undefined) ?? {};
  const quarters = (prepayment as { quarters?: unknown } | undefined)?.quarters;
  const { donations: _d, regime: _r, ...rest } = base;
  const general = sum(x.foWages, x.foOther);
  return {
    ...rest,
    regime: method === 'normal' ? 'normal' : 'simplified',
    household,
    otherIncome: { general, wages: x.foWages ?? 0, rentas: x.foRentas },
    es: {
      ...(reta !== undefined ? { reta } : {}), ...(bonuses !== undefined ? { bonuses } : {}), ...(vat !== undefined ? { vat } : {}), ...(quarters !== undefined ? { prepayment: { quarters } } : {}),
      savings: { yieldsCents: cents(x.savingsYields), gainsCents: cents(x.savingsGains) },
      foral: foral ?? {},
    },
  };
}
const FIRST = ['foExcluded', 'foPrevious', 'started', 'foStartYears', 'foStartedOn', 'foCurrent', 'foBefore', 'foBeforeWithheld', 'foBeforeRevenue'];
const first = (r: Row, region: string, regime: string): Row => ({ ...filled(r, region), foMethod: `m-${regime}`, foMethodNc: `m-${regime}`, foMethodBi: `m-${regime}` });
/** What the plan of a new vault cannot do without: the profit by the method of the territory and its instalments. The rest, in the screen. */
export const firstFields = (r: Row, region: string, regime: string): Field[] =>
  shown(SECTIONS.flatMap((s) => s.fields).filter((f) => FIRST.includes(f.k)), first(r, region, regime), emptyYear());
/** Those answers as the service takes them, or nothing while one is missing. */
export function firstFacts(r: Row, region: string, regime: string): Record<string, unknown> | undefined {
  try {
    const x = read(firstFields(r, region, regime), first(r, region, regime));
    return { ...(x.foExcluded !== undefined ? { excludedExpenses: x.foExcluded } : {}), ...(x.foPrevious !== undefined ? { previousYearNet: x.foPrevious } : {}), instalments: x.foStartYears ? { startYears: true } : x.started ? { started: x.foStartedOn } : x.foCurrent ? { current: true } : { penultimateNet: x.foBefore, penultimateWithheld: x.foBeforeWithheld, ...(x.foBeforeRevenue !== undefined ? { penultimateRevenue: x.foBeforeRevenue } : {}) } };
  } catch (e) {
    if (e instanceof FormGap) return undefined;
    throw e;
  }
}
export const sectionFields = (fields: Field[], row: Row) => shown(fields, row, emptyYear());

const key = (vault: string) => `kyros.foral.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadForal(vault: string): ForalForm {
  try {
    return { ...emptyForal(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<ForalForm>) };
  } catch {
    return emptyForal();
  }
}
export function saveForal(vault: string, f: ForalForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
