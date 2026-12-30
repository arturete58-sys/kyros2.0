import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { assemble, publishedArtifact, serviceProblem } from './publish.mjs';

const ORIGIN = 'https://kyrosfinance.com';
const API = 'https://tax.example';
const answer = (status, body, allow = ORIGIN) => async () => new Response(JSON.stringify(body), { status, headers: allow ? { 'access-control-allow-origin': allow } : {} });
const ask = (get, url = API) => serviceProblem(url, ORIGIN, { fetch: get, tries: 2, waitMs: 1 });

test('the app needs a tax service that answers it', async () => {
  const good = { packs: [{ id: 'es' }] };
  assert.equal(await ask(answer(200, good)), null);
  assert.match(await ask(answer(200, good), ''), /not set/);
  assert.match(await serviceProblem(undefined, ORIGIN), /not set/);
  assert.match(await ask(answer(200, good), 'tax.example'), /not a URL/);
  assert.match(await ask(answer(200, good), 'http://tax.example'), /https/);
  assert.match(await ask(answer(503, {})), /503/);
  assert.match(await ask(answer(200, good, null)), /does not accept calls/);
  assert.match(await ask(answer(200, good, 'https://other.example')), /does not accept calls/);
  assert.match(await ask(answer(200, { packs: [] })), /not the list/);
  assert.match(await ask(async () => { throw new TypeError('fetch failed'); }), /did not answer/);
});

test('a service that was asleep is waited for', async () => {
  let n = 0;
  const get = async () => (n++ ? answer(200, { packs: [{ id: 'es' }] })() : answer(502, {})());
  assert.equal(await ask(get), null);
  assert.equal(n, 2);
});

function app(dir, name) {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), `<script type="module" src="/app/assets/${name}.js"></script>`);
  writeFileSync(join(dir, `assets/${name}.js`), name);
}
function workspace() {
  const w = mkdtempSync(join(tmpdir(), 'publish-'));
  mkdirSync(join(w, 'site/assets'), { recursive: true });
  mkdirSync(join(w, 'site/legal'));
  for (const f of ['index.html', 'favicon.ico', 'countries.json', 'stats.json', 'assets/s.css', 'legal/t.html']) writeFileSync(join(w, 'site', f), `site ${f}`);
  return w;
}

test('new app: the site and the new app', () => {
  const w = workspace();
  app(join(w, 'app/dist'), 'new');
  app(join(w, 'before/app'), 'old');
  assemble('new', w, join(w, 'before'), join(w, '_site'));
  assert.equal(readFileSync(join(w, '_site/app/assets/new.js'), 'utf8'), 'new');
  assert.ok(!existsSync(join(w, '_site/app/assets/old.js')));
  assert.equal(readFileSync(join(w, '_site/CNAME'), 'utf8'), 'kyrosfinance.com\n');
});

test('app not publishable: the site is new and the app is the one already published, with its testnet copy', () => {
  const w = workspace();
  app(join(w, 'app/dist'), 'new');
  app(join(w, 'before/app'), 'old');
  app(join(w, 'before/testnet'), 'oldtest');
  writeFileSync(join(w, 'before/index.html'), 'old site');
  assemble('previous', w, join(w, 'before'), join(w, '_site'));
  assert.equal(readFileSync(join(w, '_site/index.html'), 'utf8'), 'site index.html');
  assert.equal(readFileSync(join(w, '_site/stats.json'), 'utf8'), 'site stats.json');
  assert.equal(readFileSync(join(w, '_site/app/assets/old.js'), 'utf8'), 'old');
  assert.ok(existsSync(join(w, '_site/testnet/assets/oldtest.js')));
  assert.ok(!existsSync(join(w, '_site/app/assets/new.js')));
});

test('without a whole app nothing is put together: a deploy would take the app down', () => {
  const w = workspace();
  assert.throws(() => assemble('previous', w, join(w, 'before'), join(w, '_site')), /stays as it is/);
  mkdirSync(join(w, 'before/app'), { recursive: true });
  writeFileSync(join(w, 'before/app/index.html'), '<script src="/app/assets/gone.js"></script>');
  assert.throws(() => assemble('previous', w, join(w, 'before'), join(w, '_site')), /stays as it is/);
  assert.ok(!existsSync(join(w, '_site')));
});

test('the previous app comes from the last site that was really deployed from main', () => {
  const run = (id, created_at, extra = {}) => ({ id, created_at, expired: false, workflow_run: { id: id * 10, head_branch: 'main' }, ...extra });
  const artifacts = [run(1, '2026-12-01'), run(4, '2026-12-04', { expired: true }), run(3, '2026-12-03'), run(2, '2026-12-02'), run(5, '2026-12-05', { workflow_run: { id: 50, head_branch: 'other' } })];
  const jobs = { 30: [{ name: 'deploy', conclusion: 'failure' }], 20: [{ name: 'build', conclusion: 'success' }, { name: 'deploy', conclusion: 'success' }], 10: [{ name: 'deploy', conclusion: 'success' }] };
  const api = (p) => (p.includes('/artifacts') ? { artifacts } : { jobs: jobs[p.match(/runs\/(\d+)/)[1]] });
  assert.equal(publishedArtifact('o/r', api).id, 2);
  assert.equal(publishedArtifact('o/r', () => ({ artifacts: [] })), null);
});

test('the last published site is unpacked and put back, as the workflow runs it', () => {
  const w = workspace();
  // What actions/upload-pages-artifact keeps: a zip with artifact.tar inside.
  app(join(w, 'live/app'), 'old');
  writeFileSync(join(w, 'live/index.html'), 'old site');
  execFileSync('tar', ['-cf', join(w, 'artifact.tar'), '-C', join(w, 'live'), '.']);
  execFileSync('zip', ['-q', '-j', join(w, 'a.zip'), join(w, 'artifact.tar')]);
  const bin = join(w, 'bin');
  mkdirSync(bin);
  const list = { artifacts: [{ id: 7, created_at: '2026-12-01', expired: false, workflow_run: { id: 70, head_branch: 'main' } }] };
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$2" in\n*/zip) cat '${join(w, 'a.zip')}';;\n*/jobs*) echo '{"jobs":[{"name":"deploy","conclusion":"success"}]}';;\n*) echo '${JSON.stringify(list)}';;\nesac\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  const run = (...a) => execFileSync(process.execPath, [join(import.meta.dirname, 'publish.mjs'), ...a], { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }, encoding: 'utf8' });
  run('previous', 'o/r', join(w, 'before'));
  run('assemble', 'previous', w, join(w, 'before'), join(w, '_site'));
  assert.equal(readFileSync(join(w, '_site/app/assets/old.js'), 'utf8'), 'old');
  assert.equal(readFileSync(join(w, '_site/index.html'), 'utf8'), 'site index.html');
});
