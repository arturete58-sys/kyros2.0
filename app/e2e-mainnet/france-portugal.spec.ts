/** France and Portugal in the app of the public network, on a made-up one: the form, the plan and its reserve. */
import { test } from '@playwright/test';
import { francePortugal } from './france-portugal';
import { connect, ENGINE, madeUpMainnet, ownerAccount, wallet } from './harness';

test.skip(!ENGINE, 'needs the tax engine (KYROS_TAX_API)');

francePortugal(async (page) => {
  await madeUpMainnet(page);
  await ownerAccount(page);
  await wallet(page, false);
  await page.goto('./');
  await connect(page);
});
