// Writes site/countries.json (the website's country search and split demo) from the rule packs.
//
//   node sdk/scripts/site-countries.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const packs = readdirSync(join(root, 'rule-packs'))
  .filter((f) => /^[a-z]{2}\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(root, 'rule-packs', f), 'utf8')));
const out = packs.map((p) => ({
  id: p.id,
  cc: p.country,
  name: p.name,
  vat: p.vatName ?? null,
  cur: p.currency,
  period: p.calendar.period,
  presets: p.presets.map((x) => ({ id: x.id, label: x.label, vat: x.vatBps, b: x.buckets.map((b) => ({ n: b.label ?? b.name, bps: b.bps })) })),
}));
writeFileSync(join(root, 'site', 'countries.json'), JSON.stringify(out));
console.log(`${out.length} countries written to site/countries.json`);
