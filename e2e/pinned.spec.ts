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

test('transaction list: the app bar, filters and the table\'s header row stay in view', async ({ page }) => {
  await chooseStatements(page);
  await page.getByRole('button', { name: /^Add \d+ transactions$/ }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Transactions/ }).click();

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = (await page.locator('.pinned-top').boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(-1);
  expect(bar.y).toBeLessThan(2);
  await expect(page.getByPlaceholder('Search names or amounts')).toBeInViewport();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();

  // Rows run under the pinned bar: the column headings sit right below it, above the rows.
  const header = (await page.getByRole('columnheader', { name: 'Date' }).boundingBox())!;
  expect(Math.abs(header.y - (bar.y + bar.height))).toBeLessThan(3);
  const firstRow = (await page.locator('.transaction-row').first().boundingBox())!;
  expect(firstRow.y).toBeLessThan(header.y); // scrolled up under the header
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeInViewport();

  // At the top, the header row sits in its place above the first row.
  await page.evaluate(() => window.scrollTo(0, 0));
  const headerAtTop = (await page.getByRole('columnheader', { name: 'Date' }).boundingBox())!;
  const firstRowAtTop = (await page.locator('.transaction-row').first().boundingBox())!;
  expect(headerAtTop.y + headerAtTop.height).toBeLessThanOrEqual(firstRowAtTop.y + 1);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  // The side panel stays below the pinned bar.
  await page.locator('.transaction-row').last().click();
  expect(await top(page, '.detail-panel')).toBeGreaterThanOrEqual(bar.y + bar.height);
});
