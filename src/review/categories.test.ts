// The household's own categories, icons, and renaming or hiding categories,
// on a small SYNTHETIC ledger.
import { describe, expect, it } from 'vitest';
import { summarize } from '../domain/calculations';
import { DEFAULT_CATEGORIES, refreshBuiltInCategories } from '../domain/categories';
import type { Transaction } from '../domain/types';
import { dashboardMonth } from '../dashboard/month';
import { emptyLedger, parseLedger, serializeLedger, type LedgerDocument } from '../storage/ledger';
import { lookFor } from '../ui/categoryLook';
import {
  addCategory,
  categoryUse,
  deleteCategory,
  isManageable,
  renameCategory,
  setCategoryHidden,
  setCategoryIcon,
  SYSTEM_CATEGORY_IDS,
} from './categories';
import { ruleFor, setCategory, upgradeLedger, winningRule } from './edits';

let n = 0;
const newId = () => `id-${++n}`;
const now = new Date('2026-04-02T12:00:00Z');
const MARCH = { start: '2026-03-01', end: '2026-03-31' };

function tx(id: string, merchant: string, amountCents: number, categoryId: string, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    accountId: 'acct-checking',
    statementIds: [],
    postedDate: '2026-03-10',
    amountCents,
    originalDescription: `${merchant.toUpperCase()} #0412`,
    merchant,
    kind: amountCents < 0 ? 'purchase' : 'income',
    classification: { categoryId, source: 'user', confidence: 1, reasons: [] },
    needsReview: false,
    dedupeKey: id,
    ...extra,
  };
}

function household(): LedgerDocument {
  const ledger = emptyLedger();
  ledger.accounts.push({ id: 'acct-checking', displayName: 'Checking', kind: 'checking', institution: '', archived: false });
  ledger.transactions.push(
    tx('groceries', 'Example Grocer', -6_000, 'exp.groceries', { note: 'Weekly shop' }),
    tx('dining', 'Sample Diner', -2_500, 'exp.dining'),
    tx('travel', 'Example Air', -30_000, 'exp.travel'),
    tx('pay', 'Example Employer', 250_000, 'inc.employment', { kind: 'income' }),
    tx('refund', 'Example Air', 5_000, 'exp.travel', { kind: 'refund' }),
    tx('move', 'Transfer to savings', -10_000, 'xfer.internal', { kind: 'transfer' }),
  );
  return ledger;
}

function ok<T>(result: T): Exclude<T, { problem: unknown }> {
  if (typeof result === 'object' && result !== null && 'problem' in result) throw new Error(`refused: ${String(result.problem)}`);
  return result as Exclude<T, { problem: unknown }>;
}
const problem = (result: object) => ('problem' in result ? result.problem : null);
const valid = (ledger: LedgerDocument) => parseLedger(serializeLedger(ledger));
const get = (ledger: LedgerDocument, id: string) => ledger.categories.find((c) => c.id === id);
const totals = (ledger: LedgerDocument) => summarize(ledger.transactions, ledger.categories, MARCH);

describe('adding a category', () => {
  it('adds a Spending category before Uncategorized, changing nothing else', () => {
    const ledger = household();
    const { ledger: next, category } = ok(addCategory(ledger, { name: '  Home   Repairs ', kind: 'expense' }, newId));
    expect(category).toEqual({ id: expect.stringMatching(/^own\./), name: 'Home Repairs', kind: 'expense', builtIn: false });
    const spending = next.categories.filter((c) => c.kind === 'expense' && !c.hidden).map((c) => c.name);
    expect(spending.slice(-2)).toEqual(['Home Repairs', 'Uncategorized']);
    expect(next.transactions).toBe(ledger.transactions);
    expect(next.rules).toBe(ledger.rules);
    expect(totals(next)).toEqual(totals(ledger));
    valid(next);
  });

  it('adds a Money In category, kept apart from spending', () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Side Gigs', kind: 'income', icon: '💼' }, newId));
    expect(category).toMatchObject({ kind: 'income', icon: '💼' });
    const income = ledger.categories.filter((c) => c.kind === 'income').map((c) => c.name);
    expect(income.slice(-2)).toEqual(['Side Gigs', 'Uncategorized']);
    valid(ledger);
  });

  it('requires a name and one of the two types; no new kinds of move between accounts', () => {
    expect(problem(addCategory(household(), { name: '   ', kind: 'expense' }, newId))).toBe('empty_name');
    expect(problem(addCategory(household(), { name: 'x'.repeat(41), kind: 'expense' }, newId))).toBe('too_long');
    expect(problem(addCategory(household(), { name: 'Savings', kind: 'transfer' as 'expense' }, newId))).toBe('not_found');
  });

  it('refuses a duplicate name within the same type, whatever the case or spacing, and says when it is hidden', () => {
    const ledger = household();
    expect(problem(addCategory(ledger, { name: 'groceries ', kind: 'expense' }, newId))).toBe('same_name');
    expect(problem(addCategory(ledger, { name: 'PAYCHECKS', kind: 'income' }, newId))).toBe('same_name');
    const travelHidden = ok(setCategoryHidden(ledger, 'exp.travel', true)).ledger;
    expect(problem(addCategory(travelHidden, { name: 'travel', kind: 'expense' }, newId))).toBe('same_name_hidden');
    expect(problem(addCategory(ledger, { name: 'Personal care', kind: 'expense' }, newId))).toBe('same_name');
    // The retired built-in names are free to use for the household's own.
    for (const name of ['Childcare & School', 'Kids & Family', 'Insurance', 'Taxes']) {
      expect(ok(addCategory(ledger, { name, kind: 'expense' }, newId)).category.builtIn, name).toBe(false);
    }
    const own = ok(addCategory(ledger, { name: 'Pet Sitting', kind: 'expense' }, newId)).ledger;
    expect(problem(addCategory(own, { name: 'pet sitting', kind: 'expense' }, newId))).toBe('same_name');
    // The same name is fine for the other type.
    expect(ok(addCategory(own, { name: 'Pet Sitting', kind: 'income' }, newId)).category.kind).toBe('income');
  });

  it('only accepts an icon from the built-in list', () => {
    expect(problem(addCategory(household(), { name: 'Pony', kind: 'expense', icon: '🦄' }, newId))).toBe('unknown_icon');
    expect(problem(addCategory(household(), { name: 'Pony', kind: 'expense', icon: '<img src=x>' }, newId))).toBe('unknown_icon');
  });
});

describe('renaming a category', () => {
  it('keeps every transaction, note, split, rule and total where it was; the new name shows everywhere', () => {
    let ledger = household();
    ledger = setCategory(ledger, 'groceries', 'exp.groceries', { now, newId, alsoOthers: true }).ledger;
    const before = totals(ledger);
    const renamed = ok(renameCategory(ledger, 'exp.groceries', 'Food Shopping')).ledger;
    expect(renamed.transactions).toBe(ledger.transactions);
    expect(renamed.rules).toBe(ledger.rules);
    expect(totals(renamed)).toEqual(before);
    expect(get(renamed, 'exp.groceries')).toMatchObject({ name: 'Food Shopping', setByHousehold: { name: true } });
    expect(dashboardMonth(renamed, '2026-03').spending.find((b) => b.categoryId === 'exp.groceries')?.name).toBe('Food Shopping');
    expect(winningRule(ruleFor(renamed.rules, { merchant: 'Example Grocer', originalDescription: '', amountCents: -1 }))?.set.categoryId).toBe('exp.groceries');
    valid(renamed);
  });

  it('keeps a renamed built-in category through app updates, while other built-ins still update', () => {
    const renamed = ok(renameCategory(household(), 'exp.dining', 'Restaurants')).ledger;
    const reopened = upgradeLedger(valid(renamed));
    expect(get(reopened, 'exp.dining')?.name).toBe('Restaurants');
    // An older name the household never chose still follows the app.
    const older = renamed.categories.map((c) => (c.id === 'exp.housing' ? { ...c, name: 'Housing' } : c));
    expect(refreshBuiltInCategories(older).find((c) => c.id === 'exp.housing')?.name).toBe('Home');
  });

  it("renames the household's own categories, refusing duplicates and blank names", () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Kids Club', kind: 'expense' }, newId));
    expect(ok(renameCategory(ledger, category.id, 'After School')).category).toMatchObject({ name: 'After School', builtIn: false });
    expect(ok(renameCategory(ledger, category.id, 'After School')).category.setByHousehold).toBeUndefined();
    expect(problem(renameCategory(ledger, category.id, 'Groceries'))).toBe('same_name');
    expect(problem(renameCategory(ledger, category.id, ' '))).toBe('empty_name');
    expect(problem(renameCategory(ledger, category.id, 'Kids Club'))).toBe('unchanged');
    // Changing only the capitals is allowed.
    expect(ok(renameCategory(ledger, category.id, 'Kids club')).category.name).toBe('Kids club');
  });
});

describe('hiding and showing a category', () => {
  it('takes it out of the pickers only: its transactions, refunds and totals stay exactly as they were', () => {
    const ledger = household();
    const hidden = ok(setCategoryHidden(ledger, 'exp.travel', true)).ledger;
    expect(get(hidden, 'exp.travel')).toMatchObject({ hidden: true, setByHousehold: { hidden: true } });
    expect(hidden.transactions).toBe(ledger.transactions);
    expect(totals(hidden)).toEqual(totals(ledger));
    // The refund still nets against the purchase, under the same category.
    const travel = totals(hidden).expenseByCategory.find((c) => c.categoryId === 'exp.travel');
    expect(travel?.totalCents).toBe(25_000);
    expect(dashboardMonth(hidden, '2026-03').spending.map((b) => b.categoryId)).toContain('exp.travel');
    valid(hidden);
  });

  it('shows it again later, also through app updates; Personal Care is offered by default and can be hidden too', () => {
    const hidden = ok(setCategoryHidden(household(), 'exp.travel', true)).ledger;
    expect(get(upgradeLedger(valid(hidden)), 'exp.travel')?.hidden).toBe(true);
    const shown = ok(setCategoryHidden(hidden, 'exp.travel', false)).ledger;
    expect(get(shown, 'exp.travel')?.hidden).toBeUndefined();
    expect(get(upgradeLedger(valid(shown)), 'exp.travel')?.hidden).toBeUndefined();

    expect(get(household(), 'exp.personal')?.hidden).toBeUndefined();
    expect(problem(setCategoryHidden(household(), 'exp.personal', false))).toBe('unchanged');
    const personal = ok(setCategoryHidden(household(), 'exp.personal', true)).ledger;
    const reopened = upgradeLedger(valid(personal));
    expect(get(reopened, 'exp.personal')).toMatchObject({ name: 'Personal Care', builtIn: true, hidden: true });
  });

  it("hides the household's own categories, and refuses a no-op", () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Hobbies', kind: 'expense' }, newId));
    const hidden = ok(setCategoryHidden(ledger, category.id, true));
    expect(hidden.category).toEqual({ ...category, hidden: true });
    expect(problem(setCategoryHidden(hidden.ledger, category.id, true))).toBe('unchanged');
  });
});

describe('icons', () => {
  it('saves a chosen icon and shows it wherever the category appears, with the usual one as the default', () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Childcare', kind: 'expense' }, newId));
    // A sensible default before one is chosen.
    expect(lookFor(category).icon).toBe('🏷️');
    expect(lookFor({ ...category, kind: 'income' }).icon).toBe('💰');
    const withIcon = ok(setCategoryIcon(ledger, category.id, '🧒'));
    expect(withIcon.category.icon).toBe('🧒');
    const reopened = upgradeLedger(valid(withIcon.ledger));
    expect(lookFor(get(reopened, category.id)).icon).toBe('🧒');
    // Back to the usual one.
    expect(lookFor(ok(setCategoryIcon(reopened, category.id, undefined)).category).icon).toBe('🏷️');
  });

  it('gives built-in categories a new icon that survives app updates, and ignores anything not in the list', () => {
    const ledger = ok(setCategoryIcon(household(), 'exp.pets', '🌱')).ledger;
    expect(lookFor(get(upgradeLedger(valid(ledger)), 'exp.pets')).icon).toBe('🌱');
    expect(lookFor(get(household(), 'exp.pets')).icon).toBe('🐾');
    expect(problem(setCategoryIcon(household(), 'exp.pets', '🦄'))).toBe('unknown_icon');
    // Data with an icon from elsewhere shows the usual look instead.
    expect(lookFor({ ...get(household(), 'exp.pets')!, icon: 'javascript:' }).icon).toBe('🐾');
  });
});

describe('protected categories', () => {
  it('Uncategorized and moves between your accounts cannot be renamed, hidden, given an icon or deleted', () => {
    const ledger = household();
    for (const id of SYSTEM_CATEGORY_IDS) {
      expect(isManageable(get(ledger, id)!), id).toBe(false);
      expect(problem(renameCategory(ledger, id, 'Something else')), id).toBe('system');
      expect(problem(setCategoryHidden(ledger, id, true)), id).toBe('system');
      expect(problem(setCategoryIcon(ledger, id, '🏷️')), id).toBe('system');
      expect(problem(deleteCategory(ledger, id)), id).toBe('system');
    }
  });

  it('subcategories counted in a parent cannot be changed on their own, and built-ins are never deleted', () => {
    const ledger = household();
    expect(problem(renameCategory(ledger, 'exp.housing.utilities', 'Power'))).toBe('folded');
    expect(problem(setCategoryHidden(ledger, 'exp.housing.utilities', false))).toBe('folded');
    expect(problem(deleteCategory(ledger, 'exp.pets'))).toBe('built_in');
  });

  it('keeps spending, money in, refunds and moves between accounts apart after changes', () => {
    let ledger = household();
    ledger = ok(renameCategory(ledger, 'exp.travel', 'Trips')).ledger;
    ledger = ok(setCategoryHidden(ledger, 'inc.employment', true)).ledger;
    const summary = totals(ledger);
    expect(summary.incomeCents).toBe(250_000);
    expect(summary.expenseCents).toBe(6_000 + 2_500 + 30_000 - 5_000);
    expect(summary.excludedTransactionIds).toContain('move');
  });
});

describe('deleting a category', () => {
  it("deletes the household's own category only while nothing has used it", () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Typo', kind: 'expense' }, newId));
    expect(ok(deleteCategory(ledger, category.id)).ledger.categories).toEqual(household().categories);

    const used = setCategory(ledger, 'dining', category.id, { now, newId, alsoOthers: false }).ledger;
    expect(problem(deleteCategory(used, category.id))).toBe('has_history');
    // Moved back out again, nothing refers to it any more.
    const back = setCategory(used, 'dining', 'exp.dining', { now, newId, alsoOthers: false }).ledger;
    expect(categoryUse(back, category.id).transactions).toBe(0);
  });

  it('never deletes one used by a split or by a rule, even a deleted rule', () => {
    const { ledger, category } = ok(addCategory(household(), { name: 'Garden', kind: 'expense' }, newId));
    const split = {
      ...ledger,
      transactions: ledger.transactions.map((t) =>
        t.id === 'groceries'
          ? { ...t, splits: [{ categoryId: 'exp.groceries', amountCents: -4_000 }, { categoryId: category.id, amountCents: -2_000 }] }
          : t,
      ),
    };
    valid(split);
    expect(problem(deleteCategory(split, category.id))).toBe('has_history');

    const withRule = setCategory(ledger, 'dining', category.id, { now, newId, alsoOthers: true }).ledger;
    const moved = setCategory(withRule, 'dining', 'exp.dining', { now, newId, alsoOthers: false }).ledger;
    expect(categoryUse(moved, category.id)).toMatchObject({ transactions: 0, rules: 1 });
    expect(problem(deleteCategory(moved, category.id))).toBe('has_history');
    const ruleGone = { ...moved, rules: moved.rules.map((r) => ({ ...r, deletedAt: now.toISOString() })) };
    expect(problem(deleteCategory(ruleGone, category.id))).toBe('has_history');
  });
});

describe("the household's own categories in use", () => {
  it('sorts spending, refunds and money in by type, and counts them in the dashboard breakdowns', () => {
    let ledger = household();
    const spend = ok(addCategory(ledger, { name: 'Home Repairs', kind: 'expense', icon: '🛠️' }, newId));
    ledger = spend.ledger;
    const earn = ok(addCategory(ledger, { name: 'Side Gigs', kind: 'income' }, newId));
    ledger = earn.ledger;
    ledger.transactions.push(
      tx('fix', 'Example Hardware', -12_000, 'exp.uncategorized'),
      tx('fix-back', 'Example Hardware', 2_000, 'inc.uncategorized', { kind: 'income' }),
      tx('gig', 'Example Client', 40_000, 'inc.uncategorized', { kind: 'income' }),
    );
    ledger = setCategory(ledger, 'fix', spend.category.id, { now, newId, alsoOthers: false }).ledger;
    ledger = setCategory(ledger, 'fix-back', spend.category.id, { now, newId, alsoOthers: false }).ledger;
    ledger = setCategory(ledger, 'gig', earn.category.id, { now, newId, alsoOthers: false }).ledger;
    const kinds = Object.fromEntries(ledger.transactions.map((t) => [t.id, t.kind]));
    expect(kinds).toMatchObject({ fix: 'purchase', 'fix-back': 'refund', gig: 'income' });

    const month = dashboardMonth(valid(ledger), '2026-03');
    expect(month.spending.find((b) => b.categoryId === spend.category.id)).toMatchObject({ name: 'Home Repairs', totalCents: 10_000 });
    expect(month.income.find((b) => b.categoryId === earn.category.id)).toMatchObject({ name: 'Side Gigs', totalCents: 40_000 });
    expect(month.summary.expenseCents).toBe(totals(household()).expenseCents + 10_000);
    expect(month.summary.incomeCents).toBe(250_000 + 40_000);
  });

  it('the default categories are untouched by everything above', () => {
    expect(household().categories).toEqual(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
  });
});
