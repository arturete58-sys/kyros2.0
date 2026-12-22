#!/usr/bin/env node
/**
 * What the App workflow publishes. The website always; the app only when the build passed the leak check
 * and the tax service it calls answers. Otherwise the app already published stays, byte for byte: GitHub
 * Pages replaces the whole site on each deploy, so it is taken from the last published site.
 *
 *   node publish.mjs service <url> <origin>            exit 0 when the tax service answers that origin
 *   node publish.mjs previous <owner/repo> <dir>       last published site into <dir> (needs GH_TOKEN and gh)
 *   node publish.mjs assemble <new|previous> <workspace> <previous dir> <out>
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DOMAIN = 'kyrosfinance.com';
const SITE = ['index.html', 'favicon.ico', 'countries.json', 'assets', 'legal'];

/** Why the tax service cannot back a published app, or null when it can. Waits for a service that was asleep. */
export async function serviceProblem(url, origin, { fetch: get = fetch, tries = 4, waitMs = 15_000, timeoutMs = 60_000 } = {}) {
  const base = (url ?? '').trim().replace(/\/+$/, '');
  if (!base) return 'the repository variable KYROS_TAX_API is not set';
  let parsed;
  try {
    parsed = new URL(base);
  } catch {
    return 'KYROS_TAX_API is not a URL';
  }
  // The published app is served over HTTPS: a browser blocks its calls to anything else.
  if (parsed.protocol !== 'https:') return 'KYROS_TAX_API is not an https:// address';
  let last = '';
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, waitMs));
    try {
      const r = await get(`${base}/v1/app/packs`, { headers: { origin }, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status !== 200) {
        last = `it answered ${r.status}`;
        continue;
      }
      const allowed = r.headers.get('access-control-allow-origin');
      if (allowed !== origin && allowed !== '*') return `it does not accept calls from ${origin} (KYROS_APP_ORIGINS)`;
      const body = await r.json();
      if (!Array.isArray(body?.packs) || !body.packs.length) return 'its answer is not the list of countries';
      return null;
    } catch (e) {
      last = `it did not answer (${e?.name === 'TimeoutError' ? 'timeout' : (e?.cause?.code ?? e?.name ?? 'error')})`;
    }
  }
  return last;
}

/** A published app: its page and the scripts the page names. */
export function isApp(dir) {
  if (!existsSync(join(dir, 'index.html'))) return false;
  const named = [...readFileSync(join(dir, 'index.html'), 'utf8').matchAll(/(?:src|href)="[^"]*?(assets\/[^"]+)"/g)].map((m) => m[1]);
  return named.length > 0 && named.every((f) => existsSync(join(dir, f)));
}

/** Puts the website and the app together in `out`. Throws when there is no whole app to put: nothing is published then. */
export function assemble(which, workspace, previous, out) {
  const site = join(workspace, 'site');
  const app = which === 'new' ? join(workspace, 'app/dist') : join(previous, 'app');
  const testnet = which === 'new' ? join(workspace, 'app/dist-testnet') : join(previous, 'testnet');
  if (!isApp(app)) throw new Error(`no whole ${which} app in ${app}: nothing is published and the site stays as it is`);
  if (existsSync(testnet) && !isApp(testnet)) throw new Error(`the ${which} testnet app in ${testnet} is not whole`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of SITE) cpSync(join(site, f), join(out, f), { recursive: true });
  if (existsSync(join(site, 'stats.json'))) cpSync(join(site, 'stats.json'), join(out, 'stats.json'));
  cpSync(app, join(out, 'app'), { recursive: true });
  if (existsSync(testnet)) cpSync(testnet, join(out, 'testnet'), { recursive: true });
  writeFileSync(join(out, 'CNAME'), `${DOMAIN}\n`);
}

/**
 * The runs of the App workflow whose site was really published, newest first. `api` answers a GitHub REST path.
 * An artifact alone proves nothing: its deploy may have failed.
 */
export function publishedArtifact(repo, api) {
  const found = api(`repos/${repo}/actions/artifacts?name=github-pages&per_page=50`).artifacts ?? [];
  const usable = found.filter((a) => !a.expired && a.workflow_run?.head_branch === 'main').sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const a of usable) {
    const jobs = api(`repos/${repo}/actions/runs/${a.workflow_run.id}/jobs?per_page=50`).jobs ?? [];
    if (jobs.some((j) => j.name === 'deploy' && j.conclusion === 'success')) return a;
  }
  return null;
}

function previous(repo, dir) {
  const a = publishedArtifact(repo, (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 1 << 26 })));
  if (!a) throw new Error('no published site is kept any more (artifact github-pages): nothing is published and the site stays as it is');
  mkdirSync(dir, { recursive: true });
  const zip = join(dir, 'site.zip');
  writeFileSync(zip, execFileSync('gh', ['api', `repos/${repo}/actions/artifacts/${a.id}/zip`], { maxBuffer: 1 << 30 }));
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir]);
  execFileSync('tar', ['-xf', join(dir, 'artifact.tar'), '-C', dir]);
  console.log(`Last published site: ${a.created_at} (run ${a.workflow_run.id}): ${readdirSync(dir).join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...a] = process.argv.slice(2);
  try {
    if (cmd === 'service') {
      const problem = await serviceProblem(a[0], a[1]);
      if (problem) throw new Error(`the app is not published: ${problem}`);
      console.log('The tax service answers.');
    } else if (cmd === 'previous') previous(a[0], a[1]);
    else if (cmd === 'assemble') {
      if (a[0] !== 'new' && a[0] !== 'previous') throw new Error('assemble new|previous');
      assemble(...a);
    } else throw new Error('service | previous | assemble');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
