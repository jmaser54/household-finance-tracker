/**
 * Which calendar months the imported statements fully cover
 * (PROJECT_PRINCIPLES.md §13, "Complete months").
 *
 * Coverage comes from statement date ranges, never from transaction activity:
 * a day without purchases is still covered when a statement includes it.
 * Each account is judged only within its own statement history (its first
 * statement's start to its last statement's end), so an account opened
 * later, or no longer imported, doesn't make other months incomplete.
 *
 * A month is complete when at least one account's history reaches into it
 * and every such account's statements, together, cover every day of it. A
 * partial first or last month of an account's history is therefore not
 * complete, and neither is a month with a gap between two statements.
 */
import { addDays, monthRange, overlap, isIsoDate, type DateRange, type IsoMonth } from './dates';
import type { Id, Statement } from './types';

export interface AccountGap {
  accountId: Id;
  /** Days of the month no imported statement of this account covers, in order. */
  missing: DateRange[];
}

export interface MonthCoverage {
  month: IsoMonth;
  range: DateRange;
  /** Accounts whose statement history reaches into this month, sorted. */
  accountIds: Id[];
  /** Accounts among those that don't cover every day of the month. */
  gaps: AccountGap[];
  complete: boolean;
}

type Period = Pick<Statement, 'accountId' | 'periodStart' | 'periodEnd'>;

/** Statement periods by account, sorted by start; malformed periods are ignored. */
function periodsByAccount(statements: readonly Period[]): Map<Id, DateRange[]> {
  const byAccount = new Map<Id, DateRange[]>();
  for (const s of statements) {
    if (!isIsoDate(s.periodStart) || !isIsoDate(s.periodEnd) || s.periodStart > s.periodEnd) continue;
    const list = byAccount.get(s.accountId) ?? [];
    list.push({ start: s.periodStart, end: s.periodEnd });
    byAccount.set(s.accountId, list);
  }
  for (const list of byAccount.values()) list.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  return byAccount;
}

/** The days of `range` that none of `periods` (sorted by start) include. */
function uncovered(range: DateRange, periods: readonly DateRange[]): DateRange[] {
  const missing: DateRange[] = [];
  let next = range.start; // first day not yet known to be covered
  for (const period of periods) {
    if (period.end < next) continue;
    if (period.start > range.end) break;
    if (period.start > next) missing.push({ start: next, end: addDays(period.start, -1) });
    if (period.end >= range.end) return missing;
    next = addDays(period.end, 1);
  }
  if (next <= range.end) missing.push({ start: next, end: range.end });
  return missing;
}

export function monthCoverage(statements: readonly Period[], month: IsoMonth): MonthCoverage {
  const range = monthRange(month);
  const accountIds: Id[] = [];
  const gaps: AccountGap[] = [];
  for (const [accountId, periods] of periodsByAccount(statements)) {
    const history = { start: periods[0]!.start, end: periods.reduce((end, p) => (p.end > end ? p.end : end), periods[0]!.end) };
    if (!overlap(history, range)) continue;
    accountIds.push(accountId);
    const missing = uncovered(range, periods);
    if (missing.length) gaps.push({ accountId, missing });
  }
  accountIds.sort();
  gaps.sort((a, b) => a.accountId.localeCompare(b.accountId));
  return { month, range, accountIds, gaps, complete: accountIds.length > 0 && gaps.length === 0 };
}

/**
 * Two months can be compared only when both are complete and the same
 * accounts are in each: two complete months don't by themselves have
 * matching accounts (an account may have been added or stopped in between).
 */
export function comparable(a: MonthCoverage, b: MonthCoverage): boolean {
  return (
    a.complete &&
    b.complete &&
    a.accountIds.length === b.accountIds.length &&
    a.accountIds.every((id, i) => id === b.accountIds[i])
  );
}
