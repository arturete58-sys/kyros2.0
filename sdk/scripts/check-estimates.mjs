// Checks the income-tax side of the rule packs, which no outside dataset covers
// for the current year (the OECD tables lag a year or more):
//  - runs the European known-answer and sanity tests (sdk/src/test/europe.test.ts);
//  - lists packs whose estimate is for a past tax year, so a new year's scales get done;
//  - lists European packs not reviewed in the last 120 days.
// Exit code 1 when a test fails or a European estimate is out of date.
//
//   node scripts/check-estimates.mjs [--out report.md]   (after `npm run build`)
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const args = process.argv.slice(2);
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : undefined;
const now = new Date();
const today = now.toISOString().slice(0, 10);
const year = now.getUTCFullYear();
const EUROPE = ['ad', 'at', 'be', 'ch', 'cy', 'de', 'ee', 'es', 'fr', 'gb', 'ie', 'it', 'li', 'lu', 'mc', 'mt', 'nl', 'pl', 'pt', 'se'];

const packs = readdirSync(join(root, 'rule-packs'))
  .filter((f) => /^[a-z]{2}\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(root, 'rule-packs', f), 'utf8')));

const lines = [`# Income-tax estimates, ${today}`, ''];
let failed = false;

const t = spawnSync(process.execPath, ['--test', join(root, 'sdk', 'dist', 'test', 'europe.test.js')], { encoding: 'utf8' });
const pass = /# pass (\d+)/.exec(t.stdout)?.[1] ?? '0';
const fail = /# fail (\d+)/.exec(t.stdout)?.[1] ?? '?';
if (t.status === 0) lines.push(`European tests: ${pass} passed (official worked examples, sane and rising estimates, deadlines for every preset).`);
else {
  failed = true;
  lines.push(`**European tests failed** (${fail} failing):`, '', '```', t.stdout.split('\n').filter((l) => /not ok|Expected|actual|expected|message/.test(l)).slice(0, 30).join('\n'), '```');
}
lines.push('');

const years = (p) => [p.estimate, ...p.presets.map((x) => x.estimate)].filter((e) => e && e.items?.length).map((e) => e.year);
const stale = packs.filter((p) => years(p).some((y) => y < year));
if (stale.length) {
  const eu = stale.filter((p) => EUROPE.includes(p.id));
  if (eu.length) failed = true;
  lines.push(`Estimates for a past tax year (${year} scales needed):`, '', ...stale.map((p) => `- ${p.id}${EUROPE.includes(p.id) ? ' (Europe)' : ''}: ${[...new Set(years(p))].join(', ')}`), '');
} else lines.push(`Every estimate is for ${year} or later.`, '');

const old = packs.filter((p) => EUROPE.includes(p.id) && (!p.reviewed || (now - new Date(p.reviewed)) / 86_400_000 > 120));
if (old.length) lines.push('European packs not reviewed in 120 days:', '', ...old.map((p) => `- ${p.id}: ${p.reviewed ?? 'never'}`), '');

const missing = EUROPE.filter((id) => !packs.some((p) => p.id === id));
if (missing.length) { failed = true; lines.push(`Missing European packs: ${missing.join(', ')}`, ''); }

const msg = lines.join('\n');
console.log(msg);
if (out) writeFileSync(out, msg + '\n');
process.exit(failed ? 1 : 0);
