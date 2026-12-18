// The month dashboard, with SYNTHETIC statements only.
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

const month = (page: Page) => page.getByRole('combobox', { name: 'Month' });
const badge = (page: Page) => page.getByTestId('coverage-badge');
const note = (page: Page) => page.getByRole('region', { name: "Why this month isn't complete" });
const cents = (text: string) => Math.round(Number(text.replace(/[^0-9.-]/g, '')) * 100);

test('opens on the latest complete month, and every number opens the transactions behind it', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'checking-2026-04.pdf', 'card-2026-03.pdf']);
  // April is complete: the card's statements stop in March, so it doesn't count against April.
  await expect(month(page)).toHaveValue('2026-04');
  await expect(badge(page)).toHaveText('✓ Complete month');
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  // March also had the card, so April and March can't be compared.
  await expect(page.getByRole('list', { name: 'Compared with other months' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(month(page)).toHaveValue('2026-03');
  await expect(badge(page)).toHaveText('✓ Complete month');
  await expect(page.getByTestId('came-in')).toHaveText(/^\$[\d,]+$/); // whole dollars

  // Money coming in lists Paychecks first.
  const cameFrom = page.getByRole('region', { name: 'Where it came from' });
  await expect(cameFrom.locator('.dash-bar-name').first()).toContainText('Paychecks');

  // A category opens in place exactly the transactions it counts, adding up to the bar.
  const went = page.getByRole('region', { name: 'Where it went' });
  const groceries = went.getByRole('button', { name: /^Groceries: / });
  const barDollars = cents((await groceries.locator('.dash-bar-value').textContent()) ?? '');
  await groceries.click();
  await expect(groceries).toHaveAttribute('aria-expanded', 'true');
  const panel = page.getByRole('region', { name: 'Groceries in March 2026' });
  const lines = (await panel.locator('.bar-panel-value').allTextContents()).map((t) => cents(t.replace('−', '-')));
  expect(lines.length).toBeGreaterThan(0);
  const panelTotal = cents(((await panel.getByTestId('bar-panel-total').textContent()) ?? '').replace('−', '-'));
  expect(lines.reduce((a, b) => a + b, 0)).toBe(panelTotal);
  expect(Math.abs(panelTotal - barDollars)).toBeLessThanOrEqual(50); // the bar is rounded to whole dollars
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible();

  // …and from there, the full list.
  await panel.getByRole('button', { name: 'See all in Transactions ›' }).click();
  await expect(page.locator('[data-screen=transactions]')).toBeVisible();
  await expect(month(page)).toHaveValue('2026-03');
  await expect(page.getByRole('combobox', { name: 'Category' })).toHaveValue('exp.groceries');
  await expect(page.getByRole('combobox', { name: 'Type' })).toHaveValue('spending');
  const total = page.getByTestId('view-total');
  await expect(total).toContainText('Groceries, March 2026:');
  const totalCents = cents(((await total.textContent()) ?? '').split(':')[1] ?? '');
  const rows = await page.locator('.transaction-row .row-amount').allTextContents();
  expect(rows.length).toBeGreaterThan(0);
  expect(-rows.map(cents).reduce((a, b) => a + b, 0)).toBe(totalCents);
  expect(totalCents).toBe(panelTotal);

  // Back home, the same month is still shown.
  await tab(page, 'Home').click();
  await expect(month(page)).toHaveValue('2026-03');

  // Moves between accounts are listed apart and open on their own.
  const moved = page.locator('.moved-line');
  const count = Number(((await moved.textContent()) ?? '').match(/(\d+) moves?/)?.[1]);
  expect(count).toBeGreaterThan(0);
  await moved.click();
  await expect(page.locator('.transaction-row')).toHaveCount(count);
  for (const row of await page.locator('.transaction-row').all()) await expect(row).toContainText('Moved between your accounts');
  await expect(page.getByTestId('view-total')).toContainText("These aren't counted as spending or money coming in.");
  await tab(page, 'Home').click();
  await expect(month(page)).toHaveValue('2026-03');

  // "Sort these" opens the month's uncategorized spending; each choice opens the next.
  await went.getByRole('button', { name: 'Sort these' }).click();
  const waiting = await page.locator('.transaction-row').count();
  expect(waiting).toBeGreaterThan(1);
  await page.locator('.transaction-row').first().click();
  await page.getByRole('complementary', { name: 'Transaction details' }).getByRole('button', { name: 'Shopping' }).click();
  await expect(page.locator('.transaction-row')).toHaveCount(waiting - 1);
  await expect(page.locator('.transaction-row.selected')).toHaveCount(1);
});

test('a month not fully covered says so and names the missing days; overspending is said plainly', async ({ page }) => {
  // One card statement, December 16 to January 15: no month is complete.
  await householdWith(page, ['card-2025-12.pdf']);
  await expect(month(page)).toHaveValue('2026-01'); // the latest month with transactions
  await expect(badge(page)).toContainText('Not a complete month');
  // A small badge; the details open on request, and the numbers come first.
  await expect(note(page)).toHaveCount(0);
  await expect(page.getByTestId('left-over')).toHaveText(/^Spent \$[\d,]+ more than came in$/);
  await badge(page).click();
  await expect(badge(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(note(page)).toContainText('Jan 16–31');
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(month(page)).toHaveValue('2025-12');
  await expect(note(page)).toHaveCount(0); // closed again for the new month
  await badge(page).click();
  await expect(note(page)).toContainText('Dec 1–15');
});

test("an account's partial first month is incomplete, and it doesn't count after its last statement", async ({ page }) => {
  // Checking covers March; the card's only statement covers March 14 to April 13.
  await householdWith(page, ['checking-2026-03.pdf', 'card-bare-headings-2026-04.pdf']);
  await expect(month(page)).toHaveValue('2026-04');
  await expect(badge(page)).toContainText('Not a complete month');
  await badge(page).click();
  await expect(note(page)).toContainText('Apr 14–30');
  await expect(note(page).locator('li')).toHaveCount(1); // checking's history ended in March

  await month(page).selectOption('2026-03');
  await expect(badge(page)).toContainText('Not a complete month');
  await badge(page).click();
  await expect(note(page)).toContainText('Mar 1–13');
  await expect(note(page).locator('li')).toHaveCount(1); // checking covers all of March
  // Clicking elsewhere closes it.
  await page.getByTestId('went-out').click();
  await expect(note(page)).toHaveCount(0);
});

test('spending is compared with last month only when both months had the same accounts', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf', 'checking-2026-04.pdf']);
  await expect(month(page)).toHaveValue('2026-04');
  const compared = page.getByRole('list', { name: 'Compared with other months' });
  await expect(compared.locator('li')).toHaveCount(1); // no statements a year back
  await expect(compared).toHaveText(/^You spent (\$[\d,]+ (more|less) than|about the same as) in March\.$/);
  // March has nothing before it to compare with.
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(compared).toHaveCount(0);
});

test('after adding statements that complete a newer month, the dashboard opens on it', async ({ page }) => {
  await householdWith(page, ['checking-2026-03.pdf']);
  await expect(month(page)).toHaveValue('2026-03');
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();

  // April's statement, added from the dashboard: April is now the latest complete month.
  await page.getByTestId('statement-input').setInputFiles('tests/fixtures/synthetic/checking-2026-04.pdf');
  await expect(page.getByText('Reading…')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await expect(page.locator('[data-screen=dashboard]')).toBeVisible();
  await expect(month(page)).toHaveValue('2026-04');
  await expect(badge(page)).toHaveText('✓ Complete month');
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeEnabled();
});
