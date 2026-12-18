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
  // Newest first, with a compact date on each row.
  await expect(page.getByRole('columnheader', { name: 'Date' })).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('.transaction-row').first().locator('td').first()).toHaveText('Mar 31, 2026');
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
  await page.getByRole('button', { name: /^Ready to sort/ }).click();
  await expect(page.getByRole('button', { name: /^Ready to sort/ })).toHaveAttribute('aria-pressed', 'true');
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
  await page.getByRole('button', { name: /^Ready to sort/ }).click();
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
  await page.getByRole('button', { name: /^Ready to sort/ }).click();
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

// ---- The register: sorting, filters, empty states, keyboard and layout ----

const rows = (page: Page) => page.locator('.transaction-row');
const header = (page: Page, name: string) => page.getByRole('columnheader', { name });
const cents = (text: string) => Math.round(Number(text.replace(/[^0-9.-]/g, '').replace(/^-?/, text.includes('-') || text.includes('−') ? '-' : '')) * 100);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isoOf = (shown: string) => {
  const [month, day, year] = shown.replace(',', '').split(' ');
  return `${year}-${String(MONTHS.indexOf(month!) + 1).padStart(2, '0')}-${day!.padStart(2, '0')}`;
};
const cells = (page: Page, column: string) => rows(page).locator(`td.col-${column}`).allTextContents();
const byText = (a: string, b: string) => a.localeCompare(b, 'en-US', { sensitivity: 'base', numeric: true });

/** Checks each neighbouring pair is in order (ties allowed), and that not everything is equal. */
function expectOrdered<T>(values: T[], compare: (a: T, b: T) => number) {
  expect(values.length).toBeGreaterThan(2);
  for (let i = 1; i < values.length; i++) expect(compare(values[i - 1]!, values[i]!), `${values[i - 1]} before ${values[i]}`).toBeLessThanOrEqual(0);
  expect(compare(values[0]!, values[values.length - 1]!)).toBeLessThan(0);
}

test('each column sorts both ways, and says which way', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  await expect(rows(page)).toHaveCount(19);

  // Newest first to begin with; dates sort the other way on a second click.
  await expect(header(page, 'Date')).toHaveAttribute('aria-sort', 'descending');
  expectOrdered((await cells(page, 'date')).map(isoOf), (a, b) => b.localeCompare(a));
  await header(page, 'Date').getByRole('button').click();
  await expect(header(page, 'Date')).toHaveAttribute('aria-sort', 'ascending');
  await expect(header(page, 'Date')).toContainText('▲');
  expectOrdered((await cells(page, 'date')).map(isoOf), (a, b) => a.localeCompare(b));

  const columns: { name: string; values: () => Promise<(string | number)[]>; compare: (a: never, b: never) => number }[] = [
    { name: 'Description', values: () => rows(page).locator('.tx-name').allTextContents(), compare: byText },
    { name: 'Account', values: () => cells(page, 'account'), compare: byText },
    {
      name: 'Category',
      values: async () => (await rows(page).locator('.category-chip').allTextContents()).map((t) => t.replace(/^\S+\s/, '').trim()),
      compare: byText,
    },
    { name: 'Amount', values: async () => (await cells(page, 'amount')).map(cents), compare: (a: number, b: number) => a - b },
  ];
  for (const column of columns) {
    const button = header(page, column.name).getByRole('button');
    await button.click();
    await expect(header(page, column.name)).toHaveAttribute('aria-sort', 'ascending');
    await expect(header(page, column.name)).toContainText('▲');
    // Only the sorted column says so.
    await expect(page.locator('th[aria-sort]')).toHaveCount(1);
    expectOrdered(await column.values(), column.compare as (a: string | number, b: string | number) => number);
    await button.click();
    await expect(header(page, column.name)).toHaveAttribute('aria-sort', 'descending');
    await expect(header(page, column.name)).toContainText('▼');
    expectOrdered(await column.values(), (a, b) => (column.compare as (a: string | number, b: string | number) => number)(b, a));
    await expect(rows(page)).toHaveCount(19);
  }

  // Ties keep a steady order: newest first among equal names.
  await header(page, 'Description').getByRole('button').click();
  const names = await rows(page).locator('.tx-name').allTextContents();
  const dates = (await cells(page, 'date')).map(isoOf);
  for (let i = 1; i < names.length; i++) if (byText(names[i - 1]!, names[i]!) === 0) expect(dates[i - 1]! >= dates[i]!).toBe(true);
});

test('the Type filter shows spending, money in, or moves between accounts, with the dashboard\'s total', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  const type = page.getByRole('combobox', { name: 'Type' });
  await expect(type).toHaveValue('');
  await expect(page.getByTestId('view-total')).toHaveCount(0);

  await type.selectOption({ label: 'Moved between accounts' });
  const moved = await rows(page).count();
  expect(moved).toBeGreaterThan(0);
  for (const r of await rows(page).all()) await expect(r).toContainText('Moved between your accounts');
  await expect(page.getByTestId('view-total')).toContainText(`${moved} moves between your accounts in all months.`);

  await type.selectOption({ label: 'Money in' });
  expect(await rows(page).count()).toBeGreaterThan(0);
  await expect(rows(page).filter({ hasText: 'Moved between your accounts' })).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'Payroll Example Employer' }).first()).toBeVisible();
  await expect(page.getByTestId('view-total')).toContainText('All money in, all months:');

  await type.selectOption({ label: 'Spending' });
  await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-03');
  const spending = await rows(page).count();
  expect(spending).toBeGreaterThan(0);
  await expect(rows(page).filter({ hasText: 'Moved between your accounts' })).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'Payroll Example Employer' })).toHaveCount(0);
  // The total is the dashboard's own figure, and matches the rows listed.
  const total = page.getByTestId('view-total');
  await expect(total).toContainText('All spending, March 2026:');
  const amounts = (await cells(page, 'amount')).map(cents);
  expect(-amounts.reduce((a, b) => a + b, 0)).toBe(cents(((await total.textContent()) ?? '').split(':')[1] ?? ''));
  // The list never shows a sum of its own; only the count.
  await expect(page.locator('.result-count')).toHaveText(`${spending} of 19 transactions`);
  await expect(page.locator('.result-count')).not.toContainText('$');
});

test('"Clear filters" appears with any filter and puts everything back', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  const filters = page.getByRole('region', { name: 'Find transactions' });
  const clear = filters.getByRole('button', { name: 'Clear filters' });
  await expect(page.locator('.result-count')).toHaveText('19 transactions');
  await expect(clear).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Account' }).selectOption({ label: 'Credit card ending 5512' });
  await expect(clear).toBeVisible();
  await page.getByRole('combobox', { name: 'Type' }).selectOption('spending');
  await page.getByPlaceholder('Search names or amounts').fill('coffee');
  await page.getByRole('button', { name: /^Ready to sort/ }).click();
  await expect(page.locator('.result-count')).toContainText('of 19 transactions');

  await clear.click();
  await expect(rows(page)).toHaveCount(19);
  await expect(page.locator('.result-count')).toHaveText('19 transactions');
  await expect(page.getByPlaceholder('Search names or amounts')).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Account' })).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Type' })).toHaveValue('');
  await expect(page.getByRole('button', { name: /^Ready to sort/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(clear).toHaveCount(0);
});

// "All sorted" is covered above. (Before the first statement there is no
// Transactions tab, so the "No transactions yet" state can't be reached here.)
test('empty state: nothing matches, with a way back', async ({ page }) => {
  await householdWith(page, ['card-2025-12.pdf']);
  await tab(page, 'Transactions').click();
  await page.getByPlaceholder('Search names or amounts').fill('no such shop anywhere');
  const empty = page.locator('.empty-state');
  await expect(empty).toContainText('Nothing matches.');
  await expect(page.getByRole('table')).toHaveCount(0);
  await empty.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByPlaceholder('Search names or amounts')).toHaveValue('');
});

test('rows open from the keyboard, and closing goes back to the row', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await tab(page, 'Transactions').click();
  const utility = row(page, 'Example Utility');
  await utility.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toContainText('From your statement: EXAMPLE UTILITY CO AUTOPAY');
  await expect(utility).toHaveClass(/selected/);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(utility).toBeFocused();

  // Tab moves on to the next row; Space opens it.
  await page.keyboard.press('Tab');
  const next = rows(page).nth(1 + (await rows(page).evaluateAll((all, el) => all.indexOf(el!), await utility.elementHandle())));
  await expect(next).toBeFocused();
  await page.keyboard.press(' ');
  await expect(panel(page)).toBeVisible();
  await expect(next).toHaveClass(/selected/);
});

test('with the panel open the Account column steps aside, and nothing scrolls sideways', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await householdWith(page, ['checking-2026-03.pdf', 'card-2026-03.pdf']);
    await tab(page, 'Transactions').click();
    const pharmacy = row(page, 'Example Pharmacy');
    await expect(header(page, 'Account')).toBeVisible();
    await expect(pharmacy.locator('td.col-account')).toBeVisible();
    await expect(pharmacy.locator('.tx-sub-account')).toBeHidden();

    await pharmacy.click();
    await expect(panel(page)).toBeVisible();
    await expect(header(page, 'Account')).toBeHidden();
    await expect(pharmacy.locator('td.col-account')).toBeHidden();
    // The account moves to the grey line under the name, before the statement's own text.
    const sub = pharmacy.locator('.tx-sub');
    await expect(sub.locator('.tx-sub-account')).toBeVisible();
    await expect(sub).toHaveAttribute('title', /PHARMACY/i);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    // Rows stay compact.
    const height = (await pharmacy.boundingBox())!.height;
    expect(height).toBeGreaterThanOrEqual(36);
    expect(height).toBeLessThanOrEqual(50);
  }
});
