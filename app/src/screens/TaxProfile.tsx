import { useState } from 'react';
import { changeProfile, needsProfile, previewTaxRule, proposeTaxRule, saveProfile, vaultRequest } from '../kyros';
import { LaunchNotice } from '../LaunchNotice';
import { ProfileForm } from '../ProfileForm';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { t } from '../i18n';
import { Button, pct, Top, TxLink, useApp, Technical } from '../ui';

const reserveOf = (r: { buckets: { bps: number }[] }) => r.buckets.reduce((a, b) => a + b.bps, 0);

/**
 * The vault's tax profile: update the answers, see what the service can back now next to the
 * split the vault has, and sign the new split only if the user decides to. A vault from before
 * tax profiles starts here: its split was never checked for the user's case.
 */
export function TaxProfile() {
  const { vault, snap, chain, wallet, run, go, setVault } = useApp();
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [less, setLess] = useState(!!vault?.taxBasis?.less);
  const [hash, setHash] = useState<string | null>(null);
  const request = vault ? changeProfile(vaultRequest(vault), profile ?? {}) : null;
  const q = useEngine(() => (vault && request ? previewTaxRule(chain, vault, request, less) : null), [vault?.vault, JSON.stringify(request), less]);
  if (!vault || !wallet) return null;
  const pack = snap?.pack ?? null;
  const old = needsProfile(vault);
  const ins = q.data?.instruction ?? null;
  const same = ins && ins.rule.vatBps === vault.rule.vatBps && reserveOf(ins.rule) === reserveOf(vault.rule);
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t('profileTitle')}</h1>
        {old && (
          <div className="card warn" data-testid="upgrade-notice">
            <p className="small" style={{ fontWeight: 600 }}>{t('upgradeTitle')}</p>
            <p className="tiny">{t('upgradeSub')}</p>
          </div>
        )}
        {q.error !== undefined && <EngineOff />}
        {q.data && <LaunchNotice assessment={q.data.assessment} instruction={ins} less={less} onLess={setLess} />}
        {q.data && pack && (
          <ProfileForm
            pack={pack}
            assessment={q.data.assessment}
            profile={profile ?? {}}
            onApply={(p) => {
              setProfile(p);
              setVault(saveProfile(vault, changeProfile(vaultRequest(vault), p)));
            }}
          />
        )}
        {q.data && (
          <section className="card" data-testid="split-compare">
            <div className="row">
              <span className="grow small">{t('currentSplit')}</span>
              <b data-testid="split-current">
                {t('vat')} {pct(vault.rule.vatBps)} · {t('incomeReserveShort')} {pct(reserveOf(vault.rule))}
              </b>
            </div>
            <div className="row">
              <span className="grow small">{t('newSplit')}</span>
              <b data-testid="split-new">{ins ? `${t('vat')} ${pct(ins.rule.vatBps)} · ${t('incomeReserveShort')} ${pct(reserveOf(ins.rule))}` : '—'}</b>
            </div>
            {ins?.parts.some((p) => p.basis === 'upper-bound-confirmed' || p.provisional?.upperBound) && <p className="tiny muted">{t('planUpperBoundSub')}</p>}
            {(ins?.blocked ?? []).map((b) => (
              <p className="tiny" key={b.part} data-testid={`upgrade-blocked-${b.part}`}>
                <b>{b.part === 'vat' ? t('vat') : t('incomeReserveShort')}</b>: {t('partLeftOut')}
              </p>
            ))}
            <Technical lines={(ins?.blocked ?? []).map((b) => b.reason)} />
            {!ins && q.data.error && <p className="tiny">{t('planNothingSub')}</p>}
            <p className="tiny muted">{t('upgradeFunds')}</p>
          </section>
        )}
      </div>
      <div className="footer">
        <Button
          testid="upgrade-sign"
          disabled={!ins || (ins.blocked.length > 0) || !!same || !!vault.archivedOf}
          onClick={() =>
            run(t('signNewSplit'), async () => {
              const r = await proposeTaxRule(chain, wallet, vault, profile ?? {}, undefined, { upgrade: true, less });
              setVault(r.vault);
              setHash(r.hash);
            })
          }
        >
          {same ? t('splitSame') : t('signNewSplit')}
        </Button>
        {hash && <TxLink hash={hash} />}
      </div>
    </>
  );
}
