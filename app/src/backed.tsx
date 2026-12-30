/** Whether the service can back the reserve of an assessment, and the notice of a year whose rules are not all published. */
import { t } from './i18n';
import type { TaxAssessment } from './tax-service';

/** Provisional calculations that need more than the owner's word on the year. */
const open = (a: TaxAssessment) => a.eligibility.reserve.provisional.filter((c) => !a.eligibility.reserve.awaiting?.includes(c));

/** In Spain, quarters not given are only supposed even: the plan says so before signing (LaunchNotice), and it is no gap of the tax. */
export const isBacked = (a: TaxAssessment) =>
  a.eligibility.calculations.some((c) => c.calc === 'incomeTax' && (c.actionable || a.eligibility.reserve.awaiting?.includes('incomeTax'))) && (a.binding.jurisdiction === 'es' || open(a).length === 0);

/** Beside a reserve worked out partly with the rules of the year before. */
export function YearNote({ a }: { a: TaxAssessment }) {
  if (!a.eligibility.reserve.awaiting?.length) return null;
  return <p className="tiny" data-testid="year-note">{t('provYearTitle', { year: String(a.binding.taxYear) })}</p>;
}
