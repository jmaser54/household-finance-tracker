/**
 * The order of the transaction register: by any column, either way round.
 * Ties always fall back to the newest date first and then the id, so the
 * order is stable however often it is redrawn.
 */
import type { Transaction } from '../domain/types';

export type SortKey = 'date' | 'description' | 'account' | 'category' | 'amount';
export interface SortOrder {
  key: SortKey;
  descending: boolean;
}
export const DEFAULT_ORDER: SortOrder = { key: 'date', descending: true };

/** Moves between the household's own accounts show (and sort) as this instead of a category name. */
export const MOVED_LABEL = 'Moved between your accounts';
export const isMovement = (t: Pick<Transaction, 'kind'>) => t.kind === 'transfer' || t.kind === 'card_payment';

/** What the account and category columns show for a transaction, looked up once per ledger. */
export interface ColumnText {
  account: (t: Transaction) => string;
  category: (t: Transaction) => string;
}

const collator = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });

export function sortTransactions(list: readonly Transaction[], order: SortOrder, text: ColumnText): Transaction[] {
  const byDate = (a: Transaction, b: Transaction) => b.postedDate.localeCompare(a.postedDate) || a.id.localeCompare(b.id);
  if (order.key === 'date') {
    const sorted = [...list].sort(byDate);
    return order.descending ? sorted : sorted.reverse();
  }
  // Each transaction's sort value is worked out once, not on every comparison.
  const value = (t: Transaction): string | number =>
    order.key === 'amount'
      ? t.amountCents
      : order.key === 'description'
        ? t.merchant
        : order.key === 'account'
          ? text.account(t)
          : text.category(t);
  const keyed = list.map((t) => ({ t, v: value(t) }));
  const sign = order.descending ? -1 : 1;
  keyed.sort((a, b) => {
    const primary = typeof a.v === 'number' ? a.v - (b.v as number) : collator.compare(a.v, b.v as string);
    return sign * primary || byDate(a.t, b.t);
  });
  return keyed.map((k) => k.t);
}
