import { t } from './i18n';
import { FreeLimitReached, TaxEngineUnavailable } from './tax-service';
import { Technical } from './ui';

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

/** A question the service did not answer: off for now, or refused with the data given. */
export function AnswerError({ error, id }: { error: unknown; id: string }) {
  if (error instanceof TaxEngineUnavailable) return <EngineOff />;
  if (error instanceof FreeLimitReached)
    return (
      <div className="card small" role="status" data-testid="free-limit">
        <p>{t('freeLimit')}</p>
      </div>
    );
  return (
    <div className="card warn small" role="alert" data-testid={id}>
      <p>{t('answerRefused')}</p>
      <Technical lines={[error instanceof Error ? error.message : String(error)]} />
    </div>
  );
}
