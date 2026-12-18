// Switching one of the household's own categories between Spending and Money
// in: one preview, then the dashboard moves exactly as it said. SYNTHETIC
// statements only.
import { expect, test, type Page } from '@playwright/test';

const PASSPHRASE = 'synthetic test passphrase';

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

// Navigation, in one place so it can follow changes to how screens are reached.
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: new RegExp(`^${name}`) });
const goHome = async (page: Page) => {
  await tab(page, 'Home').click();
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible();
};
const openCategories = async (page: Page) => {
  await tab(page, 'Categories').click();
  await page.getByRole('navigation', { name: 'Categories or rules' }).getByRole('button', { name: 'Categories' }).click();
  await expect(page.locator('[data-screen=categories]')).toBeVisible();
};
const openList = async (page: Page) => {
  await tab(page, 'Transactions').click();
};

const coffee = (page: Page) => page.locator('.transaction-row', { hasText: 'Sample Coffee Co' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Transaction details' });
const row = (page: Page, name: string) => page.locator(`[data-category="${name}"]`);

/** An exact amount such as "1,234.56" as the dashboard rounds it: whole dollars, half away from zero, on cents. */
function rounded(exact: string): string {
  const negative = exact.startsWith('-');
  const cents = Number(exact.replace(/[^0-9]/g, ''));
  const dollars = Math.round(cents / 100);
  return `${negative && dollars ? '-' : ''}$${dollars.toLocaleString('en-US')}`;
}

test('moving a category with history from Spending to Money in changes the dashboard as previewed', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await openCategories(page);
  const add = page.getByRole('region', { name: 'Add a category' });
  await add.getByLabel('Name').fill('Coffee Fund');
  await add.getByLabel('Spending').check();
  await add.getByRole('button', { name: 'Add category' }).click();

  await openList(page);
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the/).check();
  await panel(page).getByRole('button', { name: 'Coffee Fund' }).click();

  await goHome(page);
  const cameIn = page.getByTestId('came-in');
  const wentOut = page.getByTestId('went-out');
  const leftOver = page.getByTestId('left-over');
  const before = { in: await cameIn.textContent(), out: await wentOut.textContent(), left: await leftOver.textContent() };

  await openCategories(page);
  await row(page, 'Coffee Fund').getByRole('button', { name: 'Change' }).click();
  await row(page, 'Coffee Fund').getByRole('button', { name: 'Move to Money In…' }).click();
  const preview = page.getByRole('alertdialog', { name: 'Move to Money In?' });
  await expect(preview).toContainText('3 transactions from March 2026 to March 2026 will count as money in instead of spending.');
  await expect(preview).toContainText('Left over stays the same.');
  await expect(preview).toContainText('1 rule (“Sample Coffee Co”, money going out) will be turned off');
  const months = (await preview.getByRole('list', { name: 'Months that change' }).locator('li').allTextContents()).map((s) => s.trim());
  expect(months).toHaveLength(1);
  const parts = /^March 2026: came in (\S+) → (\S+); went out (\S+) → (\S+)$/.exec(months[0]!);
  expect(parts).not.toBeNull();
  const [, inBefore, inAfter, outBefore, outAfter] = parts!;
  expect(rounded(inBefore!)).toBe(before.in);
  expect(rounded(outBefore!)).toBe(before.out);

  await preview.getByRole('button', { name: 'Move to Money In' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Coffee Fund now counts as money in.' })).toContainText('1 rule turned off.');
  await expect(page.getByRole('region', { name: 'Money in' }).locator('[data-category="Coffee Fund"]')).toBeVisible();

  await goHome(page);
  await expect(cameIn).toHaveText(rounded(inAfter!));
  await expect(wentOut).toHaveText(rounded(outAfter!));
  await expect(leftOver).toHaveText(before.left!);
  expect(rounded(inAfter!)).not.toBe(before.in);
});

test('built-in categories keep their type, and say so', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await openCategories(page);
  await row(page, 'Groceries').getByRole('button', { name: 'Change' }).click();
  await expect(row(page, 'Groceries')).toContainText('Built-in categories keep their type (Spending).');
  await expect(row(page, 'Groceries').getByRole('button', { name: /^Move to/ })).toHaveCount(0);
});
