/**
 * Spain, the owner's family and the reductions and deductions of their income tax, as they write them. Nothing is worked
 * out here: the minimums, the joint return, each deduction and the reserve are the service's answer. The conditions of the
 * deductions of each community come from the service, and each one is ticked by the owner, never taken for granted.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';
import type { RegionalDeduction } from './tax-service';

export interface RegionalForm {
  id: string;
  ticks: string[];
  options: string[];
  data: Row;
  units: Row[];
  carried: Row[];
}
export interface FamilyForm {
  age: string;
  disability: string;
  assistance: boolean;
  otherIncome: string;
  /** All of it before reductions, and the salary in it with its reduction (arts. 20 and 32.2 LIRPF). */
  rentas: string;
  wages: string;
  art20: string;
  savingsYields: string;
  savingsGains: string;
  children: Row[];
  parents: Row[];
  childMaintenance: string;
  /** '' not said; individual: stated, without comparing it. */
  joint: '' | 'individual' | 'biparental' | 'monoparental';
  unit: boolean;
  livesWithOtherParent: boolean;
  spAge: string;
  spDisability: string;
  spAssistance: boolean;
  spIncome: string;
  spYields: string;
  spGains: string;
  netWork: string;
  spNetWork: string;
  reductions: Row[];
  spReductions: Row[];
  deductions: Row[];
  spDeductions: Row[];
  met: boolean;
  maternity: Row[];
  maternityAdvance: string;
  family: Row[];
  altaFrom: string;
  altaTo: string;
  famBenefitFrom: string;
  famBenefitTo: string;
  contributions: string;
  familyAdvance: string;
  withoutActivity: '' | 'same' | 'none';
  irregular: string;
  artistic: string;
  artistic1: string;
  artistic2: string;
  artistic3: string;
  othersBases: string;
  members: string;
  regional: RegionalForm[];
}
export const emptyFamily = (): FamilyForm => ({
  age: '', disability: '0', assistance: false, otherIncome: '', rentas: '', wages: '', art20: '', savingsYields: '', savingsGains: '', children: [], parents: [], childMaintenance: '', joint: '', unit: false, livesWithOtherParent: false,
  spAge: '', spDisability: '0', spAssistance: false, spIncome: '', spYields: '', spGains: '', netWork: '', spNetWork: '', reductions: [], spReductions: [], deductions: [], spDeductions: [], met: false,
  maternity: [], maternityAdvance: '', family: [], altaFrom: '1', altaTo: '12', famBenefitFrom: '', famBenefitTo: '', contributions: '', familyAdvance: '', withoutActivity: '', irregular: '', artistic: '', artistic1: '', artistic2: '', artistic3: '',
  othersBases: '', members: '', regional: [],
});

const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));
const kind = (...v: string[]) => is('kind_', ...v);
const on = (k: string) => (r: Row) => r[k] === 'yes';

export const DISABILITY = ['0', '33', '65'];
const PERSON: Field[] = [
  { k: 'fAge', type: 'int' },
  { k: 'fRight', type: 'choice', options: ['right-both', 'right-you', 'right-spouse'] },
  { k: 'fDisability', type: 'choice', options: ['dis-0', 'dis-33', 'dis-65'] },
  { k: 'fAssistance', type: 'flag', when: is('fDisability', 'dis-33') },
];
const INCOME: Field[] = [
  { k: 'fHasIncome', type: 'flag' },
  { k: 'fGeneral', type: 'money', when: on('fHasIncome') },
  { k: 'fSavings', type: 'money', optional: true, when: on('fHasIncome') },
  { k: 'fFiles', type: 'flag', when: on('fHasIncome') },
];
export const CHILD: Field[] = [...PERSON, { k: 'fAdopted', type: 'flag' }, { k: 'fDeceased', type: 'flag' }, { k: 'fMember', type: 'flag', when: (r) => Number(r.fAge) >= 18 }, ...INCOME];
export const PARENT: Field[] = [...PERSON, { k: 'fDeceased', type: 'flag' }, ...INCOME];

/** Reductions of the general base, one row each. */
export const REDUCTION: Field[] = [
  { k: 'kind_', type: 'choice', options: ['r-pension', 'r-pension-self', 'r-employer', 'r-group-dependency', 'r-spouse-plan', 'r-dependency', 'r-disabled-plan', 'r-protected', 'r-compensatory', 'r-athletes', 'r-pending', 'r-negative'] },
  { k: 'dAmount', type: 'money', when: (r) => !kind('r-employer')(r) },
  { k: 'dEmployer', type: 'money', when: kind('r-employer') },
  { k: 'dWages', type: 'money', when: kind('r-employer') },
  { k: 'dOwnPlan', type: 'money', optional: true, when: kind('r-employer') },
  { k: 'dSpouseIncome', type: 'money', when: kind('r-spouse-plan') },
  { k: 'dSelf', type: 'flag', when: kind('r-disabled-plan') },
  { k: 'dByBeneficiary', type: 'money', optional: true, when: kind('r-disabled-plan') },
  { k: 'dByOthers', type: 'money', optional: true, when: kind('r-dependency', 'r-disabled-plan', 'r-protected') },
  { k: 'dOf', type: 'choice', options: ['p-general', 'p-increase', 'p-dependency', 'p-disabled', 'p-estate', 'p-athletes'], when: kind('r-pending') },
  { k: 'dYear', type: 'int', when: kind('r-pending', 'r-negative') },
];

/** Donations and deductions of the tax due that the State gives, one row each. */
export const DEDUCTION: Field[] = [
  {
    k: 'kind_',
    type: 'choice',
    options: [
      'd-donation', 'd-other-donation', 'd-party', 'd-rent', 'd-old-rent', 'd-mortgage', 'd-access', 'd-demand', 'd-consumption', 'd-building', 'd-electric-car', 'd-charger', 'd-solar', 'd-solar-building', 'd-new-company', 'd-heritage', 'd-foreign',
      'd-work', 'd-ceuta-melilla', 'd-la-palma', 'd-investment', 'd-investment-last', 'd-rd', 'd-innovation', 'd-jobs33', 'd-jobs65', 'd-film', 'd-live', 'd-pending', 'd-canarias', 'd-balears',
    ],
  },
  { k: 'dEntity', type: 'text', when: kind('d-donation') },
  { k: 'dAmount', type: 'money', when: (r) => !kind('d-canarias', 'd-balears', 'd-foreign', 'd-work', 'd-ceuta-melilla', 'd-la-palma', 'd-electric-car', 'd-jobs33', 'd-jobs65')(r) },
  { k: 'dLastYear', type: 'money', optional: true, when: kind('d-donation') },
  { k: 'dYearBefore', type: 'money', optional: true, when: kind('d-donation') },
  { k: 'dPriority', type: 'flag', when: kind('d-donation') },
  { k: 'dCatalan', type: 'flag', when: kind('d-mortgage') },
  { k: 'dUsedBase', type: 'money', optional: true, when: kind('d-building') },
  { k: 'dPrice', type: 'money', when: kind('d-electric-car') },
  { k: 'dAid', type: 'money', when: kind('d-electric-car', 'd-film', 'd-live') },
  { k: 'dForeignKind', type: 'choice', options: ['f-general', 'f-savings'], when: kind('d-foreign') },
  { k: 'dForeignIncome', type: 'money', when: kind('d-foreign') },
  { k: 'dForeignTax', type: 'money', when: kind('d-foreign') },
  { k: 'dFromActivity', type: 'flag', when: kind('d-foreign') },
  { k: 'dIslandTurnover', type: 'money', when: kind('d-canarias') },
  { k: 'dSector', type: 'choice', options: ['ds-general', 'ds-farming', 'ds-fishing'], when: kind('d-balears') },
  { k: 'dOtherAid', type: 'money', when: kind('d-canarias') },
  { k: 'dMinimis', type: 'money', when: kind('d-balears') },
  { k: 'dReserve', type: 'money', optional: true, when: kind('d-canarias', 'd-balears') },
  { k: 'dGoods', type: 'money', optional: true, when: kind('d-canarias', 'd-balears') },
  { k: 'dMoreStaff', type: 'flag', when: kind('d-balears') },
  { k: 'dFixedAssets', type: 'money', optional: true, when: kind('d-canarias') },
  { k: 'dSmallIslands', type: 'flag', when: kind('d-canarias') },
  { k: 'dPendingAssets', type: 'rows', optional: true, rows: [{ k: 'dYear', type: 'int' }, { k: 'dCents', type: 'money' }], when: kind('d-canarias') },
  { k: 'dGross', type: 'money', when: kind('d-work') },
  { k: 'dNet', type: 'money', when: kind('d-work') },
  { k: 'dActivityThere', type: 'flag', when: kind('d-ceuta-melilla', 'd-la-palma') },
  { k: 'dGeneralThere', type: 'money', optional: true, when: kind('d-ceuta-melilla', 'd-la-palma') },
  { k: 'dSavingsThere', type: 'money', optional: true, when: kind('d-ceuta-melilla', 'd-la-palma') },
  { k: 'dThreeYears', type: 'flag', when: kind('d-ceuta-melilla', 'd-la-palma') },
  { k: 'dBaseLimit', type: 'money', when: kind('d-investment-last') },
  { k: 'dQuotaLimit', type: 'money', when: kind('d-investment-last') },
  { k: 'dReduced', type: 'flag', when: kind('d-investment-last') },
  { k: 'dAverage', type: 'money', when: kind('d-rd') },
  { k: 'dStaff', type: 'money', optional: true, when: kind('d-rd') },
  { k: 'dAssets', type: 'money', optional: true, when: kind('d-rd') },
  { k: 'dRaised', type: 'flag', when: kind('d-innovation') },
  { k: 'dPersonYears', type: 'money', when: kind('d-jobs33', 'd-jobs65') },
  { k: 'dCost', type: 'money', when: kind('d-film') },
  { k: 'dYear', type: 'int', when: kind('d-pending') },
  { k: 'dResearch', type: 'flag', when: kind('d-pending') },
];

const DATED: Field[] = [
  { k: 'mFrom', type: 'int' },
  { k: 'mTo', type: 'int' },
];
/** Maternity (art. 81 LIRPF), one row for each child under three. */
export const MATERNITY: Field[] = [
  { k: 'mBorn', type: 'date' },
  { k: 'mRegistered', type: 'date', optional: true },
  { k: 'mTwin', type: 'flag' },
  ...DATED,
  { k: 'mWork', type: 'choice', options: ['w-alta', 'w-unemployed', 'w-later'] },
  { k: 'mAltaOn', type: 'date', when: is('mWork', 'w-later') },
  { k: 'mThirtyOn', type: 'date', when: is('mWork', 'w-later') },
  { k: 'mTransfer', type: 'flag' },
  { k: 'mTransferTo', type: 'choice', options: ['t-father', 't-guardian'], when: on('mTransfer') },
  { k: 'mTransferWhy', type: 'choice', options: ['t-mother-died', 't-exclusive-custody'], when: on('mTransfer') },
  { k: 'mTransferOn', type: 'date', when: on('mTransfer') },
  { k: 'mShared', type: 'int', optional: true },
  { k: 'mImvFrom', type: 'int', optional: true },
  { k: 'mImvTo', type: 'int', optional: true, when: (r) => String(r.mImvFrom ?? '') !== '' },
  { k: 'mCareCost', type: 'money', optional: true },
  { k: 'mCareFrom', type: 'int', when: (r) => String(r.mCareCost ?? '') !== '' },
  { k: 'mCareTo', type: 'int', when: (r) => String(r.mCareCost ?? '') !== '' },
  { k: 'mCareSecondCycle', type: 'int', optional: true, when: (r) => String(r.mCareCost ?? '') !== '' },
];
/** Large family and people with a disability in the owner's care (art. 81 bis LIRPF). */
export const FAMILY: Field[] = [
  { k: 'kind_', type: 'choice', options: ['h-large-family', 'h-disabled-descendant', 'h-disabled-ascendant', 'h-disabled-spouse', 'h-single-parent-two-children'] },
  ...DATED,
  { k: 'hCategory', type: 'choice', options: ['c-general', 'c-special'], when: kind('h-large-family') },
  { k: 'hExtra', type: 'int', optional: true, when: kind('h-large-family') },
  { k: 'hNoAlimony', type: 'flag', when: kind('h-single-parent-two-children') },
  { k: 'hFullMinimum', type: 'flag', when: kind('h-single-parent-two-children') },
  { k: 'hSpouseIncome', type: 'money', when: kind('h-disabled-spouse') },
  { k: 'hSpouseNoAB', type: 'flag', when: kind('h-disabled-spouse') },
  { k: 'hCeded', type: 'flag' },
  { k: 'hShares', type: 'int', optional: true },
  { k: 'hCededFrom', type: 'int', optional: true, when: on('hCeded') },
  { k: 'hCededTo', type: 'int', optional: true, when: on('hCeded') },
  { k: 'hCededBenefitFrom', type: 'int', optional: true, when: on('hCeded') },
  { k: 'hCededBenefitTo', type: 'int', optional: true, when: on('hCeded') },
  { k: 'hCededContributions', type: 'money', optional: true, when: on('hCeded') },
];
export const CARRIED: Field[] = [
  { k: 'dYear', type: 'int' },
  { k: 'dAmount', type: 'money' },
];

const PART = 'p_';
/** The data one deduction of a community asks for, besides its conditions. */
export function regionalFields(d: RegionalDeduction): Field[] {
  const type = (k: string): Field['type'] => (k === 'eventDate' ? 'date' : k === 'recurrent' || k === 'largeFamily' || k === 'onlyWithoutActivity' ? 'flag' : k === 'category' ? 'choice' : ['days', 'months', 'shares', 'acquiredYear', 'propertiesOwned'].includes(k) ? 'int' : 'money');
  const field = (k: string, optional: boolean): Field => ({ k: `g_${k === 'share' ? 'sharePct' : k}`, type: type(k), ...(k === 'category' ? { options: ['c-general', 'c-special'] } : {}), ...(optional ? { optional } : {}) });
  // The expense of each spouse apart is only for a joint return with a cap for each: the total is enough here.
  return [...d.inputs.claim.filter((k) => k !== 'carried').map((k) => field(k, false)), ...d.inputs.optional.filter((k) => k !== 'carried' && k !== 'amountsEur').map((k) => field(k, true))];
}
/** What it asks for each child, person or good. */
export function unitFields(d: RegionalDeduction): Field[] {
  const type: Record<string, Field['type']> = { event: 'date', multiple: 'flag', both: 'flag', rank: 'int', firstCycle: 'flag', months: 'int', days: 'int', share: 'money' };
  return [
    ...d.inputs.unit.flatMap((k): Field[] => (k === 'parts' ? (d.parts ?? []).map((p) => ({ k: `${PART}${p}`, type: 'money' as const, optional: true })) : [{ k: `g_${k === 'share' ? 'sharePct' : k}`, type: type[k], ...(k === 'share' ? { optional: true } : {}) }])),
    ...(d.options ?? []).filter((o) => o.on === 'unit').map((o): Field => ({ k: `o_${o.id}`, type: 'flag' })),
  ];
}
export const newRegional = (d: RegionalDeduction): RegionalForm => ({ id: d.id, ticks: [], options: [], data: Object.fromEntries(regionalFields(d).filter((f) => f.type === 'choice').map((f) => [f.k, f.options![0]])), units: d.inputs.units ? [{}] : [], carried: [] });

/** A row with its amounts in euros. */
type Given = Record<string, never>;
const take = (fields: Field[], r: Row): Given => {
  const money = new Set(fields.filter((f) => f.type === 'money').map((f) => f.k));
  return Object.fromEntries(Object.entries(send(fields, r, emptyYear())).map(([k, v]) => [k, money.has(k) ? (v as number) / 100 : v])) as Given;
};
const signed = (s: string, field: string): number => {
  const c = toCents(s);
  if (c === undefined) throw new FormGap(field);
  return c / 100;
};
const euros = (s: string, field: string): number => {
  const x = signed(s, field);
  if (x < 0) throw new FormGap(field);
  return x;
};
const whole = (s: string, field: string): number => {
  if (!/^\d{1,3}$/.test(s.trim())) throw new FormGap(field);
  return Number(s);
};
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false)) as T;
const months = (from: unknown, to: unknown, field: string): number[] => {
  const a = Number(from), b = Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 12 || a > b) throw new FormGap(field);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
};
const typed = (s: string) => s.trim() !== '';
const some = <T extends object>(o: T): T | undefined => (Object.keys(o).length ? o : undefined);

const person = (r: Row, fields: Field[]) => {
  const x = take(fields, r) as Record<string, unknown>;
  const degree = Number(String(x.fDisability).slice(4));
  return clean({
    age: x.fAge, disability: degree || undefined, assistance: degree && x.fAssistance ? true : undefined,
    ...(x.fRight === 'right-both' ? { shared: true } : { shared: false, of: x.fRight === 'right-you' ? 'you' : 'spouse' }),
    recentAdoption: x.fAdopted, deceased: x.fDeceased, member: x.fMember,
    income: x.fHasIncome ? { general: x.fGeneral, ...(x.fSavings !== undefined ? { savings: x.fSavings } : {}), files: x.fFiles } : undefined,
  });
};

export function reductionFacts(list: Row[], netWork: string): Record<string, unknown> | undefined {
  if (!list.length) return undefined;
  const out: Record<string, unknown> = {}, pension: Record<string, unknown> = {};
  const add = (o: Record<string, unknown>, k: string, v: number) => (o[k] = Math.round((((o[k] as number | undefined) ?? 0) + v) * 100) / 100);
  const push = (o: Record<string, unknown>, k: string, v: object) => ((o[k] ??= []) as object[]).push(v);
  let needsWork = false;
  for (const r of list) {
    const x = take(REDUCTION, r) as Record<string, number & string>;
    const k = String(r.kind_);
    needsWork ||= ['r-pension', 'r-pension-self', 'r-employer', 'r-group-dependency', 'r-athletes', 'r-pending'].includes(k);
    if (k === 'r-pension') add(pension, 'own', x.dAmount);
    else if (k === 'r-pension-self') add(pension, 'selfEmployed', x.dAmount);
    else if (k === 'r-employer') push(pension, 'employer', { contribution: x.dEmployer, wages: x.dWages, ...(x.dOwnPlan !== undefined ? { own: x.dOwnPlan } : {}) });
    else if (k === 'r-group-dependency') add(pension, 'groupDependency', x.dAmount);
    else if (k === 'r-spouse-plan') out.spousePlan = { amount: x.dAmount, spouseIncome: x.dSpouseIncome };
    else if (k === 'r-dependency') out.severeDependency = { own: x.dAmount, others: x.dByOthers ?? 0 };
    else if (k === 'r-disabled-plan') push(out, 'disabledPlans', clean({ own: x.dAmount, self: x.dSelf, byBeneficiary: x.dByBeneficiary, byOthers: x.dByOthers }));
    else if (k === 'r-protected') push(out, 'protectedEstates', clean({ own: x.dAmount, byOthers: x.dByOthers }));
    else if (k === 'r-compensatory') add(out, 'compensatory', x.dAmount);
    else if (k === 'r-athletes') add(out, 'athletes', x.dAmount);
    else if (k === 'r-negative') push(out, 'negativeBases', { year: x.dYear, amount: x.dAmount });
    else {
      const of = String(x.dOf).slice(2), p = { year: x.dYear, amount: x.dAmount };
      if (of === 'disabled') push(out, 'disabledPending', p);
      else if (of === 'estate') push(out, 'estatePending', p);
      else if (of === 'athletes') push(out, 'athletesPending', p);
      else push(pension, 'pending', { ...p, kind: of });
    }
  }
  return { ...(needsWork ? { netWork: euros(netWork, 'netWork') } : {}), ...(some(pension) ? { pension } : {}), ...out };
}

/** The donations and the deductions of the State; `met`: the owner says each one's conditions are met. */
export function deductionFacts(list: Row[], met: boolean): { donations?: object[]; deductions?: Record<string, unknown> } {
  const donations: object[] = [], out: Record<string, unknown> = {};
  const inside = (k: string, v: Record<string, unknown>) => (out[k] = { ...((out[k] as object | undefined) ?? {}), ...v });
  const push = (o: Record<string, unknown>, k: string, v: object) => ((o[k] ??= []) as object[]).push(v);
  for (const r of list) {
    const x = take(DEDUCTION, r) as Record<string, number & string>;
    const k = String(r.kind_), a = x.dAmount;
    if (k === 'd-donation') donations.push(clean({ entity: x.dEntity, amount: a, previous: x.dLastYear !== undefined || x.dYearBefore !== undefined ? [x.dLastYear ?? 0, x.dYearBefore ?? 0] : undefined, priority: x.dPriority }));
    else if (k === 'd-other-donation') out.otherDonations = a;
    else if (k === 'd-party') out.partyFees = a;
    else if (k === 'd-rent') out.rent = a;
    else if (k === 'd-old-rent') out.oldRent = a;
    else if (k === 'd-mortgage') inside('mortgage', clean({ paid: a, catalanSpecial: x.dCatalan }));
    else if (k === 'd-access') inside('mortgage', { access: a });
    else if (k === 'd-demand') inside('energy', { demand: a });
    else if (k === 'd-consumption') inside('energy', { consumption: a });
    else if (k === 'd-building') inside('energy', clean({ building: a, buildingUsed: x.dUsedBase }));
    else if (k === 'd-electric-car') out.electricVehicle = { price: x.dPrice, subsidies: x.dAid };
    else if (k === 'd-charger') out.charger = a;
    else if (k === 'd-solar') inside('selfConsumption', { own: a });
    else if (k === 'd-solar-building') inside('selfConsumption', { building: a });
    else if (k === 'd-new-company') out.newCompany = a;
    else if (k === 'd-heritage') out.heritage = a;
    else if (k === 'd-foreign') push(out, 'foreign', clean({ kind: String(x.dForeignKind).slice(2), income: x.dForeignIncome, taxPaid: x.dForeignTax, fromActivity: x.dFromActivity }));
    else if (k === 'd-work') out.work = { gross: x.dGross, net: x.dNet };
    else if (k === 'd-ceuta-melilla' || k === 'd-la-palma') out.territory = { place: k.slice(2), activityThere: !!x.dActivityThere, ...clean({ generalThere: x.dGeneralThere, savingsThere: x.dSavingsThere, threeYears: x.dThreeYears }) };
    else if (k === 'd-canarias' || k === 'd-balears') {
      const pending = (x.dPendingAssets as unknown as { dYear: number; dCents: number }[] | undefined ?? []).map((p) => ({ year: p.dYear, amount: p.dCents / 100 }));
      out.islands = clean({
        place: k.slice(2), turnover: x.dIslandTurnover, sector: x.dSector === undefined ? undefined : String(x.dSector).slice(3), otherAid: x.dOtherAid ?? x.dMinimis, reserve: x.dReserve,
        goods: x.dGoods === undefined ? undefined : { net: x.dGoods, ...(x.dMoreStaff ? { moreStaff: true } : {}) },
        fixedAssets: x.dFixedAssets === undefined && !pending.length ? undefined : { ...(x.dFixedAssets === undefined ? {} : { invested: x.dFixedAssets }), smallIslands: !!x.dSmallIslands, ...(pending.length ? { pending } : {}) },
      });
    } else if (k === 'd-investment') inside('investment', { current: a });
    else if (k === 'd-investment-last') inside('investment', { previous: { invested: a, baseLimit: x.dBaseLimit, quotaLimit: x.dQuotaLimit, reduced: !!x.dReduced } });
    else if (k === 'd-rd') inside('incentives', { rd: clean({ expenses: a, averageTwoYears: x.dAverage, staff: x.dStaff, assets: x.dAssets }) });
    else if (k === 'd-innovation') inside('incentives', { innovation: { expenses: a, raised: !!x.dRaised } });
    else if (k === 'd-jobs33') inside('incentives', { disabledJobs33: x.dPersonYears });
    else if (k === 'd-jobs65') inside('incentives', { disabledJobs65: x.dPersonYears });
    else if (k === 'd-film') inside('incentives', { film: { base: a, aid: x.dAid, cost: x.dCost } });
    else if (k === 'd-live') inside('incentives', { liveShows: { costs: a, aid: x.dAid } });
    else {
      const i = (out.incentives ??= {}) as Record<string, unknown>;
      push(i, 'pending', clean({ year: x.dYear, amount: a, research: x.dResearch }));
    }
  }
  if (Object.keys(out).length && !met) throw new FormGap('met');
  return { ...(donations.length ? { donations } : {}), ...(Object.keys(out).length ? { deductions: { confirmed: true, ...out } } : {}) };
}

const maternityChild = (r: Row, i: number) => {
  const x = take(MATERNITY, r) as Record<string, number & string>;
  return clean({
    id: `c${i + 1}`, born: x.mBorn, registered: x.mRegistered, sameDayBirth: x.mTwin, minimumMonths: months(x.mFrom, x.mTo, 'mFrom'),
    qualifying: x.mWork === 'w-alta' ? { altaAtBirth: true } : x.mWork === 'w-unemployed' ? { unemploymentAtBirth: true } : { altaOn: x.mAltaOn, thirtyDaysOn: x.mThirtyOn },
    transferred: x.mTransfer ? { to: String(x.mTransferTo).slice(2), because: String(x.mTransferWhy).slice(2), on: x.mTransferOn } : undefined,
    sharedBy: x.mShared, imvMonths: x.mImvFrom !== undefined ? months(x.mImvFrom, x.mImvTo, 'mImvFrom') : undefined,
    childcare: x.mCareCost !== undefined ? clean({ fullMonths: months(x.mCareFrom, x.mCareTo, 'mCareFrom'), unsubsidisedEur: x.mCareCost, secondCycleMonth: x.mCareSecondCycle }) : undefined,
  });
};
const familyItem = (r: Row, i: number) => {
  const x = take(FAMILY, r) as Record<string, number & string>;
  return clean({
    id: `f${i + 1}`, kind: String(r.kind_).slice(2), months: months(x.mFrom, x.mTo, 'mFrom'), category: x.hCategory === undefined ? undefined : String(x.hCategory).slice(2), extraChildren: x.hExtra, noAlimony: x.hNoAlimony, fullMinimum: x.hFullMinimum,
    spouseIncomeEur: x.hSpouseIncome, spouseNoABDeduction: x.hSpouseNoAB, shares: x.hShares,
    ceded: x.hCeded ? clean({ altaMonths: x.hCededFrom !== undefined ? months(x.hCededFrom, x.hCededTo, 'hCededFrom') : undefined, benefitMonths: x.hCededBenefitFrom !== undefined ? months(x.hCededBenefitFrom, x.hCededBenefitTo, 'hCededBenefitFrom') : undefined, contributionsEur: x.hCededContributions }) : undefined,
  });
};

/** One deduction of the community with its conditions; without one of them ticked it is not sent. */
export function regionalClaim(c: RegionalForm, d: RegionalDeduction): Record<string, unknown> {
  if (d.requires.some((x) => !c.ticks.includes(x.id))) throw new FormGap('regionalTicks');
  const data = Object.fromEntries(Object.entries(take(regionalFields(d), c.data) as Record<string, unknown>).map(([k, v]) => (k === 'g_sharePct' ? ['share', (v as number) / 100] : [k.slice(2), k === 'g_category' ? String(v).slice(2) : v])).filter(([, v]) => v !== false));
  const fields = unitFields(d);
  const units = c.units.map((u) => {
    const x = Object.entries(take(fields, u) as Record<string, unknown>);
    const parts = Object.fromEntries(x.filter(([k]) => k.startsWith(PART)).map(([k, v]) => [k.slice(2), v]));
    const options = x.filter(([k, v]) => k.startsWith('o_') && v).map(([k]) => k.slice(2));
    const own = Object.fromEntries(x.filter(([k, v]) => k.startsWith('g_') && v !== false).map(([k, v]) => (k === 'g_sharePct' ? ['share', (v as number) / 100] : [k.slice(2), v])));
    return { ...own, ...(d.inputs.unit.includes('parts') ? { parts } : {}), ...(options.length ? { options } : {}) };
  });
  const carries = d.inputs.claim.includes('carried') || c.carried.length > 0;
  return {
    id: c.id, confirmed: c.ticks, ...data, ...(c.options.length ? { options: c.options } : {}), ...(units.length ? { units } : {}),
    ...(carries ? { carried: c.carried.map((r) => take(CARRIED, r) as Record<string, unknown>).map((x) => ({ year: x.dYear, amountEur: x.dAmount })) } : {}),
  };
}

/** The profile's facts for the tax service, with what this form says in place of what was said before about the same. */
export function familyFacts(f: FamilyForm, base: Record<string, unknown>, catalogue: RegionalDeduction[] | undefined): Record<string, unknown> {
  const own = (age: string, disability: string, assistance: boolean, k: string) => clean({ age: whole(age, k), disability: Number(disability) || undefined, assistance: disability === '33' && assistance ? true : undefined });
  const cents = (s: string, k: string) => {
    if (!typed(s)) throw new FormGap(k);
    return Math.round(signed(s, k) * 100);
  };
  if (!f.joint) throw new FormGap('foJoint');
  if (f.joint !== 'individual' && !f.unit) throw new FormGap('unit');
  const mine = deductionFacts(f.deductions, f.met), theirs = f.joint === 'biparental' ? deductionFacts(f.spDeductions, f.met) : {};
  const spReductions = f.joint === 'biparental' ? reductionFacts(f.spReductions, f.spNetWork) : undefined;
  const joint = f.joint === 'individual'
    ? { mode: 'individual' }
    : f.joint === 'monoparental'
      ? { mode: 'monoparental', unit: true, livesWithOtherParent: f.livesWithOtherParent }
      : { mode: 'biparental', unit: true, spouse: { ...own(f.spAge, f.spDisability, f.spAssistance, 'spAge'), general: euros(f.spIncome, 'spIncome'), savings: { yieldsCents: cents(f.spYields, 'spYields'), gainsCents: cents(f.spGains, 'spGains') }, ...(spReductions ? { reductions: spReductions } : {}), ...theirs } };
  const household = {
    you: own(f.age, f.disability, f.assistance, 'age'),
    // Always both lists, even empty: in Ceuta and Melilla the service needs to be told that there is nobody.
    descendants: f.children.map((r) => person(r, CHILD)),
    ascendants: f.parents.map((r) => person(r, PARENT)),
    joint,
  };
  const state = f.maternity.length || f.family.length;
  if (state && !f.withoutActivity) throw new FormGap('withoutActivity');
  const stateDeductions = state
    ? {
        withoutActivity: f.withoutActivity,
        ...(f.maternity.length ? { maternity: { children: f.maternity.map(maternityChild), ...(typed(f.maternityAdvance) ? { advanceReceivedEur: euros(f.maternityAdvance, 'maternityAdvance') } : {}) } } : {}),
        ...(f.family.length
          ? {
              family: clean({
                items: f.family.map(familyItem),
                altaMonths: typed(f.altaFrom) ? months(f.altaFrom, f.altaTo, 'altaFrom') : undefined,
                benefitMonths: typed(f.famBenefitFrom) ? months(f.famBenefitFrom, f.famBenefitTo, 'famBenefitFrom') : undefined,
                contributionsEur: typed(f.contributions) ? euros(f.contributions, 'contributions') : undefined,
                advanceReceivedEur: typed(f.familyAdvance) ? euros(f.familyAdvance, 'familyAdvance') : undefined,
              }),
            }
          : {}),
      }
    : undefined;
  const claims = f.regional.map((c) => {
    const d = catalogue?.find((x) => x.id === c.id);
    if (!d) throw new FormGap('regionalGone');
    return { d, claim: regionalClaim(c, d) };
  });
  const asks = (k: string) => claims.some((c) => c.d.inputs.household.includes(k));
  const reductions = reductionFacts(f.reductions, f.netWork);
  const { reductions: _r, deductions: _d, childMaintenance: _c, irregular: _i, artistic: _a, stateDeductions: _s, regionalDeductions: _g, savings: before, ...es } = (base.es as Record<string, unknown> | undefined) ?? {};
  // The crypto ledger, if there is one, stays: what is typed here is the savings income outside it.
  const ledger = (before as { ledger?: unknown } | undefined)?.ledger;
  const { donations: _o, ...rest } = base;
  // Asked even when there is none: with other income, or savings, the activity owes more.
  const rentas = euros(f.rentas, 'rentas');
  return {
    ...rest,
    household,
    otherIncome: { general: euros(f.otherIncome, 'otherIncome'), rentas, ...(rentas > 0 ? { wages: euros(f.wages, 'wagesOf'), art20: euros(f.art20, 'art20') } : {}) },
    ...(mine.donations ? { donations: mine.donations } : {}),
    es: {
      ...es,
      savings: { ...(ledger ? { ledger } : {}), yieldsCents: cents(f.savingsYields, 'savingsYields'), gainsCents: cents(f.savingsGains, 'savingsGains') },
      ...(reductions ? { reductions } : {}),
      // Both lists are sent even when empty: the owner has seen them and claims nothing else.
      deductions: mine.deductions ?? { confirmed: true },
      ...(catalogue ? { regionalDeductions: { ...(asks('familyBaseEur') ? { familyOthersEur: euros(f.othersBases, 'othersBases') } : {}), ...(asks('familyMembers') ? { familyMembers: whole(f.members, 'members') } : {}), claims: claims.map((c) => c.claim) } } : {}),
      ...(typed(f.childMaintenance) ? { childMaintenance: euros(f.childMaintenance, 'childMaintenance') } : {}),
      ...(typed(f.irregular) ? { irregular: euros(f.irregular, 'irregular') } : {}),
      ...(typed(f.artistic) ? { artistic: { net: signed(f.artistic, 'artistic'), previous: [signed(f.artistic1, 'artistic1'), signed(f.artistic2, 'artistic2'), signed(f.artistic3, 'artistic3')] } } : {}),
      ...(stateDeductions ? { stateDeductions } : {}),
    },
  };
}

/** What the profile already says, for the fields nobody has typed here yet. */
export function startFamily(f: FamilyForm, base: Record<string, unknown>): FamilyForm {
  const facts = (x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
  const h = facts(base.household), o = facts(base.otherIncome), s = facts(facts(base.es).savings);
  const text = (v: unknown, per = 1) => (typeof v === 'number' ? String(v / per).replace('.', ',') : '');
  const known: Partial<FamilyForm> = {
    age: text(facts(h.you).age), otherIncome: text(o.general), rentas: text(o.rentas), wages: text(o.wages), art20: text(o.art20), savingsYields: text(s.yieldsCents, 100), savingsGains: text(s.gainsCents, 100),
    joint: facts(h.joint).mode === 'individual' ? 'individual' : '',
  };
  return { ...f, ...Object.fromEntries(Object.entries(known).filter(([k, v]) => v && !f[k as keyof FamilyForm])) };
}

const key = (vault: string) => `kyros.family.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadFamily(vault: string): FamilyForm {
  try {
    return { ...emptyFamily(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<FamilyForm>) };
  } catch {
    return emptyFamily();
  }
}
export function saveFamily(vault: string, f: FamilyForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
