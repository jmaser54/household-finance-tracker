// Seeing and sorting transactions, with SYNTHETIC statements only.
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
  await expect(page.getByText('Example with made-up numbers')).toBeVisible();
  await page.getByTestId('statement-input').setInputFiles(files.map((f) => `tests/fixtures/synthetic/${f}`));
  await expect(page.getByText('Reading…')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible();
}

const row = (page: Page, name: string) => page.locator('.transaction-row', { hasText: name });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Transaction details' });

test('the list shows, finds and filters every transaction', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  // The example with made-up numbers is gone once there is real data.
  await expect(page.getByText('Example with made-up numbers')).toHaveCount(0);
  await tab(page, 'Transactions').click();

  await expect(page.locator('.transaction-row')).toHaveCount(19);
  await expect(page.getByRole('heading', { name: 'Tuesday, March 31, 2026' })).toBeVisible();
  // Built-in guesses are conservative; transfers and card payments look quieter and say so.
  await expect(row(page, 'Example Pharmacy')).toContainText('Health');
  await expect(row(page, 'Example Outfitters').first()).toContainText('Uncategorized');
  await expect(row(page, 'Online Transfer To Savings')).toContainText('Moved between your accounts');
  await expect(row(page, 'Payroll Example Employer Inc Direct Dep').first()).toContainText('+$3,100.00');

  await page.getByPlaceholder('Search names or amounts').fill('pharmacy');
  await expect(page.locator('.transaction-row')).toHaveCount(1);
  await page.getByPlaceholder('Search names or amounts').fill('18.99');
  await expect(page.locator('.transaction-row')).toHaveCount(1);
  await page.getByPlaceholder('Search names or amounts').fill('');

  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Health' });
  await expect(page.locator('.transaction-row')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'All categories' });
  await page.getByRole('combobox', { name: 'Account' }).selectOption({ label: 'Credit card ending 5512' });
  await expect(page.locator('.transaction-row')).toHaveCount(6);
});

test('a category changes only the one transaction unless "also use my choice" is ticked', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  const coffee = row(page, 'Sample Coffee Co');
  await expect(coffee).toHaveCount(3);

  await coffee.first().click();
  const also = panel(page).getByLabel(/Also use my choice for the 2 other "Sample Coffee Co" transactions/);
  await expect(also).not.toBeChecked();
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  await expect(coffee.filter({ hasText: 'Eating Out' })).toHaveCount(1);
  await expect(coffee.filter({ hasText: 'Uncategorized' })).toHaveCount(2);

  await coffee.filter({ hasText: 'Uncategorized' }).first().click();
  await panel(page).getByLabel(/Also use my choice for the 1 other "Sample Coffee Co" transaction,/).check();
  await panel(page).getByRole('button', { name: 'Eating Out' }).click();
  await expect(coffee.filter({ hasText: 'Eating Out' })).toHaveCount(3);
});

test('renaming keeps the statement\'s own text, notes stick, and transfers can be made to count', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await tab(page, 'Transactions').click();

  await row(page, 'Example Utility').click();
  await expect(panel(page)).toContainText('From your statement: EXAMPLE UTILITY CO AUTOPAY REF 000123 ACCOUNT SERVICES');
  await panel(page).getByLabel('Name').fill('Power company');
  await panel(page).getByLabel('Note').fill('Winter bill');
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(row(page, 'Power company')).toContainText('Bills & Utilities');
  await row(page, 'Power company').click();
  await expect(panel(page).getByLabel('Note')).toHaveValue('Winter bill');
  await expect(panel(page)).toContainText('EXAMPLE UTILITY CO AUTOPAY');
  await page.keyboard.press('Escape');

  await row(page, 'Online Transfer To Savings').click();
  await panel(page).getByRole('button', { name: 'Home' }).click();
  await expect(panel(page)).toContainText('This now counts as spending.');
  await expect(row(page, 'Online Transfer To Savings')).not.toContainText('Moved between your accounts');
});

test('sorting: each choice opens the next one waiting, until all are sorted', async ({ page }) => {
  await householdWith(page, ['card-2025-12.pdf']);
  await tab(page, 'Transactions, 2 ready to sort').click();
  await page.getByRole('button', { name: /Only ready to sort/ }).click();
  await expect(page.getByRole('button', { name: /Only ready to sort/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.transaction-row')).toHaveCount(2);

  await row(page, 'Example Bookstore').click();
  await panel(page).getByRole('button', { name: 'Shopping' }).click();
  await expect(panel(page)).toContainText('From your statement: EXAMPLE GIFT SHOP'); // the next one opened by itself
  await panel(page).getByRole('button', { name: 'Gifts & Giving' }).click();
  await expect(page.getByText('All sorted — nice work!')).toBeVisible();

  // Nothing is left to sort: the Transactions tab no longer shows a count.
  await expect(tab(page, 'Transactions')).toHaveAccessibleName('Transactions');
  await expect(page.locator('.app-badge')).toHaveCount(0);
});

test('sorting keeps the category list where it was scrolled', async ({ page }) => {
  // Short enough that the side panel scrolls on its own.
  await page.setViewportSize({ width: 1200, height: 640 });
  await householdWith(page, ['card-2025-12.pdf']);
  await tab(page, 'Transactions, 2 ready to sort').click();
  await page.getByRole('button', { name: /Only ready to sort/ }).click();
  await row(page, 'Example Bookstore').click();

  const scrollTop = () => panel(page).evaluate((el) => el.scrollTop);
  const room = await panel(page).evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(room).toBeGreaterThan(100);
  // Scroll the panel so Shopping sits near its top, well below where the panel starts.
  const shopping = panel(page).getByRole('button', { name: 'Shopping' });
  await shopping.evaluate((button) => {
    const el = button.closest('.detail-panel')!;
    el.scrollTop += button.getBoundingClientRect().top - el.getBoundingClientRect().top - 40;
  });
  const before = await scrollTop();
  expect(before).toBeGreaterThan(100);
  const onScreen = async () => (await shopping.boundingBox())!.y;
  const placeBefore = await onScreen();

  // Choosing a category opens the next one waiting, in the same panel, scrolled where it was.
  // The lines above the categories can differ in height from one transaction to the next
  // (and Chromium may nudge the scroll to keep the list steady), so allow a little movement;
  // the bug was a jump all the way back to the top.
  await shopping.click();
  await expect(panel(page)).toContainText('From your statement: EXAMPLE GIFT SHOP');
  expect(await scrollTop()).toBeGreaterThan(before - 60);
  expect(Math.abs((await onScreen()) - placeBefore)).toBeLessThanOrEqual(60);
  // The next transaction starts fresh: its own name, no note, nothing ticked.
  await expect(panel(page).getByLabel('Name')).not.toHaveValue('Example Bookstore');
  await expect(panel(page).getByLabel('Note')).toHaveValue('');

  // Picking a transaction from the list opens it at the top of the panel.
  await page.getByRole('button', { name: /Only ready to sort/ }).click();
  await row(page, 'Example Bookstore').click();
  await expect(panel(page).getByLabel('Name')).toHaveValue('Example Bookstore');
  expect(await scrollTop()).toBe(0);
});

test('a name and a note typed in quick succession are both kept', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  await row(page, 'Example Utility').click();
  // Both edits land before the screen redraws, as can happen when typing fast.
  await panel(page).evaluate((aside) => {
    const name = aside.querySelector('input:not([type=checkbox])') as HTMLInputElement;
    const note = aside.querySelector('textarea') as HTMLTextAreaElement;
    name.value = 'Power company';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    note.value = 'Winter bill';
    note.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await row(page, 'Power company').click();
  await expect(panel(page).getByLabel('Note')).toHaveValue('Winter bill');
});

// Regression: with a transaction open, the side panel took focus back on every
// redraw of the list (each keystroke, each save), so the search box lost focus
// after one character. Typing here never clicks back into a field.
test('the search keeps focus while typing, also with a transaction open, and clearing and filtering still work', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  const search = page.getByRole('searchbox', { name: 'Search' });

  // With no transaction open.
  await search.click();
  await page.keyboard.type('coffee', { delay: 40 });
  await expect(search).toHaveValue('coffee');
  await expect(search).toBeFocused();
  await expect(page.locator('.transaction-row')).toHaveCount(3);

  // With one open: the same, and the panel stays open.
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.transaction-row')).toHaveCount(19);
  await row(page, 'Example Pharmacy').click();
  await search.click();
  await page.keyboard.type('sample coffee', { delay: 40 });
  await expect(search).toHaveValue('sample coffee');
  await expect(search).toBeFocused();
  await expect(page.locator('.transaction-row')).toHaveCount(3);
  await expect(panel(page)).toBeVisible();

  // Typing in the open transaction's name, which saves as it goes, keeps focus too.
  await search.fill('');
  await row(page, 'Example Pharmacy').click();
  const name = panel(page).getByLabel('Name');
  await name.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' downtown', { delay: 40 });
  await expect(name).toHaveValue('Example Pharmacy downtown');
  await expect(name).toBeFocused();

  // Clearing, then filtering by category, still work.
  await search.fill('');
  await expect(page.locator('.transaction-row')).toHaveCount(19);
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Health' });
  await expect(page.locator('.transaction-row')).toHaveCount(1);
});
