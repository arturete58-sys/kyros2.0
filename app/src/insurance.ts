/**
 * What the owner writes about their insurance in Germany (health, care, pension, Künstlersozialkasse), and how it is sent
 * to the tax service. Nothing is worked out here: who is insured compulsorily and every contribution are its answer.
 */
import { FormGap, toCents, type Field, type Row } from './quarters';

export interface Fund { name: string; addOnBps: number; asOf: string }
export interface InsuranceForm {
  work: string;
  employee: string;
  oneClient: string;
  pensionExempt: boolean;
  pensioner: boolean;
  /** How the pension contribution is set, when it is compulsory; or a voluntary one. */
  pensionBase: string;
  startYear: string;
  assessedIncome: string;
  assessedYear: string;
  acceptedIncome: string;
  pensionPaid: string;
  /** Künstlersozialkasse: the income reported, and what it does not cover. */
  reported: Row[];
  kskHealthExempt: boolean;
  health: string;
  fund: Fund | null;
  addOn: string;
  addOnChanges: Row[];
  sickPay: boolean;
  premium: string;
  basicPremium: string;
  carePremium: string;
  subsidy: string;
  /** Joint assessment: the spouse's insurance. */
  spouseHealth: string;
  spouseHealthIncome: string;
  kidsCommon: string;
  kidsCommonFamily: string;
  kidsSpouse: string;
  kidsSpouseFamily: string;
  careParent: boolean;
}
export const emptyInsurance = (): InsuranceForm => ({
  work: '', employee: '', oneClient: '', pensionExempt: false, pensioner: false, pensionBase: '', startYear: '', assessedIncome: '', assessedYear: '', acceptedIncome: '', pensionPaid: '', reported: [], kskHealthExempt: false,
  health: '', fund: null, addOn: '', addOnChanges: [], sickPay: false, premium: '', basicPremium: '', carePremium: '', subsidy: '', spouseHealth: '', spouseHealthIncome: '', kidsCommon: '', kidsCommonFamily: '', kidsSpouse: '', kidsSpouseFamily: '', careParent: false,
});

export const WORK = ['other', 'teacher', 'carer', 'midwife', 'registered-craft', 'artist', 'homeworker', 'sea-pilot', 'coastal-skipper'];
/** Those whose duty depends on having no employee, and on having one client. */
export const asksEmployee = (w: string) => ['other', 'teacher', 'carer'].includes(w);
export const REPORTED: Field[] = [{ k: 'fromMonth', type: 'int' }, { k: 'reportedIncome', type: 'money' }];
export const CHANGES: Field[] = [{ k: 'fromMonth', type: 'int' }, { k: 'newAddOn', type: 'money' }];

const amount = (v: unknown, field: string): number => {
  const c = toCents(String(v ?? ''));
  if (c === undefined || c < 0) throw new FormGap(field);
  return c / 100;
};
const whole = (v: unknown, field: string): number => {
  if (!/^\d{1,4}$/.test(String(v ?? '').trim())) throw new FormGap(field);
  return Number(v);
};
/** A percentage as typed, in the basis points the service takes. */
const bps = (v: unknown, field: string) => Math.round(amount(v, field) * 100);

/** The profile's facts for the tax service, with the insurance in place of what was said before about it. */
export function insuranceFacts(f: InsuranceForm, base: Record<string, unknown>): Record<string, unknown> {
  const { health: _h, pension: _p, pensionDuty: _d, ksk: _k, ...de } = (base.de as Record<string, unknown> | undefined) ?? {};
  if (!f.work) throw new FormGap('insuredWork');
  if (!f.health) throw new FormGap('healthKind');
  const said = (k: 'employee' | 'oneClient') => (f[k] ? { [k]: f[k] === 'yes' } : {});
  de.pensionDuty = { work: f.work, ...(asksEmployee(f.work) ? said('employee') : {}), ...(f.work === 'other' ? said('oneClient') : {}), ...(f.pensionExempt && f.work !== 'artist' ? { exempt: true } : {}), ...(f.pensioner ? { pensioner: true } : {}) };
  const ksk = f.work === 'artist';
  if (ksk) {
    if (!f.reported.length) throw new FormGap('reportedIncome');
    de.ksk = { reported: f.reported.map((r) => ({ from: whole(r.fromMonth, 'fromMonth'), income: amount(r.reportedIncome, 'reportedIncome') })), ...(f.kskHealthExempt ? { healthExempt: true } : {}), ...(f.pensioner || f.pensionExempt ? { pensionExempt: true } : {}) };
  } else if (f.pensionBase === 'voluntary') de.pension = { kind: 'voluntary', amount: amount(f.pensionPaid, 'pensionPaid') };
  else if (f.pensionBase)
    de.pension = {
      kind: 'compulsory',
      base: f.pensionBase === 'assessed' || f.pensionBase === 'accepted' ? 'income' : f.pensionBase,
      ...(f.pensionBase === 'starter' ? { startYear: whole(f.startYear, 'startYear') } : {}),
      ...(f.pensionBase === 'assessed' ? { assessed: { income: amount(f.assessedIncome, 'assessedIncome'), year: whole(f.assessedYear, 'assessedYear') } } : {}),
      ...(f.pensionBase === 'accepted' ? { accepted: amount(f.acceptedIncome, 'acceptedIncome') } : {}),
      ...(f.pensionBase === 'billed' ? { amount: amount(f.pensionPaid, 'pensionPaid') } : {}),
    };
  const subsidy = ksk && f.kskHealthExempt && f.subsidy.trim() ? { subsidy: amount(f.subsidy, 'subsidy') } : {};
  if (f.health === 'statutory')
    de.health = {
      kind: 'statutory',
      // The list gives the rate of its own date: with changes in the year, the one of January is typed.
      ...(f.fund && !f.addOnChanges.length ? { fund: f.fund.name } : { addOnBps: bps(f.addOn, 'addOn') }),
      ...(f.addOnChanges.length ? { addOnChanges: f.addOnChanges.map((r) => ({ from: whole(r.fromMonth, 'fromMonth'), addOnBps: bps(r.newAddOn, 'newAddOn') })) } : {}),
      ...(f.sickPay && (!ksk || f.kskHealthExempt) ? { sickPay: true } : {}),
      ...subsidy,
    };
  else if (f.health === 'private')
    de.health = { kind: 'private', premium: amount(f.premium, 'premium'), ...(f.basicPremium.trim() ? { basic: amount(f.basicPremium, 'basicPremium') } : {}), ...(f.carePremium.trim() ? { care: amount(f.carePremium, 'carePremium') } : {}), ...subsidy };
  else de.health = { kind: 'employee' };

  const h = (base.household as Record<string, unknown> | undefined) ?? {};
  const { careParent: _c, spouse: s, partner: w, ...home } = h;
  const joint = s !== undefined;
  let spouse = (joint ? s : w && w !== 'none' ? w : undefined) as Record<string, unknown> | undefined;
  if (spouse && f.spouseHealth) {
    const { health: _a, healthIncome: _b, healthChildren: _g, ...rest } = spouse;
    const kids = { common: f.kidsCommon, commonFamily: f.kidsCommonFamily, own: f.kidsSpouse, ownFamily: f.kidsSpouseFamily };
    spouse = { ...rest, health: f.spouseHealth, ...(f.spouseHealth === 'private' ? { healthIncome: amount(f.spouseHealthIncome, 'spouseHealthIncome'), healthChildren: Object.fromEntries(Object.entries(kids).filter(([, v]) => v.trim()).map(([k, v]) => [k, whole(v, 'kidsCommon')])) } : {}) };
  }
  return { ...base, de, household: { ...home, ...(f.careParent ? { careParent: true } : {}), ...(joint ? { spouse } : w !== undefined ? { partner: spouse ?? 'none' } : {}) } };
}

const key = (vault: string) => `kyros.insurance.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadInsurance(vault: string): InsuranceForm {
  try {
    return { ...emptyInsurance(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<InsuranceForm>) };
  } catch {
    return emptyInsurance();
  }
}
export function saveInsurance(vault: string, f: InsuranceForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
