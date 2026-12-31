/**
 * Portugal: the simplified regime and organised accounting over several years. The owner writes what each year may bring; the
 * tax service works out both. Nothing is worked out here, and nothing is chosen for the owner.
 */
import { emptyYear, FormGap, send, type Field, type Row } from './quarters';

type Facts = Record<string, any>;
const YEAR: Field[] = [{ k: 'rgRevenue', type: 'money' }, { k: 'rgCosts', type: 'money' }, { k: 'ptJustified', type: 'money' }];
const MACHINE: Field[] = [{ k: 'rgMachine', type: 'money' }, { k: 'rgFrom', type: 'date' }, { k: 'rgShare', type: 'money' }];
const LOSS: Field[] = [{ k: 'ptLossYear', type: 'int' }, { k: 'ptLossAmount', type: 'money' }];
export const REGIME_FIELDS: Field[] = [
  { k: 'ptPrevious', type: 'money' }, { k: 'rgAccountant', type: 'money' },
  { k: 'rgYears', type: 'rows', rows: YEAR }, { k: 'rgMachines', type: 'rows', rows: MACHINE }, { k: 'ptLosses', type: 'rows', rows: LOSS },
];

/** What the comparison can take as a profile: one kind of income, the general scheme, and no job nor pension beside the activity. */
export function comparable(base: Facts): 'listed' | 'services' | 'goods' | undefined {
  const pt = base.pt as Facts | undefined, one = pt?.income?.length === 1 ? pt.income[0].kind : undefined;
  if (!pt || pt.currentRegime !== 'simplified' || (pt.socialScheme ?? 'general') !== 'general' || pt.socialDeclarations?.accumulation || pt.socialDeclarations?.pensioner) return undefined;
  return pt.listedProfession !== undefined ? (pt.listedProfession ? 'listed' : 'services') : one === 'goods' ? 'goods' : undefined;
}

export function regimeFacts(r: Row, base: Facts): Facts {
  const kind = comparable(base);
  if (!kind) throw new FormGap('yCountry');
  const x = send(REGIME_FIELDS, r, emptyYear()) as Facts, eur = (c: number) => c / 100;
  const years = (x.rgYears ?? []) as Facts[];
  if (years.length < 2 || years.length > 6) throw new FormGap('rgYears');
  const { irsJovem, activityYear, categoryAorH, ceasedWithinFiveYears, residence, household, disability, socialScheme, currentRegime, socialDeclarations } = base.pt as Facts;
  const pt = Object.fromEntries(Object.entries({ irsJovem, activityYear, categoryAorH, ceasedWithinFiveYears, residence, household, disability, socialScheme, currentRegime }).filter(([, v]) => v !== undefined));
  return {
    jurisdiction: 'pt', year: base.year ?? 2026, revenue: eur(years[0].rgRevenue), expenses: 0, vatScope: 'domestic', pt,
    ptYears: {
      kind, rate: socialDeclarations?.rate ?? 'independent', accountant: eur(x.rgAccountant), before: { revenue: eur(x.ptPrevious) },
      years: years.map((y) => ({ revenue: eur(y.rgRevenue), costs: eur(y.rgCosts), justified: eur(y.ptJustified) })),
      // The share is typed as a percentage with two decimals: its hundredths are the basis points.
      assets: ((x.rgMachines ?? []) as Facts[]).map((m, i) => ({ id: `m${i + 1}`, kind: 'equipment', cost: eur(m.rgMachine), inUse: m.rgFrom, rateBps: m.rgShare, taken: 0 })),
      losses: ((x.ptLosses ?? []) as Facts[]).map((l) => ({ year: l.ptLossYear, amount: eur(l.ptLossAmount) })),
    },
  };
}
