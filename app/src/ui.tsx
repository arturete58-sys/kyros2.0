import { createContext, useContext, type ReactNode } from 'react';
import type { Chain } from './chain';
import type { Snapshot, VaultInfo } from './kyros';
import type { Wallet } from './wallet/types';
import { fmtNumber, LANGS, legalUrl, SECURITY_URL, t, type Key, type Lang } from './i18n';

export interface Ctx {
  chain: Chain;
  wallet: Wallet | null;
  setWallet(w: Wallet | null): void;
  vault: VaultInfo | null;
  setVault(v: VaultInfo | null): void;
  snap: Snapshot | null;
  refresh(): Promise<void>;
  /** Runs `f` behind a progress overlay; shows the error if it fails. */
  run<T>(title: string, f: (step: (s: string) => void) => Promise<T>): Promise<T | undefined>;
  toast(msg: string): void;
  go(screen: Screen): void;
  lang: Lang;
  setLang(l: Lang): void;
}

export type Screen = 'improvements' | 'vat-year' | 'couple-pt' | 'choices-fr' | 'regime-pt' | 'objective' | 'filings' | 'residence' | 'crypto' | 'home' | 'request' | 'pay' | 'settings' | 'activity' | 'alerts' | 'assistant' | 'expenses' | 'move' | 'shop' | 'wallets' | 'clients' | 'fixed' | 'payout' | 'public' | 'profile' | 'quarters' | 'contributions' | 'books' | 'family' | 'foral' | 'trade' | 'insurance' | 'household-de' | 'books-de' | 'vat-de';

/** What a screen opens with when another one sends the user there (the assistant's move button). */
export const prefill: { move?: { country: string; date: string } } = {};

export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function Button(p: { kind?: 'primary' | 'secondary'; small?: boolean; onClick?: () => void; disabled?: boolean; children: ReactNode; testid?: string }) {
  return (
    <button data-testid={p.testid} className={`btn ${p.kind ?? 'primary'}${p.small ? ' small' : ''}`} onClick={p.onClick} disabled={p.disabled}>
      {p.children}
    </button>
  );
}

export function Option(p: { on: boolean; title: string; sub?: string; onClick: () => void; testid?: string }) {
  return (
    <button data-testid={p.testid} className={`option${p.on ? ' on' : ''}`} onClick={p.onClick}>
      <div>
        <div className="t">{p.title}</div>
        {p.sub && <div className="s">{p.sub}</div>}
      </div>
      <span className="radio" />
    </button>
  );
}

/** The name of a region in the reader's language: a place is written as it is, a choice of Germany is translated. */
export const regionName = (pack: { id: string; regions?: { id: string; name?: string }[] }, id: string): string =>
  pack.id === 'de' ? t(`rg_de_${id.replace(/-/g, '_')}` as Key) : pack.regions?.find((r) => r.id === id)?.name ?? id;

/** What the service says in its own words, in English and for who wants to check it: the screen says it plainly above. */
export function Technical({ lines, testid }: { lines: string[]; testid?: string }) {
  const said = [...new Set(lines.filter(Boolean))];
  if (said.length === 0) return null;
  return (
    <details className="tiny muted" data-testid={testid}>
      <summary>{t('techDetail')}</summary>
      {said.map((x) => (
        <p key={x}>{x}</p>
      ))}
    </details>
  );
}

export function Seg<T extends string>(p: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {p.options.map(([v, l]) => (
        <button key={v} className={p.value === v ? 'on' : ''} onClick={() => p.onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Toggle(p: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return <button className={`toggle${p.on ? ' on' : ''}`} aria-label={p.label} aria-pressed={p.on} onClick={p.onClick} disabled={p.disabled} />;
}

export function Top(p: { onBack?: () => void; step?: number; of?: number }) {
  return (
    <div className="top">
      {p.onBack && (
        <button className="back" onClick={p.onBack} aria-label={t('back')}>
          ‹
        </button>
      )}
      {p.step !== undefined && (
        <>
          <div className="steps">
            {Array.from({ length: p.of ?? 3 }, (_, i) => (
              <span key={i} className={i < p.step! ? 'on' : ''} />
            ))}
          </div>
          <span className="small muted">
            {t('step', { n: p.step, of: p.of ?? 3 })}
          </span>
        </>
      )}
    </div>
  );
}

const icons: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  chat: (
    <>
      <path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.6A8 8 0 1 1 20.5 11.5Z" />
      <path d="M8.5 10.5h7M8.5 13.5h4.5" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3" />
    </>
  ),
};

export function Tabs(p: { current: Screen }) {
  const { go } = useApp();
  const tabs: [Screen, string, string][] = [
    ['home', t('tabHome'), 'home'],
    ['activity', t('movements'), 'list'],
    ['assistant', t('assistantTab'), 'chat'],
    ['alerts', t('alerts'), 'bell'],
    ['settings', t('settings'), 'gear'],
  ];
  return (
    <nav className="tabs">
      {tabs.map(([s, l, i]) => (
        <button key={s} className={p.current === s ? 'on' : ''} onClick={() => go(s)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {icons[i]}
          </svg>
          {l}
        </button>
      ))}
    </nav>
  );
}

export function TxLink(p: { hash: string }) {
  const { chain } = useApp();
  return (
    <a href={chain.explorerTx(p.hash)} target="_blank" rel="noreferrer" className="small">
      {t('seeExplorer')}
    </a>
  );
}

/** The country's standard rate today, the only one its feed on the network holds: a vault with another one (a reduced rate, an island's) does not follow it. */
export const standardVat = (pack: { vatRates?: { from: string; rates: Record<string, number> }[] } | null | undefined): number | undefined =>
  (pack?.vatRates ?? []).filter((r) => r.from <= new Date().toISOString().slice(0, 10)).sort((a, b) => a.from.localeCompare(b.from)).at(-1)?.rates.standard;
/** The name of the tax on sales: in the Canary Islands, the IGIC. */
export const salesTax = (pack: { country?: string; vatName?: string } | null | undefined, region?: unknown) => (pack?.country === 'ES' && region === 'CN' ? 'IGIC' : pack?.country === 'ES' && region === 'ML' ? 'IPSI' : pack?.vatName ?? t('vat'));
export const pct = (bps: number) => `${fmtNumber(bps / 100, { maximumFractionDigits: 2 })} %`;

/** The language picker: on the first screen and in Settings. */
export function LangPicker(p: { compact?: boolean }) {
  const { lang, setLang } = useApp();
  return (
    <label className={p.compact ? 'lang compact' : 'lang'}>
      <span className="tiny muted">{t('language')}</span>
      <select data-testid="lang" className="input" value={lang} aria-label={t('language')} onChange={(e) => setLang(e.target.value as Lang)}>
        {LANGS.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Rows of grey shapes while data loads, so no false zeros show. */
export function Skeleton(p: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label={t('loading')} style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '6px 0' }}>
      {Array.from({ length: p.rows ?? 3 }, (_, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="skel" style={{ width: `${70 - i * 9}%`, height: 14 }} />
          <span className="skel" style={{ width: `${40 + i * 7}%`, height: 11 }} />
        </div>
      ))}
    </div>
  );
}

/** Links to the privacy policy, terms, legal notice and security policy. */
export function LegalLinks() {
  const links: [string, string][] = [
    [legalUrl('privacy'), t('legalPrivacy')],
    [legalUrl('terms'), t('legalTerms')],
    [legalUrl('notice'), t('legalNotice')],
    [SECURITY_URL, t('legalSecurity')],
  ];
  return (
    <p className="tiny muted" data-testid="legal-links" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
      {links.map(([href, label]) => (
        <a key={href} href={href} target="_blank" rel="noopener" style={{ color: 'inherit' }}>
          {label}
        </a>
      ))}
    </p>
  );
}
