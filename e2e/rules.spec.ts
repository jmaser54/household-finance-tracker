// Category rules: seeing, changing and deleting them, and correcting what they
// sorted, with SYNTHETIC statements only.
import { expect, test, type Page } from '@playwright/test';

const PASSPHRASE = 'synthetic test passphrase';

/** A tab of the app bar: Home, Transactions (its name may add "N ready to sort") or Categories. */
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

const coffee = (page: Page) => page.locator('.transaction-row', { hasText: 'Sample Coffee Co' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Transaction details' });
const coffeeCategories = async (page: Page) => (await coffee(page).locator('.category-chip').allTextContents()).map((s) => s.trim()).sort();
const openRules = async (page: Page) => {
  await tab(page, 'Categories').click();
  await page.getByRole('navigation', { name: 'Categories or rules' }).getByRole('button', { name: 'Rules' }).click();
  await expect(page.locator('[data-screen=rules]')).toBeVisible();
};
const openList = (page: Page) => tab(page, 'Transactions').click();

test('one-time choices make no rule; "also" makes one that can be changed, corrected and deleted', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  await expect(coffee(page)).toHaveCount(3);

  // A one-time choice: only this transaction, no rule.
  await coffee(page).first().click();
  await expect(panel(page)).toContainText('Unticked, your choice changes only this transaction and saves no rule.');
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  await openRules(page);
  await expect(page.getByRole('heading', { name: 'Rules in use (0)' })).toBeVisible();

  // Ticking "also" saves a rule and sorts the one other coffee not set by hand.
  await openList(page);
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the 1 other/).check();
  await expect(panel(page)).toContainText('Your choice will be saved as a rule.');
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  expect(await coffeeCategories(page)).toEqual(['🍔 Eating Out', '🍔 Eating Out', '🍔 Eating Out']);

  await openRules(page);
  await expect(page.getByRole('heading', { name: 'Rules in use (1)' })).toBeVisible();
  const row = page.locator('.rule-row', { hasText: 'Sample Coffee Co' });
  await expect(row).toContainText('Eating Out');
  await expect(row).toContainText('1 past transaction');

  // Editing changes future imports only, and says so before saving.
  await row.click();
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: '🛒 Groceries' });
  await expect(page.getByRole('note')).toContainText('New matches go to Groceries instead of Eating Out.');
  await expect(page.getByRole('note')).toContainText('No past transaction changes.');
  await page.getByRole('button', { name: 'Save change' }).click();
  await expect(page.getByText('Past transactions were not changed.')).toBeVisible();
  await expect(page.locator('.past-row', { hasText: 'Sample Coffee Co' })).toContainText("not the rule's category");
  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['🍔 Eating Out', '🍔 Eating Out', '🍔 Eating Out']);

  // Correcting the past is a separate, previewed step, on what the rule sorted only.
  await openRules(page);
  await page.locator('.rule-row', { hasText: 'Sample Coffee Co' }).click();
  await page.getByLabel('Select all').check();
  await page.getByRole('button', { name: /^Move 1 to Groceries/ }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Check before changing past transactions' });
  await expect(confirm).toContainText('Move 1 past transaction to Groceries?');
  await expect(confirm).toContainText('Eating Out → Groceries');
  await confirm.getByRole('button', { name: 'Move 1' }).click();
  await expect(page.getByText('1 transaction moved to Groceries.')).toBeVisible();
  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['🍔 Eating Out', '🍔 Eating Out', '🛒 Groceries']); // the person's own two unchanged
  await coffee(page).filter({ hasText: 'Groceries' }).click();
  await expect(panel(page)).toContainText('Sorted by your rule for “Sample Coffee Co”');

  // Deleting stops the rule and changes nothing that is saved.
  await openRules(page);
  await page.locator('.rule-row', { hasText: 'Sample Coffee Co' }).click();
  await page.getByRole('button', { name: 'Delete rule…' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete this rule?' })).toContainText('does not undo anything it already did');
  await page.getByRole('button', { name: 'Delete rule', exact: true }).click();
  await expect(page.getByText(/^Deleted on /)).toBeVisible();
  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['🍔 Eating Out', '🍔 Eating Out', '🛒 Groceries']);

  // A deleted rule's past transactions can still be reviewed and sent back to be sorted.
  await openRules(page);
  await expect(page.getByRole('heading', { name: 'Rules in use (0)' })).toBeVisible();
  await page.locator('.rules-deleted .rule-row', { hasText: 'Sample Coffee Co' }).click();
  await page.getByLabel('Select all').check();
  await page.getByRole('button', { name: /^Send 1 back to be sorted/ }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Groceries → Uncategorized');
  await page.getByRole('button', { name: 'Send 1 back' }).click();
  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['❔ Uncategorized', '🍔 Eating Out', '🍔 Eating Out']);
});

test('rules can be searched by name, ignoring capitals, without changing them', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the/).check();
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  await openRules(page);

  const search = page.getByRole('searchbox', { name: 'Search rules' });
  await search.pressSequentially('COFFEE');
  await expect(search).toHaveValue('COFFEE');
  await expect(page.getByRole('heading', { name: 'Rules in use (1 of 1)' })).toBeVisible();
  const row = page.locator('.rule-row', { hasText: 'Sample Coffee Co' });
  await expect(row).toContainText('Eating Out');
  await expect(row).toContainText('past transaction');

  await search.fill('grocer');
  await expect(page.locator('.rule-row')).toHaveCount(0);
  await expect(page.getByText('No rules match “grocer”.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Rules in use (1)' })).toBeVisible();

  // The search stays while a rule is opened and closed, and opening still works.
  await search.fill('sample');
  await row.click();
  await expect(page.getByLabel('Name to match')).toHaveValue('Sample Coffee Co');
  await page.getByRole('button', { name: /All rules/ }).click();
  await expect(search).toHaveValue('sample');
});

test("a new category can be made from a rule's category picker and is chosen for that rule", async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the/).check();
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  await openRules(page);
  await page.locator('.rule-row', { hasText: 'Sample Coffee Co' }).click();

  // An unsaved change to the name stays while the category is made.
  await page.getByLabel('Name to match').fill('Sample Coffee');
  const picker = page.getByRole('combobox', { name: 'Category' });
  await picker.selectOption({ label: '＋ New category…' });
  const dialog = page.getByRole('dialog', { name: 'New category' });
  await expect(dialog.getByLabel('Spending')).toBeChecked(); // the rule's category is spending
  await expect(picker).toHaveValue('exp.dining'); // unchanged until a category exists

  await dialog.getByLabel('Name').fill('eating out');
  await dialog.getByRole('button', { name: 'Add and choose' }).click();
  await expect(dialog.getByRole('alert')).toContainText('There’s already a category with that name.');
  await expect(dialog.getByLabel('Name')).toHaveValue('eating out');
  await dialog.getByLabel('Name').fill('Coffee Runs');
  await dialog.getByRole('button', { name: 'Choose icon' }).click();
  await dialog.getByRole('button', { name: 'Coffee' }).click();
  await dialog.getByRole('button', { name: 'Add and choose' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(picker.locator('option:checked')).toHaveText('☕ Coffee Runs');
  await expect(page.getByLabel('Name to match')).toHaveValue('Sample Coffee');
  await expect(page.getByRole('note')).toContainText('New matches go to Coffee Runs instead of Eating Out.');

  // Cancelling leaves the choice as it was.
  await picker.selectOption({ label: '＋ New category…' });
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(picker.locator('option:checked')).toHaveText('☕ Coffee Runs');

  // Saving is still its own step, and only changes the rule.
  await page.getByLabel('Name to match').fill('Sample Coffee Co');
  await page.getByRole('button', { name: 'Save change' }).click();
  await expect(page.getByText('Past transactions were not changed.')).toBeVisible();
  await page.getByRole('button', { name: /All rules/ }).click();
  await expect(page.locator('.rule-row', { hasText: 'Sample Coffee Co' })).toContainText('☕ Coffee Runs');
});
