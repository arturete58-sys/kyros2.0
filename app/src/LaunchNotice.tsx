import type { ReserveInstruction, TaxAssessment } from './tax-service';
import { t, type Key } from './i18n';
import { pct } from './ui';

/**
 * What the owner must know about the plan before signing: whether the case is outside the profile
 * Kyros launches with (the service says so, by code), and whether the prepayments of the year are
 * above what the reserve keeps. Both come from the tax service; nothing is worked out here.
 */
export function LaunchNotice({ assessment, instruction }: { assessment?: TaxAssessment | null; instruction?: ReserveInstruction | null }) {
  const outside = assessment?.launch?.outside ?? [];
  const short = instruction?.prepayments?.shortfallBps ?? 0;
  if (outside.length === 0 && short <= 0) return null;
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
          <p className="tiny muted">{t('launchProfile')}</p>
        </div>
      )}
      {short > 0 && (
        <div className="card warn" data-testid="prepayment-short">
          <p className="small" style={{ fontWeight: 600 }}>{t('prepaymentShort', { pct: pct(short) })}</p>
          <p className="tiny">{t('prepaymentShortSub')}</p>
        </div>
      )}
    </>
  );
}
