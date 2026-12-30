/** The screen of a form written as a list of fields (`sheet.ts`): sections to fill in, the service's answer, and the split. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { saveProfile, vaultRequest, type VaultInfo } from '../kyros';
import { TaxEngineUnavailable, type TaxAssessment } from '../tax-service';
import { FormGap, shown, type Field, type Row } from '../quarters';
import { fill, FORM, loadSheet, saveSheet, type Facts } from '../sheet';
import { useEngine } from '../useEngine';
import { EngineOff } from '../EngineOff';
import { isBacked } from '../backed';
import { fmtDate, t, type Key } from '../i18n';
import { Button, Top, useApp, type Screen } from '../ui';
import { Input, name, Rows } from './Quarters';

export const day = (d: string) => fmtDate(new Date(`${d}T12:00:00`));
export interface Section { title: Key; fields: Field[] }
/** How a list is shown: what each row is, and how one is added when it comes from a search. */
export type Lists = Record<string, { add?: (put: (r: Row) => void) => ReactNode; head?: (r: Row) => string | undefined }>;
interface Props<T> {
  id: string;
  title: Key;
  intro: Key;
  sections: (r: Row, base: Facts) => Section[];
  lists?: Lists;
  /** What is sent, and to whom. */
  body: (r: Row, base: Facts) => Facts;
  ask: (body: Facts, r: Row) => Promise<T>;
  Answer: (p: { a: T; row: Row }) => ReactNode;
  /** The answer when it can move the split. */
  reserve?: (a: T) => TaxAssessment | undefined;
}

export function Sheet<T>({ id, title, intro, sections, lists = {}, body, ask, Answer, reserve }: Props<T>) {
  const { vault, go, setVault } = useApp();
  const [typed, setTyped] = useState<Row>(() => (vault ? loadSheet(id, vault.vault) : {}));
  const [facts, setFacts] = useState<Facts | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const base: Facts = vault ? vaultRequest(vault) : {};
  const row = fill(sections(typed, base).flatMap((s) => s.fields), typed);
  const answer = useEngine(() => (facts ? ask(facts, row) : null), [facts]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gap || answer.data || answer.error !== undefined) end.current?.scrollIntoView({ block: 'start' });
  }, [gap, answer.data, answer.error]);
  if (!vault) return null;
  const set = (x: Row) => {
    const next = { ...typed, ...x };
    setTyped(next);
    saveSheet(id, vault.vault, next);
    setFacts(null);
    setGap(null);
  };
  const work = () => {
    try {
      setFacts(body(row, base));
      setGap(null);
    } catch (e) {
      if (!(e instanceof FormGap)) throw e;
      setFacts(null);
      setGap(t('qGap', { field: name(e.field) }));
    }
  };
  const a = answer.data && reserve?.(answer.data);
  return (
    <>
      <div className="content" style={{ paddingBottom: 90 }}>
        <Top onBack={() => go('home')} />
        <h1>{t(title)}</h1>
        <p className="muted small">{t(intro)}</p>
        {sections(row, base).map((s) => (
          <section className="card" key={s.title} data-testid={`${id}-${s.title}`}>
            <p className="small" style={{ fontWeight: 600 }}>{t(s.title)}</p>
            {shown(s.fields, row, FORM).map((f) => {
              const v = row[f.k];
              if (f.type !== 'rows') return <Input key={f.k} id={`${id}-${f.k}`} field={f} value={v} onChange={(x) => set({ [f.k]: x })} />;
              const rows = (v as Row[] | undefined) ?? [], l = lists[f.k];
              return <Rows key={f.k} id={`${id}-${f.k}`} title={name(f.k)} fields={f.rows!} rows={rows} form={FORM} head={l?.head} add={l?.add?.((r) => set({ [f.k]: [...rows, fill(f.rows!, r)] }))} onChange={(x) => set({ [f.k]: x })} />;
            })}
          </section>
        ))}
        <div ref={end} />
        {gap && <div className="card warn small" data-testid={`${id}-gap`}>{gap}</div>}
        {answer.error !== undefined &&
          (answer.error instanceof TaxEngineUnavailable ? <EngineOff /> : <div className="card warn small" data-testid={`${id}-error`}>{answer.error instanceof Error ? answer.error.message : String(answer.error)}</div>)}
        {answer.data && <Answer a={answer.data} row={row} />}
      </div>
      <div className="footer">
        {a?.token && facts && isBacked(a) ? (
          <Button testid={`${id}-split`} onClick={() => { setVault(saveProfile(vault, facts)); go('profile'); }}>{t('qSplit')}</Button>
        ) : (
          <Button testid={`${id}-work`} disabled={answer.loading} onClick={work}>{t('crWork')}</Button>
        )}
      </div>
    </>
  );
}

/** Settings: the way in, when it is for this vault. */
export function SheetLink({ id, screen, title, text, when }: { id: string; screen: Screen; title: Key; text: Key; when: (v: VaultInfo) => boolean }) {
  const { vault, go } = useApp();
  if (!vault || vault.archivedOf || !when(vault)) return null;
  return (
    <button className="card link-card" data-testid={`${id}-link`} onClick={() => go(screen)}>
      <div className="row spread">
        <b>{t(title)}</b>
        <span aria-hidden>›</span>
      </div>
      <span className="small muted">{t(text)}</span>
    </button>
  );
}
