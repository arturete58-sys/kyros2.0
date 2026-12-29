import { expect, test, type Page } from '@playwright/test';
import { exclusive, neverApplied } from '../src/exclusive';

/** A platform authenticator that answers every passkey prompt, as Face ID would. */
async function virtualFaceId(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

const consoleErrors: string[] = [];
const moveLog: string[] = [];

async function settle(page: Page) {
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 300_000 });
  const err = page.getByTestId('error');
  // The browser's errors go into the message, so CI shows them in the run's annotations.
  if (await err.count()) throw new Error(`app error: ${await err.textContent()} | ${await err.getAttribute('data-detail')}\n${consoleErrors.slice(-5).join('\n')}`);
}

/** Opens the app again and signs in with the same passkey, as the owner does. */
async function reopen(page: Page) {
  await page.reload();
  await page.getByTestId('connect-passkey').click();
  await settle(page);
}

/**
 * Enters with the app's walkthrough wallet (`#ui-test`, which cannot sign): for tests that stop at the plan. They
 * check what the tax service answers and the app shows, so they need no account on testnet, nor its fees.
 */
async function enterWithoutNetwork(page: Page) {
  await page.goto('./#ui-test');
  await expect(page.getByTestId('next-1')).toBeVisible();
}

const amountOf = async (page: Page, testid: string) => Number(((await page.getByTestId(testid).locator('.big, .amount').first().textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));

/** Answers the tax-profile questions the service asks (only those shown), then recalculates. */
async function answerProfile(page: Page, o: { expenses?: string } = {}) {
  const pick = async (id: string, v: string) => {
    if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v);
  };
  const fill = async (id: string, v: string) => {
    if (await page.getByTestId(id).count()) await page.getByTestId(id).fill(v);
  };
  await fill('q-expenses', o.expenses ?? '6000');
  await pick('q-vatScope', 'domestic');
  // EU countries other than Spain: the small-enterprise VAT scheme is not assumed; this freelancer is above it.
  await pick('q-vatSmallEnterprise', 'outside');
  // Checked against the scheme's thresholds on last year's turnover: 60,000 is above them.
  if (await page.getByTestId('q-vatSmallEnterprise').count()) await fill('q-lastYearTurnover', '60000');
  // The thresholds are checked on a whole previous year: this activity started long before it.
  await fill('q-activityStart', '2020-01-15');
  await pick('q-socialBase', 'minimum');
  await pick('q-regime', 'simplified');
  if (await page.getByTestId('q-hh-none').count()) await page.getByTestId('q-hh-none').check();
  // Spain: no RETA bonus besides the ones stated, or the contributions could be lower and the income tax higher.
  if (await page.getByTestId('q-es-nobonus').count()) await page.getByTestId('q-es-nobonus').check();
  // Spain: the rest of the year is stated, even as none: with other income or savings the activity owes more.
  for (const id of ['q-otherIncome', 'q-other-rentas', 'q-es-yields', 'q-es-gains']) await fill(id, '0');
  await page.getByTestId('profile-apply').click();
  await settle(page);
}

test('a freelancer signs up with a passkey, gets paid, registers an expected payment and pays the tax', async ({ page }) => {
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 1500)));
  page.on('console', (m) => m.text().startsWith('[move]') && moveLog.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => consoleErrors.push(String(e.stack ?? e).slice(0, 1500)));
  // A later change of split may be an upper bound: the user accepts it in the dialog that explains it.
  page.on('dialog', (d) => void d.accept());
  await virtualFaceId(page);
  await page.goto('./');

  await page.getByLabel('Tu nombre (solo si usas Face ID)').fill('Prueba e2e');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await expect(page.getByText('¿Dónde vives la mayor parte del año?')).toBeVisible();

  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  // With only the onboarding answers the figures are provisional: no automatic split is offered.
  await expect(page.getByTestId('profile-form')).toBeVisible();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await expect(page.getByTestId('confirm-provisional')).toHaveCount(0);
  await answerProfile(page);
  // The full profile backs the income reserve as a proven upper bound: it applies only once accepted.
  await expect(page.getByTestId('confirm-upper-bound')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('confirm-upper-bound').check();
  // What the plan shows for a 1,000 + VAT payment, to compare with what the chain executes.
  const num = async (id: string) => Number(((await page.getByTestId(id).textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));
  const shown = { net: await num('plan-net'), vat: await num('plan-vat'), reserve: await num('plan-reserve') };
  expect(shown.net + shown.vat + shown.reserve).toBeCloseTo(1210, 2);
  expect(shown.vat).toBeCloseTo(210, 2);
  expect(shown.reserve).toBeGreaterThan(0);
  await page.getByTestId('create-vault').click();
  await settle(page);
  await expect(page.getByTestId('spendable')).toBeVisible();

  // A test client pays 1,210: part arrives in the wallet, the rest stays in the vault.
  await page.getByTestId('simulate-payment').click();
  await settle(page);
  await expect.poll(() => amountOf(page, 'spendable'), { timeout: 120_000 }).toBeGreaterThan(0);
  const reserved = await amountOf(page, 'reserved');
  expect(reserved).toBeGreaterThan(0);
  // The amounts executed on chain are the ones the plan showed (to the cent).
  expect(await amountOf(page, 'spendable')).toBeCloseTo(shown.net, 2);
  expect(reserved).toBeCloseTo(shown.vat + shown.reserve, 2);

  // The tax service is down: money keeps arriving and splitting by the rule the vault already has (the
  // chain does it, not the service), and the balances stay on screen, also after opening the app again.
  await page.route('**/v1/**', (route) => (route.request().url().startsWith(process.env.KYROS_TAX_API ?? 'http://127.0.0.1:8402') ? route.abort() : route.fallback()));
  await reopen(page);
  await expect.poll(() => amountOf(page, 'reserved'), { timeout: 120_000 }).toBeCloseTo(reserved, 2);
  await page.getByTestId('simulate-payment').click();
  await settle(page);
  await expect.poll(() => amountOf(page, 'reserved'), { timeout: 120_000 }).toBeCloseTo(2 * reserved, 1);
  // A new split needs the service: none is offered from the app's own figures.
  await page.unroute('**/v1/**');
  await reopen(page);
  await expect.poll(() => amountOf(page, 'reserved'), { timeout: 120_000 }).toBeCloseTo(2 * reserved, 1);

  // An expected payment with IRPF withheld: the passkey signs expect_invoice, then the client pays 1,060.
  await page.getByTestId('request').click();
  await page.getByTestId('register-request').click();
  await settle(page);
  await expect(page.getByText('Cobro registrado en tu bóveda')).toBeVisible();
  await page.getByTestId('simulate-request-payment').click();
  await settle(page);
  await expect(page.getByTestId('spendable')).toBeVisible();

  // Pay the tax from the vault: the passkey signs each payment.
  await page.getByRole('button', { name: 'Pagar', exact: true }).click();
  await page.getByTestId('pay-taxes').click();
  await settle(page);
  await expect(page.getByText('Ver en el explorador →').first()).toBeVisible();

  // The deadlines say how weekends and holidays move them.
  await expect(page.getByTestId('workdays-note').first()).toBeVisible();

  // A letter from the tax office: the app reads it, the vault takes its date (set_due, signed with
  // the passkey) and the payment is scheduled to go out by itself; then it is cancelled.
  const y = new Date().getUTCFullYear();
  await page.getByTestId('notice-text').fill(`Liquidación provisional. Fecha de emisión: 02/05/${y}. Importe a ingresar: 20,00 euros. Plazo de ingreso: hasta el 22 de junio de ${y + 2}.`);
  await page.getByTestId('notice-read').click();
  await expect(page.getByTestId('notice-date')).toHaveValue(`${y + 2}-06-22`);
  await expect(page.getByTestId('notice-amount')).toHaveValue('20.00');
  await page.getByTestId('notice-year').selectOption({ label: String(y) });
  await page.getByTestId('notice-apply').click();
  await settle(page);
  await expect(page.getByTestId('notice-done')).toBeVisible();
  await expect(page.getByTestId('scheduled')).toBeVisible();
  await page.getByTestId('scheduled').getByRole('button', { name: 'Cancelar' }).click();
  await settle(page);
  await expect(page.getByTestId('scheduled')).toHaveCount(0);

  // Clients abroad: the second payment address is made on first use (the passkey signs that the
  // vault books its payments without VAT).
  await page.locator('button.back').click();
  await page.getByTestId('addr-abroad').click();
  await page.getByTestId('make-abroad').click();
  await settle(page);
  await expect(page.getByTestId('pay-address').getByTestId('address')).toHaveText(/^C[A-Z0-9]{7}…/);

  // The assistant answers from the vault, reads an invoice on the device, and the passkey signs its terms.
  await page.getByRole('button', { name: 'Asistente' }).click();
  await expect(page.getByTestId('msg-assistant').first()).toContainText('asistente de Kyros');
  await page.getByTestId('assistant-input').fill('¿Cuándo es mi próximo plazo?');
  await page.getByTestId('assistant-send').click();
  await expect(page.getByTestId('msg-assistant').last()).toContainText('Tus próximos plazos');
  await page.getByTestId('assistant-file').setInputFiles({
    name: 'factura.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(`FACTURA Nº E2E-${Date.now()} Base imponible 100,00 € IVA 21% 21,00 € Retención IRPF 15% -15,00 € Total a pagar 106,00 €`),
  });
  await expect(page.getByTestId('msg-assistant').last()).toContainText('retención del cliente 15');
  await page.getByTestId('act-register-invoice').last().click();
  await settle(page);
  await expect(page.getByTestId('msg-assistant').last()).toContainText('Hecho');

  // Expenses and deductions: a supplier invoice typed by hand, and what it saves under Spain's rules.
  await page.getByRole('button', { name: 'Inicio' }).click();
  await page.getByTestId('expenses-card').click();
  await page.getByTestId('expense-hand').click();
  await page.getByTestId('expense-base').fill('1000');
  await page.getByTestId('expense-vat').fill('210');
  await page.getByTestId('expense-save').click();
  await expect(page.getByTestId('ded-expenses')).toContainText('1000,00');
  await expect(page.getByTestId('deductions')).toContainText('pagas sobre el beneficio');

  // Input VAT: a new payment puts VAT in the reserve, and the VAT on the expense comes back from it
  // (a correction the passkey signs; it applies by itself after the notice).
  await page.getByRole('button', { name: 'Inicio' }).click();
  await page.getByTestId('simulate-payment').click();
  await settle(page);
  await page.getByTestId('expenses-card').click();
  await expect(page.getByTestId('input-vat')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('input-vat-reclaim').click();
  await settle(page);
  await expect(page.getByTestId('expense-list')).toContainText('IVA recuperado');

  // A fixed monthly fee (the self-employed fee) and another payout address, both with notice;
  // the pending changes are shown and cancelled together.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('fixed-link').click();
  await page.getByTestId('fixed-monthly').fill('300');
  await page.getByTestId('fixed-save').click();
  await settle(page);
  await expect(page.getByTestId('fixed-pending')).toContainText('900,00');
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('payout-link').click();
  await expect(page.getByTestId('payout-now')).toContainText('la cartera que firma');
  const payoutCfg = await (await page.request.get('./testnet.json')).json();
  await page.getByTestId('payout-new').fill(payoutCfg.taxAccount);
  await page.getByTestId('payout-save').click();
  await settle(page);
  await expect(page.getByTestId('payout-pending')).toContainText(payoutCfg.taxAccount.slice(0, 8));
  await page.getByTestId('payout-pending').getByRole('button', { name: 'Cancelar el cambio' }).click();
  await settle(page);
  await expect(page.getByTestId('payout-pending')).toHaveCount(0);

  // Public money: a test digital dollar issued like a central bank's (holders need the issuer's
  // authorization). The app, as the test issuer, authorizes the vault and its addresses, and the
  // passkey signs that the vault accepts it after the notice.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('public-money-link').click();
  await expect(page.getByTestId('pm-test')).toBeVisible();
  await page.getByTestId('pm-test-add').click();
  await settle(page);
  await expect(page.getByTestId('pm-accepted')).toContainText('Dólar digital de prueba');

  // Selling online: one payment address per VAT rate (the passkey signs each one's terms),
  // and the settings for the WooCommerce plugin or an x402 server.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('sell-online').click();
  await page.getByTestId('shop-create').click();
  await settle(page);
  await expect(page.getByTestId('shop-config')).toContainText('"2100": "C');

  // One payment address per client: a German business with its VAT number pays into its own
  // address, registered without VAT (reverse charge); the passkey signs its terms.
  // The number is made up: VIES would say it is not valid (and VAT would be charged). Here VIES is
  // treated as unreachable, which gives no evidence: the owner confirms the conditions in the dialog,
  // and the address has no recorded check, so it asks for one. It stays so for the rest of the flow
  // (the move to Portugal works the client's terms out again).
  await page.route('**/v1/app/call', async (route) => {
    const body = route.request().postDataJSON() as { fn?: string } | null;
    if (body?.fn === 'checkVatNumber') return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { result: { unavailable: 'test: VIES not called', receivedAt: new Date().toISOString() } } });
    return route.fallback();
  });
  await page.getByRole('button', { name: 'Inicio' }).click();
  await page.getByTestId('clients-link').click();
  await page.getByTestId('client-name').fill('Müller GmbH');
  await page.getByTestId('client-country').selectOption('DE');
  await page.getByTestId('client-vat').fill('DE123456789');
  await page.getByTestId('client-add').click();
  await settle(page);
  await expect(page.getByTestId('client')).toContainText('Sin IVA: inversión del sujeto pasivo');
  await expect(page.getByTestId('client-check')).toContainText('no tiene comprobación VIES');

  // Another wallet of the same business: read only, its income counts too.
  const cfg = await (await page.request.get('./testnet.json')).json();
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('business-wallets').click();
  await page.getByTestId('wallet-address').fill(cfg.taxAccount);
  await page.getByTestId('wallet-add').click();
  await settle(page);
  await expect(page.getByTestId('wallets')).toContainText(`${cfg.taxAccount.slice(0, 6)}…${cfg.taxAccount.slice(-4)}`);
  await expect(page.getByTestId('wallet-payments')).toBeVisible();

  // Moving to Portugal from today: a new vault with Portugal's rules, and the same payment address
  // moves to it after the notice (the passkey signs). The Spanish vault stays, with its reserve.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('change-country').click();
  await page.getByTestId('move-country').selectOption('pt');
  await expect(page.getByTestId('move-plan')).toContainText('Lo que vas a firmar');
  // Answers being typed survive the app's own refresh of the vault (every 15 s): the plan used to start
  // over with each one and empty the form, so a slow user, or a slow test, never got a split.
  await page.getByTestId('q-lastYearTurnover').fill('59999');
  await page.waitForTimeout(20_000);
  await expect(page.getByTestId('q-lastYearTurnover')).toHaveValue('59999', { timeout: 1_000 });
  // Portugal asks its own questions; until its split can be backed, nothing is signed.
  await answerProfile(page);
  // Portugal's income tax and contributions are provisional in the pack (quarterly bases, first-year
  // exemption, joint taxation): its income reserve cannot be backed, so the move is not signable...
  await expect(page.getByTestId('move-blocked')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('move-sign')).toBeDisabled();
  // ...unless the user chooses to move with the verified part only (Portugal's 23 % VAT).
  await page.getByTestId('move-partial').check();
  await expect(page.getByTestId('move-plan')).toContainText('23');
  await page.getByTestId('move-sign').click();
  await settle(page);
  await expect(page.getByTestId('move-card')).toContainText('firmado');
  try {
    await expect(page.locator('header.greet')).toContainText('Portugal', { timeout: 300_000 });
  } catch (e) {
    const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('kyros.vault.')).map((k) => JSON.stringify(JSON.parse(localStorage.getItem(k) ?? '{}').move ?? null)));
    throw new Error(`${(e as Error).message.slice(0, 300)}\n[move log] ${moveLog.slice(-4).join(' | ')}\n[stored move] ${stored.join(' ')}\n${consoleErrors.slice(-3).join('\n')}`);
  }
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByTestId('previous-vaults')).toContainText('España');
  await page.getByTestId('previous-vaults').getByRole('button', { name: 'Abrir' }).click();
  await expect(page.getByTestId('archived-banner')).toBeVisible();
  await page.getByRole('button', { name: 'Volver a la actual' }).click();
  await expect(page.locator('header.greet')).toContainText('Portugal');
});

test('Argentina: the monotributo can be chosen in onboarding, and its plan charges no IVA', async ({ page }) => {
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption('ar');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('regime-monotributo').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await expect(page.locator('.content')).toContainText('Sin IVA');
});

test('the user picks the language and it is remembered', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('lang')).toHaveValue('es');
  await page.getByTestId('lang').selectOption('en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set your taxes aside the moment you get paid.');
  await page.reload();
  await expect(page.getByTestId('lang')).toHaveValue('en');
  await expect(page.getByTestId('create-passkey')).toHaveText('Create my account with Face ID');
});

test('a client can pay a payment link from another chain with an EVM wallet', async ({ page }) => {
  // A wallet that announces itself the way MetaMask, Rabby or Phantom do (EIP-6963).
  await page.addInitScript(() => {
    const provider = { request: async () => [] };
    window.addEventListener('eip6963:requestProvider', () =>
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { uuid: '1', name: 'Test Wallet', icon: '', rdns: 'test.wallet' }, provider } })),
    );
  });
  const cfg = await (await page.request.get('./testnet.json')).json();
  test.skip(!cfg.cctp, 'this testnet deployment predates cross-chain payments');
  await page.goto(`./#pagar?v=${cfg.router}&r=${'00'.repeat(32)}&a=12100000000`);
  await expect(page.getByTestId('cross-chain')).toBeVisible();
  await expect(page.locator('#evm-chain option')).toHaveCount(5);
  await page.getByTestId('find-evm-wallets').click();
  await expect(page.getByText('Pagar con Test Wallet')).toBeVisible();
  // Circle's attestation service answers this page (CORS), so the browser can finish the payment itself.
  const status = await page.evaluate(async () => (await fetch('https://iris-api-sandbox.circle.com/v2/burn/USDC/fees/6/27')).status);
  expect(status).toBe(200);
});

test('a payment link keeps its payment operation across reloads, so a retry cannot pay twice', async ({ page }) => {
  const cfg = await (await page.request.get('./testnet.json')).json();
  const stored = () => page.evaluate(() => Object.entries({ ...localStorage }).filter(([k]) => k.startsWith('kyros.payop.')));
  await page.goto(`./#pagar?v=${cfg.router}&r=${'11'.repeat(32)}&a=12100000000`);
  await expect(page.getByText('1210')).toBeVisible();
  const first = await stored();
  expect(first).toHaveLength(1);
  // The window the vault checks: about a day ahead, never already past.
  const until = Number(JSON.parse(first[0][1] as string).validUntil);
  expect(Math.abs(until - (Date.now() / 1000 + 86_400))).toBeLessThan(120);
  await page.reload();
  await expect(page.getByText('1210')).toBeVisible();
  expect(await stored()).toEqual(first);
  // Another invoice is another operation.
  await page.goto(`./#pagar?v=${cfg.router}&r=${'22'.repeat(32)}&a=12100000000`);
  await page.reload();
  await expect.poll(async () => (await stored()).length).toBe(2);
});

test('a provisional figure never configures a split: only verified parts, with the user’s word, and the service enforces it', async ({ page }) => {
  await virtualFaceId(page);
  await page.goto('./');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  // Only onboarding answers: VAT and income tax are provisional, nothing can be configured, and
  // there is no way to confirm a provisional figure into a vault.
  await expect(page.getByTestId('plan-nothing')).toBeVisible();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await expect(page.getByTestId('confirm-provisional')).toHaveCount(0);
  // VAT answered (domestic sales): VAT is verified on its own, the income reserve stays blocked.
  await page.getByTestId('q-vatScope').selectOption('domestic');
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('blocked-reserve')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('blocked-vat')).toHaveCount(0);
  await expect(page.getByTestId('plan-reserve')).toHaveCount(0);
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  // A vault with the verified part only is the user's explicit choice; the rest they set aside themselves.
  await page.getByTestId('confirm-partial').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  await page.getByTestId('confirm-partial').uncheck();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await expect(page.getByTestId('spendable')).toHaveCount(0);

  // The service enforces the same, whatever the browser sends.
  const api = process.env.KYROS_TAX_API;
  test.skip(!api, 'KYROS_TAX_API is not set: the service check runs only against a reachable tax service');
  const owner = `G${'A'.repeat(55)}`;
  const operation = { kind: 'vault-setup', network: 'testnet', owner };
  const setup = { activity: 'software', client: 'business-local' };
  // The setup (activity and client decide VAT) is part of what is assessed: an instruction cannot change it.
  const request = { jurisdiction: 'es', preset: 'general', revenue: 40_000, region: 'MD', year: 2026, activity: 'software', setup };
  const a = await (await page.request.post(`${api}/v1/estimate`, { data: request })).json();
  const post = (data: Record<string, unknown>) => page.request.post(`${api}/v1/reserve/instruction`, { data });
  const confirmed = await post({ ...request, assessment: a.token, operation, confirmProvisional: true });
  expect(confirmed.status()).toBe(400);
  expect((await confirmed.json()).error.code).toBe('provisional_not_accepted');
  const refused = await post({ ...request, assessment: a.token, operation });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error.code).toBe('not_actionable');
  expect((await post({ ...request, assessment: `${a.token}x`, operation })).status()).toBe(403);
  // VAT verified, income tax provisional: with partial, only VAT is authorized, bound to this owner.
  const withVat = { ...request, vatScope: 'domestic' };
  const b = await (await page.request.post(`${api}/v1/estimate`, { data: withVat })).json();
  const part = await post({ ...withVat, assessment: b.token, operation, partial: true });
  expect(part.status()).toBe(200);
  const ins = await part.json();
  expect(ins.rule).toEqual({ vatBps: 2100, buckets: [] });
  expect(ins.blocked.map((x: { part: string }) => x.part)).toEqual(['reserve']);
  const verify = (o: Record<string, unknown>) => page.request.post(`${api}/v1/reserve/instruction/verify`, { data: { instruction: ins.token, operation, rule: ins.rule, ...o } });
  expect((await verify({ operation: { ...operation, owner: `G${'B'.repeat(55)}` } })).status()).toBe(409);
  expect((await verify({ rule: { vatBps: 2100, buckets: [{ name: 'income_tax', bps: 2000 }] } })).status()).toBe(409);
  expect((await verify({})).status()).toBe(200);
  const again = await verify({});
  expect(again.status()).toBe(409);
  expect((await again.json()).error.code).toBe('instruction_used');
  // Uncovered prepayments: the income reserve is not in this instruction, so they are not covered.
  expect(ins.prepayments.coveredBy).toBe('none');
  // A 0 % VAT is never a default: a reverse charge (business in another member state) rests on facts
  // the owner confirms; without that the VAT part is blocked, with it the part says why it is 0.
  // (Spain's preset for a supply without VAT charged is 'no-vat'.)
  const rcReq = { ...withVat, preset: 'no-vat', setup: { activity: 'software', client: 'business-eu' } };
  const rc = await (await page.request.post(`${api}/v1/estimate`, { data: rcReq })).json();
  const rcRefused = await post({ ...rcReq, assessment: rc.token, operation, partial: true });
  expect(rcRefused.status()).toBe(409);
  expect((await rcRefused.json()).error.message).toMatch(/reverse-charge only if the owner confirms/);
  const rcOk = await post({ ...rcReq, assessment: rc.token, operation, partial: true, confirmVatConditions: true });
  expect(rcOk.status()).toBe(200);
  const rcPart = (await rcOk.json()).parts.find((x: { part: string }) => x.part === 'vat');
  expect([rcPart.bps, rcPart.basis, rcPart.vat.treatment, rcPart.vat.payer]).toEqual([0, 'conditions-confirmed', 'reverse-charge', 'customer']);
  // A partial update of an existing vault never drops its current reserve without the owner's decision.
  const vault = `C${'E'.repeat(55)}`;
  const update = { kind: 'rule-update', network: 'testnet', owner, vault, current: { vatBps: 2100, buckets: [{ name: 'irpf', bps: 1800 }] } };
  const undecided = await post({ ...withVat, assessment: b.token, operation: update, partial: true });
  expect(undecided.status()).toBe(409);
  expect((await undecided.json()).error.code).toBe('decision_required');
  const kept = await (await post({ ...withVat, assessment: b.token, operation: update, partial: true, onBlocked: { reserve: 'keep' } })).json();
  expect(kept.rule).toEqual({ vatBps: 2100, buckets: [{ name: 'irpf', bps: 1800 }] });
  const removed = await (await post({ ...withVat, assessment: b.token, operation: update, partial: true, onBlocked: { reserve: 'remove' } })).json();
  expect(removed.rule).toEqual({ vatBps: 2100, buckets: [] });
});

test('Spain: the plan counts the whole household, warns of what is outside the launch profile and sets no split where it is blocked', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => r.method() === 'POST' && sent.push(r.postData() ?? ''));
  await virtualFaceId(page);
  await page.goto('./');
  const plan = async (region?: string) => {
    await page.getByTestId('create-passkey').click();
    await settle(page);
    if (region) await page.locator('#region').selectOption(region);
    await page.getByTestId('next-1').click();
    await page.getByTestId('activity-software').click();
    await page.getByTestId('next-2').click();
    await page.getByTestId('client-business-local').click();
    await page.getByTestId('next-3').click();
    await expect(page.getByText('Tu plan está listo')).toBeVisible();
  };
  const reserve = async () => Number(((await page.getByTestId('plan-reserve').textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));

  // Nobody else in the household: inside the profile, nothing to warn about.
  await plan();
  await answerProfile(page);
  await expect(page.getByTestId('confirm-upper-bound')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('launch-outside')).toHaveCount(0);
  const alone = await reserve();
  expect(alone).toBeGreaterThan(0);

  // A child with a disability only this person claims, and their own disability: a lower tax, a lower reserve.
  await page.reload();
  await plan();
  await page.getByTestId('q-hh-children').fill('7');
  await page.getByTestId('q-hh-disability-you').selectOption('33');
  await page.getByTestId('q-hh-disability-child-0').selectOption('65');
  await page.getByTestId('q-hh-help-child-0').check();
  await page.getByTestId('q-hh-alone-child-0').check();
  await answerProfile(page);
  await expect(page.getByTestId('confirm-upper-bound')).toBeVisible({ timeout: 30_000 });
  expect(sent.some((x) => x.includes('"you":{"disability":33}') && x.includes('"descendants":[{"age":7,"disability":65,"assistance":true,"shared":false}]'))).toBe(true);
  expect(await reserve()).toBeLessThan(alone);

  // Ceuta has the IPSI, which is not modelled: told, and no split can be set.
  await page.reload();
  await plan('CE');
  await answerProfile(page);
  await expect(page.getByTestId('launch-region-ceuta-melilla')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
});

test('Spain: the reserve covers the quarterly payments when they ask for more than the tax, and the owner can keep less', async ({ page }) => {
  await virtualFaceId(page);
  await page.goto('./');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-consumer-local').click();
  await page.locator('#revenue').fill('15000');
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await answerProfile(page, { expenses: '2250' });
  // By hand: the modelo 130 asks for 453.06 at the first deadline and 1,716.88 in the year (12.09 % at its highest);
  // the income tax with its margin, 5.76 %. On a base of 1,000: 120.90, not 57.60.
  await expect(page.getByTestId('plan-reserve')).toContainText('120,90', { timeout: 30_000 });
  await expect(page.getByTestId('prepayment-drives')).toContainText('12,09 %');
  await expect(page.getByTestId('prepayment-drives')).toContainText('5,76 %');
  await expect(page.getByTestId('prepayment-drives')).toContainText('declaración de la renta');
  await expect(page.getByTestId('even-quarters')).toBeVisible();
  // Less only because the owner says so, and then the app says what is not covered.
  await page.getByTestId('choose-less').check();
  await expect(page.getByTestId('plan-reserve')).toContainText('57,60', { timeout: 30_000 });
  await expect(page.getByTestId('prepayment-short')).toContainText('6,33 %');
  await page.getByTestId('choose-less').uncheck();
  await expect(page.getByTestId('plan-reserve')).toContainText('120,90', { timeout: 30_000 });
});

test('Spain 2027: with some of its rules not published, a provisional reserve needs the owner to accept it, and says so', async ({ page }) => {
  // The year is stated in the setup, so the test does not depend on today's date.
  const asked: Record<string, unknown>[] = [];
  await page.route('**/v1/app/call', async (route) => {
    const body = route.request().postDataJSON() as { fn: string; args: Record<string, unknown>[] };
    if (body.fn === 'reserveInstruction') asked.push(body.args[0]);
    if (body.fn !== 'setup') return route.fallback();
    return route.fallback({ postData: JSON.stringify({ ...body, args: [{ ...body.args[0], year: 2027 }] }) });
  });
  await virtualFaceId(page);
  await page.goto('./');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.locator('#revenue').fill('40000');
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await answerProfile(page);
  await expect(page.getByTestId('provisional-year')).toContainText('2027', { timeout: 30_000 });
  await expect(page.getByTestId('provisional-year')).toContainText('reglas de 2026');
  await expect(page.getByTestId('plan-verified')).toHaveCount(0);
  // By hand: 4,977.32 of income tax on 40,000, and a margin of 4 points: 16.45 %.
  await expect(page.getByTestId('plan-reserve')).toContainText('164,50');
  if (await page.getByTestId('confirm-upper-bound').count()) await page.getByTestId('confirm-upper-bound').check();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('confirm-provisional-year').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  asked.length = 0;
  await page.getByTestId('create-vault').click();
  await settle(page);
  expect(asked.at(-1)?.confirmProvisionalYear).toBe(2027);
  // The vault keeps saying it until it is worked out again.
  await expect(page.getByTestId('provisional-reserve')).toContainText('2027');
});

test('the suggested fixed fee never mixes with what the owner is typing, however late it arrives', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/v1/app/call', async (route) => {
    if ((route.request().postDataJSON() as { fn: string }).fn === 'fixedFeeSuggestion') await held;
    return route.fallback();
  });
  await virtualFaceId(page);
  await page.goto('./');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await answerProfile(page);
  await page.getByTestId('confirm-upper-bound').check();
  await page.getByTestId('create-vault').click();
  await settle(page);
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('fixed-link').click();
  // The owner is already in the field when the suggestion arrives.
  await page.getByTestId('fixed-monthly').click();
  release();
  await expect(page.getByTestId('fixed-form')).toContainText(/\d+,\d\d EUR/);
  await page.keyboard.type('300');
  await expect(page.getByTestId('fixed-monthly')).toHaveValue('300');
});

test('Germany: the profile makes income tax and surcharge verified, and the plan needs no upper bound accepted', async ({ page }) => {
  page.on('dialog', (d) => void d.dismiss());
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption('de');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  const pick = async (id: string, v: string) => {
    if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v);
  };
  const fill = async (id: string, v: string) => {
    if (await page.getByTestId(id).count()) await page.getByTestId(id).fill(v);
  };
  await fill('q-expenses', '6000');
  await pick('q-vatScope', 'domestic');
  await pick('q-region', 'none');
  // Outside the Kleinunternehmer scheme (§ 19 UStG): unanswered, the 19 % VAT is not established.
  await expect(page.getByTestId('q-vatSmallEnterprise')).toBeVisible();
  await pick('q-vatSmallEnterprise', 'outside');
  // § 19 (1) UStG: 60,000 last year is above 25,000, so being outside the scheme is consistent.
  await fill('q-lastYearTurnover', '60000');
  await fill('q-activityStart', '2020-01-15');
  await fill('q-hh-age', '35');
  await page.getByTestId('q-de-nokids').check();
  await page.getByTestId('q-de-partner').selectOption('none');
  await fill('q-otherIncome', '0');
  await page.getByTestId('q-de-trade').selectOption('no');
  await page.getByTestId('q-de-health').selectOption('statutory');
  await page.getByTestId('q-de-addon').fill('2,5');
  await page.getByTestId('q-de-pension').selectOption('none');
  await page.getByTestId('profile-apply').click();
  await settle(page);
  // § 10 (4) EStG: the statutory cover exceeds EUR 2,800, so nothing is left out and the tax is not an upper bound.
  await expect(page.getByTestId('create-vault')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('confirm-upper-bound')).toHaveCount(0);
  await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
  const num = async (id: string) => Number(((await page.getByTestId(id).textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));
  const shown = { net: await num('plan-net'), vat: await num('plan-vat'), reserve: await num('plan-reserve') };
  // 19 % VAT (§ 12 (1) UStG) on a 1,000 payment.
  expect(shown.vat).toBeCloseTo(190, 2);
  expect(shown.net + shown.vat + shown.reserve).toBeCloseTo(1190, 2);
  expect(shown.reserve).toBeGreaterThan(0);
});

test('Germany: joint assessment with the spouse’s income stated makes the splitting tax verified', async ({ page }) => {
  page.on('dialog', (d) => void d.dismiss());
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption('de');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  const answer = async (spouseIncome: string) => {
    const fill = async (id: string, v: string) => {
      if (await page.getByTestId(id).count()) await page.getByTestId(id).fill(v);
    };
    const pick = async (id: string, v: string) => {
      if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v);
    };
    await fill('q-expenses', '6000');
    await pick('q-vatScope', 'domestic');
    await pick('q-region', 'none');
    await pick('q-vatSmallEnterprise', 'outside');
    await fill('q-lastYearTurnover', '60000');
    await fill('q-hh-age', '35');
    if (await page.getByTestId('q-de-nokids').count()) await page.getByTestId('q-de-nokids').check();
    // Joint assessment is stated, never assumed: the partner, the return and the spouse's income.
    await page.getByTestId('q-de-partner').selectOption('joint');
    await page.getByTestId('q-de-spouse-health').selectOption('statutory');
    await page.getByTestId('q-de-spouse-income').fill(spouseIncome);
    // Not a member of a church that levies church tax: no church tax on her share and no special Kirchgeld.
    await page.getByTestId('q-de-spouse-church').selectOption('no');
    await fill('q-otherIncome', '0');
    await pick('q-de-trade', 'no');
    await pick('q-de-health', 'statutory');
    await fill('q-de-addon', '2,5');
    await pick('q-de-pension', 'none');
    await page.getByTestId('profile-apply').click();
    await settle(page);
  };
  // The spouse has no income: splitting (§ 32a (5) EStG) on the activity alone, verified.
  await answer('0');
  await expect(page.getByTestId('create-vault')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
  const num = async (id: string) => Number(((await page.getByTestId(id).textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));
  expect(await num('plan-vat')).toBeCloseTo(190, 2);
  expect(await num('plan-reserve')).toBeGreaterThan(0);
});

test('Germany: a couple with a salary signs once its contributions are said; what they do not know takes the dearest case', async ({ page }) => {
  page.on('dialog', (d) => void d.dismiss());
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption('de');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  const choose = async (o: Record<string, string>) => { for (const [id, v] of Object.entries(o)) if (await page.getByTestId(id).count()) await page.getByTestId(id).selectOption(v); };
  const write = async (o: Record<string, string>) => { for (const [id, v] of Object.entries(o)) if (await page.getByTestId(id).count()) await page.getByTestId(id).fill(v); };
  await choose({ 'q-vatScope': 'domestic', 'q-region': 'none', 'q-vatSmallEnterprise': 'outside', 'q-de-trade': 'no', 'q-de-health': 'statutory', 'q-de-pension': 'none', 'q-de-partner': 'joint' });
  await write({ 'q-expenses': '6000', 'q-lastYearTurnover': '60000', 'q-activityStart': '2020-01-15', 'q-hh-age': '35', 'q-de-addon': '2,5', 'q-otherIncome': '0', 'q-de-spouse-income': '50000' });
  await page.getByTestId('q-de-nokids').check();
  await choose({ 'q-de-spouse-church': 'no', 'q-de-spouse-health': 'statutory' });
  await page.getByTestId('profile-apply').click();
  await settle(page);
  // The contributions of the salary are not said: nothing to sign, and the form asks for them.
  await expect(page.getByTestId('q-de-spouse-deductions')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('q-de-spouse-deductions').fill('9000');
  await page.getByTestId('q-de-nopersonal').check();
  await page.getByTestId('profile-apply').click();
  await settle(page);
  // The other insurances were left empty: an upper bound, which the owner accepts, never less than what is due.
  await expect(page.getByTestId('blocked-reserve')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('confirm-upper-bound')).toBeVisible();
});

/** Goes to the plan of a new user of a country, with the walkthrough wallet. */
async function planOf(page: Page, country: string, o: { activity?: string; client?: string; regime?: string; revenue?: string } = {}) {
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption(country);
  await page.getByTestId('next-1').click();
  await page.getByTestId(`activity-${o.activity ?? 'software'}`).click();
  await page.getByTestId('next-2').click();
  await page.getByTestId(`client-${o.client ?? 'business-local'}`).click();
  if (o.regime) await page.getByTestId(`regime-${o.regime}`).click();
  if (o.revenue) await page.locator('#revenue').fill(o.revenue);
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
}
/** Writes in the profile, field by field: some show only after the answer to another. */
async function write(page: Page, o: Record<string, string | boolean>) {
  for (const [id, v] of Object.entries(o)) {
    const field = page.getByTestId(`q-${id}`);
    if (v === true) await field.check();
    else if ((await field.evaluate((e) => e.tagName)) === 'SELECT') await field.selectOption(v as string);
    else await field.fill(v as string);
  }
}
const each = (id: string, values: string[]) => Object.fromEntries(values.map((v, i) => [`${id}-${i + 1}`, v]));
const planNumber = async (page: Page, id: string) => Number(((await page.getByTestId(id).textContent()) ?? '0').replace(/[^\d,]/g, '').replace(',', '.'));
const VAT_ABOVE = { vatScope: 'domestic', vatSmallEnterprise: 'outside' };
const FR_ALONE = { frFiling: 'fr-single', frChildren: '0', frShared: '0', frOther: '0', frHome: 'fr-mainland' };

test('France: a micro-entrepreneur fills in one form and gets a reserve, provisional until the finance act is published', async ({ page }) => {
  await planOf(page, 'fr', { revenue: '60000' });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await write(page, { expenses: '0', ...VAT_ABOVE, frActivity: 'fr-bnc', frStartedOn: '2020-01-15', frPrevious: '60000', frTwoAgo: '50000', frFrequency: 'fr-quarterly', ...FR_ALONE, frCfe: '300', frAcompte: 'fr-none' });
  // Its conditions are not confirmed: the form says so and nothing is sent.
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('profile-gap')).toBeVisible();
  await write(page, { frOrdinary: true });
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('q-frActivity')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await page.getByTestId('confirm-upper-bound').check();
  await page.getByTestId('confirm-provisional-year').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  expect(await planNumber(page, 'plan-vat')).toBeCloseTo(200, 2);
  // 25.8 % of contributions and training, and the income tax of 39,600 taxable: over 32 % and under 40 %.
  expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(320);
  expect(await planNumber(page, 'plan-reserve')).toBeLessThan(400);
});

test('France: a shop in the VAT franchise charges none and reserves on the sales rates', async ({ page }) => {
  await planOf(page, 'fr', { activity: 'ecommerce', client: 'consumer-local', revenue: '40000' });
  await write(page, { expenses: '0', vatScope: 'domestic', vatSmallEnterprise: 'inside', frActivity: 'fr-sales', frStartedOn: '2020-01-15', frPrevious: '38000', frTwoAgo: '30000', frFrequency: 'fr-monthly', ...FR_ALONE, frCfe: '0', frAcompte: 'fr-none', frOrdinary: true });
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('confirm-vat-conditions')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('confirm-vat-conditions').check();
  await page.getByTestId('confirm-upper-bound').check();
  await page.getByTestId('confirm-provisional-year').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  expect(await planNumber(page, 'plan-vat')).toBe(0);
  expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(124);
  expect(await planNumber(page, 'plan-reserve')).toBeLessThan(200);
});

test('France: actual profit takes the twelve months, the schedule of the Urssaf and the assets', async ({ page }) => {
  await planOf(page, 'fr', { regime: 'reel-bnc', revenue: '60000' });
  await write(page, { expenses: '10000', ...VAT_ABOVE, lastYearTurnover: '60000', frActivity: 'fr-bnc', frStartedOn: '2020-01-15', frNoContributions: true, frUrssaf: 'fr-monthly-5', ...each('frUrssafM', Array(12).fill('1300')), frDeducted: '14000', ...each('frMonths', Array(12).fill('4000')), ...FR_ALONE, frCfe: '0', frAcompte: 'fr-none', frOrdinary: true });
  await page.getByTestId('q-frAssets-add').click();
  await write(page, { 'frAssets-0-frAssetCost': '3000', 'frAssets-0-frAssetYears': '3', 'frAssets-0-frAssetFrom': '2025-01-01' });
  await page.getByTestId('profile-apply').click();
  // The months add up to 48,000, not to the 60,000 of the year.
  await expect(page.getByTestId('profile-gap')).toContainText('Ingresos de cada mes');
  await write(page, each('frMonths', Array(12).fill('5000')));
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('q-frActivity')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('confirm-upper-bound').check();
  await page.getByTestId('confirm-provisional-year').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(300);
});

const PT_ALONE = { ptOther: '0' };
test('Portugal: a freelancer on the simplified regime fills in one form and gets a reserve', async ({ page }) => {
  await planOf(page, 'pt', { revenue: '60000' });
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  await write(page, { expenses: '0', ...VAT_ABOVE, ptRegime: 'pt-simplified', ptKind: 'pt-listed', ptNoOwn: true, ptJustified: '0', ptHome: 'pt-mainland', ptStartedOn: '2020-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-independent', ptDecember: '600', ...each('ptDeclared', Array(4).fill('15000')), ptOnAccount: 'pt-none', ...PT_ALONE });
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('confirm-upper-bound').check();
  await expect(page.getByTestId('create-vault')).toBeEnabled();
  expect(await planNumber(page, 'plan-vat')).toBeCloseTo(230, 2);
  // 14.98 % of contributions and the IRS of 45,000 taxable: over 30 % and under 40 %.
  expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(300);
  expect(await planNumber(page, 'plan-reserve')).toBeLessThan(400);
});

test('Portugal: the first year has no contributions, and other income asks for what decides the mínimo de existência', async ({ page }) => {
  const year = new Date().getFullYear();
  await planOf(page, 'pt', { client: 'abroad', revenue: '20000' });
  await write(page, { expenses: '0', ptKind: 'pt-services', ptNoOwn: true, ptJustified: '0', ptStartedOn: `${year}-02-01`, ptAlso: 'pt-job', ptJobCovers: true, ptScheme: 'pt-general', ptRate: 'pt-independent', ptOther: '8000', ptGross: '12500', ptGrossWork: '12500', ptSpecific: '4500', ptLiberatory: '0', ptHealth: '200', ptEducation: '0', ptInvoiceVat: '0', ptRent: '6000', ptInterest: '0', ptDomestic: '0', ptAlimony: '0', ptCareHome: '0' });
  await expect(page.getByTestId('q-ptDeclared-1')).toHaveCount(0);
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
  await expect(page.getByTestId('confirm-upper-bound')).toBeVisible();
  // 20,000 of services in the first year: income tax alone, well under 15 %.
  expect(await planNumber(page, 'plan-reserve')).toBeLessThan(150);
});

test('Portugal: organised accounting takes the profit of the books, the months and last year’s profit', async ({ page }) => {
  await planOf(page, 'pt', { revenue: '60000' });
  await write(page, { expenses: '20000', ...VAT_ABOVE, ptRegime: 'pt-organized', ptProfit: '35000', ptAutonomous: true, ptCarsBelow: '2000', ptHome: 'pt-azores', ptStartedOn: '2018-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-eni', ptDecember: '700', ptPriorProfit: '30000', ...each('ptMonths', Array(12).fill('5000')), ptOnAccount: 'pt-three', ...each('ptOnAccountEach', ['900', '900', '900']), ptOther: '0' });
  await page.getByTestId('profile-apply').click();
  await settle(page);
  await expect(page.getByTestId('q-ptRegime')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('blocked-reserve')).toHaveCount(0);
  expect(await planNumber(page, 'plan-reserve')).toBeGreaterThan(0);
});

/** What each country asks a freelancer who charges its VAT, answered whole. */
const NEW_USER: Record<string, (page: Page) => Promise<void>> = {
  es: async (page) => {
    await answerProfile(page);
  },
  de: async (page) => {
    await write(page, { expenses: '6000', ...VAT_ABOVE, lastYearTurnover: '60000', activityStart: '2020-01-15', 'hh-age': '35', 'de-nokids': true, 'de-partner': 'none', otherIncome: '0', 'de-trade': 'no', 'de-health': 'statutory', 'de-addon': '2,5', 'de-pension': 'none' });
    await page.getByTestId('profile-apply').click();
  },
  fr: async (page) => {
    await write(page, { expenses: '0', ...VAT_ABOVE, frActivity: 'fr-bnc', frStartedOn: '2020-01-15', frPrevious: '60000', frTwoAgo: '50000', frFrequency: 'fr-quarterly', ...FR_ALONE, frCfe: '300', frAcompte: 'fr-none', frOrdinary: true });
    await page.getByTestId('profile-apply').click();
  },
  pt: async (page) => {
    await write(page, { expenses: '0', ...VAT_ABOVE, ptRegime: 'pt-simplified', ptKind: 'pt-listed', ptNoOwn: true, ptJustified: '0', ptHome: 'pt-mainland', ptStartedOn: '2020-01-15', ptPrevious: '60000', ptAlso: 'pt-none', ptScheme: 'pt-general', ptRate: 'pt-independent', ptDecember: '600', ...each('ptDeclared', Array(4).fill('15000')), ptOnAccount: 'pt-none', ...PT_ALONE });
    await page.getByTestId('profile-apply').click();
  },
};
/** Words only an English sentence has: none may show in another language outside the folded technical detail. */
const ENGLISH = /\b(the|with|your|this|which|not given|undetermined|is not|are not)\b/i;
for (const lang of ['es', 'en', 'pt', 'fr', 'de', 'it'])
  test(`a new user of each country reaches the last button on a phone: ${lang}`, async ({ page }) => {
    const look = async (where: string) => {
      const text = await page.locator('body').innerText();
      // A text without its translation shows its key or an empty slot.
      expect(text, where).not.toMatch(/\b(q[fo]?|nm|opt|vc|regime)_\w+|\{\w+\}|undefined|NaN/);
      if (lang !== 'en') expect(text.match(new RegExp(`.*${ENGLISH.source}.*`, 'gi')) ?? [], where).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where}: wider than the screen`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${lang}-${where}.png`, fullPage: true });
    };
    await page.goto('./');
    await page.getByTestId('lang').selectOption(lang);
    // Its strings load first; only then is it kept for the next visit.
    await expect(page.getByTestId('lang')).toHaveValue(lang);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kyros.lang') ?? navigator.language.slice(0, 2))).toBe(lang);
    for (const country of Object.keys(NEW_USER)) {
      // From the hash alone the page would not load again.
      await page.goto('about:blank');
      await enterWithoutNetwork(page);
      await page.locator('#country').selectOption(country);
      await look(`${country}-1`);
      await page.getByTestId('next-1').click();
      await page.getByTestId('activity-software').click();
      await look(`${country}-2`);
      await page.getByTestId('next-2').click();
      await page.getByTestId('client-business-local').click();
      await page.locator('#revenue').fill('60000');
      await look(`${country}-3`);
      await page.getByTestId('next-3').click();
      await expect(page.getByTestId('profile-form')).toBeVisible();
      await expect(page.getByTestId('not-advice')).toContainText({ es: 'no asesoramiento', en: 'not tax advice', pt: 'não aconselhamento', fr: 'pas un conseil', de: 'keine Steuerberatung', it: 'non consulenza' }[lang]!);
      await look(`${country}-4`);
      await NEW_USER[country](page);
      await settle(page);
      await expect(page.getByTestId('plan-reserve')).toBeVisible({ timeout: 30_000 });
      for (const id of ['confirm-upper-bound', 'confirm-provisional-year', 'confirm-vat-conditions']) if (await page.getByTestId(id).count()) await page.getByTestId(id).check();
      await expect(page.getByTestId('create-vault')).toBeEnabled();
      await look(`${country}-5`);
    }
  });

test('Germany: a Kleinunternehmer charges no VAT: the app shows 0 % and asks the owner to confirm the scheme’s conditions', async ({ page }) => {
  await enterWithoutNetwork(page);
  await page.getByLabel('País').selectOption('de');
  await page.getByTestId('next-1').click();
  await page.getByTestId('activity-software').click();
  await page.getByTestId('next-2').click();
  await page.getByTestId('client-business-local').click();
  await page.getByTestId('next-3').click();
  await expect(page.getByText('Tu plan está listo')).toBeVisible();
  await page.getByTestId('q-vatScope').selectOption('domestic');
  await page.getByTestId('q-vatSmallEnterprise').selectOption('inside');
  await page.getByTestId('profile-apply').click();
  await settle(page);
  // § 19 UStG: no 19 % on the invoices. The 0 % rests on facts only the owner knows (art. 284 Directive
  // 2006/112), so it is a condition to confirm, never a default.
  await expect(page.getByTestId('confirm-vat-conditions')).toBeVisible({ timeout: 30_000 });
  const vat = Number(((await page.getByTestId('plan-vat').textContent()) ?? '').replace(/[^\d,]/g, '').replace(',', '.'));
  expect(vat).toBe(0);
  // The income tax is still provisional (household, insurance, trade not answered): nothing can be configured.
  await expect(page.getByTestId('create-vault')).toBeDisabled();
  // 30,000 last year is above the 25,000 of § 19 (1) UStG: the statement is refuted, and no confirmation
  // can back a 0 % VAT part any more.
  await page.getByTestId('q-lastYearTurnover').fill('30000');
  await page.getByTestId('profile-apply').click();
  await settle(page);
  // With the income tax still provisional nothing can be backed, and the plan says why, VAT first.
  await expect(page.getByTestId('plan-error').or(page.getByTestId('plan-provisional'))).toContainText('small-business-exempt is refuted by the profile', { timeout: 30_000 });
  await expect(page.getByTestId('confirm-vat-conditions')).toHaveCount(0);
});

test('two transactions from one account never take the same sequence number: the automatic steps wait for the user’s, and the other way round', async ({ page }) => {
  // An account as the network keeps it: a transaction lands only with the next number.
  const account = () => {
    let seq = 0;
    return async () => {
      const mine = seq + 1;
      await new Promise((r) => setTimeout(r, 20));
      if (mine !== seq + 1) throw new Error('txBadSeq');
      seq = mine;
      return mine;
    };
  };
  // Without turns, as it was: one of the two is lost.
  const loose = account();
  expect((await Promise.allSettled([loose(), loose()])).map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
  // With them, all land, in order, and one that fails does not hold up the rest.
  const send = account();
  const failed = exclusive('GA', async () => Promise.reject(new Error('refused')));
  await expect(failed).rejects.toThrow('refused');
  expect(await Promise.all([1, 2, 3].map(() => exclusive('GA', send)))).toEqual([1, 2, 3]);
  // The browser gives the turn across tabs too.
  await page.goto('./');
  expect(await page.evaluate(() => typeof navigator.locks?.request)).toBe('function');
});

test('a transaction whose number another session took is built again only once the ledger proves it never applied', async () => {
  const history = (...answers: ({ status: string; latestLedger?: number; latestLedgerCloseTime?: number } | Error)[]) => async () => {
    const a = answers.length > 1 ? answers.shift()! : answers[0];
    if (a instanceof Error) throw a;
    return a;
  };
  // The RPC can be a ledger behind the node that refused it: its own answer at that ledger, or at the next one, still
  // proves nothing. Building it again there would pay twice.
  for (const behind of [100, 101]) {
    expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: behind }, { status: 'SUCCESS', latestLedger: 102 }), 100, 0, 1)).toBe(false);
    expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: behind }), 100, 0, 1)).toBe(false);
  }
  // Two ledgers past the refusal and not in the history: it never applied.
  expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: 102 }), 100, 0, 1)).toBe(true);
  // Or the ledger closed after the last moment it could enter one (maxTime): by the ledger's clock, never this device's.
  expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: 100, latestLedgerCloseTime: 1001 }), 100, 1000, 1)).toBe(true);
  expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: 100, latestLedgerCloseTime: 1000 }), 100, 1000, 1)).toBe(false);
  // The history is behind: it waits, and finds that it did apply. Building it again would pay twice.
  expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: 99 }, { status: 'SUCCESS', latestLedger: 100 }), 100, 0, 1)).toBe(false);
  // A history that never catches up, or does not answer, proves nothing.
  expect(await neverApplied(history({ status: 'NOT_FOUND', latestLedger: 99 }), 100, 0, 1)).toBe(false);
  expect(await neverApplied(history(new Error('503')), 100, 0, 1)).toBe(false);
});

test('a busy Stellar node (preflight queue full) does not stop the account being created', async ({ page }) => {
  await virtualFaceId(page);
  let refused = 0;
  await page.route('https://soroban-testnet.stellar.org/**', async (route) => {
    const body = route.request().postDataJSON() as { id?: number; method?: string } | null;
    if (body?.method !== 'simulateTransaction' || refused >= 3) return route.fallback();
    refused++;
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { jsonrpc: '2.0', id: body.id, error: { code: -32004, message: 'preflight queue full; retry later' } } });
  });
  await page.goto('./');
  await page.getByTestId('create-passkey').click();
  await settle(page);
  await expect(page.locator('#region')).toBeVisible();
  expect(refused).toBe(3);
});
