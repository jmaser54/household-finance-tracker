/**
 * What the dashboard shows for one calendar month. Pure functions over the
 * ledger: totals come from `summarize()` (PROJECT_PRINCIPLES.md §10), so the
 * dashboard and the transaction list can never disagree.
 */
import { allocate, summarize, type CategoryTotal, type PeriodSummary } from '../domain/calculations';
import { comparable, monthCoverage, type MonthCoverage } from '../domain/coverage';
import { addMonths, inRange, monthOf, monthRange, type IsoMonth } from '../domain/dates';
import type { Cents } from '../domain/money';
import type { Category, Id, IsoDate } from '../domain/types';
import type { LedgerDocument } from '../storage/ledger';

/** The order money coming in is listed in; anything else follows, largest first. */
const INCOME_ORDER = ['inc.employment', 'inc.family_gifts', 'inc.refunds', 'inc.interest', 'inc.other', 'inc.uncategorized'];

export interface Bar extends CategoryTotal {
  name: string;
  /** Share of the month's spending (or income), 0..1. */
  share: number;
}

export interface DashboardMonth {
  month: IsoMonth;
  coverage: MonthCoverage;
  summary: PeriodSummary;
  /** Largest first. */
  spending: Bar[];
  /** Paychecks first, then gifts, refunds, interest, other. */
  income: Bar[];
  /** Transfers and card payments: shown apart, never in the totals. */
  movedIds: Id[];
}

/**
 * Months the dashboard can show, oldest first: every month from the first
 * one a transaction falls in or a statement reaches into, to the last. Months
 * in between with nothing at all are included, so a missing month shows up
 * as incomplete instead of being skipped.
 */
export function availableMonths(ledger: Pick<LedgerDocument, 'transactions' | 'statements'>): IsoMonth[] {
  const ends = ledger.transactions.map((t) => monthOf(t.postedDate));
  for (const s of ledger.statements) {
    if (s.periodStart <= s.periodEnd) ends.push(monthOf(s.periodStart), monthOf(s.periodEnd));
  }
  if (ends.length === 0) return [];
  ends.sort();
  const months: IsoMonth[] = [];
  for (let m = ends[0]!; m <= ends[ends.length - 1]!; m = addMonths(m, 1)) months.push(m);
  return months;
}

/** The latest complete month; if none, the latest month with transactions. */
export function defaultMonth(ledger: Pick<LedgerDocument, 'transactions' | 'statements'>): IsoMonth | null {
  const months = availableMonths(ledger);
  for (let i = months.length - 1; i >= 0; i--) {
    if (monthCoverage(ledger.statements, months[i]!).complete) return months[i]!;
  }
  const withTransactions = ledger.transactions.map((t) => monthOf(t.postedDate)).sort();
  return withTransactions[withTransactions.length - 1] ?? months[months.length - 1] ?? null;
}

function bars(totals: CategoryTotal[], whole: number, categories: readonly Category[]): Bar[] {
  return totals.map((t) => ({
    ...t,
    name: categories.find((c) => c.id === t.categoryId)?.name ?? 'Uncategorized',
    share: whole > 0 ? Math.max(0, t.totalCents) / whole : 0,
  }));
}

export function dashboardMonth(ledger: LedgerDocument, month: IsoMonth): DashboardMonth {
  const summary = summarize(ledger.transactions, ledger.categories, monthRange(month));
  const rank = (id: Id) => {
    const i = INCOME_ORDER.indexOf(id);
    return i === -1 ? INCOME_ORDER.length : i;
  };
  const income = [...summary.incomeByCategory].sort(
    (a, b) => rank(a.categoryId) - rank(b.categoryId) || b.totalCents - a.totalCents,
  );
  return {
    month,
    coverage: monthCoverage(ledger.statements, month),
    summary,
    spending: bars(summary.expenseByCategory, summary.expenseCents, ledger.categories),
    income: bars(income, summary.incomeCents, ledger.categories),
    movedIds: summary.excludedTransactionIds,
  };
}

export interface Comparison {
  /** "month": against the month before; "year": against the same month a year earlier. */
  kind: 'month' | 'year';
  against: IsoMonth;
  /** This month's spending minus the other month's: positive means more was spent. */
  differenceCents: number;
}

/**
 * Total spending against the previous month and the same month last year.
 * Each comparison is given only when both months are complete and were
 * covered by exactly the same accounts (`comparable`); otherwise it's left
 * out rather than shown with a caveat.
 */
export function comparisons(ledger: LedgerDocument, month: IsoMonth): Comparison[] {
  const here = monthCoverage(ledger.statements, month);
  if (!here.complete) return [];
  const spent = (m: IsoMonth) => summarize(ledger.transactions, ledger.categories, monthRange(m)).expenseCents;
  const result: Comparison[] = [];
  for (const [kind, against] of [
    ['month', addMonths(month, -1)],
    ['year', addMonths(month, -12)],
  ] as const) {
    if (!comparable(here, monthCoverage(ledger.statements, against))) continue;
    result.push({ kind, against, differenceCents: spent(month) - spent(against) });
  }
  return result;
}

/** One line under an opened bar: what one transaction counted toward it. */
export interface CategoryLine {
  transactionId: Id;
  postedDate: IsoDate;
  merchant: string;
  accountId: Id;
  /** What it counted toward the bar, in the bar's own sign (a linked refund under spending is negative). */
  amountCents: Cents;
  /** Money back on spending: it reduces the bar. */
  isRefund?: true;
  /** Only part of the transaction counts here (it was split); `wholeCents` is the whole amount. */
  isSplitPart?: true;
  wholeCents?: Cents;
}

/**
 * The transactions behind one dashboard bar, newest first. Built on the same
 * allocations, month range and roll-up to top-level categories as
 * `summarize()`, so the lines always add up exactly to the bar's total: a
 * split transaction contributes only its parts in this category, and a
 * linked refund appears as a negative amount.
 */
export function categoryLines(
  ledger: Pick<LedgerDocument, 'transactions' | 'categories'>,
  month: IsoMonth,
  categoryId: Id,
  recognition: 'income' | 'expense',
): CategoryLine[] {
  const categories = new Map(ledger.categories.map((c) => [c.id, c]));
  const topLevel = (id: Id) => categories.get(id)?.parentId ?? id; // as in summarize()
  const range = monthRange(month);
  const lines: { line: CategoryLine; order: number }[] = [];
  ledger.transactions.forEach((t, order) => {
    if (!inRange(t.postedDate, range)) return;
    const allocations = allocate(t, categories);
    const here = allocations.filter((a) => a.recognition === recognition && topLevel(a.categoryId) === categoryId);
    if (here.length === 0) return;
    let amountCents = 0;
    for (const a of here) amountCents += a.amountCents;
    const line: CategoryLine = { transactionId: t.id, postedDate: t.postedDate, merchant: t.merchant, accountId: t.accountId, amountCents };
    if (recognition === 'expense' && amountCents < 0) line.isRefund = true;
    if (here.length < allocations.length) {
      line.isSplitPart = true;
      line.wholeCents = Math.abs(t.amountCents);
    }
    lines.push({ line, order });
  });
  return lines
    .sort((a, b) => b.line.postedDate.localeCompare(a.line.postedDate) || b.order - a.order)
    .map((l) => l.line);
}
