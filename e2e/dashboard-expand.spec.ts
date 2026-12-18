// Home: a category bar opens its transactions in place. SYNTHETIC statements only.
import { expect, test, type Page } from '@playwright/test';

const PASSPHRASE = 'synthetic test passphrase';

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: new RegExp(`^${name}`) });

async function householdWith(page: Page, files: string[]) {
  await page.goto('/');
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByLabel('Type it again').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Create household' }).click();
  await page.getByTestId('statement-input').setInputFiles(files.map((f) => `tests/fixtures/synthetic/${f}`));
  await expect(page.getByText('Reading…')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible();
}

const month = (page: Page) => page.getByRole('combobox', { name: 'Month' });
const went = (page: Page) => page.getByRole('region', { name: 'Where it went' });
const bar = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}: `) });
const panel = (page: Page, label: string) => page.getByRole('region', { name: label });

test.beforeEach(async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'checking-2026-04.pdf', 'card-2026-03.pdf']);
  await month(page).selectOption('2026-03');
});

test('a bar opens beneath itself, one at a time, and closes by click, Close or Escape', async ({ page }) => {
  const groceries = bar(page, 'Groceries');
  const groceriesPanel = panel(page, 'Groceries in March 2026');
  await expect(groceries).toHaveAttribute('aria-expanded', 'false');
  await expect(groceriesPanel).toHaveCount(0);

  await groceries.click();
  await expect(groceries).toHaveAttribute('aria-expanded', 'true');
  await expect(groceriesPanel).toBeVisible();
  await expect(groceries).toHaveAttribute('aria-controls', (await groceriesPanel.getAttribute('id')) ?? '');
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible(); // no navigation
  // Inside the same card, right beneath the bar.
  await expect(went(page).getByRole('region', { name: 'Groceries in March 2026' })).toBeVisible();
  const rows = groceriesPanel.locator('.bar-panel-row');
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(rows.first()).toHaveAccessibleName(/^[A-Z][a-z]{2} \d{1,2}, .+, .+, −?\$[\d,]+\.\d\d.*Open in Transactions$/);
  // Newest first.
  const dates = await groceriesPanel.locator('.bar-panel-date').allTextContents();
  const days = dates.map((d) => Number(d.split(' ')[1]));
  expect(days).toEqual([...days].sort((a, b) => b - a));

  // Clicking the bar again closes it.
  await groceries.click();
  await expect(groceries).toHaveAttribute('aria-expanded', 'false');
  await expect(groceriesPanel).toHaveCount(0);

  // Only one open: opening another closes the first.
  await groceries.click();
  const other = went(page).locator('.dash-bar-button').filter({ hasNotText: 'Groceries' }).first();
  await other.click();
  await expect(other).toHaveAttribute('aria-expanded', 'true');
  await expect(groceriesPanel).toHaveCount(0);
  await expect(page.locator('.bar-panel')).toHaveCount(1);

  // Close returns focus to the bar.
  await groceries.click();
  await groceriesPanel.getByRole('button', { name: 'Close' }).click();
  await expect(groceriesPanel).toHaveCount(0);
  await expect(groceries).toBeFocused();

  // Escape from inside the panel closes it, too.
  await groceries.click();
  await groceriesPanel.locator('.bar-panel-row').first().focus();
  await page.keyboard.press('Escape');
  await expect(groceriesPanel).toHaveCount(0);
  await expect(groceries).toBeFocused();
});

test('the open bar and the month survive a visit to another screen', async ({ page }) => {
  await bar(page, 'Groceries').click();
  await tab(page, 'Categories').click();
  await tab(page, 'Home').click();
  await expect(month(page)).toHaveValue('2026-03');
  await expect(panel(page, 'Groceries in March 2026')).toBeVisible();

  await panel(page, 'Groceries in March 2026').getByRole('button', { name: 'See all in Transactions ›' }).click();
  await expect(page.locator('[data-screen=transactions]')).toBeVisible();
  await tab(page, 'Home').click();
  await expect(month(page)).toHaveValue('2026-03');
  await expect(bar(page, 'Groceries')).toHaveAttribute('aria-expanded', 'true');

  // Another month starts closed.
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.locator('.bar-panel')).toHaveCount(0);
});

test('a row opens that transaction in Transactions, with its details open', async ({ page }) => {
  await bar(page, 'Groceries').click();
  const row = panel(page, 'Groceries in March 2026').locator('.bar-panel-row').first();
  const merchant = (await row.locator('.bar-panel-merchant').textContent()) ?? '';
  expect(merchant.length).toBeGreaterThan(0);
  await row.click();
  await expect(page.locator('[data-screen=transactions]')).toBeVisible();
  const details = page.getByRole('complementary', { name: 'Transaction details' });
  await expect(details).toBeVisible();
  await expect(details).toContainText(merchant);
});

test('money coming in opens the same way', async ({ page }) => {
  const paychecks = page.getByRole('region', { name: 'Where it came from' }).getByRole('button', { name: /^Paychecks: / });
  const dollars = Number(((await paychecks.locator('.dash-bar-value').textContent()) ?? '').replace(/[^0-9.]/g, ''));
  await paychecks.click();
  await expect(paychecks).toHaveAttribute('aria-expanded', 'true');
  const p = panel(page, 'Paychecks in March 2026');
  await expect(p).toBeVisible();
  const total = Number(((await p.getByTestId('bar-panel-total').textContent()) ?? '').replace(/[^0-9.]/g, ''));
  expect(Math.abs(total - dollars)).toBeLessThanOrEqual(0.5);
  await expect(p.locator('.bar-panel-row')).not.toHaveCount(0);
});
