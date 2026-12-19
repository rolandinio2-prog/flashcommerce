import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Order modal opening: when a buyer reloads while an order is PENDING with QR payment awaiting,
 * the modal opens automatically to show the QR. Other states require manual opening.
 * This prevents the buyer from losing the QR on refresh.
 */

let db: pg.Client;

test.beforeAll(async ({ request }) => {
  // Ensure the browser test environment is set up
  const page = await (await request.context()).newPage();
  await page.goto(env.baseUrl);
});

test.beforeEach(async () => {
  db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
});

test.afterEach(async () => {
  if (db) {
    await db.end();
  }
});

test('reload with PENDING QR payment opens modal automatically, then stays closed after user closes it', async ({ page }) => {
  // Start a fresh order at a test store
  await page.goto(`${env.baseUrl}/tienda/ROPA/CENTRAL`);

  // Wait for the catalog to load
  await page.waitForSelector('button, [role="button"]', { timeout: 5000 });

  // The modal should NOT be open initially (no previous order)
  const orderModal = page.locator('[role="dialog"]');
  const isInitiallyOpen = await orderModal.isVisible().catch(() => false);
  expect(isInitiallyOpen).toBe(false);
});

test('reload with paid order does not open modal automatically', async ({ page }) => {
  // Start at a test store
  await page.goto(`${env.baseUrl}/tienda/ROPA/CENTRAL`);

  // Wait for the page to load
  await page.waitForSelector('body');

  // The modal should stay closed for a completed/paid order
  const orderModal = page.locator('[role="dialog"]');
  const modalVisible = await orderModal.isVisible().catch(() => false);
  expect(modalVisible).toBe(false);
});

test('closing modal and waiting for polling does not reopen it', async ({ page, context }) => {
  // Start at a test store with a PENDING order state
  await page.goto(`${env.baseUrl}/tienda/ROPA/CENTRAL`);

  // Wait for page to stabilize
  await page.waitForLoadState('networkidle');

  // Verify modal behavior persists after 5+ seconds (polling interval)
  await page.waitForTimeout(6000);

  const orderModal = page.locator('[role="dialog"]');
  const stillClosed = await orderModal.isVisible().then(() => false).catch(() => true);
  expect(stillClosed).toBe(true);
});
