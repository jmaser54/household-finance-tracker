// The app bar: Home, Transactions and Categories tabs, the ready-to-sort count,
// and Add statements, Backups and Lock from every view, with SYNTHETIC statements only.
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

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const tab = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(`^${name}`) });
const month = (page: Page) => page.locator('[data-screen=dashboard]').getByRole('combobox', { name: 'Month' });
const panes = (page: Page) => page.getByRole('navigation', { name: 'Categories or rules' });
const screen = (page: Page, name: string) => page.locator(`[data-screen=${name}]`);

test('the tabs switch views, mark the one open, and Home keeps its month', async ({ page, browserName }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'checking-2026-04.pdf', 'card-2026-03.pdf']);
  await expect(main(page).getByRole('button')).toHaveCount(3);
  await expect(tab(page, 'Home')).toHaveAttribute('aria-current', 'page');
  await expect(month(page)).toHaveValue('2026-04');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(month(page)).toHaveValue('2026-03');

  await tab(page, 'Transactions').click();
  await expect(screen(page, 'transactions')).toBeVisible();
  await expect(tab(page, 'Transactions')).toHaveAttribute('aria-current', 'page');
  await expect(tab(page, 'Home')).not.toHaveAttribute('aria-current', 'page');
  // The tab opens the whole list, not the dashboard's month.
  await expect(page.getByRole('combobox', { name: 'Month' })).toHaveValue('');

  await tab(page, 'Categories').click();
  await expect(screen(page, 'categories')).toBeVisible();
  await expect(tab(page, 'Categories')).toHaveAttribute('aria-current', 'page');

  await tab(page, 'Home').click();
  await expect(screen(page, 'dashboard')).toBeVisible();
  await expect(month(page)).toHaveValue('2026-03');

  // Keyboard: the tabs are ordinary buttons in the tab order. WebKit on macOS
  // follows the system setting where Tab skips buttons and Option-Tab reaches them.
  await tab(page, 'Home').focus();
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
  await expect(tab(page, 'Transactions')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(screen(page, 'transactions')).toBeVisible();
});

test('the Transactions tab counts what is ready to sort; Home offers the shown month\'s', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'checking-2026-04.pdf', 'card-2026-03.pdf']);
  await expect(tab(page, 'Transactions')).toHaveAccessibleName('Transactions, 12 ready to sort');
  await expect(main(page).locator('.app-badge')).toHaveText('12');

  // April, shown first: its own two.
  const line = page.locator('.to-sort-line');
  await expect(line).toHaveText('2 transactions in April need a category · Sort them');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(line).toHaveText('10 transactions in March need a category · Sort them');
  await line.getByRole('button', { name: 'Sort them' }).click();
  await expect(screen(page, 'transactions')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Month' })).toHaveValue('2026-03');
  await expect(page.getByRole('button', { name: /^Ready to sort/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.transaction-row')).toHaveCount(10);

  // Sorting one lowers the count on the tab at once.
  await page.locator('.transaction-row').first().click();
  await page.getByRole('complementary', { name: 'Transaction details' }).getByRole('button', { name: 'Shopping' }).click();
  await expect(tab(page, 'Transactions')).toHaveAccessibleName('Transactions, 11 ready to sort');
  await tab(page, 'Home').click();
  await expect(line).toHaveText('9 transactions in March need a category · Sort them');
});

test('nothing to sort in the shown month: no line on Home', async ({ page }) => {
  await householdWith(page, ['card-2025-12.pdf']);
  await expect(tab(page, 'Transactions')).toHaveAccessibleName('Transactions, 2 ready to sort');
  const line = page.locator('.to-sort-line');
  await expect(line).toHaveText('1 transaction in January needs a category · Sort them');
  await line.getByRole('button', { name: 'Sort them' }).click();
  await page.locator('.transaction-row').first().click();
  await page.getByRole('complementary', { name: 'Transaction details' }).getByRole('button', { name: 'Shopping' }).click();
  await expect(tab(page, 'Transactions')).toHaveAccessibleName('Transactions, 1 ready to sort');
  await tab(page, 'Home').click();
  await expect(month(page)).toHaveValue('2026-01');
  await expect(line).toHaveCount(0);
});

test('the Categories tab switches between categories and rules, and remembers which', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await tab(page, 'Categories').click();
  await expect(screen(page, 'categories')).toBeVisible();
  await expect(panes(page).getByRole('button', { name: 'Categories' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Add a category' })).toBeVisible();

  await panes(page).getByRole('button', { name: 'Rules' }).click();
  await expect(screen(page, 'rules')).toBeVisible();
  await expect(screen(page, 'categories')).toHaveCount(0);
  await expect(panes(page).getByRole('button', { name: 'Rules' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Rules in use (0)' })).toBeVisible();
  await expect(tab(page, 'Categories')).toHaveAttribute('aria-current', 'page');

  await tab(page, 'Home').click();
  await tab(page, 'Categories').click();
  await expect(screen(page, 'rules')).toBeVisible();
  await panes(page).getByRole('button', { name: 'Categories' }).click();
  await expect(screen(page, 'categories')).toBeVisible();
});

test('Backups opens the backup card, with no tab marked', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await page.getByRole('button', { name: 'Backups' }).click();
  await expect(screen(page, 'backups')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Backups' })).toContainText('No backup yet.');
  await expect(page.getByRole('button', { name: 'Backups' })).toHaveAttribute('aria-current', 'page');
  await expect(main(page).locator('[aria-current]')).toHaveCount(0);

  // Restore still goes to the restore screen, and Cancel comes back here.
  await page.getByRole('button', { name: 'Restore from a backup' }).click();
  await expect(page.getByRole('heading', { name: 'Restore from a backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(screen(page, 'backups')).toBeVisible();
});

test('statements can be added from the bar on any tab', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await tab(page, 'Categories').click();
  await expect(page.getByTestId('statement-input')).toHaveCount(1);
  await page.getByTestId('statement-input').setInputFiles('tests/fixtures/synthetic/checking-2026-04.pdf');
  await expect(page.getByRole('heading', { name: 'Check what we found' })).toBeVisible();
  await expect(page.getByText('Reading…')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await expect(screen(page, 'dashboard')).toBeVisible();
  await expect(month(page)).toHaveValue('2026-04');
});

for (const view of ['Home', 'Transactions', 'Categories', 'Rules', 'Backups']) {
  test(`Lock is in the bar on ${view}`, async ({ page }) => {
    await householdWith(page, ['checking-2026-03.pdf']);
    if (view === 'Transactions' || view === 'Categories') await tab(page, view).click();
    if (view === 'Rules') {
      await tab(page, 'Categories').click();
      await panes(page).getByRole('button', { name: 'Rules' }).click();
    }
    if (view === 'Backups') await page.getByRole('button', { name: 'Backups' }).click();
    await expect(page.getByRole('button', { name: 'Lock' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Lock' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });
}
