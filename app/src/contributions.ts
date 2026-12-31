/**
 * What the owner writes about the year's Social Security contributions in Spain (RETA), and how it is sent to the tax
 * service. Nothing is worked out here: the months, the regularisation and the reserve are the service's answer.
 */
import { emptyYear, FormGap, send, toCents, type Field, type Row } from './quarters';

export interface ContributionsForm {
  alta: string;
  baja: string;
  reduced: boolean;
  second: boolean;
  long: boolean;
  monthly: string;
  as: 'individual' | 'company' | 'family';
  companyIncome: string;
  bases: Row[];
  bonuses: Row[];
  noBonus: boolean;
  benefits: Row[];
  retirement: 'none' | 'active' | 'age';
  retirementFrom: string;
  employed: boolean;
  employeeCommon: string;
  itElsewhere: boolean;
  lateUntil: string;
  base2022: string;
}

export const emptyContributions = (): ContributionsForm => ({
  alta: '', baja: '', reduced: false, second: false, long: false, monthly: '', as: 'individual', companyIncome: '', bases: [], bonuses: [], noBonus: false, benefits: [],
  retirement: 'none', retirementFrom: '', employed: false, employeeCommon: '', itElsewhere: false, lateUntil: '', base2022: '',
});

const is = (...v: string[]) => (r: Row) => v.includes(String(r.kind ?? ''));
export const BASE: Field[] = [
  { k: 'baseFrom', type: 'date' },
  { k: 'base', type: 'money' },
];
export const BONUS: Field[] = [
  { k: 'kind', type: 'choice', options: ['birth', 'back-to-work', 'conciliation', 'illness', 'family', 'ceuta-melilla', 'before-2023'] },
  { k: 'bonusFrom', type: 'date' },
  { k: 'bonusTo', type: 'date', when: is('birth', 'illness') },
  { k: 'averageBase', type: 'money', when: is('birth', 'back-to-work', 'conciliation', 'illness') },
  { k: 'partTime', type: 'flag', when: is('conciliation') },
  { k: 'smallTown', type: 'flag', when: is('before-2023') },
];
export const BENEFIT: Field[] = [
  { k: 'benefitFrom', type: 'date' },
  { k: 'benefitTo', type: 'date' },
];

const NAMES: Record<string, string> = { baseFrom: 'from', bonusFrom: 'from', bonusTo: 'to', benefitFrom: 'from', benefitTo: 'to' };
const rows = (fields: Field[], list: Row[]) =>
  list.map((r) => Object.fromEntries(Object.entries(send(fields, r, emptyYear())).map(([k, v]) => [NAMES[k] ?? k, k === 'base' || k === 'averageBase' ? (v as number) / 100 : v === 'back-to-work' ? 'return' : v])));
const euros = (s: string, field: string): number => {
  const c = toCents(s);
  if (c === undefined || c < 0) throw new FormGap(field);
  return c / 100;
};
const day = (s: string, field: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new FormGap(field);
  return s;
};

/** The profile's facts for the tax service, with `es.reta` in place of what was said before about the contributions. */
export function contributionFacts(f: ContributionsForm, base: Record<string, unknown>): Record<string, unknown> {
  const year = String(base.year ?? new Date().getFullYear());
  const reta: Record<string, unknown> = {};
  if (f.alta.startsWith(year)) reta.from = day(f.alta, 'alta');
  if (f.baja) reta.to = day(f.baja, 'baja');
  // The amount of the reduced fee is published up to 2025: from then on it is the one of the receipt.
  if (f.reduced) reta.reduced = { alta: day(f.alta, 'alta'), ...(f.second ? { second: true } : {}), ...(f.long ? { long: true } : {}), ...(f.monthly.trim() || Number(year) >= 2026 ? { monthly: euros(f.monthly, 'monthly') } : {}) };
  if (f.as !== 'individual') reta.as = f.as;
  if (f.as === 'company') reta.companyIncome = euros(f.companyIncome, 'companyIncome');
  if (f.bases.length) reta.bases = rows(BASE, f.bases);
  if (f.bonuses.length) reta.bonuses = rows(BONUS, f.bonuses);
  if (f.benefits.length) reta.benefits = rows(BENEFIT, f.benefits);
  if (f.retirement !== 'none') reta.retirement = { kind: f.retirement, from: day(f.retirementFrom, 'retirementFrom') };
  if (f.employed) reta.pluriactivity = { employeeCommon: euros(f.employeeCommon, 'employeeCommon'), ...(f.itElsewhere ? { itElsewhere: true } : {}) };
  if (f.lateUntil) reta.lateUntil = day(f.lateUntil, 'lateUntil');
  if (f.base2022.trim() && f.bases.length) reta.base2022 = euros(f.base2022, 'base2022');
  const { bonuses: _b, reta: _r, ...es } = (base.es as Record<string, unknown> | undefined) ?? {};
  return { ...base, es: { ...es, reta, ...(f.noBonus && !f.bonuses.length ? { bonuses: 'none' } : {}) } };
}

const key = (vault: string) => `kyros.contributions.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadContributions(vault: string): ContributionsForm {
  try {
    return { ...emptyContributions(), ...(JSON.parse(localStorage.getItem(key(vault)) ?? '{}') as Partial<ContributionsForm>) };
  } catch {
    return emptyContributions();
  }
}
export function saveContributions(vault: string, f: ContributionsForm): void {
  try {
    localStorage.setItem(key(vault), JSON.stringify(f));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}
