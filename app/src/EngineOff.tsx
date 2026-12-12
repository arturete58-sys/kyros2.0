import { t } from './i18n';

/** Shown where a figure needs the tax engine and the engine does not answer. */
export function EngineOff({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="card" role="status" data-testid="tax-engine-off">
      <p style={{ fontWeight: 600 }}>{t('taxEngineOff')}</p>
      <p className="small muted">{t('taxEngineOffSub')}</p>
      {onRetry && (
        <button className="btn ghost small" onClick={onRetry}>
          {t('taxEngineRetry')}
        </button>
      )}
    </div>
  );
}
