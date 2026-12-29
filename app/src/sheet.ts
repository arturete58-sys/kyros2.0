/**
 * Forms written as lists of fields: each field says its place in what the tax service takes (`to`). What is typed is
 * only put in that shape here; every figure is the service's answer.
 */
import { emptyYear, FormGap, newRow, send, shown, type Field, type Row } from './quarters';

export const FORM = emptyYear();
export type Facts = Record<string, unknown>;
export const on = (k: string) => (r: Row) => r[k] === 'yes';
export const is = (k: string, ...v: string[]) => (r: Row) => v.includes(String(r[k] ?? ''));

/** A row with the first value of each choice not touched yet. */
export const fill = (fields: Field[], r: Row): Row => ({ ...newRow(fields), ...r });

function put(o: Facts, path: string, v: unknown) {
  const keys = path.split('.'), last = keys.pop()!;
  let at = o;
  for (const k of keys) at = (at[k] ??= {}) as Facts;
  at[last] = v;
}

/** What was typed, in euros and in the service's own words. A no is left out unless the service needs it said. */
export function facts(fields: Field[], row: Row): Facts {
  const r = fill(fields, row), out: Facts = {};
  for (const f of shown(fields, r, FORM)) {
    const to = f.to ?? f.k;
    if (f.type === 'rows') {
      const list = (r[f.k] as Row[] | undefined) ?? [];
      if (list.length) put(out, to, list.map((x) => facts(f.rows!, x)));
      else if (!f.optional) throw new FormGap(f.k);
      continue;
    }
    const v = send([{ ...f, when: undefined }], r, FORM)[f.k];
    if (f.none) {
      if (v) for (const [path, empty] of f.none) if (out[path] === undefined) put(out, path, empty);
      continue;
    }
    if (v === undefined || (v === false && !f.always)) continue;
    if (f.type === 'money') put(out, to, (v as number) / 100);
    else if (f.type === 'four') put(out, to, (v as number[]).map((x) => x / 100));
    else if (f.type === 'choice') {
      const x = String(v).slice((f.prefix ?? '').length);
      if (x !== 'unsaid') put(out, to, /^\d+$/.test(x) ? Number(x) : x);
    } else put(out, to, v);
  }
  return out;
}

const key = (id: string, vault: string) => `kyros.${id}.${vault}`;
/** What the owner typed, kept in this browser only. */
export function loadSheet(id: string, vault: string): Row {
  try {
    return JSON.parse(localStorage.getItem(key(id, vault)) ?? '{}') as Row;
  } catch {
    return {};
  }
}
export function saveSheet(id: string, vault: string, r: Row): void {
  try {
    localStorage.setItem(key(id, vault), JSON.stringify(r));
  } catch {
    // Without storage the form lives only while the screen is open.
  }
}

/** The profile without what another way of taxing the activity said. */
export function without(base: Facts, own: string[], es: string[]): Facts & { es: Facts } {
  const kept = Object.fromEntries(Object.entries(base).filter(([k]) => !own.includes(k)));
  return { ...kept, es: Object.fromEntries(Object.entries((base.es as Facts | undefined) ?? {}).filter(([k]) => !es.includes(k))) };
}
