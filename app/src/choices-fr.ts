/**
 * France: the two choices of someone who works alone, each asked of the tax service with the facts already in the profile.
 * How the income tax of a micro-entreprise is paid (the scale or the versement libératoire), and micro-entreprise or actual
 * profit. Nothing is worked out here, and nothing is chosen for the owner.
 */
import { emptyYear, FormGap, send, type Field, type Row } from './quarters';

type Facts = Record<string, any>;
const isMicro = (base: Facts) => !!base.fr?.micro;
/** What the profile does not hold: the income of two years ago for one, the real costs or the earlier turnover for the other. */
export const choiceFields = (base: Facts): Field[] => [
  { k: 'chCosts', type: 'money' },
  ...(isMicro(base) ? [{ k: 'frRfr', type: 'money' }, { k: 'frRfrParts', type: 'money' }] as Field[] : [{ k: 'frPrevious', type: 'money' }, { k: 'frTwoAgo', type: 'money' }] as Field[]),
  { k: 'chOrdinary', type: 'flag' },
];
const LIBERAL = ['bnc', 'cipav'];
const REEL: Record<string, string> = { bnc: 'liberal', cipav: 'cipav', 'commercial-services': 'commercial', 'artisan-services': 'artisan', sales: 'commercial', 'artisan-sales': 'artisan' };

/** The questions for the service: `payment` only for a micro-entreprise. */
export function choiceFacts(r: Row, base: Facts): { payment?: Facts; regime: Facts } {
  const fr = base.fr as Facts | undefined;
  if (!fr?.household || !(fr.micro || fr.reel)) throw new FormGap('yCountry');
  const x = send(choiceFields(base), r, emptyYear()) as Record<string, number | boolean>;
  if (!x.chOrdinary) throw new FormGap('chOrdinary');
  const eur = (k: string) => Math.round(Number(x[k]) / 100), year = Number(base.year ?? new Date().getFullYear());
  const { setup: _setup, presetId: _preset, preset: _p, ...rest } = base;
  const history = fr.micro ? (({ kind: _k, ...m }: Facts) => m)(fr.micro) : { previousYearEur: eur('frPrevious'), twoYearsAgoEur: eur('frTwoAgo'), fullComparableYears: true, ordinaryMicroConditions: true };
  const activity = fr.micro ? REEL[fr.social?.activity as string] : (fr.reel.activity as string), goods = fr.micro ? fr.micro.kind === 'bic-sales' : base.activity === 'ecommerce' || base.activity === 'hospitality' || base.setup?.activity === 'ecommerce' || base.setup?.activity === 'hospitality';
  if (!activity) throw new FormGap('yCountry');
  const liberal = LIBERAL.includes(activity) || activity === 'liberal';
  return {
    ...(fr.micro ? { payment: { ...rest, preset: `micro-${fr.micro.kind}`, fr: { ...fr, vfl: { microSocial: true, rfr: { year: year - 2, incomeEur: eur('frRfr'), quarterParts: Math.round(Number(x.frRfrParts) / 25) }, election: fr.vfl ? 'declared-active' : 'not-elected', asOf: `${year - 1}-09-01` } } } } : {}),
    regime: { ...rest, expenses: Number(x.chCosts) / 100, preset: liberal ? 'reel-bnc' : 'reel-bic',
      fr: { household: fr.household, reel: { ...(fr.reel ?? { activity, urssaf: { none: true }, assets: [] }), expensesWithoutContributions: true, micro: { ...history, ...(goods && !liberal ? { goods: true } : {}) } } } },
  };
}
