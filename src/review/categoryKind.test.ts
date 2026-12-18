// Switching one of the household's own categories between Spending and Money
// in, on a small SYNTHETIC ledger.
import { describe, expect, it } from 'vitest';
import { summarize } from '../domain/calculations';
import { refreshBuiltInCategories } from '../domain/categories';
import type { CategorizationRule, Transaction } from '../domain/types';
import { emptyLedger, parseLedger, serializeLedger, type LedgerDocument } from '../storage/ledger';
import { addCategory, previewCategoryKind, setCategoryKind } from './categories';
import { ruleFor, upgradeLedger, winningRule } from './edits';
import { addKeywordRule } from './rules';

const now = new Date('2026-05-02T12:00:00Z');
const GIG = 'own.gig';
const range = (start: string, end: string) => ({ start, end });
const JAN = range('2026-01-01', '2026-01-31');
const FEB = range('2026-02-01', '2026-02-28');
const MAR = range('2026-03-01', '2026-03-31');
const APR = range('2026-04-01', '2026-04-30');
const ALL = range('2026-01-01', '2026-04-30');

function tx(id: string, postedDate: string, amountCents: number, categoryId: string, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    accountId: 'acct-checking',
    statementIds: [],
    postedDate,
    amountCents,
    originalDescription: `SYNTHETIC ${id.toUpperCase()}`,
    merchant: `Shop ${id}`,
    kind: amountCents < 0 ? 'purchase' : 'income',
    classification: { categoryId, source: 'heuristic', confidence: 0.7, reasons: [] },
    needsReview: false,
    dedupeKey: id,
    ...extra,
  };
}

function ok<T>(result: T): Exclude<T, { problem: unknown }> {
  if (typeof result === 'object' && result !== null && 'problem' in result) throw new Error(`refused: ${String(result.problem)}`);
  return result as Exclude<T, { problem: unknown }>;
}

/** "Side Gig" started as spending; January to March have activity in it, April none. */
function household() {
  const base = emptyLedger();
  base.accounts.push({ id: 'acct-checking', displayName: 'Checking', kind: 'checking', institution: '', archived: false });
  const ledger = ok(addCategory(base, { name: 'Side Gig', kind: 'expense' }, () => 'gig')).ledger;
  let added = ok(addKeywordRule(ledger, { text: 'GIG SUPPLIES', categoryId: GIG, direction: 'out' }, now, () => 'rule-out'));
  added = ok(addKeywordRule(added.ledger, { text: 'GIG', categoryId: GIG }, now, () => 'rule-either'));
  const withRules = added.ledger;
  withRules.transactions.push(
    tx('pay', '2026-01-02', 300_000, 'inc.employment'),
    tx('food', '2026-01-05', -10_000, 'exp.groceries'),
    tx('gig1', '2026-01-10', -2_000, GIG, { classification: { categoryId: GIG, source: 'rule', confidence: 0.9, ruleId: 'rule-out', reasons: ['x'] } }),
    tx('gig2', '2026-02-11', 5_000, GIG, { kind: 'refund' }),
    tx('gig3', '2026-03-12', -1_000, GIG, { classification: { categoryId: GIG, source: 'user', confidence: 1, reasons: ['You chose this'] }, note: 'Mine' }),
    tx('split', '2026-02-20', -3_000, 'exp.other', { splits: [{ categoryId: GIG, amountCents: -1_000 }, { categoryId: 'exp.other', amountCents: -2_000 }] }),
    tx('feb-food', '2026-02-06', -4_000, 'exp.groceries'),
    tx('apr-food', '2026-04-03', -7_000, 'exp.groceries'),
    tx('apr-pay', '2026-04-15', 300_000, 'inc.employment'),
  );
  return withRules;
}

const totals = (ledger: LedgerDocument, r: { start: string; end: string }) => {
  const s = summarize(ledger.transactions, ledger.categories, r);
  return { moneyInCents: s.incomeCents, spendingCents: s.expenseCents, net: s.netCashFlowCents };
};

describe('previewing a switch', () => {
  it('counts what moves, over which months, with totals before and after from summarize', () => {
    const ledger = household();
    const before = serializeLedger(ledger);
    const preview = ok(previewCategoryKind(ledger, GIG, 'income'));
    expect(preview).toMatchObject({ toKind: 'income', categoryIds: [GIG], transactions: 4, firstMonth: '2026-01', lastMonth: '2026-03' });
    // Jan: -20 spending → -20 income; Feb: refund +50 and split -10; Mar: -10.
    expect(preview.before).toEqual({ moneyInCents: 300_000, spendingCents: 10_000 + 2_000 - 5_000 + 4_000 + 3_000 + 1_000 });
    expect(preview.after).toEqual({ moneyInCents: 300_000 - 2_000 + 5_000 - 1_000 - 1_000, spendingCents: 10_000 + 4_000 + 2_000 });
    expect(preview.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(preview.months[0]).toEqual({
      month: '2026-01',
      before: { moneyInCents: 300_000, spendingCents: 12_000 },
      after: { moneyInCents: 298_000, spendingCents: 10_000 },
    });
    expect(preview.keptRules.map((r) => r.id)).toEqual(['rule-either']);
    expect(preview.offRules.map((r) => r.id)).toEqual(['rule-out']);
    expect(serializeLedger(ledger)).toBe(before); // nothing changed
  });

  it('is refused for built-in, protected and moves categories, a same-name clash, and no change', () => {
    const ledger = household();
    expect(previewCategoryKind(ledger, 'exp.groceries', 'income')).toEqual({ problem: 'built_in' });
    expect(previewCategoryKind(ledger, 'exp.uncategorized', 'income')).toEqual({ problem: 'system' });
    expect(previewCategoryKind(ledger, 'xfer.internal', 'income')).toEqual({ problem: 'system' });
    expect(previewCategoryKind(ledger, 'exp.housing.rent_mortgage', 'income')).toEqual({ problem: 'folded' });
    expect(previewCategoryKind(ledger, GIG, 'expense')).toEqual({ problem: 'unchanged' });
    expect(previewCategoryKind(ledger, 'nope', 'income')).toEqual({ problem: 'not_found' });
    const clash = ok(addCategory(ledger, { name: 'side  gig', kind: 'income' }, () => 'gig-in')).ledger;
    expect(setCategoryKind(clash, GIG, 'income', now)).toEqual({ problem: 'same_name' });
  });
});

describe('switching', () => {
  it('moves every month it touches from one total to the other, and leaves the rest alone', () => {
    const ledger = household();
    const preview = ok(previewCategoryKind(ledger, GIG, 'income'));
    const after = ok(setCategoryKind(ledger, GIG, 'income', now)).ledger;
    parseLedger(serializeLedger(after));
    for (const m of preview.months) {
      const r = { start: `${m.month}-01`, end: `${m.month}-31` };
      const t = totals(after, r);
      expect({ moneyInCents: t.moneyInCents, spendingCents: t.spendingCents }).toEqual(m.after);
    }
    expect(totals(after, APR)).toEqual(totals(ledger, APR));
    // Left over (in − out) follows the household's own signs, so it is exactly the same in every month.
    for (const r of [JAN, FEB, MAR, APR, ALL]) expect(totals(after, r).net).toBe(totals(ledger, r).net);
  });

  it('spending and money in each move by exactly the amounts in the category; left over stays exact', () => {
    const ledger = household();
    const jan = totals(ledger, JAN);
    const feb = totals(ledger, FEB);
    const after = ok(setCategoryKind(ledger, GIG, 'income', now)).ledger;
    // January: a $20 purchase leaves spending and counts as −$20 money in.
    expect(totals(after, JAN)).toEqual({ moneyInCents: jan.moneyInCents - 2_000, spendingCents: jan.spendingCents - 2_000, net: jan.net });
    // February: a +$50 refund (which reduced spending) and a −$10 split part: spending goes up $40, money in up $40.
    expect(totals(after, FEB)).toEqual({ moneyInCents: feb.moneyInCents + 4_000, spendingCents: feb.spendingCents + 4_000, net: feb.net });
  });

  it('keeps each transaction’s category, source, rule, note and dates; only what it is is worked out again', () => {
    const ledger = household();
    const after = ok(setCategoryKind(ledger, GIG, 'income', now)).ledger;
    const find = (l: LedgerDocument, id: string) => l.transactions.find((t) => t.id === id)!;
    expect(find(after, 'gig1')).toEqual({ ...find(ledger, 'gig1'), kind: 'income' });
    expect(find(after, 'gig2')).toEqual(find(ledger, 'gig2')); // a refund stays a refund
    expect(find(after, 'gig3')).toEqual({ ...find(ledger, 'gig3'), kind: 'income' });
    expect(find(after, 'gig3').classification).toEqual(find(ledger, 'gig3').classification);
    expect(find(after, 'split')).toEqual(find(ledger, 'split'));
    for (const id of ['pay', 'food', 'feb-food', 'apr-food', 'apr-pay']) expect(find(after, id)).toEqual(find(ledger, id));
    // And back again: the purchases are purchases once more.
    const back = ok(setCategoryKind(after, GIG, 'expense', now)).ledger;
    expect(find(back, 'gig1').kind).toBe('purchase');
    expect(totals(back, ALL)).toEqual(totals(ledger, ALL));
  });

  it('turns off rules that contradict the new type, keeps the rest, and new imports follow that', () => {
    const ledger = household();
    const { ledger: after, rulesTurnedOff } = ok(setCategoryKind(ledger, GIG, 'income', now));
    expect(rulesTurnedOff).toBe(1);
    const rule = (id: string) => after.rules.find((r) => r.id === id)!;
    expect(rule('rule-out')).toEqual({ ...ledger.rules.find((r) => r.id === 'rule-out')!, deletedAt: now.toISOString() });
    expect(rule('rule-either')).toEqual(ledger.rules.find((r) => r.id === 'rule-either'));
    // Past transactions it sorted still trace to it.
    expect(after.transactions.find((t) => t.id === 'gig1')!.classification.ruleId).toBe('rule-out');
    // New imports: "GIG SUPPLIES" going out is now sorted by the kept rule, never the turned-off one.
    const match = (rules: CategorizationRule[]) =>
      winningRule(ruleFor(rules, { merchant: 'x', originalDescription: 'GIG SUPPLIES 12', amountCents: -500 }))?.id;
    expect(match(ledger.rules)).toBe('rule-out');
    expect(match(after.rules)).toBe('rule-either');
  });

  it('an unused category switches with no transaction or rule changes', () => {
    const base = emptyLedger();
    const ledger = ok(addCategory(base, { name: 'Odd Jobs', kind: 'expense' }, () => 'odd')).ledger;
    const preview = ok(previewCategoryKind(ledger, 'own.odd', 'income'));
    expect(preview).toMatchObject({ transactions: 0, months: [], keptRules: [], offRules: [] });
    expect(preview.firstMonth).toBeUndefined();
    const { ledger: after, category } = ok(setCategoryKind(ledger, 'own.odd', 'income', now));
    expect(category).toMatchObject({ id: 'own.odd', name: 'Odd Jobs', kind: 'income' });
    expect(after.transactions).toEqual(ledger.transactions);
    expect(after.rules).toEqual(ledger.rules);
  });

  it('subcategories counted under it switch with it', () => {
    const ledger = household();
    ledger.categories.push({ id: 'own.gig.tools', name: 'Gig tools', kind: 'expense', builtIn: false, parentId: GIG });
    ledger.transactions.push(tx('tool', '2026-03-20', -700, 'own.gig.tools'));
    const preview = ok(previewCategoryKind(ledger, GIG, 'income'));
    expect(preview.categoryIds).toEqual([GIG, 'own.gig.tools']);
    expect(preview.transactions).toBe(5);
    const after = ok(setCategoryKind(ledger, GIG, 'income', now)).ledger;
    expect(after.categories.find((c) => c.id === 'own.gig.tools')!.kind).toBe('income');
    expect(summarize(after.transactions, after.categories, MAR).incomeByCategory.find((c) => c.categoryId === GIG)!.transactionIds).toContain('tool');
  });

  it('is kept when the household is opened again', () => {
    const after = ok(setCategoryKind(household(), GIG, 'income', now)).ledger;
    const reopened = upgradeLedger(parseLedger(serializeLedger(after)));
    expect(reopened.categories.find((c) => c.id === GIG)!.kind).toBe('income');
    expect(refreshBuiltInCategories(after.categories).find((c) => c.id === GIG)!.kind).toBe('income');
  });
});
