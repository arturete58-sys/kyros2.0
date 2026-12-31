/**
 * France and Portugal: what the owner writes for the income tax, the contributions and the instalments of the year,
 * and how it is sent to the tax service. Nothing is worked out here: the reserve is the service's answer.
 */
import { emptyYear, FormGap, send, shown, type Field, type Row } from './quarters';

type When = (r: Row) => boolean;
const is = (k: string, ...v: string[]): When => (r) => v.includes(String(r[k] ?? ''));
const not = (w: When): When => (r) => !w(r);
const all = (...w: When[]): When => (r) => w.every((x) => x(r));
const said = (k: string): When => (r) => Number(String(r[k] ?? '').replace(',', '.')) > 0;
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const yes = (k: string) => is(k, 'yes');
/** The start of the activity against the tax year (`year_`): how many years before it. */
const age = (k: string) => (r: Row) => { const y = Number(String(r[k] ?? '').slice(0, 4)); return y > 1900 ? Number(r.year_) - y : undefined; };
const since = (k: string, ok: (years: number) => boolean): When => (r) => { const a = age(k)(r); return a !== undefined && ok(a); };

const craft = is('frActivity', 'fr-artisan', 'fr-artisan-sales'), flat = yes('frFlat'), micro = is('kind_', 'micro'), reel = not(micro);
const running = since('frStartedOn', (a) => a > 0), starting = since('frStartedOn', (a) => a === 0), relief = all(micro, starting, yes('frAcre'));
/** Why the ACRE was granted, as the service names each ground. */
const ACRE = ['are-asp', 'unpaid-jobseeker', 'rsa-ass', 'young', 'disabled-under-30', 'no-are-under-30', 'takeover', 'cape', 'qpv', 'zfrr', 'prepare'];
export const ASSET: Field[] = [
  { k: 'frAssetCost', type: 'money' },
  { k: 'frAssetYears', type: 'int' },
  { k: 'frAssetFrom', type: 'date' },
];
const ACTIVITIES: Record<string, string[]> = {
  'micro-bnc': ['fr-bnc', 'fr-cipav'], 'micro-bic-services': ['fr-commercial', 'fr-artisan'], 'micro-bic-sales': ['fr-sales', 'fr-artisan-sales'],
  'reel-bnc': ['fr-bnc', 'fr-cipav'], 'reel-bic': ['fr-commercial', 'fr-artisan'],
};
const FRANCE = (preset: string): Field[] => [
  { k: 'frActivity', type: 'choice', options: ACTIVITIES[preset] },
  { k: 'frStartedOn', type: 'date' },
  { k: 'frPrevious', type: 'money', when: all(micro, running) },
  { k: 'frTwoAgo', type: 'money', when: all(micro, since('frStartedOn', (a) => a > 1)) },
  { k: 'frFrequency', type: 'choice', options: ['fr-monthly', 'fr-quarterly'], when: micro },
  { k: 'frAcre', type: 'flag', when: all(micro, starting) },
  { k: 'frAcreAsked', type: 'date', when: relief },
  { k: 'frAcreWhy', type: 'choice', options: ACRE.map((x) => `fr-${x}`), when: relief },
  { k: 'frAcreFirst', type: 'flag', when: relief },
  { k: 'frChamber', type: 'choice', options: ['fr-other', 'fr-alsace', 'fr-moselle'], when: all(micro, craft) },
  { k: 'frDouble', type: 'flag', when: all(micro, craft) },
  { k: 'frFlat', type: 'flag', when: micro },
  { k: 'frRfr', type: 'money', when: all(micro, flat) },
  { k: 'frRfrParts', type: 'money', when: all(micro, flat) },
  { k: 'frNoContributions', type: 'flag', when: reel },
  { k: 'frAcreReel', type: 'flag', when: all(reel, starting) },
  { k: 'frUrssaf', type: 'choice', options: ['fr-none', 'fr-monthly-5', 'fr-monthly-20', 'fr-quarterly'], when: reel },
  { k: 'frUrssafQ', type: 'four', when: all(reel, is('frUrssaf', 'fr-quarterly')) },
  { k: 'frUrssafM', type: 'four', months: MONTHS, when: all(reel, is('frUrssaf', 'fr-monthly-5', 'fr-monthly-20')) },
  { k: 'frDeducted', type: 'money', when: reel },
  { k: 'frMonths', type: 'four', months: MONTHS, when: reel },
  { k: 'frAssets', type: 'rows', rows: ASSET, when: reel },
  { k: 'frFiling', type: 'choice', options: ['fr-single', 'fr-joint', 'fr-isolated'] },
  { k: 'frChildren', type: 'int' },
  { k: 'frShared', type: 'int' },
  { k: 'frOther', type: 'money' },
  { k: 'frHome', type: 'choice', options: ['fr-mainland', 'fr-antilles', 'fr-guyane'] },
  { k: 'frCfe', type: 'money', when: running },
  { k: 'frAcompte', type: 'choice', options: ['fr-none', 'fr-monthly', 'fr-quarterly'], when: all(running, not(all(micro, flat))) },
  { k: 'frAcompteM', type: 'four', months: MONTHS, when: all(running, not(all(micro, flat)), is('frAcompte', 'fr-monthly')) },
  { k: 'frAcompteQ', type: 'four', when: all(running, not(all(micro, flat)), is('frAcompte', 'fr-quarterly')) },
  { k: 'frOrdinary', type: 'flag' },
];

const books = is('ptRegime', 'pt-organized'), simple = not(books), others = said('ptOther'), young = since('ptStartedOn', (a) => a < 2);
/** The contributions start twelve months after a first start: until then nothing is declared. */
const general = is('ptScheme', 'pt-general');
const contributes = (r: Row) => general(r) && (since('ptStartedOn', (a) => a > 0)(r) || r.ptRestart === 'yes');
const lateStart = (r: Row) => since('ptStartedOn', (a) => a === 0)(r) && String(r.ptStartedOn).slice(5) >= '07-01';
export const KINDS = ['pt-listed', 'pt-services', 'pt-goods', 'pt-intellectual-property', 'pt-contained-lodging', 'pt-own-company', 'pt-other'];
const MIX: Field[] = [{ k: 'ptRowKind', type: 'choice', options: KINDS }, { k: 'ptRowAmount', type: 'money' }];
const LOSS: Field[] = [{ k: 'ptLossYear', type: 'int' }, { k: 'ptLossAmount', type: 'money' }];
const AUTONOMOUS = { undocumented: 'ptUndocumented', representation: 'ptRepresentation', carsBelow: 'ptCarsBelow', carsFrom: 'ptCarsFrom', plugInBelow: 'ptPlugInBelow', plugInFrom: 'ptPlugInFrom', allowances: 'ptAllowances', taxHaven: 'ptTaxHaven' };
const PORTUGAL: Field[] = [
  { k: 'ptRegime', type: 'choice', options: ['pt-simplified', 'pt-organized'] },
  { k: 'ptKind', type: 'choice', options: [...KINDS, 'pt-mixed'], when: simple },
  { k: 'ptNoOwn', type: 'flag', when: all(simple, is('ptKind', 'pt-listed', 'pt-services')) },
  { k: 'ptMix', type: 'rows', rows: MIX, when: all(simple, is('ptKind', 'pt-mixed')) },
  { k: 'ptJustified', type: 'money', when: simple },
  { k: 'ptProfit', type: 'money', when: books },
  { k: 'ptAutonomous', type: 'flag', when: books },
  ...Object.values(AUTONOMOUS).map((k): Field => ({ k, type: 'money', optional: true, when: all(books, yes('ptAutonomous')) })),
  { k: 'ptLosses', type: 'rows', rows: LOSS, when: books },
  { k: 'ptVatPlace', type: 'choice', options: ['pt-mainland', 'pt-madeira', 'pt-azores'] },
  { k: 'ptHome', type: 'choice', options: ['pt-mainland', 'pt-madeira', 'pt-azores'] },
  { k: 'ptStartedOn', type: 'date' },
  { k: 'ptRestart', type: 'flag', when: young },
  { k: 'ptPrevious', type: 'money', when: since('ptStartedOn', (a) => a > 0) },
  { k: 'ptAlso', type: 'choice', options: ['pt-none', 'pt-job', 'pt-pension'] },
  { k: 'ptJobCovers', type: 'flag', when: is('ptAlso', 'pt-job') },
  { k: 'ptPensionPays', type: 'flag', when: is('ptAlso', 'pt-pension') },
  { k: 'ptScheme', type: 'choice', options: ['pt-general', 'pt-own-fund', 'pt-fishing', 'pt-other-country'] },
  { k: 'ptRate', type: 'choice', options: ['pt-independent', 'pt-eni'], when: general },
  { k: 'ptDecember', type: 'money', when: contributes },
  { k: 'ptDeclared', type: 'four', when: all(simple, contributes) },
  { k: 'ptDeclaredGoods', type: 'four', optional: true, when: all(simple, contributes, is('ptKind', 'pt-goods', 'pt-mixed')) },
  { k: 'ptPriorProfit', type: 'money', when: all(books, contributes) },
  { k: 'ptMonths', type: 'four', months: MONTHS, when: (r) => books(r) || (general(r) && lateStart(r)) },
  { k: 'ptOnAccount', type: 'choice', options: ['pt-none', 'pt-three'], when: since('ptStartedOn', (a) => a > 0) },
  { k: 'ptOnAccountEach', type: 'four', months: [7, 9, 12], when: all(since('ptStartedOn', (a) => a > 0), is('ptOnAccount', 'pt-three')) },
  { k: 'ptJoint', type: 'flag' },
  { k: 'ptAges', type: 'text', optional: true },
  { k: 'ptOther', type: 'money' },
  { k: 'ptGross', type: 'money', when: others },
  { k: 'ptGrossWork', type: 'money', when: others },
  { k: 'ptSpecific', type: 'money', when: others },
  { k: 'ptGrossSpouse', type: 'money', when: all(others, yes('ptJoint')) },
  { k: 'ptLiberatory', type: 'money', when: others },
  { k: 'ptGeneral', type: 'money', optional: true },
  ...['ptHealth', 'ptEducation', 'ptInvoiceVat', 'ptRent', 'ptInterest', 'ptDomestic', 'ptAlimony', 'ptCareHome'].map((k): Field => ({ k, type: 'money', when: others })),
  { k: 'ptTableWork', type: 'flag', when: all(books, others) },
  { k: 'ptDisabled', type: 'flag' },
  { k: 'ptDegree', type: 'int', when: yes('ptDisabled') },
  { k: 'ptOtherB', type: 'flag', when: yes('ptDisabled') },
  { k: 'ptJovem', type: 'flag' },
  { k: 'ptJovemYear', type: 'int', when: yes('ptJovem') },
  { k: 'ptJovemOther', type: 'money', when: yes('ptJovem') },
  { k: 'ptJovemOk', type: 'flag', when: yes('ptJovem') },
];

const presetOf = (preset: string) => preset.replace(/-vat$/, '');
/** France: the regimes this form has the questions of. The versement libératoire of the VAT franchise is said in the form. */
export const covers = (kind: string, preset: string) => kind === 'activity-pt' || (kind === 'activity-fr' && Object.hasOwn(ACTIVITIES, presetOf(preset)));
const fieldsOf = (kind: string, preset: string) => (kind === 'activity-pt' ? PORTUGAL : FRANCE(presetOf(preset)));
const filled = (r: Row, fields: Field[], preset: string, year: number): Row => ({
  ...Object.fromEntries(fields.filter((f) => f.type === 'choice').map((f) => [f.k, f.options![0]])), ...r, year_: String(year), kind_: preset.startsWith('micro') ? 'micro' : 'reel',
});
export const countryFields = (kind: string, preset: string, r: Row, year: number): Field[] => {
  const fields = fieldsOf(kind, preset);
  return shown(fields, filled(r, fields, preset, year), emptyYear());
};
/** What the row shows for a choice not touched yet. */
export const valueOf = (f: Field, r: Row) => r[f.k] ?? (f.type === 'choice' ? f.options![0] : undefined);

/** What `send` gives: amounts in cents, choices as words, flags as yes or no. */
type Read = Record<string, any>;
/** What is written in the form, as the service takes it: `facts` under the country, and what the VAT scheme is checked with. */
export function countryFacts(kind: string, preset: string, r: Row, year: number, revenue: number): { facts: Record<string, unknown>; activityStart: string; lastYearTurnover?: number } {
  const fields = fieldsOf(kind, preset), row = filled(r, fields, preset, year);
  const x = send(fields, row, emptyYear()) as Read;
  const below = Object.entries(x).find(([k, v]) => !['ptProfit', 'ptPriorProfit'].includes(k) && (typeof v === 'number' ? v < 0 : Array.isArray(v) && v.some((y: unknown) => typeof y === 'number' && y < 0)));
  if (below) throw new FormGap(below[0]);
  const eur = (k: string) => (x[k] === undefined ? undefined : x[k] / 100);
  const euros = (k: string) => (x[k] as number[]).map((c) => c / 100);
  const word = (k: string) => (x[k] === undefined ? undefined : String(x[k]).slice(3));
  const adds = (k: string) => { if (x[k] && Math.abs((x[k] as number[]).reduce((a, c) => a + c, 0) - Math.round(revenue * 100)) > 0) throw new FormGap(k); };
  const must = (k: string) => { if (x[k] === false) throw new FormGap(k); };
  if (kind === 'activity-fr') {
    must('frOrdinary');
    must('frNoContributions');
    must('frAcreFirst');
    adds('frMonths');
    const start = String(x.frStartedOn), years = year - Number(start.slice(0, 4)), isMicro = row.kind_ === 'micro', act = String(x.frActivity);
    if (years < 0) throw new FormGap('frStartedOn');
    const base = presetOf(preset), whole = (k: string) => (x[k] === undefined ? undefined : Math.round(x[k] / 100));
    const household = { filing: { 'fr-single': 'single', 'fr-joint': 'joint', 'fr-isolated': 'isolated-parent' }[String(x.frFiling)], fullChildren: x.frChildren, sharedChildren: x.frShared, otherNetTaxableEur: whole('frOther'),
      ...(x.frHome === 'fr-mainland' ? {} : { overseas: x.frHome === 'fr-antilles' ? 'antilles-reunion' : 'guyane-mayotte' }), ordinaryScopeConfirmed: true };
    const paid = years > 0 ? { cfe: x.frCfe ? { amountEur: eur('frCfe') } : { none: true }, ...(x.frAcompte === undefined ? {} : { acompte: x.frAcompte === 'fr-none' ? { none: true } : { amountsEur: euros(x.frAcompte === 'fr-monthly' ? 'frAcompteM' : 'frAcompteQ') } }) } : {};
    const optedOn = start > `${year - 1}-09-01` ? start : `${year - 1}-09-01`;
    const facts = isMicro
      ? {
          micro: { kind: base.slice(6), ...(years < 3 ? { creationDate: start } : {}), ...(years > 0 ? { previousYearEur: whole('frPrevious') } : {}), ...(years > 1 ? { twoYearsAgoEur: whole('frTwoAgo') } : {}), fullComparableYears: years > 2, ordinaryMicroConditions: true },
          household,
          social: { activity: { 'fr-bnc': 'bnc', 'fr-cipav': 'cipav', 'fr-commercial': 'commercial-services', 'fr-artisan': 'artisan-services', 'fr-sales': 'sales', 'fr-artisan-sales': 'artisan-sales' }[act], ordinaryMicroSocialConfirmed: true, frequency: word('frFrequency'),
            ...(years === 0 ? { activityStart: start } : {}),
            ...(x.frAcre ? { grant: { start, applied: x.frAcreAsked, category: word('frAcreWhy'), noPriorReliefThreeYears: true, awardConfirmed: true, openingTurnoverCents: 0 } } : {}), ...(x.frChamber !== undefined ? { chamberPlace: word('frChamber'), doubleRegistration: x.frDouble } : {}) },
          ...(x.frFlat ? { vfl: { microSocial: true, rfr: { year: year - 2, incomeEur: whole('frRfr'), quarterParts: Math.round(x.frRfrParts / 25) }, election: 'declared-active', asOf: optedOn } } : {}),
          ...paid,
        }
      : {
          reel: { activity: { 'fr-bnc': 'liberal', 'fr-cipav': 'cipav', 'fr-commercial': 'commercial', 'fr-artisan': 'artisan' }[act], expensesWithoutContributions: true, ...(years === 0 ? { activityStart: start, acreGranted: x.frAcreReel === true } : {}),
            urssaf: x.frUrssaf === 'fr-none' ? { none: true } : { amountsEur: euros(x.frUrssaf === 'fr-quarterly' ? 'frUrssafQ' : 'frUrssafM'), ...(x.frUrssaf === 'fr-monthly-20' ? { day: 20 } : {}) }, deductedEur: eur('frDeducted'), months: x.frMonths,
            assets: ((x.frAssets ?? []) as Read[]).map((a, i) => ({ id: `a${i + 1}`, costCents: a.frAssetCost, years: a.frAssetYears, inService: a.frAssetFrom })) },
          household,
          ...paid,
        };
    return { facts, activityStart: start, ...(x.frPrevious !== undefined ? { lastYearTurnover: whole('frPrevious') } : {}) };
  }
  must('ptNoOwn');
  must('ptJovemOk');
  adds('ptMonths');
  const start = String(x.ptStartedOn), years = year - Number(start.slice(0, 4)), organized = row.ptRegime === 'pt-organized', first = years < 2 && !x.ptRestart;
  if (years < 0) throw new FormGap('ptStartedOn');
  const single = ['pt-listed', 'pt-services'].includes(String(x.ptKind));
  const mix = x.ptMix as { ptRowKind: string; ptRowAmount: number }[] | undefined;
  if (mix && mix.reduce((a, y) => a + y.ptRowAmount, 0) !== Math.round(revenue * 100)) throw new FormGap('ptMix');
  const ages = String(x.ptAges ?? '').split(/[,;\s]+/).filter(Boolean).map(Number);
  if (ages.some((a) => !Number.isInteger(a) || a < 0 || a > 120)) throw new FormGap('ptAges');
  // Contributions start twelve months after a first start: the declarations before them are not part of the year.
  const from = first && years === 1 ? Number(start.slice(5, 7)) : 1;
  // A fund of their own is not declared to the Segurança Social: the service says that its fee is not worked out.
  const seguranca = x.ptScheme === 'pt-general', pays = seguranca && (years > 0 || x.ptRestart === true);
  const declarations = !pays || organized ? [] : [1, 4, 7, 10].flatMap((month, i) => (month + 2 >= from ? [{ month, services: euros('ptDeclared')[i], ...(x.ptDeclaredGoods ? { goods: euros('ptDeclaredGoods')[i] } : {}) }] : []));
  const put = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, k]) => x[k] !== undefined).map(([n, k]) => [n, eur(k)]));
  const facts = {
    currentRegime: word('ptRegime'), residence: word('ptHome'), invoiceVatPlace: word('ptVatPlace'), activityStart: start, framing: x.ptRestart ? 'restart' : 'first', socialScheme: word('ptScheme'), categoryAorH: x.ptAlso !== 'pt-none', ceasedWithinFiveYears: x.ptRestart === true,
    ...(organized
      ? { organizedProfit: eur('ptProfit'), books: { autonomous: put(AUTONOMOUS), losses: ((x.ptLosses ?? []) as Read[]).map((l) => ({ year: l.ptLossYear, amount: l.ptLossAmount / 100 })) } }
      : { activityYear: years + 1, justifiedExpenses: eur('ptJustified'), ...(seguranca ? { contributionsPaid: 'when-due' } : {}), ...(single ? { listedProfession: x.ptKind === 'pt-listed', ownCompany: false } : { income: mix ? mix.map((y) => ({ kind: y.ptRowKind.slice(3), amount: y.ptRowAmount / 100 })) : [{ kind: word('ptKind'), amount: revenue }] }) }),
    irsJovem: x.ptJovem ? { year: x.ptJovemYear, otherExempt: eur('ptJovemOther'), qualifies: true } : false,
    prepayments: x.ptOnAccount === 'pt-three' ? { amountsEur: euros('ptOnAccountEach') } : { none: true },
    ...(!seguranca ? {} : { socialDeclarations: { rate: word('ptRate'), openingDecember: eur('ptDecember') ?? 0, ...(organized && pays ? { organizedPriorYearProfit: eur('ptPriorProfit') } : { declarations }),
      ...(x.ptAlso === 'pt-job' ? { accumulation: { otherEmployer: true, coversAllRisks: x.ptJobCovers, payAtLeastIas: x.ptJobCovers } } : {}), ...(x.ptAlso === 'pt-pension' ? { pensioner: { optedToContribute: x.ptPensionPays } } : {}) } }),
    ...(x.ptMonths ? { months: x.ptMonths } : {}),
    household: { joint: x.ptJoint, otherTaxable: eur('ptOther'), dependants: ages.map((a) => ({ ageAtYearEnd: a })), ...put({ generalExpenses: 'ptGeneral', health: 'ptHealth', education: 'ptEducation', invoiceVat: 'ptInvoiceVat', domestic: 'ptDomestic' }),
      // Each of these says its condition where it is asked.
      ...(x.ptRent ? { rent: eur('ptRent'), rentQualifies: true } : x.ptRent === undefined ? {} : { rent: 0 }), ...(x.ptInterest ? { housingInterest: eur('ptInterest'), housingInterestQualifies: true } : {}),
      ...(x.ptAlimony ? { alimony: eur('ptAlimony'), alimonyQualifies: true } : x.ptAlimony === undefined ? {} : { alimony: 0 }), ...(x.ptCareHome ? { careHome: eur('ptCareHome'), careHomeQualifies: true } : x.ptCareHome === undefined ? {} : { careHome: 0 }) },
    ...(x.ptTableWork !== undefined ? { listedProfession: x.ptTableWork } : {}),
    ...(x.ptDisabled ? { disability: { holder: { degree: x.ptDegree }, otherCategoryB: x.ptOtherB } } : {}),
    ...(x.ptGross !== undefined ? { minimo: { otherGross: eur('ptGross'), otherQualifyingGross: eur('ptGrossWork'), otherSpecificDeductions: eur('ptSpecific'), ...(x.ptJoint ? { householdOtherGross: eur('ptGrossSpouse') } : {}), liberatoryIncome: eur('ptLiberatory') } } : {}),
  };
  return { facts, activityStart: start, ...(x.ptPrevious !== undefined ? { lastYearTurnover: eur('ptPrevious') } : {}) };
}
