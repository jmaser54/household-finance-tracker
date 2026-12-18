/**
 * The household's own categories: adding them, renaming, hiding and showing
 * again, choosing an icon, and removing one that was never used.
 *
 * Transactions, splits and rules refer to categories by id only, so a rename
 * shows everywhere at once and nothing is ever moved to another category.
 * Hiding only takes a category out of the pickers: whatever is already in it
 * keeps counting under it. A category with any history is never removed.
 * Uncategorized and the two kinds of moves between accounts are part of how
 * the app works and can't be changed; neither can the subcategories that
 * reports fold into a parent.
 */
import { summarize } from '../domain/calculations';
import { inPickerOrder } from '../domain/categories';
import { monthOf, monthRange, type IsoMonth } from '../domain/dates';
import { iconEntry } from '../domain/icons';
import type { CategorizationRule, Category, Id, Transaction } from '../domain/types';
import type { LedgerDocument } from '../storage/ledger';
import { kindFor } from './edits';

/** Categories the app itself depends on. */
export const SYSTEM_CATEGORY_IDS: ReadonlySet<Id> = new Set([
  'exp.uncategorized',
  'inc.uncategorized',
  'xfer.internal',
  'xfer.card_payment',
]);

export const MAX_NAME_LENGTH = 40;

/** Spending or money in; moves between accounts are only ever the built-in two. */
export type OwnKind = 'expense' | 'income';

export type CategoryProblem =
  | 'not_found'
  | 'system'
  | 'folded'
  | 'empty_name'
  | 'too_long'
  | 'same_name'
  | 'same_name_hidden'
  | 'unknown_icon'
  | 'unchanged'
  | 'built_in'
  | 'has_history';

type Result = { ledger: LedgerDocument; category: Category } | { problem: CategoryProblem };

/** Can this category be renamed, hidden or given an icon? */
export function isManageable(category: Category): boolean {
  return !SYSTEM_CATEGORY_IDS.has(category.id) && category.kind !== 'transfer' && category.parentId === undefined;
}

/** Spaces tidied, so "  Kids   Club " and "Kids Club" are the same name. */
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

const sameText = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * Another category of the same kind with this name, shown or hidden.
 * Subcategories are left out: they never appear on their own.
 */
export function sameNameAs(categories: readonly Category[], kind: Category['kind'], name: string, exceptId?: Id): Category | undefined {
  const wanted = tidyName(name);
  return categories.find((c) => c.id !== exceptId && c.kind === kind && c.parentId === undefined && sameText(c.name, wanted));
}

function nameProblem(categories: readonly Category[], kind: Category['kind'], name: string, exceptId?: Id): CategoryProblem | null {
  const tidy = tidyName(name);
  if (!tidy) return 'empty_name';
  if (tidy.length > MAX_NAME_LENGTH) return 'too_long';
  const other = sameNameAs(categories, kind, tidy, exceptId);
  if (other) return other.hidden ? 'same_name_hidden' : 'same_name';
  return null;
}

/** How much refers to a category: transactions (whole or split) and rules (in use or deleted). */
export function categoryUse(ledger: LedgerDocument, id: Id): { transactions: number; rules: number; activeRules: number } {
  const transactions = ledger.transactions.filter(
    (t) => t.classification.categoryId === id || (t.splits ?? []).some((s) => s.categoryId === id),
  ).length;
  const referring = ledger.rules.filter((r) => r.set.categoryId === id);
  return { transactions, rules: referring.length, activeRules: referring.filter((r) => !r.deletedAt).length };
}

/** Adds one of the household's own categories. Nothing else changes. */
export function addCategory(
  ledger: LedgerDocument,
  input: { name: string; kind: OwnKind; icon?: string },
  newId: () => string,
): Result {
  if (input.kind !== 'expense' && input.kind !== 'income') return { problem: 'not_found' };
  const problem = nameProblem(ledger.categories, input.kind, input.name);
  if (problem) return { problem };
  if (input.icon !== undefined && !iconEntry(input.icon)) return { problem: 'unknown_icon' };
  const category: Category = {
    id: `own.${newId()}`,
    name: tidyName(input.name),
    kind: input.kind,
    builtIn: false,
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
  };
  return { ledger: { ...ledger, categories: inPickerOrder([...ledger.categories, category]) }, category };
}

function change(ledger: LedgerDocument, id: Id, update: (category: Category) => Category | CategoryProblem): Result {
  const category = ledger.categories.find((c) => c.id === id);
  if (!category) return { problem: 'not_found' };
  if (SYSTEM_CATEGORY_IDS.has(id) || category.kind === 'transfer') return { problem: 'system' };
  if (category.parentId !== undefined) return { problem: 'folded' };
  const updated = update(category);
  if (typeof updated === 'string') return { problem: updated };
  return { ledger: { ...ledger, categories: ledger.categories.map((c) => (c.id === id ? updated : c)) }, category: updated };
}

/** Built-in categories remember what the household changed, so app updates keep it. */
function markOwn(category: Category, field: 'name' | 'hidden'): Category {
  return category.builtIn ? { ...category, setByHousehold: { ...category.setByHousehold, [field]: true } } : category;
}

export function renameCategory(ledger: LedgerDocument, id: Id, name: string): Result {
  return change(ledger, id, (category) => {
    if (tidyName(name) === category.name) return 'unchanged';
    const problem = nameProblem(ledger.categories, category.kind, name, id);
    if (problem) return problem;
    return markOwn({ ...category, name: tidyName(name) }, 'name');
  });
}

/** Hides a category from the pickers, or shows it again. Its history stays where it is. */
export function setCategoryHidden(ledger: LedgerDocument, id: Id, hidden: boolean): Result {
  return change(ledger, id, (category) => {
    if (Boolean(category.hidden) === hidden) return 'unchanged';
    if (!hidden) {
      // Two shown categories of one kind never share a name.
      const other = sameNameAs(ledger.categories, category.kind, category.name, id);
      if (other && !other.hidden) return 'same_name';
    }
    const next: Category = { ...category };
    if (hidden) next.hidden = true;
    else delete next.hidden;
    return markOwn(next, 'hidden');
  });
}

/** Chooses an icon from the app's own list, or `undefined` to go back to the usual one. */
export function setCategoryIcon(ledger: LedgerDocument, id: Id, icon: string | undefined): Result {
  return change(ledger, id, (category) => {
    if (icon !== undefined && !iconEntry(icon)) return 'unknown_icon';
    if (icon === category.icon) return 'unchanged';
    const next: Category = { ...category };
    if (icon === undefined) delete next.icon;
    else next.icon = icon;
    return next;
  });
}

/**
 * Removes one of the household's own categories, only while nothing has ever
 * used it (no transaction, split or rule, deleted rules included). Anything
 * with history can be hidden instead.
 */
export function deleteCategory(ledger: LedgerDocument, id: Id): { ledger: LedgerDocument } | { problem: CategoryProblem } {
  const category = ledger.categories.find((c) => c.id === id);
  if (!category) return { problem: 'not_found' };
  if (SYSTEM_CATEGORY_IDS.has(id) || category.kind === 'transfer') return { problem: 'system' };
  if (category.builtIn) return { problem: 'built_in' };
  if (ledger.categories.some((c) => c.parentId === id)) return { problem: 'has_history' };
  const use = categoryUse(ledger, id);
  if (use.transactions > 0 || use.rules > 0) return { problem: 'has_history' };
  return { ledger: { ...ledger, categories: ledger.categories.filter((c) => c.id !== id) } };
}

/** Came in and went out, as the dashboard counts them (`summarize`). */
export interface InAndOut {
  moneyInCents: number;
  spendingCents: number;
}

export interface CategoryKindPreview {
  toKind: OwnKind;
  /** The category and any subcategories counted under it: they switch together. */
  categoryIds: Id[];
  /** Transactions in it, whole or as a split part. */
  transactions: number;
  firstMonth?: IsoMonth;
  lastMonth?: IsoMonth;
  /** Over the first to last month affected. */
  before: InAndOut;
  after: InAndOut;
  /** Each month whose money in or spending changes, oldest first. */
  months: { month: IsoMonth; before: InAndOut; after: InAndOut }[];
  /** Rules into it that keep sorting there. */
  keptRules: CategorizationRule[];
  /** Rules whose direction contradicts the new type: turned off (deleted) by the switch. */
  offRules: CategorizationRule[];
}

/**
 * Switching between Spending and Money in is offered for the household's own
 * categories only. A built-in category's type follows the app on every
 * opening (`refreshBuiltInCategories`), and several built-in ids are relied
 * on by type (refunds, interest, fees, cash, the dashboard's income order),
 * so they keep their type.
 */
export function canSwitchKind(category: Category): boolean {
  return isManageable(category) && !category.builtIn && (category.kind === 'expense' || category.kind === 'income');
}

const ruleContradicts = (rule: CategorizationRule, toKind: OwnKind) =>
  (toKind === 'income' && rule.match.direction === 'out') || (toKind === 'expense' && rule.match.direction === 'in');

function kindSwitch(
  ledger: LedgerDocument,
  id: Id,
  toKind: OwnKind,
  now: Date,
): { ledger: LedgerDocument; category: Category; ids: Set<Id>; affected: Transaction[]; kept: CategorizationRule[]; off: CategorizationRule[] } | { problem: CategoryProblem } {
  const category = ledger.categories.find((c) => c.id === id);
  if (!category) return { problem: 'not_found' };
  if (SYSTEM_CATEGORY_IDS.has(id) || category.kind === 'transfer') return { problem: 'system' };
  if (category.parentId !== undefined) return { problem: 'folded' };
  if (category.builtIn) return { problem: 'built_in' };
  if (toKind !== 'expense' && toKind !== 'income') return { problem: 'not_found' };
  if (category.kind === toKind) return { problem: 'unchanged' };
  const clash = sameNameAs(ledger.categories, toKind, category.name, id);
  if (clash) return { problem: clash.hidden ? 'same_name_hidden' : 'same_name' };

  const ids = new Set([id, ...ledger.categories.filter((c) => c.parentId === id).map((c) => c.id)]);
  const categories = ledger.categories.map((c) => (ids.has(c.id) ? { ...c, kind: toKind } : c));
  const byId = new Map(categories.map((c) => [c.id, c]));
  const affected: Transaction[] = [];
  const transactions = ledger.transactions.map((t) => {
    const whole = ids.has(t.classification.categoryId);
    if (!whole && !(t.splits ?? []).some((s) => ids.has(s.categoryId))) return t;
    affected.push(t);
    // Only what the transaction is changes; moves between accounts stay moves, and split ones keep theirs.
    if (!whole || t.splits || t.kind === 'transfer' || t.kind === 'card_payment') return t;
    const kind = kindFor(t, byId.get(t.classification.categoryId)!);
    return kind === t.kind ? t : { ...t, kind };
  });
  const referring = ledger.rules.filter((r) => !r.deletedAt && r.set.categoryId !== undefined && ids.has(r.set.categoryId));
  const off = referring.filter((r) => ruleContradicts(r, toKind));
  const offIds = new Set(off.map((r) => r.id));
  const rules = offIds.size ? ledger.rules.map((r) => (offIds.has(r.id) ? { ...r, deletedAt: now.toISOString() } : r)) : ledger.rules;
  return {
    ledger: { ...ledger, categories, transactions, rules },
    category: byId.get(id)!,
    ids,
    affected,
    kept: referring.filter((r) => !offIds.has(r.id)),
    off,
  };
}

const inAndOut = (ledger: LedgerDocument, range: { start: string; end: string }): InAndOut => {
  const summary = summarize(ledger.transactions, ledger.categories, range);
  return { moneyInCents: summary.incomeCents, spendingCents: summary.expenseCents };
};

/** What switching a category between Spending and Money in would change, without changing anything. */
export function previewCategoryKind(ledger: LedgerDocument, id: Id, toKind: OwnKind): CategoryKindPreview | { problem: CategoryProblem } {
  const result = kindSwitch(ledger, id, toKind, new Date(0));
  if ('problem' in result) return result;
  const after = result.ledger;
  const months = [...new Set(result.affected.map((t) => monthOf(t.postedDate)))].sort();
  const firstMonth = months[0];
  const lastMonth = months[months.length - 1];
  const whole = firstMonth && lastMonth ? { start: monthRange(firstMonth).start, end: monthRange(lastMonth).end } : undefined;
  const none: InAndOut = { moneyInCents: 0, spendingCents: 0 };
  return {
    toKind,
    categoryIds: [...result.ids],
    transactions: result.affected.length,
    ...(firstMonth ? { firstMonth } : {}),
    ...(lastMonth ? { lastMonth } : {}),
    before: whole ? inAndOut(ledger, whole) : none,
    after: whole ? inAndOut(after, whole) : none,
    months: months
      .map((month) => ({ month, before: inAndOut(ledger, monthRange(month)), after: inAndOut(after, monthRange(month)) }))
      .filter((m) => m.before.moneyInCents !== m.after.moneyInCents || m.before.spendingCents !== m.after.spendingCents),
    keptRules: result.kept,
    offRules: result.off,
  };
}

/**
 * Switches one of the household's own categories between Spending and Money
 * in. Everything in it moves from one total to the other in every month,
 * because totals follow the category's type. Each transaction keeps its
 * category, source, rule, note and dates; only what it is (`kind`) is worked
 * out again. Rules that would now put money going the wrong way into it are
 * turned off exactly as deleting them does; the rest keep sorting into it.
 */
export function setCategoryKind(
  ledger: LedgerDocument,
  id: Id,
  toKind: OwnKind,
  now: Date,
): { ledger: LedgerDocument; category: Category; rulesTurnedOff: number } | { problem: CategoryProblem } {
  const result = kindSwitch(ledger, id, toKind, now);
  if ('problem' in result) return result;
  return { ledger: { ...result.ledger, categories: inPickerOrder(result.ledger.categories) }, category: result.category, rulesTurnedOff: result.off.length };
}
