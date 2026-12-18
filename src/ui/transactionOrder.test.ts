// The register's order, with SYNTHETIC transactions only.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/types';
import { tx } from '../../tests/support/builders';
import { DEFAULT_ORDER, sortTransactions, type ColumnText, type SortKey } from './transactionOrder';

const ACCOUNTS: Record<string, string> = { a1: 'Checking', a2: 'card ending 1111', a3: 'Savings' };
const CATEGORIES: Record<string, string> = { 'exp.groceries': 'Groceries', 'exp.dining': 'eating Out', 'inc.employment': 'Paychecks' };
const text: ColumnText = {
  account: (t) => ACCOUNTS[t.accountId] ?? '',
  category: (t) => (t.kind === 'transfer' ? 'Moved between your accounts' : (CATEGORIES[t.classification.categoryId] ?? 'Uncategorized')),
};

const list: Transaction[] = [
  tx({ id: 'b', postedDate: '2026-03-02', amountCents: -500, merchant: 'beta Shop', accountId: 'a1', categoryId: 'exp.groceries' }),
  tx({ id: 'a', postedDate: '2026-03-02', amountCents: -500, merchant: 'Alpha', accountId: 'a2', categoryId: 'exp.dining' }),
  tx({ id: 'c', postedDate: '2026-03-05', amountCents: 310000, merchant: 'Payroll', accountId: 'a1', categoryId: 'inc.employment' }),
  tx({ id: 'd', postedDate: '2026-02-27', amountCents: -12000, merchant: 'alpha', accountId: 'a3', kind: 'transfer', categoryId: 'xfer.internal' }),
  tx({ id: 'e', postedDate: '2026-03-01', amountCents: -500, merchant: 'Corner Store', accountId: 'a2' }),
];
const ids = (key: SortKey, descending: boolean) => sortTransactions(list, { key, descending }, text).map((t) => t.id);

describe('sortTransactions', () => {
  it('starts newest first, ties by id', () => {
    expect(sortTransactions(list, DEFAULT_ORDER, text).map((t) => t.id)).toEqual(['c', 'a', 'b', 'e', 'd']);
    expect(ids('date', false)).toEqual(['d', 'e', 'b', 'a', 'c']);
  });

  it('sorts names without regard to case, ties newest first then by id', () => {
    // "Alpha" and "alpha" tie: the newer one first.
    expect(ids('description', false)).toEqual(['a', 'd', 'b', 'e', 'c']);
    expect(ids('description', true)).toEqual(['c', 'e', 'b', 'a', 'd']);
  });

  it('sorts accounts and categories by the names shown', () => {
    expect(ids('account', false)).toEqual(['a', 'e', 'c', 'b', 'd']);
    expect(ids('category', false)).toEqual(['a', 'b', 'd', 'c', 'e']);
    expect(ids('category', true)).toEqual(['e', 'c', 'd', 'b', 'a']);
  });

  it('sorts amounts by signed cents, equal amounts newest first', () => {
    expect(ids('amount', false)).toEqual(['d', 'a', 'b', 'e', 'c']);
    expect(ids('amount', true)).toEqual(['c', 'a', 'b', 'e', 'd']);
  });

  it('never changes the list it was given', () => {
    const before = list.map((t) => t.id);
    ids('amount', true);
    ids('date', false);
    expect(list.map((t) => t.id)).toEqual(before);
  });
});
