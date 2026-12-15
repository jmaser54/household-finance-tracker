import { describe, expect, it } from 'vitest';
import { tx } from '../../tests/support/builders';
import { emptyLedger, type LedgerDocument } from '../storage/ledger';
import type { Statement } from '../domain/types';
import { availableMonths, dashboardMonth, defaultMonth } from './month';

const statement = (accountId: string, periodStart: string, periodEnd: string) =>
  ({ id: `${accountId}-${periodStart}`, accountId, periodStart, periodEnd }) as Statement;

function ledger(parts: Partial<LedgerDocument>): LedgerDocument {
  return { ...emptyLedger(), ...parts };
}

describe('the months the dashboard offers', () => {
  it('lists months with transactions or statement coverage, oldest first', () => {
    const l = ledger({
      statements: [statement('card', '2025-12-16', '2026-01-15')],
      transactions: [tx({ amountCents: -100, postedDate: '2026-03-02' })],
    });
    expect(availableMonths(l)).toEqual(['2025-12', '2026-01', '2026-03']);
  });

  it('opens on the latest complete month, even when a later month has transactions', () => {
    const l = ledger({
      statements: [statement('chk', '2026-03-01', '2026-03-31'), statement('chk', '2026-04-01', '2026-04-20')],
      transactions: [tx({ amountCents: -100, postedDate: '2026-03-05' }), tx({ amountCents: -100, postedDate: '2026-04-10' })],
    });
    expect(defaultMonth(l)).toBe('2026-03');
  });

  it('opens on the latest month with transactions when no month is complete', () => {
    const l = ledger({
      statements: [statement('card', '2025-12-16', '2026-01-15')],
      transactions: [tx({ amountCents: -100, postedDate: '2025-12-21' }), tx({ amountCents: -100, postedDate: '2026-01-06' })],
    });
    expect(defaultMonth(l)).toBe('2026-01');
    expect(defaultMonth(emptyLedger())).toBeNull();
  });
});

describe('one month', () => {
  const l = ledger({
    transactions: [
      tx({ amountCents: -10_000, categoryId: 'exp.groceries', postedDate: '2026-03-02' }),
      tx({ amountCents: -30_000, categoryId: 'exp.housing.rent_mortgage', postedDate: '2026-03-03' }),
      tx({ amountCents: 2_000, kind: 'interest', categoryId: 'inc.interest', postedDate: '2026-03-04' }),
      tx({ amountCents: 50_000, kind: 'income', categoryId: 'inc.family_gifts', postedDate: '2026-03-05' }),
      tx({ amountCents: 300_000, kind: 'income', categoryId: 'inc.employment', postedDate: '2026-03-06' }),
      tx({ amountCents: -5_000, kind: 'transfer', categoryId: 'xfer.internal', postedDate: '2026-03-07' }),
      tx({ amountCents: -99_999, categoryId: 'exp.groceries', postedDate: '2026-04-01' }),
    ],
  });
  const march = dashboardMonth(l, '2026-03');

  it('totals only that month, with subcategories under their parent, largest first', () => {
    expect(march.summary).toMatchObject({ incomeCents: 352_000, expenseCents: 40_000, netCashFlowCents: 312_000 });
    expect(march.spending.map((b) => [b.name, b.totalCents, b.share])).toEqual([
      ['Home', 30_000, 0.75],
      ['Groceries', 10_000, 0.25],
    ]);
  });

  it('lists money coming in with Paychecks first, then gifts and interest', () => {
    expect(march.income.map((b) => b.categoryId)).toEqual(['inc.employment', 'inc.family_gifts', 'inc.interest']);
  });

  it('keeps moves between accounts out of the totals but lists them', () => {
    expect(march.movedIds).toHaveLength(1);
  });
});
