import { useEffect, useMemo, useState } from 'react';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { InstallCard } from '../install';
import { regimeChoices, split, type ActivityId, type ClientKind, type RulePack } from 'kyros';
import { countries, countryName, loadPack } from '../packs';
import { createVault, followLaw, makePlan, money, planParts, type Answers } from '../kyros';
import { LaunchNotice } from '../LaunchNotice';
import { ProfileForm } from '../ProfileForm';
import { fmtNumber, t, type Key } from '../i18n';
import { Button, LangPicker, LegalLinks, Option, pct, salesTax, Seg, Toggle, Top, useApp, Technical, regionName } from '../ui';
import { Logo } from '../brand';

export const ACTIVITIES: ActivityId[] = ['software', 'consulting', 'creative', 'web3', 'ecommerce', 'education', 'health', 'books', 'hospitality'];
export const CLIENTS: ClientKind[] = ['business-local', 'consumer-local', 'business-eu', 'abroad'];

/** [title, subtitle] of an activity, in the user's language. */
export const activityText = (a: ActivityId): [string, string] => [t(`act_${a}` as Key), t(`act_${a}_s` as Key)];
export const clientText = (c: ClientKind): [string, string] => {
  const k = `cl_${c.replace('-', '_')}`;
  return [t(k as Key), t(`${k}_s` as Key)];
};

const PRECISION_TONE: Record<string, string> = { exact: 'ok', presumptive: 'info', 'exact-on-profit': 'info', estimate: 'warn', none: 'warn' };
const precisionText = (p: string): [string, string] => [t((`prec_${p}` in PRECISION_TONE ? `prec_${p}` : 'prec_estimate') as Key), PRECISION_TONE[p] ?? 'warn'];

export function vatLabel(treatment: string, bps: number, name = t('vat')): string {
  switch (treatment) {
    case 'standard':
      return t('vatStd', { name, pct: pct(bps) });
    case 'reduced':
      return t('vatReduced', { name, pct: pct(bps) });
    case 'exempt':
      return t('vatExempt', { name });
    case 'reverse-charge':
      return t('vatReverse', { name });
    case 'outside-scope':
      return t('vatOutside', { name });
    default:
      return t('vatNone', { name });
  }
}

/** What the owner states by confirming a sale without VAT, said by its kind. */
const VAT_FACTS = ['destination-taxed', 'reverse-charge', 'intra-eu-goods-exempt', 'export-exempt', 'outside-scope', 'exempt-public-interest', 'small-business-exempt', 'equivalence-surcharge', 'outside-vat-territory'];
const vatFacts = (treatment = '') => t(`vc_${(VAT_FACTS.includes(treatment) ? treatment : 'other').replace(/-/g, '_')}` as Key);

/** What Kyros does, shown rather than told: one payment, split on arrival. */
function SplitPreview() {
  const n = (x: number) => fmtNumber(x, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <figure className="preview" aria-label={t('previewPaid')}>
      <div className="preview-head">
        <span className="small muted">{t('previewPaid')}</span>
        <span className="preview-amount">
          {n(1210)} <small>USDC</small>
        </span>
      </div>
      <div className="split grow-in" aria-hidden>
        <span className="y" style={{ flexGrow: 800 }} />
        <span className="v" style={{ flexGrow: 210 }} />
        <span className="i" style={{ flexGrow: 200 }} />
      </div>
      <ul className="preview-rows">
        <li>
          <span className="dot" style={{ background: 'var(--yours)' }} />
          <span className="grow">{t('previewYours')}</span>
          <b>{n(800)}</b>
        </li>
        <li>
          <span className="dot" style={{ background: 'var(--vat)' }} />
          <span className="grow">{t('previewVat')}</span>
          <b>{n(210)}</b>
        </li>
        <li>
          <span className="dot" style={{ background: 'var(--income)' }} />
          <span className="grow">{t('previewIncome')}</span>
          <b>{n(200)}</b>
        </li>
      </ul>
      <figcaption className="tiny muted">{t('previewLocked')}</figcaption>
    </figure>
  );
}

export function Welcome() {
  const { chain, setWallet, run } = useApp();
  const [name, setName] = useState('');
  // The passkey code is loaded while this screen shows, so it is ready when Face ID is tapped.
  useEffect(() => {
    void import('../wallet/passkey');
  }, []);
  const passkey = () => import('../wallet/passkey');
  const start = (f: () => Promise<import('../wallet/types').Wallet>, title: string) =>
    run(title, async (step) => {
      step(t('waitingFaceId'));
      const w = await f();
      setWallet(w);
      return w;
    });
  return (
    <>
      <div className="content welcome">
        <div className="welcome-top">
          <Logo size={34} />
          <LangPicker compact />
        </div>
        <div className="hero">
          <h1 className="display">{t('heroTitle')}</h1>
          <p className="lead muted">{t('heroSub')}</p>
        </div>
        <SplitPreview />
        <p className="trust small">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
            <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
          </svg>
          <span dangerouslySetInnerHTML={{ __html: t('yourMoney') }} />
        </p>
        {chain.cfg.passkeyWalletWasmHash && (
          <div className="field">
            <label htmlFor="name">{t('nameForPasskey')}</label>
            <input id="name" className="input" value={name} placeholder="Lucía" onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <p className="tiny muted">{t('walletList')}</p>
        <p className="tiny muted">{chain.cfg.network === 'mainnet' ? t('mainnetBetaNote') : t('testnetNote')}</p>
        <InstallCard />
        <LegalLinks />
      </div>
      <div className="footer">
        <Button testid="connect-wallet" onClick={() => start(async () => (await import('../wallet/classic')).connectClassicWallet(chain), t('connectingWallet'))}>
          {t('connectWallet')}
        </Button>
        {chain.cfg.passkeyWalletWasmHash && (
          <>
            <Button kind="secondary" testid="create-passkey" onClick={() => start(async () => (await passkey()).createPasskeyWallet(chain, name.trim() || 'Kyros'), t('creatingWallet'))}>
              {t('createFaceId')}
            </Button>
            <button className="link" data-testid="connect-passkey" style={{ textAlign: 'center', padding: '6px 8px 0' }} onClick={() => start(async () => (await passkey()).connectPasskeyWallet(chain), t('enteringFaceId'))}>
              {t('haveAccount')}
            </button>
          </>
        )}
      </div>
    </>
  );
}

export function Onboarding() {
  const { chain, wallet, setVault, run, lang } = useApp();
  const allQ = useEngine(countries, [lang]);
  const all = allQ.data ?? [];
  const [step, setStep] = useState(1);
  const [packId, setPackId] = useState('es');
  const [pack, setPack] = useState<RulePack | null>(null);
  const [region, setRegion] = useState<string | undefined>('MD');
  const [resident, setResident] = useState<Answers['resident']>('yes');
  const [activity, setActivity] = useState<ActivityId>('software');
  const [client, setClient] = useState<ClientKind>('business-local');
  const [revenue, setRevenue] = useState('45000');
  const [follow, setFollow] = useState(true);
  const [upperOk, setUpperOk] = useState(false);
  const [partialOk, setPartialOk] = useState(false);
  const [vatOk, setVatOk] = useState(false);
  const [yearOk, setYearOk] = useState(false);
  const [less, setLess] = useState(false);
  const [profile, setProfile] = useState<Record<string, unknown>>({});
  const [regime, setRegime] = useState<string | undefined>(undefined);
  const regimesQ = useEngine(() => (pack ? regimeChoices(pack) : null), [pack]);
  const regimes = regimesQ.data ?? [];

  useEffect(() => {
    loadPack(packId).then(
      (p) => {
        setPack(p);
        setRegion(p.regions?.length ? p.regions.find((r) => r.id === 'MD')?.id ?? p.regions[0].id : undefined);
        setRegime(undefined);
      },
      () => setPack(null),
    );
  }, [packId]);

  const answers: Answers = { packId, region, resident, activity, client, revenue: Number(revenue) || 0, ...(regime ? { regime } : {}), profile };
  const [retry, setRetry] = useState(0);
  const planQ = useEngine(() => (pack && step === 4 ? makePlan(pack, answers, chain, wallet?.address, less) : null), [pack, step, packId, region, activity, client, revenue, regime, profile, less, retry, wallet?.address]);
  const plan = planQ.data;
  // A confirmation is for the figures shown: new figures need a new one.
  useEffect(() => {
    setUpperOk(false);
    setPartialOk(false);
    setYearOk(false);
  }, [plan]);
  // A new country or regime asks its own questions: earlier answers may not apply.
  useEffect(() => {
    setProfile({});
    setLess(false);
  }, [packId, regime]);

  if (step === 1)
    return (
      <>
        <div className="content">
          <Top step={1} />
          <h1>{t('q1')}</h1>
          <p className="muted">{t('q1Sub')}</p>
          {allQ.error !== undefined && <EngineOff />}
          <div className="field">
            <label htmlFor="country">{t('country')}</label>
            <select id="country" className="input" value={packId} onChange={(e) => setPackId(e.target.value)}>
              {all.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {pack?.regions?.length ? (
            <div className="field">
              <label htmlFor="region">{t('region')}</label>
              <select id="region" className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {pack.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {regionName(pack!, r.id)}
                  </option>
                ))}
              </select>
              <span className="tiny muted">{t('regionNote')}</span>
            </div>
          ) : null}
          <div className="card">
            <p className="small" style={{ fontWeight: 500 }}>
              {t('days183')}
            </p>
            <Seg value={resident} onChange={setResident} options={[['yes', t('yes')], ['no', t('no')], ['unsure', t('unsure')]]} />
            {resident !== 'yes' && (
              <p className="tiny muted">{t('residenceHelp')}</p>
            )}
          </div>
        </div>
        <div className="footer">
          <Button testid="next-1" onClick={() => setStep(2)} disabled={!pack}>
            {t('continue')}
          </Button>
        </div>
      </>
    );

  if (step === 2)
    return (
      <>
        <div className="content">
          <Top onBack={() => setStep(1)} step={2} />
          <h1>{t('q2')}</h1>
          <p className="muted">{t('q2Sub')}</p>
          {ACTIVITIES.map((a) => (
            <Option key={a} testid={`activity-${a}`} on={activity === a} title={activityText(a)[0]} sub={activityText(a)[1]} onClick={() => setActivity(a)} />
          ))}
        </div>
        <div className="footer">
          <Button testid="next-2" onClick={() => setStep(3)}>
            {t('continue')}
          </Button>
        </div>
      </>
    );

  if (step === 3)
    return (
      <>
        <div className="content">
          <Top onBack={() => setStep(2)} step={3} />
          <h1>{t('q3')}</h1>
          <p className="muted">{t('q3Sub')}</p>
          {CLIENTS.map((k) => (
            <Option key={k} testid={`client-${k}`} on={client === k} title={clientText(k)[0]} sub={clientText(k)[1]} onClick={() => setClient(k)} />
          ))}
          {regimes.length > 0 && (
            <>
              {/* France: the owner says how they are taxed; elsewhere a regime takes the place of the VAT. */}
              <h2>{packId === 'fr' ? t('regimeAsk', { country: countryName('FR') }) : t('regimeQ')}</h2>
              <Option testid="regime-general" on={!regime} title={t(packId === 'fr' ? 'regimeByActivity' : 'regimeAuto')} sub={packId === 'fr' ? t('regimeByActivitySub') : t('regimeAutoSub', { vat: salesTax(pack, region) })} onClick={() => setRegime(undefined)} />
              {regimes.map((r) => (
                <Option key={r.id} testid={`regime-${r.id}`} on={regime === r.id} title={packId === 'fr' ? t(`regime_${r.id.replace(/-/g, '_')}` as Key) : r.label.split(':')[0]} sub={packId === 'fr' ? '' : t('regimeSub', { vat: salesTax(pack, region) })} onClick={() => setRegime(r.id)} />
              ))}
            </>
          )}
          <div className="field">
            <label htmlFor="revenue">{t('revenueQ', { cur: pack?.currency ?? 'EUR' })}</label>
            <input id="revenue" className="input" inputMode="numeric" value={revenue} onChange={(e) => setRevenue(e.target.value.replace(/[^\d]/g, ''))} />
            <span className="tiny muted">{t('revenueNote')}</span>
          </div>
        </div>
        <div className="footer">
          <Button testid="next-3" onClick={() => setStep(4)}>
            {t('seePlan')}
          </Button>
        </div>
      </>
    );

  if (!plan || !pack)
    return step === 4 && planQ.error ? (
      <div className="content">
        <Top onBack={() => setStep(3)} step={4} />
        <EngineOff onRetry={() => setRetry((n) => n + 1)} />
      </div>
    ) : null;
  const s = plan.setup;
  const parts = planParts(plan);
  // What is shown is exactly what the vault would be configured with: the service's instruction.
  const r = parts.rule;
  const reservePart = plan.preview?.parts.find((p) => p.part === 'reserve');
  const base = 1000n * 10_000_000n;
  const gross = r ? base + (base * BigInt(r.vatBps)) / 10_000n : base;
  const ex = r ? split(r, gross) : { net: gross, vat: 0n, reserve: 0n };
  const reserveOnly = ex.reserve - ex.vat;
  const w = (x: bigint) => `${Number((x * 1000n) / (gross || 1n)) / 10}%`;
  const [precLabel, precTone] = precisionText(s.precision);
  // The feed on the network holds the country's standard rate: not the one of the Canary Islands, Melilla, Madeira or the Azores.
  const canFollow = s.vat.treatment === 'standard' && s.vat.rate === 'standard';
  const blockedText = (part: string) => (part === 'vat' ? t('vat') : t('incomeReserveShort'));
  const canCreate = !!r && (!parts.upperBound || upperOk) && (!parts.vatConditions || vatOk) && (!parts.provisional || yearOk) && (parts.blocked.length === 0 || partialOk);
  return (
    <>
      <div className="content">
        <Top onBack={() => setStep(3)} />
        <h1>{t('planReady')}</h1>
        <p className="muted">{t('planSub')}</p>
        {r ? (
          <div className="card">
            <p className="small muted">{t('ifPaid', { amount: money(gross) })}</p>
            <div className="bar">
              <span style={{ width: w(ex.net), background: 'var(--yours)' }} />
              {ex.vat > 0n && <span style={{ width: w(ex.vat), background: 'var(--vat)' }} />}
              {reserveOnly > 0n && <span style={{ width: w(reserveOnly), background: 'var(--warn)' }} />}
            </div>
            <div className="row">
              <span className="dot" style={{ background: 'var(--yours)' }} />
              <span className="grow">{t('forYou')}</span>
              <b data-testid="plan-net">{money(ex.net)}</b>
            </div>
            <div className="row">
              <span className="dot" style={{ background: 'var(--vat)' }} />
              <span className="grow">{vatLabel(plan.preview!.vat.treatment, plan.preview!.vat.bps, salesTax(pack, region))}</span>
              <b data-testid="plan-vat">{money(ex.vat)}</b>
            </div>
            {reservePart && (
              <div className="row">
                <span className="dot" style={{ background: 'var(--warn)' }} />
                <span className="grow">
                  {t('incomeReserve', { pct: pct(reservePart.bps) })}{' '}
                  {reservePart.basis === 'verified' ? <span className={`badge ${precTone}`}>{precLabel}</span> : <span className="badge warn">{t(reservePart.basis === 'provisional-confirmed' ? 'basisProvisional' : 'basisUpperBound')}</span>}
                </span>
                <b data-testid="plan-reserve">{money(reserveOnly)}</b>
              </div>
            )}
          </div>
        ) : (
          <div className="card warn" data-testid="plan-nothing">
            <p className="small" style={{ fontWeight: 600 }}>{t('planNothing')}</p>
            <p className="tiny">{t('planNothingSub')}</p>
            <p className="tiny" data-testid="plan-vat-treatment">{vatLabel(s.vat.treatment, s.vat.bps, salesTax(pack, region))}</p>
            {plan.previewError && <Technical testid="plan-error" lines={[plan.previewError]} />}
          </div>
        )}
        {reservePart && (
          <div className="card info">
            <p className="small" style={{ fontWeight: 600, color: 'var(--primary)' }}>
              {t('whyPct', { pct: pct(reservePart.bps) })}
            </p>
            <p className="small">
              {t('whyBody', {
                place: countryName(pack.country) + (region ? ` (${regionName(pack, region)})` : ''),
                revenue: fmtNumber(Number(revenue)),
                cur: pack.currency,
                margin: s.precision !== 'none' ? t('whyMargin') : '',
              })}
            </p>
          </div>
        )}
        {parts.upperBound && (
          <div className="card warn" data-testid="plan-upper-bound">
            <p className="small" style={{ fontWeight: 600 }}>{t('planUpperBound')}</p>
            <p className="tiny">{t('planUpperBoundSub')}</p>
            <label className="row small">
              <input type="checkbox" data-testid="confirm-upper-bound" checked={upperOk} onChange={(e) => setUpperOk(e.target.checked)} />
              <span className="grow">{t('planConfirmUpperBound')}</span>
            </label>
          </div>
        )}
        {parts.vatConditions && (
          <div className="card warn" data-testid="plan-vat-conditions">
            <p className="small" style={{ fontWeight: 600 }}>
              {t('vatConditionsTitle')}
            </p>
            <p className="tiny">{t('vatConditionsSub')}</p>
            <p className="tiny">• {vatFacts(parts.vatConditions.vat?.treatment)}</p>
            <Technical lines={[...(parts.vatConditions.conditions ?? []), ...(parts.vatConditions.vat?.obligations ?? []).map((c) => `${t('vatObligation')}: ${c}`)]} />
            <label className="row small">
              <input type="checkbox" data-testid="confirm-vat-conditions" checked={vatOk} onChange={(e) => setVatOk(e.target.checked)} />
              <span className="grow">{t('vatConditionsConfirm')}</span>
            </label>
          </div>
        )}
        {parts.blocked.length > 0 && (
          <div className="card warn" data-testid="plan-provisional">
            <p className="small" style={{ fontWeight: 600 }}>{t('planBlocked')}</p>
            <p className="tiny">{t('planBlockedSub')}</p>
            {parts.blocked.map((b) => (
              <p className="tiny" key={b.part} data-testid={`blocked-${b.part}`}>
                <b>{blockedText(b.part)}</b>: {t('partLeftOut')}
              </p>
            ))}
            <Technical lines={[...parts.blocked.map((b) => b.reason), ...plan.assessment.eligibility.calculations.filter((c) => c.status === 'provisional').flatMap((c) => c.limitations.map((l) => `${l.what}: ${l.effect}`))]} />
            {r && (
              <label className="row small">
                <input type="checkbox" data-testid="confirm-partial" checked={partialOk} onChange={(e) => setPartialOk(e.target.checked)} />
                <span className="grow">{t('planConfirmPartial')}</span>
              </label>
            )}
          </div>
        )}
        {r && parts.blocked.length === 0 && !parts.upperBound && !parts.provisional && <p className="tiny muted" data-testid="plan-verified">{t('planVerified')}</p>}
        {plan.assessment.missing.length > 0 && (
          <div className="card" data-testid="plan-missing">
            <p className="small" style={{ fontWeight: 600 }}>{t('planMissing')}</p>
            <p className="tiny">{t('planMissingSub')}</p>
            <Technical lines={plan.assessment.missing.map((m) => `${m.what}: ${m.effect}`)} />
          </div>
        )}
        <LaunchNotice assessment={plan.assessment} instruction={plan.preview} less={less} onLess={setLess} />
        {parts.provisional && (
          <label className="card row small">
            <input type="checkbox" data-testid="confirm-provisional-year" checked={yearOk} onChange={(e) => setYearOk(e.target.checked)} />
            <span className="grow">{t('provYearConfirm', { year: String(parts.provisional.year) })}</span>
          </label>
        )}
        <p className="tiny muted" data-testid="not-advice">{t('notAdvice')}</p>
        <ProfileForm pack={pack} assessment={plan.assessment} profile={profile} region={region} onApply={setProfile} />
        {canFollow && (
          <div className="card" data-testid="follow-rate">
            <div className="row">
              <div className="grow">
                <p style={{ fontWeight: 500 }}>{t('followLaw')}</p>
                <p className="small muted">{t('followLawSub')}</p>
              </div>
              <Toggle on={follow} onClick={() => setFollow(!follow)} label={t('followLaw')} />
            </div>
          </div>
        )}
      </div>
      <div className="footer">
        <Button
          testid="create-vault"
          disabled={!canCreate}
          onClick={() =>
            run(t('creatingVault'), async (step) => {
              const v = await createVault(chain, wallet!, plan, answers, step, { confirmUpperBound: parts.upperBound && upperOk, confirmVatConditions: !!parts.vatConditions && vatOk, ...(parts.provisional && yearOk ? { confirmProvisionalYear: parts.provisional.year } : {}), partial: parts.blocked.length > 0 && partialOk });
              if (follow && canFollow) {
                step(t('stepFollow'));
                try {
                  await followLaw(chain, wallet!, v, pack.country);
                } catch {
                  /* the vault works without it; the user can turn it on in Ajustes */
                }
              }
              setVault(v);
            })
          }
        >
          {t('createVault')}
        </Button>
      </div>
    </>
  );
}
