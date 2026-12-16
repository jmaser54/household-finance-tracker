/** Date wording shared by screens. Dates are calendar days, so formatting is pinned to UTC. */
import type { DateRange, IsoMonth } from '../domain/dates';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const MONTH_NAME = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const noon = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** "March 2026" */
export const monthLabel = (month: IsoMonth) => MONTH.format(noon(`${month}-01`));
/** "March" */
export const monthName = (month: IsoMonth) => MONTH_NAME.format(noon(`${month}-01`));

/** "Mar 4", "Mar 1–17", or "Feb 28 – Mar 3". */
export function rangeLabel(range: DateRange): string {
  const start = SHORT_DAY.format(noon(range.start));
  if (range.start === range.end) return start;
  if (range.start.slice(0, 7) === range.end.slice(0, 7)) return `${start}–${Number(range.end.slice(8))}`;
  return `${start} – ${SHORT_DAY.format(noon(range.end))}`;
}

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** "Mar 5, 2026", from a calendar date or a timestamp (its UTC day). */
export const dateLabel = (iso: string) => DATE.format(noon(iso.slice(0, 10)));
