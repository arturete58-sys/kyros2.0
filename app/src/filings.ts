/** The other returns of the year in Spain (347, 349, 390, 111, 190, 115 and 180) and the books: what the owner writes about them. */
import type { Field, Row } from './quarters';
import { facts, type Facts } from './sheet';

const VAT = ['general', 'simplified', 'farming', 'surcharge', 'urban-rent', 'exempt'];
const quarter: Field = { k: 'iQuarter', to: 'quarter', type: 'choice', prefix: 'iq-', options: ['iq-1', 'iq-2', 'iq-3', 'iq-4'] };
const paid: Field[] = [quarter, { k: 'iParty', to: 'party', type: 'text' }, { k: 'iPaid', to: 'paid', type: 'money' }, { k: 'iWithheld', to: 'withheld', type: 'money' }];
export const ABOUT: Field[] = [
  { k: 'iIncomeTax', to: 'incomeTax', type: 'choice', prefix: 'ii-', options: ['ii-simplified', 'ii-normal', 'ii-objective'] },
  { k: 'iActivity', to: 'activity', type: 'choice', prefix: 'ia-', options: ['ia-professional', 'ia-commercial', 'ia-non-commercial'] },
  { k: 'iDepreciates', to: 'depreciates', type: 'flag', when: (r) => r.iIncomeTax === 'ii-objective' },
  { k: 'iOnTurnover', to: 'onTurnover', type: 'flag', when: (r) => r.iIncomeTax === 'ii-objective' },
  { k: 'iCash', to: 'cashAccounting', type: 'flag' },
  { k: 'iSii', to: 'sii', type: 'flag' },
  { k: 'iLeft', to: 'leftBeforeLastQuarter', type: 'flag' },
  { k: 'iAnnual', to: 'annualVatReturn', type: 'flag' },
];
/** The annual VAT return exists from 2027. */
export const about = (base: Facts) => ABOUT.filter((f) => f.k !== 'iAnnual' || Number(base.year ?? new Date().getFullYear()) >= 2027);
/** Every scheme of the VAT its activities are in: one or several. */
export const SCHEMES: Field[] = VAT.map((v) => ({ k: `iv_${v.replace('-', '_')}`, to: `schemes.${v}`, type: 'flag' }));
export const PARTIES: Field[] = [
  {
    k: 'iParties', to: 'parties', type: 'rows', optional: true,
    rows: [
      { k: 'iId', to: 'id', type: 'text' },
      { k: 'iSales', to: 'sales', type: 'four', optional: true },
      { k: 'iPurchases', to: 'purchases', type: 'four', optional: true },
      { k: 'iSalesByCash', to: 'salesByCash', type: 'money', optional: true },
      { k: 'iPurchasesByCash', to: 'purchasesByCash', type: 'money', optional: true },
      { k: 'iInCash', to: 'cash', type: 'money', optional: true },
      { k: 'iElsewhere', to: 'elsewhere', type: 'flag' },
    ],
  },
];
export const ABROAD: Field[] = [
  { k: 'iEuBefore', to: 'euBefore', type: 'four', optional: true },
  {
    k: 'iEu', to: 'eu', type: 'rows', optional: true,
    rows: [
      { k: 'iMonth', to: 'month', type: 'int' },
      { k: 'iKind', to: 'kind', type: 'choice', prefix: 'ik-', options: ['ik-services-sold', 'ik-goods-sold', 'ik-services-bought', 'ik-goods-bought'] },
      { k: 'iVatNumber', to: 'party', type: 'text' },
      { k: 'iBase', to: 'base', type: 'money' },
    ],
  },
];
export const PAID: Field[] = [
  { k: 'iProfessionals', to: 'professionals', type: 'rows', rows: paid, optional: true },
  { k: 'iLandlords', to: 'landlords', type: 'rows', rows: paid, optional: true },
];

export function filingsFacts(r: Row, base: Facts): Facts {
  const { schemes, ...x } = facts([...about(base), ...SCHEMES, ...PARTIES, ...ABROAD, ...PAID], r);
  // With none ticked, the general scheme: the one it is in unless it says otherwise.
  return { year: base.year ?? new Date().getFullYear(), region: base.region, ...x, vat: Object.keys((schemes as Facts | undefined) ?? { general: true }) };
}
