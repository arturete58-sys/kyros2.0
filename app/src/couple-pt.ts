/**
 * Portugal, a couple: what each of the two earns and spends, once and by person, so that the tax service works out the
 * joint return and the two separate ones. Nothing is worked out here.
 */
import { emptyYear, FormGap, send, type Field, type Row } from './quarters';

export interface CoupleForm { me: Row; partner: Row; kids: Row }
export const emptyCouple = (): CoupleForm => ({ me: {}, partner: {}, kids: {} });
const EXPENSES: Field[] = ['ptGeneral', 'ptHealth', 'ptEducation', 'ptInvoiceVat'].map((k): Field => ({ k, type: 'money', optional: true }));
/** What only adults pay; the question itself says what the law asks for. */
const ADULT: Field[] = ['ptRent', 'ptInterest', 'ptAlimony', 'ptCareHome', 'ptDomestic'].map((k): Field => ({ k, type: 'money', optional: true }));
const INCOME: Field[] = ['ptGross', 'ptGrossWork', 'ptSpecific', 'ptLiberatory'].map((k): Field => ({ k, type: 'money' }));
const AGES: Field = { k: 'ptAges', type: 'text', optional: true };
const some = (r: Row) => String(r.ptAges ?? '').trim() !== '';
export const COUPLE_FIELDS: Record<keyof CoupleForm, Field[]> = {
  me: [...INCOME, ...EXPENSES, ...ADULT],
  partner: [...INCOME, ...EXPENSES, ...ADULT],
  kids: [AGES, { k: 'ptKidsNoIncome', type: 'flag', when: some }, { k: 'ptKidsIncome', type: 'money', optional: true, when: (r) => some(r) && r.ptKidsNoIncome !== 'yes' }, ...EXPENSES.map((f): Field => ({ ...f, when: some }))],
};

type Read = Record<string, number | string | boolean | undefined>;
export function coupleFacts(f: CoupleForm, base: Record<string, unknown>): Record<string, unknown> {
  const pt = base.pt as Record<string, unknown> | undefined;
  if (!pt) throw new FormGap('yCountry');
  const read = (who: keyof CoupleForm) => send(COUPLE_FIELDS[who], f[who], emptyYear()) as Read;
  const me = read('me'), partner = read('partner'), kids = read('kids');
  const eur = (r: Read, k: string) => Number(r[k] ?? 0) / 100;
  for (const r of [me, partner]) if (Number(r.ptGrossWork) > Number(r.ptGross)) throw new FormGap('ptGrossWork');
  const ages = String(kids.ptAges ?? '').split(/[,;\s]+/).filter(Boolean).map(Number);
  if (ages.some((a) => !Number.isInteger(a) || a < 0 || a > 120)) throw new FormGap('ptAges');
  const young = eur(kids, 'ptKidsIncome');
  if (ages.length && !kids.ptKidsNoIncome && !young) throw new FormGap('ptKidsNoIncome');
  // What the IRS Jovem already exempts of the owner's other income is not part of what is taxed.
  const jovem = pt.irsJovem as { otherExempt?: number } | false | undefined;
  const taxable = (r: Read, exempt = 0) => {
    const c = Number(r.ptGross) - Number(r.ptSpecific) - Math.round(exempt * 100);
    if (c < 0) throw new FormGap('ptSpecific');
    return c / 100;
  };
  const mine = taxable(me, jovem ? jovem.otherExempt : 0), theirs = taxable(partner);
  const spent = (r: Read) => Object.fromEntries(([['general', 'ptGeneral'], ['health', 'ptHealth'], ['education', 'ptEducation'], ['invoiceVat', 'ptInvoiceVat'], ['rent', 'ptRent'], ['housingInterest', 'ptInterest'], ['alimony', 'ptAlimony'], ['careHome', 'ptCareHome'], ['domestic', 'ptDomestic']] as const).filter(([, k]) => r[k] !== undefined).map(([n, k]) => [n, eur(r, k)]));
  const joint = (pt.household as { joint?: boolean } | undefined)?.joint === true;
  return {
    ...base,
    pt: {
      ...pt,
      household: {
        joint, rentQualifies: true, housingInterestQualifies: true, alimonyQualifies: true, careHomeQualifies: true, otherTaxable: Math.round((mine + (joint ? theirs + young : 0)) * 100 + (joint ? 0 : Math.round(young * 100) / 2)) / 100, dependants: ages.map((a) => ({ ageAtYearEnd: a })),
        compare: {
          holderOtherTaxable: mine, spouseTaxable: theirs, current: joint ? 'joint' : 'separate', expenses: { holder: spent(me), spouse: spent(partner), dependants: spent(kids) },
          ...(young ? { dependantsTaxable: young } : { minimo: { spouseGross: eur(partner, 'ptGross'), spouseQualifyingGross: eur(partner, 'ptGrossWork'), spouseSpecificDeductions: eur(partner, 'ptSpecific'), spouseLiberatoryIncome: eur(partner, 'ptLiberatory'), holderLiberatoryIncome: eur(me, 'ptLiberatory'), dependantsWithoutIncome: true } }),
        },
      },
      // The mínimo de existência counts the children's income too, and the service does not work the two out together.
      minimo: young ? undefined : { otherGross: eur(me, 'ptGross'), otherQualifyingGross: eur(me, 'ptGrossWork'), otherSpecificDeductions: eur(me, 'ptSpecific'), liberatoryIncome: eur(me, 'ptLiberatory') + (joint ? eur(partner, 'ptLiberatory') : 0), ...(joint ? { householdOtherGross: eur(partner, 'ptGross') } : {}) },
    },
  };
}

const key = (vault: string) => `kyros.couple.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadCouple(vault: string): CoupleForm {
  try {
    return { ...emptyCouple(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<CoupleForm>) };
  } catch {
    return emptyCouple();
  }
}
export function saveCouple(vault: string, f: CoupleForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
