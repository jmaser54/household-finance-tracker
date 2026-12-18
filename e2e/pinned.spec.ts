// Headings stay in view while scrolling, with SYNTHETIC statements only.
import { expect, test, type Page } from '@playwright/test';

const PASSPHRASE = 'synthetic test passphrase';
const FILES = ['checking-2026-03.pdf', 'checking-2026-04.pdf', 'card-2026-03.pdf', 'savings-2026-03.pdf'];

test.use({ viewport: { width: 1100, height: 560 } });

async function chooseStatements(page: Page) {
  await page.goto('/');
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByLabel('Type it again').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Create household' }).click();
  await page.getByTestId('statement-input').setInputFiles(FILES.map((f) => `tests/fixtures/synthetic/${f}`));
  await expect(page.getByText('Reading…')).toHaveCount(0, { timeout: 20_000 });
}

const top = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!.y;

test('statement review: column headings and the Add / Cancel bar stay in view', async ({ page }) => {
  await chooseStatements(page);
  const firstTable = page.locator('.review-table').first();
  // Scroll so the middle of the first statement's rows is at the top of the window.
  await firstTable.locator('tbody tr').nth(8).evaluate((row) => row.scrollIntoView({ block: 'start' }));
  const heading = (await firstTable.locator('thead th').first().boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(-1);
  expect(heading.y).toBeLessThan(4);

  const add = (await page.getByRole('button', { name: /^Add \d+ transactions$/ }).boundingBox())!;
  expect(add.y + add.height).toBeLessThanOrEqual(560);
  await page.evaluate(() => window.scrollTo(0, 0));
  const addAtTop = (await page.getByRole('button', { name: /^Add \d+ transactions$/ }).boundingBox())!;
  expect(addAtTop.y + addAtTop.height).toBeLessThanOrEqual(560);
});

test('transaction list: the app bar, filters and the current day heading stay in view', async ({ page }) => {
  await chooseStatements(page);
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Transactions/ }).click();

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = (await page.locator('.pinned-top').boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(-1);
  expect(bar.y).toBeLessThan(2);
  await expect(page.getByPlaceholder('Search names or amounts')).toBeInViewport();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();

  // Scroll so a day's rows run under the pinned bar: that day's heading sits right below the bar.
  const group = page.locator('.day-group').nth(1);
  await group.evaluate((el, barBottom) => window.scrollBy(0, el.getBoundingClientRect().top - barBottom + 30), bar.y + bar.height);
  const heading = (await group.locator('.day-heading').boundingBox())!;
  expect(Math.abs(heading.y - (bar.y + bar.height))).toBeLessThan(3);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  // The side panel stays below the pinned bar.
  await page.locator('.transaction-row').last().click();
  expect(await top(page, '.detail-panel')).toBeGreaterThanOrEqual(bar.y + bar.height);
});
