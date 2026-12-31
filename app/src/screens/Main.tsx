import { useEffect, useState } from 'react';
import { InstallCard } from '../install';
import { normalizeAmount, parseAmount, dayString, type PeriodKind, formatAmount, payableUnits, requestTotals, taxToolCsv, TAX_TOOLS, toCsv, accountantSummary, accountantCsv, type PaymentRequest, type TaxTool, guardStopOp, payLinkHash } from 'kyros';
import { mixedOf, reclaimMixedVat, setAsideMissingVat, abroadSuspects, cancelCorrection, convertNow, ensureAbroadInbox, expectPayment, provisionalOf, withholdingCounted, keepVat, reclaimAbroadVat, followLaw, money, needsProfile, basisReserveBps, taxBasisReview, payBucket, proposeEuroReserve, vaultRequest, releaseDue, simulateClientPayment, type Held } from '../kyros';
import { countryName } from '../packs';
import { Deadlines, Leaf, NoticeReader, ScheduledList, SplitBar, deadlineLabel } from './Taxes';
import { Button, LangPicker, LegalLinks, pct, salesTax, Skeleton, standardVat, Tabs, Toggle, Top, TxLink, useApp } from '../ui';
import { activityText, clientText } from './Start';
import { ExpensesCard } from './Expenses';
import { BooksLink } from './Books';
import { GermanBooksLink } from './BooksDe';
import { GermanVatLink } from './VatDe';
import { VatYearLink } from './VatYear';
import { CouplePtLink } from './CouplePt';
import { ChoicesFrLink } from './ChoicesFr';
import { RegimePtLink } from './RegimePt';
import { ImprovementsLink } from './Improvements';
import { CryptoLink } from './Crypto';
import { FamilyLink } from './Family';
import { FilingsLink } from './Filings';
import { ForalLink } from './Foral';
import { ObjectiveLink } from './Objective';
import { ResidenceLink } from './Residence';
import { ContributionsLink } from './Contributions';
import { TradeLink } from './Trade';
import { InsuranceLink } from './Insurance';
import { HouseholdLink } from './Household';
import { QuartersLink } from './Quarters';
import { useEngine, useTaxEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { ArchivedBanner, MoveCard, PreviousVaults } from './Move';
import { WalletsCard } from './Wallets';
import { PublicMoneyLink } from './PublicMoney';
import { fmtDate as fmtDay, fmtDateTime, fmtNumber, fmtTime, getLang, locale, t, type Key } from '../i18n';

const UNIT = 10_000_000n;
const bucketLabel = (b: string) => t(b === 'vat' ? 'bucketVat' : b === 'social' ? 'bucketFixed' : 'bucketIncome');
const fmtDate = (secs: bigint) => fmtDay(new Date(Number(secs) * 1000));

/** The payment address: what the user shares so that every payment splits itself. */
/** CBVAULT…AAAA: an address shortened in the middle (the full one is in the title and copied whole). */
const short = (a: string) => (a.length > 20 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a);

/** A person's first name from the wallet label, if it is one (not an address or the default). */
const firstName = (label: string) => (/^[GC][A-Z0-9]{20,}/.test(label) || label === 'Kyros' || label.startsWith('Test') ? '' : label.trim().split(/\s+/)[0]);
const initials = (label: string) => {
  const n = firstName(label) ? label.trim().split(/\s+/) : ['K'];
  return (n[0][0] + (n[1]?.[0] ?? '')).toUpperCase();
};

function PayAddress() {
  const { vault, setVault, wallet, chain, run, go } = useApp();
  const [which, setWhich] = useState<'home' | 'abroad'>('home');
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const address = which === 'abroad' ? vault?.abroadInbox : vault?.inbox;
  useEffect(() => {
    if (!address) return setQr(null);
    import('qrcode').then((q) => q.toDataURL(address, { margin: 1, width: 240 }).then(setQr)).catch(() => setQr(null));
  }, [address]);
  if (!vault) return null;
  const copy = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the address is selectable below */
    }
  };
  const share = () => address && navigator.share?.({ title: 'Kyros', text: t('shareText', { address }) }).catch(() => {});
  const make = () =>
    wallet &&
    run(t('abroadMaking'), async (step) => {
      setVault(await ensureAbroadInbox(chain, wallet, vault, step));
    });
  // Without VAT there is nothing to tell apart: one address does it all.
  const twoAddresses = vault.rule.vatBps > 0;
  return (
    <div className="card" data-testid="pay-address">
      <div className="row spread">
        <span style={{ fontWeight: 600 }}>{t('payAddress')}</span>
        <span className="badge ok">{t('automatic')}</span>
      </div>
      {twoAddresses && (
        <div className="seg" role="tablist" aria-label={t('payAddress')}>
          <button role="tab" aria-selected={which === 'home'} className={which === 'home' ? 'on' : ''} onClick={() => setWhich('home')} data-testid="addr-home">
            {t('clientsHome')}
          </button>
          <button role="tab" aria-selected={which === 'abroad'} className={which === 'abroad' ? 'on' : ''} onClick={() => setWhich('abroad')} data-testid="addr-abroad">
            {t('clientsAbroad')}
          </button>
        </div>
      )}
      <p className="small muted">{which === 'abroad' ? t('abroadSub') : t('payAddressSub')}</p>
      {address ? (
        <div className="row" style={{ alignItems: 'flex-start' }}>
          {qr && <img src={qr} alt={t('payAddress')} width={112} height={112} style={{ borderRadius: 8, flex: 'none' }} />}
          <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <span className="tiny mono" style={{ wordBreak: 'break-all' }} title={address} data-testid="address">
              {short(address)}
            </span>
            <div className="row">
              <Button small kind="secondary" onClick={copy}>
                {copied ? t('copied') : t('copy')}
              </Button>
              {'share' in navigator && (
                <Button small kind="secondary" onClick={share}>
                  {t('share')}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <Button testid="make-abroad" onClick={make}>
          {t('abroadMake')}
        </Button>
      )}
      {twoAddresses && (
        <button className="link small" data-testid="clients-link" onClick={() => go('clients')}>
          {t('clientsLink')}
        </button>
      )}
      <button className="link small" data-testid="request" onClick={() => go('request')}>
        {t('specialPayment')}
      </button>
    </div>
  );
}

/**
 * Payments from clients abroad that reserved VAT, and VAT on its way back.
 * One tap fixes it; the money comes back by itself after the vault's notice.
 */
function AbroadFixes({ pending = false }: { pending?: boolean }) {
  const { snap, vault, wallet, chain, run, refresh, setVault } = useApp();
  if (!snap || !vault || !wallet) return null;
  const suspects = abroadSuspects(vault, snap);
  const corrections = pending ? snap.corrections.filter((c) => c.bucket === 'vat') : [];
  const cur = (token: string) => (token === chain.cfg.tokens.eur.contract ? 'EURC' : 'USDC');
  if (!suspects.length && !corrections.length) return null;
  const back = BigInt(Math.floor(Date.now() / 1000)) + BigInt(chain.cfg.noticeSecs);
  return (
    <>
      {suspects.map((x) => (
        <section key={x.id} className="card warn" data-testid="abroad-suspect">
          <p className="small" style={{ fontWeight: 600 }}>
            {t('abroadPaidHome')}
          </p>
          <p className="small muted">{t('abroadPaidHomeSub', { gross: money(x.gross, cur(x.token)), who: short(x.from), vat: money(x.vat, cur(x.token)), date: fmtDate(back) })}</p>
          <div className="row">
            <Button
              small
              testid="reclaim-vat"
              onClick={() =>
                run(t('reclaiming'), async (step) => {
                  await reclaimAbroadVat(chain, wallet, vault, x, step);
                  setVault({ ...vault });
                  await refresh();
                })
              }
            >
              {t('reclaimVat', { vat: money(x.vat, cur(x.token)) })}
            </Button>
            <Button
              small
              kind="secondary"
              onClick={() => {
                keepVat(vault, x);
                setVault({ ...vault });
              }}
            >
              {t('keepVat')}
            </Button>
          </div>
        </section>
      ))}
      {corrections.map((c) => (
        <section key={c.id} className="card info" data-testid="correction">
          <p className="small" style={{ fontWeight: 600 }}>
            {t('vatComingBack', { vat: money(c.amount, cur(c.token)) })}
          </p>
          <p className="small muted">{t('vatComingBackSub', { date: fmtDateTime(new Date(Number(c.readyAt) * 1000)) })}</p>
          <button
            className="link small"
            onClick={() =>
              run(t('cancelling'), async () => {
                await cancelCorrection(chain, wallet, vault, c.id);
                await refresh();
              })
            }
          >
            {t('cancelPayment')}
          </button>
        </section>
      ))}
    </>
  );
}

/** A wallet that paid an address with VAT and one without: the user says which was right. */
function MixedPayers() {
  const { snap, vault, wallet, chain, run, refresh, setVault, go } = useApp();
  if (!snap || !vault || !wallet || vault.archivedOf) return null;
  // Wallets the abroad check already asks about are left to it.
  const asked = new Set(abroadSuspects(vault, snap).map((x) => x.from));
  const list = mixedOf(vault, snap).filter((m) => !asked.has(m.from));
  if (!list.length) return null;
  const vatName = salesTax(snap.pack, vaultRequest(vault).region);
  const cur = (token: string) => (token === chain.cfg.tokens.eur.contract ? 'EURC' : 'USDC');
  const sum = (xs: { amount: bigint }[]) => xs.reduce((a, x) => a + x.amount, 0n);
  return (
    <>
      {list.map((m) => {
        const c = cur(m.withVat[0].token);
        return (
          <section key={m.from} className="card warn" data-testid="mixed-payer">
            <p className="small" style={{ fontWeight: 600 }}>
              {t('mixTitle', { vat: vatName })}
            </p>
            <p className="small muted">{t('mixBody', { who: short(m.from), vat: vatName, with: money(sum(m.withVat), c), without: money(sum(m.withoutVat), c) })}</p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <Button
                small
                testid="mixed-set-aside"
                onClick={() =>
                  run(t('mixYes', { amount: money(m.missingVat, c) }), async (step) => {
                    await setAsideMissingVat(chain, wallet, vault, snap, m, step);
                    setVault({ ...vault });
                    await refresh();
                  })
                }
              >
                {t('mixYes', { amount: money(m.missingVat, c) })}
              </Button>
              <Button
                small
                kind="secondary"
                testid="mixed-reclaim"
                onClick={() =>
                  run(t('mixNo', { amount: money(m.extraVat, c) }), async (step) => {
                    await reclaimMixedVat(chain, wallet, vault, snap, m, step);
                    setVault({ ...vault });
                    await refresh();
                  })
                }
              >
                {t('mixNo', { amount: money(m.extraVat, c) })}
              </Button>
            </div>
            <button className="link tiny" onClick={() => go('clients')}>
              {t('mixHint')}
            </button>
          </section>
        );
      })}
    </>
  );
}

export function Home() {
  const { snap, vault, wallet, chain, run, refresh, go } = useApp();
  const [lastTx, setLastTx] = useState<string | null>(null);
  const engineUp = useTaxEngine();
  const basis = useEngine(() => (vault?.taxBasis ? taxBasisReview(vault) : null), [vault?.vault, vault?.taxBasis?.binding.issued]);
  if (!vault || !wallet) return null;
  const s = snap;
  const reservedEur = s?.reserved.eur ?? 0n;
  const reservedUsd = s?.reserved.usd ?? 0n;
  const vat = Object.entries(s?.buckets ?? {}).find(([k]) => k === 'vat')?.[1];
  const other = Object.entries(s?.buckets ?? {}).filter(([k]) => k !== 'vat');
  const otherUsd = other.reduce((a, [, v]) => a + v.usd, 0n);
  const otherEur = other.reduce((a, [, v]) => a + v.eur, 0n);
  const received = (s?.events ?? []).filter((e) => e.kind === 'received').slice(0, 4);
  const loading = s === null;
  const empty = !!s && s.spendable.usd + s.spendable.eur + reservedUsd + reservedEur === 0n && received.length === 0;
  // Testnet only: a simulated client pays with test money. On mainnet, real clients pay through the payment link.
  const simulate = chain.cfg.network === 'mainnet' ? null : (
    <Button
      kind={empty ? 'primary' : 'secondary'}
      small={!empty}
      testid="simulate-payment"
      onClick={() =>
        run(t('clientPaying'), async (step) => {
          step(t('stepClient'));
          const h = await simulateClientPayment(chain, vault.vault, 1210n * UNIT);
          setLastTx(h);
          step(t('stepReading'));
          await refresh();
        })
      }
    >
      {t('simulate1210')}
    </Button>
  );
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <header className="greet">
          <div className="grow">
            <h1>{firstName(wallet.label) ? `${t('hello')}, ${firstName(wallet.label)}` : t('hello')}</h1>
            <p className="small muted">
              {countryName(vault.answers.packId.toUpperCase())} · {activityText(vault.answers.activity)[0]}
            </p>
          </div>
          <span className="avatar" aria-hidden>
            {initials(wallet.label)}
          </span>
        </header>
        <ArchivedBanner />
        <GuardCards />
        <MoveCard />
        <AbroadFixes />
        <MixedPayers />
        {empty && (
          <section className="card start" data-testid="start-here">
            <h2 style={{ margin: 0, fontSize: 18 }}>{t('startTitle')}</h2>
            <p className="small muted">{t(chain.cfg.network === 'mainnet' ? 'startSubMainnet' : 'startSub')}</p>
            {simulate}
            <button className="link" onClick={() => document.querySelector('[data-testid=pay-address]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              {t('startShare')}
            </button>
            {lastTx && <TxLink hash={lastTx} />}
          </section>
        )}
        {loading && (
          <section className="vault" aria-busy="true" aria-label={t('loading')}>
            <span className="skel" style={{ width: '38%', height: 14 }} />
            <span className="skel" style={{ width: '62%', height: 40 }} />
            <span className="skel" style={{ width: '100%', height: 14 }} />
            <span className="skel" style={{ width: '80%', height: 28 }} />
          </section>
        )}
        {!loading && (
        <section className="vault" aria-label={t('canSpend')}>
          <div data-testid="spendable" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="small muted">{t('canSpend')}</span>
            <span className="big">
              {money(s?.spendable.usd ?? 0n)}
              <small>USDC</small>
            </span>
            {(s?.spendable.eur ?? 0n) > 0n && <span className="small muted">{t('andEur', { amount: money(s!.spendable.eur) })}</span>}
          </div>
          <SplitBar yours={(s?.spendable.usd ?? 0n) + (s?.spendable.eur ?? 0n)} vat={(vat?.usd ?? 0n) + (vat?.eur ?? 0n)} income={otherUsd + otherEur} />
          <hr />
          <div data-testid="reserved" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row spread">
              <span className="small muted">
                {t('setAside')}
                {reservedEur > 0n ? t('inEuros') : ''}
              </span>
              {reservedUsd + reservedEur > 0n && <span className="badge ok">{t('onTrack')}</span>}
            </div>
            <span className="amount">
              {reservedEur > 0n ? `${money(reservedEur)} €` : ''}
              {reservedEur > 0n && reservedUsd > 0n ? ' + ' : ''}
              {reservedUsd > 0n || reservedEur === 0n ? (
                <>
                  {money(reservedUsd)}
                  <small>USDC</small>
                </>
              ) : (
                ''
              )}
            </span>
            {reservedUsd + reservedEur > 0n && (
            <div className="row tiny muted" style={{ gap: 16 }}>
              <span className="row" style={{ gap: 6 }}>
                <i className="dot" style={{ background: 'var(--vat)' }} />
                {t('vat')} <b className="num" style={{ color: 'var(--ink)' }}>{money((vat?.usd ?? 0n) + (vat?.eur ?? 0n))}</b>
              </span>
              <span className="row" style={{ gap: 6 }}>
                <i className="dot" style={{ background: 'var(--income)' }} />
                {t('incomeTax')} <b className="num" style={{ color: 'var(--ink)' }}>{money(otherUsd + otherEur)}</b>
              </span>
            </div>
            )}
            {s?.deadlines?.[0] && (
              <div className="row">
                <Leaf iso={s.deadlines[0].date} />
                <div className="grow">
                  <p className="small" style={{ fontWeight: 550 }}>
                    {deadlineText(s.deadlines[0])}
                  </p>
                  <p className="tiny muted">{t('nextDeadlineShort')}</p>
                </div>
                <Button small onClick={() => go('pay')}>
                  {t('pay')}
                </Button>
              </div>
            )}
            {!s?.deadlines?.[0] && (
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <Button small onClick={() => go('pay')}>
                  {t('pay')}
                </Button>
              </div>
            )}
          </div>
        </section>
        )}
        {!vault.archivedOf && <PayAddress />}
        {engineUp === false && <EngineOff />}
        {needsProfile(vault) && !vault.archivedOf && (
          <div className="card warn" data-testid="profile-needed">
            <p className="small" style={{ fontWeight: 600 }}>{t('upgradeTitle')}</p>
            <p className="tiny">{t('upgradeSub')}</p>
            <Button small kind="secondary" testid="open-profile" onClick={() => go('profile')}>
              {t('upgradeOpen')}
            </Button>
          </div>
        )}
        {provisionalOf(vault) && (
          <div className="card warn" data-testid="provisional-reserve">
            <p className="small" style={{ fontWeight: 600 }}>{t('provYearHome', { year: String(provisionalOf(vault)!.year) })}</p>
            <p className="tiny">{t('provYearHomeSub', { prev: String(provisionalOf(vault)!.rulesOf) })}</p>
          </div>
        )}
        {basis.data?.changed && (
          <div className="card warn" data-testid="tax-basis-changed">
            <p className="small" style={{ fontWeight: 600 }}>{t('taxBasisChanged')}</p>
            <p className="tiny">
              {t('taxBasisChangedSub', {
                current: pct(vault.taxBasis ? basisReserveBps(vault.taxBasis) : 0),
                next: basis.data.reserveBps === undefined ? '—' : pct(basis.data.reserveBps),
                version: basis.data.to.pack.version,
                prov: basis.data.provisional ? t('taxBasisProvisional') : '',
              })}
            </p>
          </div>
        )}
        <ExpensesCard />
        <WalletsCard />
        {received.length > 0 && (
          <div className="list">
            <h2>{t('lastPayments')}</h2>
            {received.map((e) => (
              <div className="item" key={e.txHash}>
                <div className="grow">
                  <div style={{ fontWeight: 500 }}>{t('paymentOf', { amount: formatAmount(e.gross ?? 0n) })}</div>
                  <div className="small muted">{fmtDateTime(new Date(e.closedAt))}</div>
                </div>
                <b>+{money(e.net ?? 0n)}</b>
              </div>
            ))}
          </div>
        )}
        {simulate && !empty && !loading && (
          <div className="card warn">
            <p className="small" style={{ fontWeight: 600 }}>
              {t('tryPayment')} <span className="badge warn">Testnet</span>
            </p>
            <p className="small muted">{t('tryPaymentSub')}</p>
            {simulate}
            {lastTx && <TxLink hash={lastTx} />}
          </div>
        )}
      </div>
      <Tabs current="home" />
    </>
  );
}

export function Request() {
  const { vault, snap, chain, wallet, run, go, refresh } = useApp();
  const [client, setClient] = useState('Acme Software SL');
  const [number, setNumber] = useState(`2026A-${String(Math.floor(Math.random() * 900) + 100)}`);
  const [base, setBase] = useState('1000');
  const isEsBusiness = vault?.answers.packId === 'es' && vault?.answers.client === 'business-local';
  const [withhold, setWithhold] = useState(isEsBusiness);
  const [done, setDone] = useState<{ ref: string; hash: string; payable: bigint } | null>(null);
  if (!vault || !wallet) return null;
  const vatBps = vault.rule.vatBps;
  const req: PaymentRequest = {
    invoiceNumber: number,
    currency: 'EUR',
    withholding: withhold ? { rate: '15' } : undefined,
    payTo: { address: vault.vault, asset: 'USDC' },
    lines: [{ description: t('invoiceTo', { number, client }), quantity: '1', unitPrice: normalizeAmount(base) ?? '0', vatRate: String(vatBps / 100) }],
  };
  let tot: ReturnType<typeof requestTotals> | null = null;
  try {
    tot = requestTotals(req);
  } catch {
    tot = null;
  }
  const reserveBps = vault.rule.buckets.reduce((a, b) => a + b.bps, 0);
  const bucket = vault.rule.buckets[0]?.name ?? 'income_tax';
  return (
    <>
      <div className="content">
        <Top onBack={() => go('home')} />
        <h1>{t('requestTitle')}</h1>
        {!done && <p className="muted">{t('specialSub')}</p>}
        {!done ? (
          <>
            <div className="field">
              <label htmlFor="req-client">{t('client')}</label>
              <input id="req-client" name="client" autoComplete="organization" className="input" value={client} onChange={(e) => setClient(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="req-number">{t('invoiceNo')}</label>
              <input id="req-number" name="invoice" autoComplete="off" spellCheck={false} className="input" value={number} onChange={(e) => setNumber(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="req-base">{t('amountNoVat')}</label>
              <input id="req-base" name="amount" autoComplete="off" className="input" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value.replace(/[^\d.,\s'’]/g, ''))} />
            </div>
            {tot && (
              <div className="card">
                <div className="row spread small">
                  <span className="muted">{t('base')}</span>
                  <b>{cents(tot.net)} €</b>
                </div>
                <div className="row spread small">
                  <span className="muted">
                    {salesTax(snap?.pack, vaultRequest(vault).region)} {pct(vatBps)} <span className="badge ok">{t('automatic')}</span>
                  </span>
                  <b>{cents(tot.tax)} €</b>
                </div>
                <div className="row spread small">
                  <span className="muted">{t('withholding15')}</span>
                  <Toggle on={withhold} onClick={() => setWithhold(!withhold)} label={t('withholding15')} />
                </div>
                {withhold && (
                  <div className="row spread small">
                    <span className="muted">{t('withheld')}</span>
                    <b>−{cents(tot.withheld)} €</b>
                  </div>
                )}
                <div className="row spread">
                  <b>{t('willPay')}</b>
                  <span className="amount" style={{ fontSize: 20 }}>
                    {cents(tot.payable)} €
                  </span>
                </div>
              </div>
            )}
            <div className="card info">
              <p className="small">{t('ownInvoiceNote')}</p>
            </div>
          </>
        ) : (
          <>
            <div className="card ok">
              <p style={{ fontWeight: 600 }}>{t('registered')}</p>
              <p className="small">{t('registeredBody', { number, wh: withhold ? t('andWithholding') : '' })}</p>
              <TxLink hash={done.hash} />
            </div>
            <div className="field">
              <label htmlFor="req-link">{t('payLinkLabel')}</label>
              <input id="req-link" className="input mono" readOnly value={`${location.origin}${import.meta.env.BASE_URL}${payLinkHash({ vault: vault.vault, refHex: done.ref, amount: done.payable })}`} onFocus={(e) => e.currentTarget.select()} />
            </div>
          </>
        )}
      </div>
      <div className="footer">
        {!done ? (
          <Button
            testid="register-request"
            disabled={!tot || tot.net <= 0n}
            onClick={() =>
              run(t('registering'), async (step) => {
                step(t('confirmWallet'));
                const r = await expectPayment(chain, wallet, vault.vault, req, reserveBps, bucket, withholdingCounted(vault));
                setDone({ ref: Buffer.from(r.reference).toString('hex'), hash: r.hash, payable: payableUnits(req) });
              })
            }
          >
            {t('registerAndLink')}
          </Button>
        ) : (
          <>
            <Button
              testid="simulate-request-payment"
              onClick={() =>
                run(t('clientPayingInvoice'), async () => {
                  await simulateClientPayment(chain, vault.vault, done.payable, Buffer.from(done.ref, 'hex'));
                  await refresh();
                  go('home');
                })
              }
            >
              {t('simulateClientPays')}
            </Button>
            <Button kind="secondary" onClick={() => navigator.clipboard?.writeText(`${location.origin}${import.meta.env.BASE_URL}${payLinkHash({ vault: vault.vault, refHex: done.ref, amount: done.payable })}`)}>
              {t('copyLink')}
            </Button>
          </>
        )}
      </div>
    </>
  );
}

/** "3T 2026", "octubre 2026", "2026" or "2026 · 1/2" for a period of the vault. */
export function periodText(kind: PeriodKind | null, id: number): string {
  if (!kind) return String(id);
  switch (kind.kind) {
    case 'Quarter':
      return t('periodQ', { q: (id % 4) + 1, y: Math.floor(id / 4) });
    case 'Month':
      return new Date(Date.UTC(Math.floor(id / 12), id % 12, 1)).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
    case 'Year':
      return String(id);
    case 'Months': {
      const per = 12 / kind.months;
      return t('periodPart', { i: (id % per) + 1, n: per, y: Math.floor(id / per) });
    }
    default:
      return `#${id}`;
  }
}

// A due date ends at midnight UTC: in Spain that is already the next day, so the
// day is the contract's (UTC) day, shown at noon so no time zone moves it.
// Cents shown the way the language writes them ("1.060,00" in Spanish).
const cents = (c: bigint) => fmtNumber(Number(c) / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dueDay = (secs: bigint) => fmtDay(new Date(`${dayString(secs)}T12:00:00Z`));
const deadlineText = deadlineLabel;

export function Pay() {
  const { vault, snap, chain, wallet, run, go, refresh } = useApp();
  const [hashes, setHashes] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  if (!vault || !wallet) return null;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const held = snap?.held ?? [];
  const vatRows = held.filter((h) => h.bucket === 'vat');
  const key = (h: Held) => `${h.period}|${h.bucket}|${h.token}`;
  const cur = (h: Held) => (h.which === 'eur' ? 'EURC' : 'USDC');
  const payOne = (h: Held) =>
    run(t('paying'), async (step) => {
      const raw = amounts[key(h)];
      const typed = raw ? normalizeAmount(raw) : null;
      if (raw && typed === null) throw new Error(t('badAmount', { max: money(h.amount) }));
      const amount = typed ? parseAmount(typed.replace(/(\.\d{7})\d+$/, '$1')) : h.amount;
      if (amount <= 0n || amount > h.amount) throw new Error(t('badAmount', { max: money(h.amount) }));
      step(t('payingBucket', { what: bucketLabel(h.bucket), cur: cur(h) }));
      setHashes([await payBucket(chain, wallet, vault, h, amount)]);
      await refresh();
    });
  return (
    <>
      <div className="content">
        <Top onBack={() => go('home')} />
        <h1>{t('payTaxes')}</h1>
        <p className="muted">{t('paySub')}</p>
        <Deadlines />
        <NoticeReader />
        <ScheduledList />
        <div className="card">
          <p style={{ fontWeight: 600 }}>{t('setAsideByTax')}</p>
          {!snap && <Skeleton rows={3} />}
          {snap && held.length === 0 && <p className="small muted">{t('nothingYet')}</p>}
          {held.map((h) => {
            const past = h.dueAt > 0n && h.dueAt <= now;
            return (
              <div key={key(h)} className="deadline">
                <span className="dot" style={{ background: h.bucket === 'vat' ? 'var(--vat)' : 'var(--income)', marginTop: 6 }} />
                <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div className="row spread" style={{ alignItems: 'baseline' }}>
                    <span className="what">
                      {bucketLabel(h.bucket)}, {periodText(snap?.periodKind ?? null, h.period)}
                    </span>
                    <b className="num" style={{ whiteSpace: 'nowrap' }}>
                      {money(h.amount)} <span className="tiny muted">{cur(h)}</span>
                    </b>
                  </div>
                  <span className={`tiny ${past ? '' : 'muted'}`}>
                    {h.dueAt > 0n ? (past ? t('pastDue', { date: dueDay(h.dueAt) }) : `${t('payBefore', { date: dueDay(h.payBy) })}${h.payBy !== h.dueAt ? `; ${t('lockOn', { date: dueDay(h.dueAt) })}` : ''}`) : ''}
                  </span>
                  {editing === key(h) && (
                    <input
                      className="input"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={t('amount')}
                      placeholder={`${money(h.amount)}…`}
                      value={amounts[key(h)] ?? ''}
                      onChange={(e) => setAmounts({ ...amounts, [key(h)]: e.target.value.replace(/[^\d.,]/g, '') })}
                    />
                  )}
                  <div className="row" style={{ marginTop: 2 }}>
                    <Button small onClick={() => payOne(h)}>
                      {t('pay')}
                    </Button>
                    {editing !== key(h) && (
                      <button className="link" onClick={() => setEditing(key(h))}>
                        {t('otherAmount')}
                      </button>
                    )}
                    {past && (
                      <Button
                        small
                        kind="secondary"
                        onClick={() =>
                          run(t('releasing'), async () => {
                            setHashes([await releaseDue(chain, wallet, vault, h)]);
                            await refresh();
                          })
                        }
                      >
                        {t('release')}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {/* The steps through an anchor are the testnet flow: on mainnet the tax goes back to the owner's wallet. */}
        {chain.cfg.network !== 'mainnet' && (
          <>
            <h2>{t('howPaid')}</h2>
            <div className="list">
              {(['how1', 'how2', 'how3'] as const).map((k, i) => (
                <div className="item small" key={k} style={{ alignItems: 'flex-start' }}>
                  <span className="leaf" style={{ width: 28, padding: '5px 0', borderRadius: 8 }} aria-hidden="true">
                    <span className="m" style={{ marginTop: 0, color: 'var(--ink)', fontWeight: 600 }}>{i + 1}</span>
                  </span>
                  <span className="grow">{t(k).replace(/^\d+\s*·\s*/, '')}</span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="card warn">
          <p className="small">{t(chain.cfg.network === 'mainnet' ? 'mainnetDestination' : 'testnetDestination')}</p>
        </div>
        {hashes.map((h) => (
          <TxLink key={h} hash={h} />
        ))}
      </div>
      <div className="footer">
        <Button
          testid="pay-taxes"
          disabled={vatRows.length === 0}
          onClick={() =>
            run(t('paying'), async (step) => {
              const hs: string[] = [];
              for (const h of vatRows) {
                step(t('payingBucket', { what: `${bucketLabel(h.bucket)} ${periodText(snap?.periodKind ?? null, h.period)}`, cur: cur(h) }));
                hs.push(await payBucket(chain, wallet, vault, h, h.amount));
              }
              setHashes(hs);
              await refresh();
            })
          }
        >
          {t('payVatAll')}
        </Button>
      </div>
    </>
  );
}

export function Settings() {
  const { vault, snap, chain, wallet, run, refresh, setWallet, setVault, go } = useApp();
  if (!vault || !wallet) return null;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const euroActive = !!snap?.conversion;
  const euroPending = snap?.pendingConversionAt && snap.pendingConversionAt > now ? snap.pendingConversionAt : null;
  const reserveBps = vault.rule.buckets.reduce((a, b) => a + b.bps, 0);
  return (
    <>
      <div className="content" style={{ gap: 10 }}>
        <h1>{t('settings')}</h1>
        <LangPicker />
        <InstallCard always />
        <h2>{t('yourSituation')}</h2>
        <div className="card" style={{ gap: 6 }}>
          <div className="row spread small">
            <span>{t('country')}</span>
            <span className="muted">{countryName(vault.answers.packId.toUpperCase())}</span>
          </div>
          <div className="row spread small">
            <span>{t('activity')}</span>
            <span className="muted">{activityText(vault.answers.activity)[0]}</span>
          </div>
          <div className="row spread small">
            <span>{t('clients')}</span>
            <span className="muted">{clientText(vault.answers.client)[0]}</span>
          </div>
          <div className="row spread small">
            <span>{t('split')}</span>
            <span className="muted">
              {t('splitValue', { vat: pct(vault.rule.vatBps), res: pct(reserveBps) })}
            </span>
          </div>
          {!vault.archivedOf && !vault.move && (
            <Button small kind="secondary" testid="change-country" onClick={() => go('move')}>
              {t('changeCountry')}
            </Button>
          )}
        </div>
        <MoveCard />
        <PreviousVaults />
        {!vault.archivedOf && (
          <button className="card link-card" data-testid="business-wallets" onClick={() => go('wallets')}>
            <div className="row spread">
              <b>{t('walletsTitle')}</b>
              <span aria-hidden>›</span>
            </div>
            <span className="small muted">{t('walletsSub')}</span>
          </button>
        )}
        {!vault.archivedOf && (
          <button className="card link-card" data-testid="fixed-link" onClick={() => go('fixed')}>
            <div className="row spread">
              <b>{t('fixedTitle')}</b>
              <span aria-hidden>›</span>
            </div>
            <span className="small muted">{t('fixedLink')}</span>
          </button>
        )}
        {!vault.archivedOf && (
          <button className="card link-card" data-testid="payout-link" onClick={() => go('payout')}>
            <div className="row spread">
              <b>{t('payoutTitle')}</b>
              <span aria-hidden>›</span>
            </div>
            <span className="small muted">{t('payoutLink')}</span>
          </button>
        )}
        <ImprovementsLink />
        <QuartersLink />
        <BooksLink />
        <ContributionsLink />
        <TradeLink />
        <InsuranceLink />
        <HouseholdLink />
        <GermanBooksLink />
        <GermanVatLink />
        <VatYearLink />
        <CouplePtLink />
        <ChoicesFrLink />
        <RegimePtLink />
        <CryptoLink />
        <FamilyLink />
        <ForalLink />
        <ObjectiveLink />
        <FilingsLink />
        <ResidenceLink />
        <PublicMoneyLink />
        {!vault.archivedOf && (
          <button className="card link-card" data-testid="sell-online" onClick={() => go('shop')}>
            <div className="row spread">
              <b>{t('sellOnline')}</b>
              <span aria-hidden>›</span>
            </div>
            <span className="small muted">{t('shopSub')}</span>
          </button>
        )}
        <h2>{t('eurosAndLaw')}</h2>
        <div className="card">
          <div className="row">
            <div className="grow">
              <p style={{ fontWeight: 500 }}>{t('keepEuros')}</p>
              <p className="small muted">
                {euroActive
                  ? t('eurosOn')
                  : euroPending
                    ? t('eurosPending', { time: fmtTime(new Date(Number(euroPending) * 1000)) })
                    : t('eurosOff')}
              </p>
            </div>
            <Toggle
              on={euroActive || !!euroPending}
              disabled={euroActive || !!euroPending || !chain.cfg.conversion}
              label={t('keepEuros')}
              onClick={() =>
                run(t('turningEuros'), async () => {
                  await proposeEuroReserve(chain, wallet, vault);
                  await refresh();
                })
              }
            />
          </div>
          {euroActive && (snap?.reserved.usd ?? 0n) > 0n && (
            <Button
              kind="secondary"
              small
              onClick={() =>
                run(t('converting'), async () => {
                  await convertNow(chain, vault, snap!.period);
                  await refresh();
                })
              }
            >
              {t('convertNow', { amount: money(snap!.reserved.usd) })}
            </Button>
          )}
          {(snap?.feed || vault.rule.vatBps === standardVat(snap?.pack)) && (
            <div className="row" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div className="grow">
                <p style={{ fontWeight: 500 }}>{t('followLaw')}</p>
                <p className="small muted">{snap?.feed ? t('followsLaw', { country: countryName(snap.feed.country) }) : t('followLawOff')}</p>
              </div>
              <Toggle
                on={!!snap?.feed}
                disabled={!!snap?.feed}
                label={t('followLaw')}
                onClick={() =>
                  run(t('turningOn'), async () => {
                    await followLaw(chain, wallet, vault, vault.answers.packId.toUpperCase());
                    await refresh();
                  })
                }
              />
            </div>
          )}
          <div className="row" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <div className="grow">
              <p style={{ fontWeight: 500 }}>{t('yieldTitle')}</p>
              <p className="small muted">{t('yieldSoon')}</p>
            </div>
            <Toggle on={false} disabled label={t('yieldTitle')} onClick={() => {}} />
          </div>
        </div>
        <h2>{t('account')}</h2>
        <div className="card" style={{ gap: 6 }}>
          <div className="small">
            Wallet ({wallet.label}): <span className="mono" title={wallet.address}>{short(wallet.address)}</span>
          </div>
          <div className="small">
            {t('vault')}: <span className="mono" title={vault.vault}>{short(vault.vault)}</span>
          </div>
          <div className="small">
            {t('payAddress')}: <span className="mono" title={vault.inbox}>{short(vault.inbox)}</span>
          </div>
          <button
            className="link"
            onClick={async () => {
              await wallet.disconnect();
              setVault(null);
              setWallet(null);
            }}
          >
            {t('signOut')}
          </button>
        </div>
        <h2>{t('privacyTitle')}</h2>
        <div className="card" data-testid="privacy">
          <p className="small">{t('privacyBody')}</p>
          <p className="small muted">{t('privacyChain')}</p>
          <p className="small" data-testid="privacy-network" style={{ fontWeight: 500 }}>
            {t(chain.cfg.network === 'mainnet' ? 'mainnetBetaNote' : 'privacyTestnet')}
          </p>
          <LegalLinks />
        </div>
      </div>
      <Tabs current="settings" />
    </>
  );
}

const KNOWN_EVENTS = ['received', 'tax_paid', 'released', 'converted', 'invested', 'harvested', 'correction_applied'];
const eventText = (kind: string) => t((KNOWN_EVENTS.includes(kind) ? `ev_${kind}` : 'ev_change') as Key);

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A small card for the accountant (gestor): each period's base, VAT and reserve, to download or share. Kyros does not file or pay. */
function AccountantCard() {
  const { snap, chain, vault } = useApp();
  const [copied, setCopied] = useState(false);
  if (!snap) return null;
  const cfg = chain.cfg;
  const symbol = (token: string) =>
    token === cfg.tokens.usd.contract ? cfg.tokens.usd.code : token === cfg.tokens.eur.contract ? cfg.tokens.eur.code : token === cfg.cctp?.usdc.contract ? 'USDC' : token.slice(0, 6);
  const period = String(snap.pack?.calendar.period ?? 'Quarter');
  const vatName = salesTax(snap.pack, vault ? vaultRequest(vault).region : undefined);
  const sums = accountantSummary(snap.events, period, symbol);
  if (!sums.length) return null;
  const shown = sums.slice(0, 4);
  const text = [
    t('gestorShareIntro'),
    ...shown.map((x) => `${x.period} (${x.currency}): ${t('gestorBase')} ${formatAmount(x.base)} · ${vatName} ${formatAmount(x.vat)} · ${t('gestorReserve')} ${formatAmount(x.reserve)} · ${t('gestorPaid')} ${formatAmount(x.vatPaid + x.otherPaid)}`),
  ].join('\n');
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: t('gestorTitle'), text });
        return;
      }
    } catch {
      /* the user closed the share sheet */
    }
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="card" data-testid="accountant">
      <p style={{ fontWeight: 600 }}>{t('gestorTitle')}</p>
      <p className="small muted">{t('gestorSub')}</p>
      <div className="list">
        {shown.map((x) => (
          <div className="item" key={x.period + x.currency}>
            <div className="grow">
              <div style={{ fontWeight: 500 }}>{x.period}</div>
              <div className="small muted">
                {t('gestorBase')} {money(x.base)} · {vatName} {money(x.vat)} · {t('gestorReserve')} {money(x.reserve)}
              </div>
            </div>
            <span className="small">{t('gestorPaid')} {money(x.vatPaid + x.otherPaid)}</span>
          </div>
        ))}
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button small kind="secondary" onClick={() => download(`kyros-gestor-${new Date().toISOString().slice(0, 10)}.csv`, accountantCsv(sums, vatName))}>
          {t('gestorDownload')}
        </Button>
        <Button small kind="secondary" onClick={share}>
          {copied ? t('gestorCopied') : t('gestorShare')}
        </Button>
      </div>
    </div>
  );
}

export function Activity() {
  const { snap, chain } = useApp();
  const ev = snap?.events ?? [];
  const cfg = chain.cfg;
  const symbol = (token: string) =>
    token === cfg.tokens.usd.contract ? cfg.tokens.usd.code : token === cfg.tokens.eur.contract ? cfg.tokens.eur.code : token === cfg.cctp?.usdc.contract ? 'USDC' : token.slice(0, 6);
  const day = new Date().toISOString().slice(0, 10);
  const exportFor = (tool: TaxTool | 'generic') =>
    download(`kyros-${tool}-${day}.csv`, tool === 'generic' ? toCsv(ev, chain.explorerTx.bind(chain)) : taxToolCsv(tool, ev, symbol));
  return (
    <>
      <div className="content">
        <h1>{t('movements')}</h1>
        {!snap && <Skeleton rows={4} />}
        {snap && ev.length === 0 && <p className="muted">{t('noMovements')}</p>}
        {ev.length > 0 && <AccountantCard />}
        {ev.length > 0 && (
          <div className="card" data-testid="exports">
            <p style={{ fontWeight: 600 }}>{t('exportTitle')}</p>
            <p className="small muted">{t('exportSub')}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {TAX_TOOLS.map((x) => (
                <Button key={x.id} small kind="secondary" onClick={() => exportFor(x.id)}>
                  {x.name}
                </Button>
              ))}
              <Button small kind="secondary" onClick={() => exportFor('generic')}>
                {t('exportGeneric')}
              </Button>
            </div>
          </div>
        )}
        <div className="list">
          {ev.map((e) => (
            <a className="item" key={e.txHash + e.kind} href={chain.explorerTx(e.txHash)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
              <div className="grow">
                <div style={{ fontWeight: 500 }}>{eventText(e.kind)}</div>
                <div className="small muted">{fmtDateTime(new Date(e.closedAt))}</div>
              </div>
              <b>{e.kind === 'received' ? `+${money(e.net ?? 0n)}` : e.amount ? money(e.amount) : ''}</b>
            </a>
          ))}
        </div>
      </div>
      <Tabs current="activity" />
    </>
  );
}

/** The guardian: pending changes nobody proposed from this device, each with the operation that stops it. */
function GuardCards() {
  const { snap, vault, chain, wallet, run, refresh } = useApp();
  const lang = getLang();
  const alerts = (snap?.guard ?? []).filter((a) => !a.mine);
  if (!vault || !alerts.length) return null;
  return (
    <>
      {alerts.map((a) => (
        <div key={a.tx} className={`card ${a.severity === 'critical' ? 'danger' : 'warn'}`} data-testid="guard-alert">
          <p className="tiny" style={{ fontWeight: 700 }}>
            {t(`g_${a.kind}` as Key)}
            {a.readyAt ? ` · ${fmtDateTime(new Date(Number(a.readyAt) * 1000))}` : ''}
          </p>
          <p className="small">{t('guardAdvice')}</p>
          {a.detail && <p className="tiny muted mono">{a.detail}</p>}
          <Button
            small
            testid="guard-stop"
            disabled={!wallet}
            onClick={() =>
              wallet &&
              run(t('a_stop'), async () => {
                await wallet.signAndSend(guardStopOp(chain.client, a, vault.vault, vault.inbox));
                await refresh();
              })
            }
          >
            {t('a_stop')}
          </Button>
        </div>
      ))}
    </>
  );
}

export function Alerts() {
  const { snap, vault } = useApp();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const items: { tone: string; title: string; body: string }[] = [];
  if (snap?.pendingConversionAt && snap.pendingConversionAt > now)
    items.push({ tone: 'info', title: t('al_scheduled'), body: t('al_scheduledBody', { date: fmtDateTime(new Date(Number(snap.pendingConversionAt) * 1000)) }) });
  if (snap?.feed) items.push({ tone: 'ok', title: t('al_law'), body: t('al_lawBody', { country: countryName(snap.feed.country) }) });
  if (snap?.conversion && (snap.reserved.usd ?? 0n) > 0n) items.push({ tone: 'warn', title: t('al_usd'), body: t('al_usdBody') });
  for (const d of snap?.deadlines ?? []) {
    const days = Math.ceil((new Date(`${d.date}T23:59:59Z`).getTime() - Date.now()) / 86_400_000);
    if (days > 30) break;
    items.push({ tone: days <= 7 ? 'warn' : 'info', title: days <= 0 ? t('al_deadlineToday') : days === 1 ? t('al_deadline1') : t('al_deadline', { days }), body: t('al_deadlineBody', { what: deadlineText(d), date: fmtDay(new Date(`${d.date}T12:00:00Z`)) }) });
  }
  const paid = snap?.events.filter((e) => e.kind === 'tax_paid') ?? [];
  if (paid.length) items.push({ tone: 'ok', title: t('al_paid'), body: t('al_paidBody', { n: paid.length }) });
  return (
    <>
      <div className="content">
        <h1>{t('alerts')}</h1>
        {!snap && <Skeleton rows={2} />}
        <GuardCards />
        <AbroadFixes pending />
        <MixedPayers />
        {snap && items.length === 0 && !abroadSuspects(vault!, snap).length && !mixedOf(vault!, snap).length && !snap.corrections.length && !snap.guard.some((g) => !g.mine) && <p className="muted">{t('nothingPending')}</p>}
        {items.map((i) => (
          <div key={i.title + i.body} className={`card ${i.tone}`}>
            <p className="tiny" style={{ fontWeight: 700 }}>
              {i.title}
            </p>
            <p className="small">{i.body}</p>
          </div>
        ))}
      </div>
      <Tabs current="alerts" />
    </>
  );
}

export const _unused = UNIT;
