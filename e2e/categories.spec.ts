// The household's own categories and icons: adding, renaming, hiding and
// showing again, and using them while sorting, with SYNTHETIC statements only.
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

const coffee = (page: Page) => page.locator('.transaction-row', { hasText: 'Sample Coffee Co' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Transaction details' });
const coffeeCategories = async (page: Page) => (await coffee(page).locator('.category-chip').allTextContents()).map((s) => s.trim()).sort();
const home = (page: Page) => page.getByRole('button', { name: '← Home' }).click();
const openCategories = async (page: Page) => {
  await home(page);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await expect(page.locator('[data-screen=categories]')).toBeVisible();
};
const openList = async (page: Page) => {
  await home(page);
  await page.getByRole('button', { name: 'All transactions' }).click();
};
const add = (page: Page) => page.getByRole('region', { name: 'Add a category' });
const row = (page: Page, name: string) => page.locator(`[data-category="${name}"]`);

test('add, use, rename, hide and show again a category of our own, with its icon everywhere', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();

  // Name and type are both needed; names are unique within a type.
  await add(page).getByLabel('Name').fill('Childcare');
  await add(page).getByRole('button', { name: 'Add category' }).click();
  await expect(add(page).getByRole('alert')).toHaveText('Choose Spending or Money in.');
  await add(page).getByLabel('Spending').check();
  await add(page).getByRole('button', { name: 'Choose icon' }).click();
  await add(page).getByRole('button', { name: 'Childcare', exact: true }).click();
  await add(page).getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added Childcare.' })).toBeVisible();
  await expect(row(page, 'Childcare').locator('.category-chip')).toHaveText('🧒 Childcare');
  await expect(row(page, 'Childcare')).toContainText('0 transactions');

  await add(page).getByLabel('Name').fill('groceries');
  await add(page).getByLabel('Spending').check();
  await add(page).getByRole('button', { name: 'Add category' }).click();
  await expect(add(page).getByRole('alert')).toContainText('There’s already a category with that name.');

  // Money in, with the usual icon.
  await add(page).getByLabel('Name').fill('Side Gigs');
  await add(page).getByLabel('Money in').check();
  await add(page).getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('region', { name: 'Money in' }).locator('[data-category="Side Gigs"] .category-chip')).toHaveText('💰 Side Gigs');

  // Uncategorized and moves between accounts are locked.
  await expect(page.getByRole('region', { name: 'Spending' }).locator('[data-category="Uncategorized"]')).toContainText('Always available');
  await expect(page.getByRole('region', { name: 'Spending' }).locator('[data-category="Uncategorized"]').getByRole('button')).toHaveCount(0);
  await expect(row(page, 'Between your accounts').getByRole('button')).toHaveCount(0);

  // Choosing it while sorting, and saving it as a rule.
  await openList(page);
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the/).check();
  await panel(page).getByRole('button', { name: 'Childcare' }).click();
  expect(await coffeeCategories(page)).toEqual(['🧒 Childcare', '🧒 Childcare', '🧒 Childcare']);

  // It counts in the dashboard breakdown, with its icon.
  await home(page);
  const bar = page.locator('.dash-bar', { hasText: 'Childcare' });
  await expect(bar).toContainText('🧒');

  // Renaming keeps everything in it, and the new name shows everywhere.
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await expect(row(page, 'Childcare')).toContainText('3 transactions');
  await row(page, 'Childcare').getByRole('button', { name: 'Change' }).click();
  await row(page, 'Childcare').getByLabel('Name').fill('Kids Care');
  await row(page, 'Childcare').getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Renamed to Kids Care.' })).toBeVisible();
  await openList(page);
  expect(await coffeeCategories(page)).toEqual(['🧒 Kids Care', '🧒 Kids Care', '🧒 Kids Care']);
  await home(page);
  await page.getByRole('button', { name: 'Category rules' }).click();
  await expect(page.locator('.rule-row', { hasText: 'Sample Coffee Co' })).toContainText('🧒 Kids Care');

  // Hiding keeps its transactions and totals; it just isn't offered when sorting.
  await openCategories(page);
  await row(page, 'Kids Care').getByRole('button', { name: 'Change' }).click();
  await expect(row(page, 'Kids Care')).toContainText('1 rule still sorts new transactions into it');
  await row(page, 'Kids Care').getByRole('button', { name: 'Hide Kids Care' }).click();
  const hidden = page.getByRole('region', { name: 'Hidden (2)' });
  await expect(hidden.locator('[data-category="Kids Care"]')).toContainText('3 transactions');
  await home(page);
  await expect(page.locator('.dash-bar', { hasText: 'Kids Care' })).toBeVisible();
  await page.getByRole('button', { name: 'All transactions' }).click();
  expect(await coffeeCategories(page)).toEqual(['🧒 Kids Care', '🧒 Kids Care', '🧒 Kids Care']);
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Kids Care (hidden)' });
  await expect(page.locator('.transaction-row')).toHaveCount(3);
  await coffee(page).first().click();
  await expect(panel(page).getByRole('button', { name: 'Kids Care' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Close' }).click();

  // Shown again, it's offered again.
  await openCategories(page);
  await page.getByRole('region', { name: 'Hidden (2)' }).locator('[data-category="Kids Care"]').getByRole('button', { name: 'Show again' }).click();
  await expect(page.getByRole('region', { name: 'Spending' }).locator('[data-category="Kids Care"]')).toBeVisible();
  await openList(page);
  await coffee(page).first().click();
  await expect(panel(page).getByRole('button', { name: 'Kids Care' })).toBeVisible();
});

test('built-in hidden categories can be shown again, and an unused category of our own can be deleted', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  // Only Personal Care is hidden; the four retired built-ins are gone.
  const hidden = page.getByRole('region', { name: 'Hidden (1)' });
  await expect(hidden.locator('li')).toHaveCount(1);
  for (const name of ['Childcare & School', 'Kids & Family', 'Insurance', 'Taxes']) await expect(row(page, name)).toHaveCount(0);
  await hidden.locator('[data-category="Personal Care"]').getByRole('button', { name: 'Show again' }).click();
  await expect(page.getByRole('region', { name: 'Spending' }).locator('[data-category="Personal Care"] .category-chip')).toHaveText('💈 Personal Care');
  await expect(page.getByRole('region', { name: 'Hidden (0)' })).toContainText('Nothing is hidden.');

  // A new icon for a built-in category.
  const pets = page.getByRole('region', { name: 'Spending' }).locator('[data-category="Pets"]');
  await pets.getByRole('button', { name: 'Change' }).click();
  await pets.getByRole('button', { name: 'Choose icon' }).click();
  await pets.getByRole('button', { name: 'Garden' }).click();
  await expect(pets.locator('.category-chip').first()).toHaveText('🌱 Pets');
  // Built-in categories are never deleted.
  await pets.getByRole('button', { name: 'Change' }).click();
  await expect(pets.getByRole('button', { name: /^Delete/ })).toHaveCount(0);

  await add(page).getByLabel('Name').fill('Typo Category');
  await add(page).getByLabel('Spending').check();
  await add(page).getByRole('button', { name: 'Add category' }).click();
  await row(page, 'Typo Category').getByRole('button', { name: 'Change' }).click();
  await row(page, 'Typo Category').getByRole('button', { name: 'Delete Typo Category' }).click();
  await expect(row(page, 'Typo Category')).toHaveCount(0);
});

test('a new category can be made from the transaction panel and is chosen for that transaction at once', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await page.getByRole('button', { name: 'All transactions' }).click();
  await coffee(page).filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel('Note').fill('Team treat');

  // From the Spending section: Spending is already chosen.
  await panel(page).locator('.category-section', { hasText: 'Spending' }).getByRole('button', { name: 'New category' }).click();
  const dialog = page.getByRole('dialog', { name: 'New category' });
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await expect(dialog.getByLabel('Spending')).toBeChecked();

  // A problem keeps the dialog open with what was typed.
  await dialog.getByLabel('Name').fill('eating out');
  await dialog.getByRole('button', { name: 'Add and choose' }).click();
  await expect(dialog.getByRole('alert')).toContainText('There’s already a category with that name.');
  await expect(dialog.getByLabel('Name')).toHaveValue('eating out');

  await dialog.getByLabel('Name').fill('Coffee Runs');
  await dialog.getByRole('button', { name: 'Choose icon' }).click();
  await dialog.getByRole('button', { name: 'Coffee' }).click();
  await dialog.getByRole('button', { name: 'Add and choose' }).click();
  await expect(dialog).toHaveCount(0);

  // Same transaction, still open, now in the new category; the note is kept.
  await expect(panel(page).getByRole('button', { name: 'Coffee Runs' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page).getByLabel('Note')).toHaveValue('Team treat');
  expect(await coffeeCategories(page)).toContain('☕ Coffee Runs');
  expect((await coffeeCategories(page)).filter((c) => c === '☕ Coffee Runs')).toHaveLength(1);

  // From Money in, Money in is chosen; Escape closes only the dialog.
  await panel(page).locator('.category-section', { hasText: 'Money in' }).getByRole('button', { name: 'New category' }).click();
  await expect(page.getByRole('dialog').getByLabel('Money in')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(panel(page)).toBeVisible();

  // It's listed under Categories as one of ours.
  await openCategories(page);
  await expect(row(page, 'Coffee Runs')).toContainText('1 transaction · yours');
});
