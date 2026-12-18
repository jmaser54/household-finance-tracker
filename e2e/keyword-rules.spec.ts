// Keyword rules ("the statement says …"): making one, sorting past matches after
// a preview, and rules that disagree. SYNTHETIC statements only.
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
const openRules = async (page: Page) => {
  await tab(page, 'Categories').click();
  await page.getByRole('navigation', { name: 'Categories or rules' }).getByRole('button', { name: 'Rules' }).click();
  await expect(page.locator('[data-screen=rules]')).toBeVisible();
};
const openList = async (page: Page) => {
  await tab(page, 'Transactions').click();
};

const coffee = (page: Page) => page.locator('.transaction-row', { hasText: 'Sample Coffee Co' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Transaction details' });
const coffeeCategories = async (page: Page) => (await coffee(page).locator('.category-chip').allTextContents()).map((s) => s.trim()).sort();

test('saving a keyword rule changes nothing past; past matches are sorted only after a preview and confirmation', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  // One coffee is the person's own choice first.
  await openList(page);
  await coffee(page).first().click();
  await panel(page).getByRole('button', { name: 'Groceries' }).click();

  await openRules(page);
  await page.getByRole('button', { name: '＋ New keyword rule' }).click();
  const form = page.getByRole('form', { name: 'New keyword rule' });
  await form.getByLabel('When the statement says').fill('sample   coffee');
  await form.getByRole('combobox', { name: 'put it in' }).selectOption({ label: '🍔 Eating Out' });
  await expect(form.getByRole('combobox', { name: 'for' })).toHaveValue('out');
  await expect(form.getByRole('status')).toHaveText('Matches 3 past transactions: 2 would change; 1 is yours and stays as it is.');
  await form.getByRole('button', { name: 'Save rule' }).click();

  await expect(page.getByText('Rule saved: Statement says “sample coffee”.')).toBeVisible();
  await expect(page.getByText('Past transactions were not changed.')).toBeVisible();
  const row = page.locator('.rule-row', { hasText: 'Statement says “sample coffee”' });
  await expect(row).toContainText('Eating Out');
  await expect(row).toContainText('0 past transactions');

  // Optional: sort the past matches, after one preview.
  await page.getByRole('button', { name: 'Also sort the 2 past transactions…' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Check before sorting past transactions' });
  await expect(confirm).toContainText('Sort 2 past transactions into Eating Out?');
  await expect(confirm.locator('.rule-preview li')).toHaveCount(2);
  await expect(confirm.locator('.rule-preview li').first()).toContainText('Uncategorized → Eating Out');
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('2 past transactions sorted into Eating Out.')).toBeVisible();
  await expect(row).toContainText('2 past transactions');

  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['🍔 Eating Out', '🍔 Eating Out', '🛒 Groceries']); // the person's own unchanged
  await coffee(page).filter({ hasText: 'Eating Out' }).first().click();
  await expect(panel(page)).toContainText('Sorted by your rule for statements that say “sample coffee”');

  // The rule's own page: what it matches, and nothing left to sort.
  await openRules(page);
  await page.locator('.rule-row', { hasText: 'Statement says “sample coffee”' }).click();
  await expect(page.getByRole('heading', { name: /Statement says “sample coffee”/ })).toBeVisible();
  await expect(page.getByText('Matches 3 past transactions: 0 would change; 1 is yours and stays as it is; 2 are already there.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sort past matches…' })).toBeDisabled();
});

test('rules that disagree are pointed out, before saving and in the list', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await openRules(page);
  const add = async (text: string, category: string, way: string) => {
    await page.getByRole('button', { name: '＋ New keyword rule' }).click();
    const form = page.getByRole('form', { name: 'New keyword rule' });
    await form.getByLabel('When the statement says').fill(text);
    await form.getByRole('combobox', { name: 'put it in' }).selectOption({ label: category });
    await form.getByRole('combobox', { name: 'for' }).selectOption({ label: way });
    return form;
  };
  await (await add('SAMPLE COFFEE', '🍔 Eating Out', 'Money going out')).getByRole('button', { name: 'Save rule' }).click();
  const second = await add('sample coffee', '🛍️ Shopping', 'Either');
  await expect(second.getByRole('note')).toContainText('This would tie with Statement says “SAMPLE COFFEE”');
  await expect(second.getByRole('status')).toContainText('3 match another rule that disagrees, so neither applies');
  await second.getByRole('button', { name: 'Save rule' }).click();

  const conflicts = page.locator('.keyword-conflicts');
  await expect(conflicts.getByRole('heading', { name: 'These rules disagree' })).toBeVisible();
  await expect(conflicts).toContainText('SAMPLE COFFEE');
  await conflicts.getByRole('button', { name: /Statement says “sample coffee” → Shopping/ }).click();
  await page.getByRole('button', { name: 'Delete rule…' }).click();
  await page.getByRole('button', { name: 'Delete rule', exact: true }).click();
  await page.getByRole('button', { name: '← All rules' }).click();
  await expect(page.locator('.keyword-conflicts')).toHaveCount(0);
});
