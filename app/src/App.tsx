import { TaxProfile } from './screens/TaxProfile';
import { Books } from './screens/Books';
import { GermanBooks } from './screens/BooksDe';
import { GermanVat } from './screens/VatDe';
import { VatYear } from './screens/VatYear';
import { CouplePt } from './screens/CouplePt';
import { ChoicesFr } from './screens/ChoicesFr';
import { RegimePt } from './screens/RegimePt';
import { Improvements } from './screens/Improvements';
import { Crypto } from './screens/Crypto';
import { Family } from './screens/Family';
import { Foral } from './screens/Foral';
import { Filings } from './screens/Filings';
import { Objective } from './screens/Objective';
import { Residence } from './screens/Residence';
import { Contributions } from './screens/Contributions';
import { Trade } from './screens/Trade';
import { Insurance } from './screens/Insurance';
import { Household } from './screens/Household';
import { Quarters } from './screens/Quarters';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Chain } from './chain';
import { isMainnet, loadConfig, type AppConfig } from './config';
import { applyReadyCorrections, finishMove, freshVault, refreshOutside, learnAbroadPayers, runDueScheduled, savedVault, saveVault, snapshot, sweepInbox, type Snapshot, type VaultInfo } from './kyros';
import { countryName } from './packs';
import { AppCtx, type Ctx, type Screen } from './ui';
import { friendlyError } from './errors';
import { lazy, Suspense } from 'react';

// Screens load on demand: a client opening a payment link never downloads the owner's screens.
const Main = () => import('./screens/Main');
const Activity = lazy(() => Main().then((m) => ({ default: m.Activity })));
const Alerts = lazy(() => Main().then((m) => ({ default: m.Alerts })));
const Home = lazy(() => Main().then((m) => ({ default: m.Home })));
const Pay = lazy(() => Main().then((m) => ({ default: m.Pay })));
const Request = lazy(() => Main().then((m) => ({ default: m.Request })));
const Settings = lazy(() => Main().then((m) => ({ default: m.Settings })));
const Expenses = lazy(() => import('./screens/Expenses').then((m) => ({ default: m.Expenses })));
const Clients = lazy(() => import('./screens/Clients').then((m) => ({ default: m.Clients })));
const Wallets = lazy(() => import('./screens/Wallets').then((m) => ({ default: m.Wallets })));
const FixedFee = lazy(() => import('./screens/FixedPayout').then((m) => ({ default: m.FixedFee })));
const Payout = lazy(() => import('./screens/FixedPayout').then((m) => ({ default: m.Payout })));
const PublicMoney = lazy(() => import('./screens/PublicMoney').then((m) => ({ default: m.PublicMoney })));
const Shop = lazy(() => import('./screens/Shop').then((m) => ({ default: m.Shop })));
const Move = lazy(() => import('./screens/Move').then((m) => ({ default: m.Move })));
const Assistant = lazy(() => import('./screens/Assistant').then((m) => ({ default: m.Assistant })));
const Onboarding = lazy(() => import('./screens/Start').then((m) => ({ default: m.Onboarding })));
const Welcome = lazy(() => import('./screens/Start').then((m) => ({ default: m.Welcome })));
const PayLink = lazy(() => import('./screens/PayLink').then((m) => ({ default: m.PayLink })));
import type { Wallet } from './wallet/types';
import { getLang, setLang as applyLang, t, type Lang } from './i18n';
import { Logo } from './brand';
import { parsePayLink } from 'kyros';

export default function App() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [chain, setChain] = useState<Chain | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [vault, setVault] = useState<VaultInfo | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [busy, setBusy] = useState<{ title: string; step: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; error?: boolean; detail?: string } | null>(null);
  const [lang, setLangState] = useState<Lang>(getLang());
  const payLink = parsePayLink(location.hash);

  useEffect(() => {
    loadConfig()
      .then((c) => {
        // Refused configurations stop here: nothing of the app runs with them.
        setChain(new Chain(c));
        setCfg(c);
      })
      .catch((e: Error) => setCfgError(e.message));
  }, []);

  useEffect(() => {
    if (wallet && cfg && !(import.meta.env.DEV && location.hash.startsWith('#fixture'))) setVault(savedVault(wallet.address, cfg.deployedAt));
  }, [wallet, cfg]);

  // Development only: `#fixture-home`, `#fixture-pay`... show a screen with sample data and no network.
  const fixture = import.meta.env.DEV && location.hash.startsWith('#fixture') ? location.hash.slice(9) : null;
  useEffect(() => {
    if (!import.meta.env.DEV || fixture === null || !cfg) return;
    void (async () => {
      const f = await import('./dev/fixture');
      const { loadPack, loadHolidays } = await import('./packs');
      const pack = await loadPack('es');
      setWallet(f.fixtureWallet);
      if (fixture === 'start') return;
      setVault(f.fixtureVault());
      const snap = await f.fixtureSnapshot(pack, await loadHolidays('es'));
      if (!fixture.startsWith('loading')) setSnap(fixture.startsWith('empty') ? f.emptySnapshot(snap) : snap);
      const screen = fixture.replace(/^(empty|loading)-?/, '');
      if (screen) setScreen(screen as Screen);
    })();
  }, [cfg, fixture]);

  // `#ui-test`: walk through the onboarding screens with a wallet that cannot sign (layout checks only).
  useEffect(() => {
    if (location.hash === '#ui-test' && !wallet)
      setWallet({
        kind: 'passkey',
        // A well-formed contract address that is nobody's: the tax service checks the owner it is given.
        address: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
        label: 'Test',
        signAndSend: async () => {
          throw new Error('wallet de prueba: no firma');
        },
        disconnect: async () => {},
      });
  }, [wallet]);

  const sweeping = useRef(false);
  // The vault on screen: a snapshot read for another one (before a move or a switch) is dropped.
  const shown = useRef<string | null>(null);
  shown.current = vault?.vault ?? null;
  const refresh = useCallback(async () => {
    if (!chain || !vault || (import.meta.env.DEV && location.hash.startsWith('#fixture'))) return;
    const s = await snapshot(chain, vault);
    if (shown.current !== vault.vault) return;
    setSnap(s);
    // A signed change of country that has taken effect: the app switches to it. The stored record is
    // read again: a refresh started before the move was signed must not write over it.
    const latest = freshVault(vault);
    if (latest.move?.signedAt && !latest.archivedOf) {
      const done = await finishMove(chain, latest, s).catch((e: Error) => {
        console.info('[move] check failed:', e.message);
        return null;
      });
      if (done) {
        setSnap(null);
        setVault(done);
        setToast({ msg: t('moveDone', { country: countryName(done.answers.packId.toUpperCase()) }) });
        return;
      }
    }
    // The rule the vault applies now (a proposal took effect, or the law's registry changed the VAT).
    const key = (r: VaultInfo['rule']) => `${r.vatBps}|${r.buckets.map((b) => `${b.name}:${b.bps}`).join(',')}`;
    if (s.rule && key(s.rule) !== key(vault.rule)) {
      const next = { ...freshVault(vault), rule: s.rule };
      saveVault(next);
      setVault(next);
      return;
    }
    // What the business's other wallets received (at most every few minutes).
    void refreshOutside(chain, vault, s.pack)
      .then(() => setSnap((x) => (x && shown.current === vault.vault ? { ...x } : x)))
      .catch((e) => console.error('wallets', e));
    // Wallets that paid the address for clients abroad are remembered in this browser.
    const base = freshVault(vault);
    if (learnAbroadPayers(base, s)) setVault({ ...base });
    // Payments sent straight to the payment address are split here, by this browser's fee payer,
    // and scheduled tax payments whose date has come are sent (anyone may run them).
    if (sweeping.current || location.hash === '#ui-test') return;
    sweeping.current = true;
    try {
      // Corrections whose notice has passed are applied too (VAT not owed goes back to the wallet).
      if ((await sweepInbox(chain, vault)) + (await runDueScheduled(chain, s, vault)) + (await applyReadyCorrections(chain, s, vault)) > 0) setSnap(await snapshot(chain, vault));
    } catch (e) {
      console.error('sweep', e);
    } finally {
      sweeping.current = false;
    }
  }, [chain, vault]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (cfgError)
    return (
      <main className="phone">
        <div className="content">
          <Logo />
          <p data-testid="config-error">{cfgError}</p>
        </div>
      </main>
    );
  if (!chain) return <main className="phone" aria-busy="true" />;

  const ctx: Ctx = {
    chain,
    wallet,
    setWallet,
    vault,
    setVault: (v) => {
      // Another vault (a move, or an earlier country's): its figures are read afresh.
      if (v?.vault !== vault?.vault) setSnap(null);
      setVault(v);
      setScreen('home');
    },
    snap,
    refresh,
    toast: (msg) => setToast({ msg }),
    go: setScreen,
    lang,
    setLang: (l) => {
      void applyLang(l).then(() => setLangState(l));
    },
    async run(title, f) {
      setBusy({ title, step: '' });
      try {
        const r = await f((step) => setBusy({ title, step }));
        return r;
      } catch (e) {
        const raw = (e as Error).message ?? String(e);
        console.error(e);
        // The end-to-end tests read the raw error to report it; people get it in plain words.
        setToast({ msg: friendlyError(e), error: true, detail: raw.slice(0, 600) });
        return undefined;
      } finally {
        setBusy(null);
      }
    },
  };

  let page;
  if (payLink) page = <PayLink {...payLink} />;
  else if (!wallet) page = <Welcome />;
  else if (!vault) page = <Onboarding />;
  else if (screen === 'request') page = <Request />;
  else if (screen === 'pay') page = <Pay />;
  else if (screen === 'settings') page = <Settings />;
  else if (screen === 'activity') page = <Activity />;
  else if (screen === 'alerts') page = <Alerts />;
  else if (screen === 'assistant') page = <Assistant />;
  else if (screen === 'expenses') page = <Expenses />;
  else if (screen === 'move') page = <Move />;
  else if (screen === 'shop') page = <Shop />;
  else if (screen === 'wallets') page = <Wallets />;
  else if (screen === 'clients') page = <Clients />;
  else if (screen === 'fixed') page = <FixedFee />;
  else if (screen === 'payout') page = <Payout />;
  else if (screen === 'public') page = <PublicMoney />;
  else if (screen === 'profile') page = <TaxProfile />;
  else if (screen === 'quarters') page = <Quarters />;
  else if (screen === 'objective') page = <Objective />;
  else if (screen === 'filings') page = <Filings />;
  else if (screen === 'residence') page = <Residence />;
  else if (screen === 'contributions') page = <Contributions />;
  else if (screen === 'books') page = <Books />;
  else if (screen === 'family') page = <Family />;
  else if (screen === 'foral') page = <Foral />;
  else if (screen === 'trade') page = <Trade />;
  else if (screen === 'insurance') page = <Insurance />;
  else if (screen === 'household-de') page = <Household />;
  else if (screen === 'books-de') page = <GermanBooks />;
  else if (screen === 'vat-de') page = <GermanVat />;
  else if (screen === 'vat-year') page = <VatYear />;
  else if (screen === 'couple-pt') page = <CouplePt />;
  else if (screen === 'choices-fr') page = <ChoicesFr />;
  else if (screen === 'regime-pt') page = <RegimePt />;
  else if (screen === 'improvements') page = <Improvements />;
  else if (screen === 'crypto') page = <Crypto />;
  else page = <Home />;

  return (
    <AppCtx.Provider value={ctx}>
      <main className="phone">
        <p className="testnet" role="status" data-testid="network">{t(isMainnet(chain.cfg) ? 'mainnetBanner' : 'testnetBanner')}</p>
        <Suspense fallback={<div className="content" aria-busy="true" />}>{page}</Suspense>
      </main>
      {busy && (
        <div className="busy" role="status" data-testid="busy">
          <div className="card">
            <div className="row">
              <div className="spinner" />
              <b>{busy.title}</b>
            </div>
            {busy.step && <p className="small muted">{busy.step}</p>}
          </div>
        </div>
      )}
      {toast && (
        <div className={`toast${toast.error ? ' error' : ''}`} role="alert" aria-live="assertive" data-testid={toast.error ? 'error' : 'toast'} data-detail={toast.detail}>
          {toast.msg}
        </div>
      )}
    </AppCtx.Provider>
  );
}
