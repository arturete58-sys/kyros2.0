import type { ReserveInstruction, TaxAssessment } from './tax-service';
import { t, type Key } from './i18n';
import { pct, Technical } from './ui';
import { provisionalPart } from './kyros';

/**
 * What the owner must know about the plan before signing: whether the case is outside the profile
 * Kyros launches with (the service says so, by code), whether the year's rules are still incomplete,
 * and whether the prepayments of the year ask for more than its tax (the reserve then covers them,
 * unless the owner chooses less with `onLess`). All of it comes from the tax service; nothing is worked out here.
 */
export function LaunchNotice({ assessment, instruction, less = false, onLess }: { assessment?: TaxAssessment | null; instruction?: ReserveInstruction | null; less?: boolean; onLess?: (less: boolean) => void }) {
  // A year published in part has its own notice, with what is used meanwhile.
  const outside = (assessment?.launch?.outside ?? []).filter((o) => o.effect !== 'confirm');
  const prep = instruction?.prepayments;
  const short = prep?.shortfallBps ?? 0;
  const year = provisionalPart(instruction);
  // The modelo 130 and the IRPF are Spain's: elsewhere what falls due during the year has other names.
  const spain = instruction?.binding.jurisdiction === 'es';
  if (outside.length === 0 && short <= 0 && !prep?.drivesReserve && !prep?.assumed && !year) return null;
  return (
    <>
      {outside.length > 0 && (
        <div className="card warn" data-testid="launch-outside">
          <p className="small" style={{ fontWeight: 600 }}>{t(outside.some((o) => o.effect === 'blocked') ? 'launchBlocked' : 'launchWarned')}</p>
          {outside.map((o) => (
            <p className="tiny" key={o.code} data-testid={`launch-${o.code}`}>
              • {t(`launch_${o.code.replace(/-/g, '_')}` as Key)}
            </p>
          ))}
          {outside.some((o) => o.code !== 'year') && <p className="tiny muted">{t('launchProfile')}</p>}
        </div>
      )}
      {year && (
        <div className="card warn" data-testid="provisional-year">
          <p className="small" style={{ fontWeight: 600 }}>{t('provYearTitle', { year: String(year.year) })}</p>
          <p className="tiny">{t('provYearSub', { year: String(year.year), prev: String(year.rulesOf) })}</p>
          <Technical lines={year.pending} />
        </div>
      )}
      {prep?.drivesReserve && (
        <div className="card info" data-testid="prepayment-drives">
          <p className="small" style={{ fontWeight: 600 }}>{t(spain ? 'prepaymentDrives' : 'prepaymentDrivesOther', { req: pct(prep.requiredBps ?? 0), annual: pct(prep.annualTaxBps ?? 0) })}</p>
          <p className="tiny">{t(spain ? 'prepaymentDrivesSub' : 'prepaymentDrivesOtherSub')}</p>
          {onLess && (
            <label className="row small">
              <input type="checkbox" data-testid="choose-less" checked={less} onChange={(e) => onLess(e.target.checked)} />
              <span className="grow">{t(spain ? 'prepaymentLess' : 'prepaymentLessOther', { annual: pct(prep.annualTaxBps ?? 0) })}</span>
            </label>
          )}
        </div>
      )}
      {prep?.assumed === 'even-quarters' && <p className="tiny muted" data-testid="even-quarters">{t('evenQuarters')}</p>}
      {short > 0 && (
        <div className="card warn" data-testid="prepayment-short">
          <p className="small" style={{ fontWeight: 600 }}>{t('prepaymentShort', { pct: pct(short) })}</p>
          <p className="tiny">{t('prepaymentShortSub')}</p>
        </div>
      )}
    </>
  );
}
