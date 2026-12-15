/**
 * What the dashboard shows for one calendar month. Pure functions over the
 * ledger: totals come from `summarize()` (PROJECT_PRINCIPLES.md §10), so the
 * dashboard and the transaction list can never disagree.
 */
import { summarize, type CategoryTotal, type PeriodSummary } from '../domain/calculations';
import { monthCoverage, type MonthCoverage } from '../domain/coverage';
import { addMonths, monthOf, monthRange, type IsoMonth } from '../domain/dates';
import type { Category, Id } from '../domain/types';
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
 * Months the dashboard can show, oldest first: every month a transaction
 * falls in or a statement period reaches into.
 */
export function availableMonths(ledger: Pick<LedgerDocument, 'transactions' | 'statements'>): IsoMonth[] {
  const months = new Set(ledger.transactions.map((t) => monthOf(t.postedDate)));
  for (const s of ledger.statements) {
    if (s.periodStart > s.periodEnd) continue;
    for (let m = monthOf(s.periodStart); m <= monthOf(s.periodEnd); m = addMonths(m, 1)) months.add(m);
  }
  return [...months].sort();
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
