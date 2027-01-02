/** Tax residence, and the income tax of non-residents, as the owner writes them. */
import { FormGap, type Field, type Row } from './quarters';
import { facts, is, on, without, type Facts } from './sheet';
import { getLang } from './i18n';
import { FORAL } from './foral';

const CODES = 'AD AE AL AM AR AT AU AZ BA BB BD BE BG BO BR BY CA CH CL CN CO CR CU CV CY CZ DE DK DO DZ EC EE EG FI FR GB GE GR GT HK HN HR HU ID IE IL IN IR IS IT JM JP KG KR KW KZ LT LU LV MA MD MK MT MX MY NG NI NL NO NZ OM PA PE PH PK PL PT PY QA RO RS RU SA SE SG SI SK SN SV TH TJ TM TN TR TT TW UA US UY UZ VE VN ZA'.split(' ');
const countries = () => {
  const n = new Intl.DisplayNames([getLang()], { type: 'region' });
  const names = Object.fromEntries(CODES.map((c) => [c, n.of(c) ?? c]));
  return { options: ['unsaid', ...CODES.sort((a, b) => names[a].localeCompare(names[b]))], names: { unsaid: '—', ...names } };
};
const country = (): Field => ({ k: 'rCountry', to: 'country', type: 'choice', ...countries() });
const residence = is('rAbout', 'ra-residence'), abroad = (r: Row) => !residence(r);
const sides = ['rs-unsaid', 'rs-spain', 'rs-other', 'rs-both', 'rs-neither'];
export const ABOUT: Field[] = [{ k: 'rAbout', type: 'choice', options: ['ra-residence', 'ra-non-resident'] }];
export const RESIDENCE = (): Field[] => [
  { k: 'rDays', to: 'days', type: 'int' },
  { k: 'rAbsences', to: 'absences', type: 'int', optional: true },
  { k: 'rCultural', to: 'culturalDays', type: 'int', optional: true },
  { k: 'rInterests', to: 'mainInterests', type: 'choice', prefix: 'rs-', options: ['rs-spain', 'rs-abroad', 'rs-unclear'] },
  { k: 'rFamily', to: 'familyInSpain', type: 'flag' },
  { k: 'rRebutted', to: 'rebutted', type: 'flag', when: on('rFamily') },
  country(),
  { k: 'rCertificate', to: 'certificate', type: 'flag' },
  { k: 'rSpanish', to: 'spanish', type: 'flag' },
  { k: 'rHaven', to: 'movedToHaven', type: 'int', optional: true, when: on('rSpanish') },
  { k: 'rPosted', to: 'posted', type: 'choice', prefix: 'rp-', options: ['rp-unsaid', 'rp-spanish-abroad', 'rp-foreign-in-spain'] },
];
/** Two states hold it as theirs: what the treaty looks at, in its order. */
export const TIE: Field[] = [
  { k: 'rHome', to: 'tieBreak.home', type: 'choice', prefix: 'rs-', options: sides },
  { k: 'rVital', to: 'tieBreak.vitalInterests', type: 'choice', prefix: 'rs-', options: ['rs-unsaid', 'rs-spain', 'rs-other', 'rs-unclear'] },
  { k: 'rAbode', to: 'tieBreak.abode', type: 'choice', prefix: 'rs-', options: sides },
  { k: 'rNationality', to: 'tieBreak.nationality', type: 'choice', prefix: 'rs-', options: sides },
];
const office = on('nOffice');
/** An establishment in Navarra or a Basque territory follows the Corporate Tax of the place: its size, and one payment in October. */
export const NON_RESIDENT = (region = ''): Field[] => [
  country(),
  { k: 'rCertificate', to: 'certificate', type: 'flag', always: true },
  { k: 'nKind', to: 'kind', type: 'choice', prefix: 'nk-', options: ['nk-professional', 'nk-business', 'nk-artist'] },
  { k: 'nDays', to: 'daysInSpain', type: 'int', optional: true },
  { k: 'nSocial', to: 'social', type: 'choice', prefix: 'ns-', options: ['ns-elsewhere', 'ns-spain'] },
  { k: 'nVat', type: 'choice', options: ['nv-reverse', 'nv-charged'] },
  { k: 'nOffice', type: 'flag' },
  {
    k: 'nIncome', to: 'income', type: 'rows', when: (r) => !office(r),
    rows: [
      { k: 'iQuarter', to: 'quarter', type: 'choice', prefix: 'iq-', options: ['iq-1', 'iq-2', 'iq-3', 'iq-4'] },
      { k: 'nPayer', to: 'payer', type: 'text', optional: true },
      { k: 'nRevenue', to: 'revenue', type: 'money' },
      { k: 'nWorkIn', to: 'workIn', type: 'choice', prefix: 'rs-', options: ['rs-spain', 'rs-abroad'] },
      { k: 'nUsedPct', to: 'usedInSpainPct', type: 'money', when: is('nWorkIn', 'rs-abroad') },
      { k: 'nNature', to: 'nature', type: 'choice', prefix: 'nn-', options: ['nn-unsaid', 'nn-technical', 'nn-services', 'nn-goods'] },
      { k: 'nPayerInSpain', to: 'payerInSpain', type: 'flag', always: true },
      { k: 'nWithholds', to: 'payerWithholds', type: 'flag', always: true },
      { k: 'nWithheld', to: 'withheld', type: 'money', optional: true },
      { k: 'nStaff', to: 'staff', type: 'money', optional: true },
      { k: 'nMaterials', to: 'materials', type: 'money', optional: true },
      { k: 'nSupplies', to: 'supplies', type: 'money', optional: true },
      { k: 'nOther', to: 'otherExpenses', type: 'money', optional: true },
    ],
  },
  { k: 'nOfficeRevenue', to: 'establishment.revenue', type: 'four', when: office },
  { k: 'nOfficeExpenses', to: 'establishment.expenses', type: 'four', when: office },
  { k: 'nOfficeWithheld', to: 'establishment.withheld', type: 'four', optional: true, when: office },
  { k: 'nLosses', to: 'establishment.priorLosses', type: 'money', optional: true, when: office },
  ...(FORAL.includes(region) ? ([
    { k: 'nSize', to: 'establishment.size', type: 'choice', prefix: 'nz-', options: ['nz-unsaid', 'nz-micro', 'nz-small'], when: office },
    { k: region === 'NC' ? 'nLastTax' : 'nLastBase', to: 'establishment.lastPeriod.amount', type: 'money', optional: true, when: office },
    { k: 'nLastWithheld', to: 'establishment.lastPeriod.withheld', type: 'money', optional: true, when: (r) => office(r) && !!String(r[region === 'NC' ? 'nLastTax' : 'nLastBase'] ?? '').trim() },
  ] as Field[]) : ([
    { k: 'nTaxApril', to: 'last.0', type: 'money', optional: true, when: office },
    { k: 'nTaxOctober', to: 'last.1', type: 'money', optional: true, when: office },
    { k: 'nTaxDecember', to: 'last.2', type: 'money', optional: true, when: office },
  ] as Field[])),
];
export const isResidence = residence;
export const isNonResident = abroad;

const sum = (xs: number[]) => Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100;
export function residenceFacts(r: Row, base: Facts): Facts {
  const year = base.year ?? new Date().getFullYear();
  if (residence(r)) return { year, ...facts([...RESIDENCE(), ...TIE], r) };
  const x = facts(NON_RESIDENT(String(base.region ?? '')), r);
  const { nVat, nOffice, last, ...n } = x as Facts & { income?: { revenue: number; withheld?: number }[]; establishment?: { revenue: number[]; withheld?: number[]; lastTax?: number[] }; last?: Record<string, number> };
  if (n.country === undefined) throw new FormGap('rCountry');
  if (nOffice && last) n.establishment!.lastTax = [0, 1, 2].map((i) => last[i] ?? 0);
  const revenue = sum(n.income ? n.income.map((i) => i.revenue) : n.establishment!.revenue);
  const withheld = sum(n.income ? n.income.map((i) => i.withheld ?? 0) : n.establishment!.withheld ?? []);
  // Nothing of the residents' income tax goes with it: no family, no regime, no instalments of the 130 or the 131.
  const { es, ...rest } = without(base, ['expenses', 'regime', 'household', 'otherIncome', 'donations', 'socialBase', 'withheld', 'incomeBook', 'expenseBook', ...(nVat === 'nv-reverse' ? ['preset', 'presetId'] : [])], ['prepayment', 'foral', 'objective', 'artistic', 'reductions', 'deductions', 'regionalDeductions', 'stateDeductions', 'savings', 'childMaintenance', 'irregular', 'nonResident', 'bonuses', 'reta']);
  return { ...rest, year, revenue, ...(withheld ? { withheld } : {}), ...(nVat === 'nv-reverse' ? { presetId: 'no-vat' } : {}), es: { ...es, nonResident: n } };
}
