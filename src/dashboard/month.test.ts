import { describe, expect, it } from 'vitest';
import { tx } from '../../tests/support/builders';
import { emptyLedger, type LedgerDocument } from '../storage/ledger';
import type { Statement } from '../domain/types';
import { availableMonths, categoryLines, comparisons, dashboardMonth, defaultMonth } from './month';

const statement = (accountId: string, periodStart: string, periodEnd: string) =>
  ({ id: `${accountId}-${periodStart}`, accountId, periodStart, periodEnd }) as Statement;

function ledger(parts: Partial<LedgerDocument>): LedgerDocument {
  return { ...emptyLedger(), ...parts };
}

describe('the months the dashboard offers', () => {
  it('lists every month from the first with transactions or statements to the last, oldest first', () => {
    const l = ledger({
      statements: [statement('card', '2025-12-16', '2026-01-15')],
      transactions: [tx({ amountCents: -100, postedDate: '2026-03-02' })],
    });
    expect(availableMonths(l)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03']);
    expect(availableMonths(emptyLedger())).toEqual([]);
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

describe('comparisons', () => {
  const months = (accountId: string, ...ms: string[]) =>
    ms.map((m) => statement(accountId, `${m}-01`, `${m}-${m.endsWith('02') ? '28' : m.match(/-(04|06|09|11)$/) ? '30' : '31'}`));
  const spend = (postedDate: string, amountCents: number) => tx({ amountCents: -amountCents, categoryId: 'exp.groceries', postedDate });

  it('compares spending with last month and the same month last year when both are valid', () => {
    const l = ledger({
      statements: months('chk', '2025-03', '2026-02', '2026-03'),
      transactions: [spend('2025-03-10', 50_000), spend('2026-02-10', 40_000), spend('2026-03-10', 26_000)],
    });
    expect(comparisons(l, '2026-03')).toEqual([
      { kind: 'month', against: '2026-02', differenceCents: -14_000 },
      { kind: 'year', against: '2025-03', differenceCents: -24_000 },
    ]);
  });

  it('leaves a comparison out when either month is incomplete', () => {
    const l = ledger({
      statements: [...months('chk', '2026-03'), statement('chk', '2026-02-01', '2026-02-20')],
      transactions: [spend('2026-03-10', 1_000)],
    });
    expect(comparisons(l, '2026-03')).toEqual([]);
    expect(comparisons(l, '2026-02')).toEqual([]);
  });

  it('leaves a comparison out when the two complete months had different accounts', () => {
    const l = ledger({
      statements: [...months('chk', '2026-02', '2026-03'), ...months('card', '2026-03')],
      transactions: [spend('2026-03-10', 1_000)],
    });
    expect(comparisons(l, '2026-03')).toEqual([]);
  });

  it('has nothing to compare a year back without a year of statements', () => {
    const l = ledger({ statements: months('chk', '2026-02', '2026-03'), transactions: [] });
    expect(comparisons(l, '2026-03').map((c) => c.kind)).toEqual(['month']);
  });
});

describe('the lines under an opened bar', () => {
  const sum = (lines: { amountCents: number }[]) => lines.reduce((a, l) => a + l.amountCents, 0);
  const bar = (l: LedgerDocument, id: string, kind: 'income' | 'expense' = 'expense') => {
    const m = dashboardMonth(l, '2026-03');
    return (kind === 'income' ? m.income : m.spending).find((b) => b.categoryId === id)?.totalCents ?? 0;
  };
  const split = (parts: [string, number][], extra: Parameters<typeof tx>[0]) =>
    tx({ ...extra, splits: parts.map(([categoryId, amountCents]) => ({ categoryId, amountCents })) });

  it('lists plain purchases newest first, leaving other months and categories out', () => {
    const a = tx({ amountCents: -1_250, categoryId: 'exp.groceries', postedDate: '2026-03-02', merchant: 'Corner Market' });
    const b = tx({ amountCents: -4_000, categoryId: 'exp.groceries', postedDate: '2026-03-20', merchant: 'Big Grocer' });
    const l = ledger({
      transactions: [
        a,
        b,
        tx({ amountCents: -999, categoryId: 'exp.groceries', postedDate: '2026-04-01' }),
        tx({ amountCents: -500, categoryId: 'exp.dining', postedDate: '2026-03-05' }),
      ],
    });
    const lines = categoryLines(l, '2026-03', 'exp.groceries', 'expense');
    expect(lines).toEqual([
      { transactionId: b.id, postedDate: '2026-03-20', merchant: 'Big Grocer', accountId: 'acct.checking', amountCents: 4_000 },
      { transactionId: a.id, postedDate: '2026-03-02', merchant: 'Corner Market', accountId: 'acct.checking', amountCents: 1_250 },
    ]);
    expect(sum(lines)).toBe(bar(l, 'exp.groceries'));
  });

  it('shows a linked refund as a negative amount that reduces spending', () => {
    const purchase = tx({ amountCents: -6_000, categoryId: 'exp.shopping', postedDate: '2026-03-03' });
    const refund = tx({ amountCents: 2_000, kind: 'refund', categoryId: 'exp.shopping', postedDate: '2026-03-09', refundOfTransactionId: purchase.id });
    const l = ledger({ transactions: [purchase, refund] });
    const lines = categoryLines(l, '2026-03', 'exp.shopping', 'expense');
    expect(lines.map((x) => [x.transactionId, x.amountCents, x.isRefund])).toEqual([
      [refund.id, -2_000, true],
      [purchase.id, 6_000, undefined],
    ]);
    expect(sum(lines)).toBe(4_000);
    expect(sum(lines)).toBe(bar(l, 'exp.shopping'));
  });

  it('lists only the part of a split that falls in the category, noting the whole', () => {
    const t = split(
      [
        ['exp.groceries', -3_000],
        ['exp.shopping', -1_500],
      ],
      { amountCents: -4_500, postedDate: '2026-03-04' },
    );
    const l = ledger({ transactions: [t] });
    const groceries = categoryLines(l, '2026-03', 'exp.groceries', 'expense');
    const shopping = categoryLines(l, '2026-03', 'exp.shopping', 'expense');
    expect(groceries).toMatchObject([{ transactionId: t.id, amountCents: 3_000, isSplitPart: true, wholeCents: 4_500 }]);
    expect(shopping).toMatchObject([{ transactionId: t.id, amountCents: 1_500, isSplitPart: true, wholeCents: 4_500 }]);
    expect(sum(groceries)).toBe(bar(l, 'exp.groceries'));
    expect(sum(shopping)).toBe(bar(l, 'exp.shopping'));
  });

  it('rolls subcategories up to their parent, as one line per transaction', () => {
    const rent = tx({ amountCents: -150_000, categoryId: 'exp.housing.rent_mortgage', postedDate: '2026-03-01' });
    const both = split(
      [
        ['exp.housing.home', -2_000],
        ['exp.housing', -1_000],
      ],
      { amountCents: -3_000, postedDate: '2026-03-08' },
    );
    const l = ledger({ transactions: [rent, both] });
    const lines = categoryLines(l, '2026-03', 'exp.housing', 'expense');
    expect(lines.map((x) => [x.transactionId, x.amountCents, x.isSplitPart])).toEqual([
      [both.id, 3_000, undefined],
      [rent.id, 150_000, undefined],
    ]);
    expect(sum(lines)).toBe(bar(l, 'exp.housing'));
    expect(categoryLines(l, '2026-03', 'exp.housing.rent_mortgage', 'expense')).toEqual([]);
  });

  it('works for money coming in, including a reversal', () => {
    const l = ledger({
      transactions: [
        tx({ amountCents: 300_000, kind: 'income', categoryId: 'inc.employment', postedDate: '2026-03-06' }),
        tx({ amountCents: -10_000, kind: 'income', categoryId: 'inc.employment', postedDate: '2026-03-07' }),
        tx({ amountCents: -500, categoryId: 'exp.groceries', postedDate: '2026-03-07' }),
      ],
    });
    const lines = categoryLines(l, '2026-03', 'inc.employment', 'income');
    expect(lines.map((x) => x.amountCents)).toEqual([-10_000, 300_000]);
    expect(lines.some((x) => x.isRefund)).toBe(false);
    expect(sum(lines)).toBe(bar(l, 'inc.employment', 'income'));
    expect(categoryLines(l, '2026-03', 'inc.employment', 'expense')).toEqual([]);
  });

  it('lists uncategorized spending', () => {
    const l = ledger({
      transactions: [tx({ amountCents: -700, postedDate: '2026-03-11' }), tx({ amountCents: -800, postedDate: '2026-03-12' })],
    });
    const lines = categoryLines(l, '2026-03', 'exp.uncategorized', 'expense');
    expect(lines).toHaveLength(2);
    expect(sum(lines)).toBe(bar(l, 'exp.uncategorized'));
  });

  it('never lists a transfer or card payment, whatever category it sits in', () => {
    const move = tx({ amountCents: -5_000, kind: 'transfer', categoryId: 'exp.groceries', postedDate: '2026-03-07' });
    const pay = tx({ amountCents: -9_000, kind: 'card_payment', categoryId: 'xfer.card_payment', postedDate: '2026-03-08' });
    const l = ledger({ transactions: [move, pay, tx({ amountCents: -100, categoryId: 'exp.groceries', postedDate: '2026-03-07' })] });
    const all = [
      ...categoryLines(l, '2026-03', 'exp.groceries', 'expense'),
      ...categoryLines(l, '2026-03', 'xfer.card_payment', 'expense'),
      ...categoryLines(l, '2026-03', 'xfer.card_payment', 'income'),
    ];
    expect(all.map((x) => x.transactionId)).not.toContain(move.id);
    expect(all.map((x) => x.transactionId)).not.toContain(pay.id);
    expect(sum(categoryLines(l, '2026-03', 'exp.groceries', 'expense'))).toBe(100);
  });

  it('adds up exactly to every bar of a busy month', () => {
    const purchase = tx({ amountCents: -12_345, categoryId: 'exp.shopping', postedDate: '2026-03-02' });
    const l = ledger({
      transactions: [
        purchase,
        tx({ amountCents: 4_321, kind: 'refund', categoryId: 'exp.shopping', postedDate: '2026-03-12', refundOfTransactionId: purchase.id }),
        tx({ amountCents: -150_000, categoryId: 'exp.housing.rent_mortgage', postedDate: '2026-03-01' }),
        tx({ amountCents: -8_811, categoryId: 'exp.housing.utilities', postedDate: '2026-03-14' }),
        tx({ amountCents: -2_499, categoryId: 'exp.bills', postedDate: '2026-03-15' }),
        tx({ amountCents: -6_789, categoryId: 'exp.groceries', postedDate: '2026-03-03' }),
        tx({ amountCents: -333, categoryId: 'exp.groceries', postedDate: '2026-03-31' }),
        split(
          [
            ['exp.cash', -4_000],
            ['exp.groceries', -3_000],
            ['exp.transport.fuel', -3_000],
          ],
          { amountCents: -10_000, kind: 'cash_withdrawal', postedDate: '2026-03-18' },
        ),
        split(
          [
            ['inc.employment', 250_000],
            ['inc.other', 1_234],
          ],
          { amountCents: 251_234, kind: 'income', postedDate: '2026-03-15' },
        ),
        tx({ amountCents: 1_111, kind: 'interest', categoryId: 'inc.interest', postedDate: '2026-03-31' }),
        tx({ amountCents: 777, kind: 'income', postedDate: '2026-03-20', categoryId: 'inc.uncategorized' }),
        tx({ amountCents: -555, postedDate: '2026-03-21' }),
        tx({ amountCents: -20_000, kind: 'transfer', categoryId: 'xfer.internal', postedDate: '2026-03-22' }),
        tx({ amountCents: -1, categoryId: 'exp.groceries', postedDate: '2026-02-28' }),
        tx({ amountCents: -1, categoryId: 'exp.groceries', postedDate: '2026-04-01' }),
      ],
    });
    const m = dashboardMonth(l, '2026-03');
    expect(m.spending.length).toBeGreaterThan(4);
    expect(m.income.length).toBeGreaterThan(2);
    for (const [bars, kind] of [
      [m.spending, 'expense'],
      [m.income, 'income'],
    ] as const) {
      for (const b of bars) {
        const lines = categoryLines(l, '2026-03', b.categoryId, kind);
        expect(sum(lines), b.categoryId).toBe(b.totalCents);
        expect(new Set(lines.map((x) => x.transactionId))).toEqual(new Set(b.transactionIds));
      }
    }
  });
});
