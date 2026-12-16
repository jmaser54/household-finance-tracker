import type { Category } from './types';

/**
 * The category list, in plain English: one flat list of spending categories,
 * one of money coming in, and transfers kept apart (PROJECT_PRINCIPLES.md §11).
 *
 * Built-in ids never change, so transactions, rules and backups keep working.
 * Some built-in categories are hidden from pickers (`hidden`) but stay valid:
 * anything already in them keeps counting under them, and they can be shown
 * again later. Subcategories are hidden too; reports fold them into their
 * parent (e.g. Rent & Mortgage counts as Home).
 */
type Seed = Omit<Category, 'builtIn'>;

const expense = (id: string, name: string, extra: Partial<Seed> = {}): Seed => ({
  id,
  name,
  kind: 'expense',
  ...extra,
});
const income = (id: string, name: string, extra: Partial<Seed> = {}): Seed => ({ id, name, kind: 'income', ...extra });
const transfer = (id: string, name: string): Seed => ({ id, name, kind: 'transfer' });
const hidden = { hidden: true } as const;

const SEEDS: Seed[] = [
  // Spending, in the order shown
  expense('exp.housing', 'Home'),
  expense('exp.bills', 'Bills & Utilities'),
  expense('exp.groceries', 'Groceries'),
  expense('exp.dining', 'Eating Out'),
  expense('exp.transport', 'Transportation'),
  expense('exp.shopping', 'Shopping'),
  expense('exp.health', 'Health'),
  expense('exp.entertainment', 'Entertainment'),
  expense('exp.travel', 'Travel'),
  expense('exp.pets', 'Pets'),
  expense('exp.gifts_giving', 'Gifts & Giving'),
  expense('exp.fees', 'Fees'),
  expense('exp.cash', 'Cash'),
  expense('exp.other', 'Other'),
  expense('exp.uncategorized', 'Uncategorized'),

  // Folded into a parent above, hidden from pickers
  expense('exp.housing.rent_mortgage', 'Rent & Mortgage', { parentId: 'exp.housing', ...hidden }),
  expense('exp.housing.home', 'Home & Repairs', { parentId: 'exp.housing', ...hidden }),
  expense('exp.housing.utilities', 'Utilities', { parentId: 'exp.bills', ...hidden }),
  expense('exp.transport.fuel', 'Gas & Charging', { parentId: 'exp.transport', ...hidden }),
  expense('exp.transport.auto', 'Car Payment & Upkeep', { parentId: 'exp.transport', ...hidden }),
  expense('exp.transport.transit', 'Transit, Parking & Rides', { parentId: 'exp.transport', ...hidden }),

  // Not in the list for now; kept so it can come back (id and data intact)
  expense('exp.personal', 'Personal Care', hidden),

  // Money coming in, never mixed into the spending list
  income('inc.employment', 'Paychecks'),
  income('inc.family_gifts', 'Gifts'),
  income('inc.refunds', 'Refunds'),
  income('inc.interest', 'Interest'),
  income('inc.other', 'Other Income'),
  income('inc.uncategorized', 'Uncategorized'),

  // Movements between our own accounts: excluded from income and spending
  transfer('xfer.internal', 'Between your accounts'),
  transfer('xfer.card_payment', 'Credit card payment'),
];

export const DEFAULT_CATEGORIES: readonly Category[] = SEEDS.map((seed) => ({ ...seed, builtIn: true }));

/**
 * Built-in categories this version no longer has (removed 2026-12-16, schema
 * version 4), with the icon they showed. Nothing guessed into them. A
 * household that never used one loses it; one that did keeps it as its own
 * category (`retireBuiltInCategories`).
 */
export const RETIRED_BUILT_IN_CATEGORIES: ReadonlyMap<string, string> = new Map([
  ['exp.childcare_school', '🎒'],
  ['exp.kids', '🧸'],
  ['exp.insurance', '☂️'],
  ['exp.taxes', '🏛️'],
]);

/**
 * Removes the retired built-in categories from a household's list. One that
 * anything refers to (a transaction, a split, a rule, deleted rules included,
 * or a subcategory) is kept with its id, name, visibility and transactions,
 * and becomes the household's own category, with the icon it had: nothing is
 * recategorized, no total changes and every rule keeps working. One nothing
 * refers to is dropped. Returns the same categories array when there is
 * nothing to do.
 */
export function retireBuiltInCategories(
  categories: readonly Category[],
  referenced: ReadonlySet<string>,
): Category[] {
  if (!categories.some((c) => c.builtIn && RETIRED_BUILT_IN_CATEGORIES.has(c.id))) return categories as Category[];
  const parents = new Set(categories.map((c) => c.parentId).filter((id): id is string => id !== undefined));
  const next: Category[] = [];
  for (const category of categories) {
    const icon = category.builtIn ? RETIRED_BUILT_IN_CATEGORIES.get(category.id) : undefined;
    if (icon === undefined) {
      next.push(category);
      continue;
    }
    if (!referenced.has(category.id) && !parents.has(category.id)) continue;
    const { prominent: _prominent, setByHousehold: _own, ...rest } = category;
    next.push({ ...rest, builtIn: false, icon: category.icon ?? icon });
  }
  return next;
}

/** Where something that couldn't be classified with confidence goes, by direction. */
export const UNCATEGORIZED_IDS: ReadonlySet<string> = new Set(['exp.uncategorized', 'inc.uncategorized']);

/**
 * Catch-all buckets. A large share of money landing here is a
 * categorization-quality problem to surface, not an acceptable outcome.
 */
export const CATCH_ALL_CATEGORY_IDS: ReadonlySet<string> = new Set([
  'exp.other',
  'exp.uncategorized',
  'inc.other',
  'inc.uncategorized',
]);

/**
 * Brings a household's built-in categories up to date with this version: the
 * current names, visibility and grouping, and any built-in category it lacks.
 * A name or visibility the household chose itself (`setByHousehold`) and an
 * icon it picked are kept. Ids are never changed and nothing is removed, so
 * every transaction keeps its category. Categories the household added
 * itself are left alone. Returns the same array when nothing changed.
 */
export function refreshBuiltInCategories(categories: readonly Category[]): Category[] {
  const seeds = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
  let changed = false;
  const next = categories.map((category) => {
    const seed = category.builtIn ? seeds.get(category.id) : undefined;
    if (!seed) return category;
    const updated: Category = { ...seed };
    const own = category.setByHousehold;
    if (own?.name) updated.name = category.name;
    if (own?.hidden) {
      if (category.hidden) updated.hidden = true;
      else delete updated.hidden;
    }
    if (own) updated.setByHousehold = own;
    if (category.icon !== undefined) updated.icon = category.icon;
    if (JSON.stringify(updated) !== JSON.stringify(category)) changed = true;
    return updated;
  });
  const present = new Set(categories.map((c) => c.id));
  for (const seed of DEFAULT_CATEGORIES) {
    if (!present.has(seed.id)) {
      next.push({ ...seed });
      changed = true;
    }
  }
  const sorted = inPickerOrder(next);
  if (sorted.some((c, i) => c !== next[i])) changed = true;
  return changed ? sorted : (categories as Category[]);
}

/**
 * Pickers follow the built-in order, with the household's own categories
 * after the built-in ones of the same kind but before that kind's
 * Uncategorized, in the order they were added.
 */
export function inPickerOrder(categories: readonly Category[]): Category[] {
  const order = new Map(DEFAULT_CATEGORIES.map((c, i) => [c.id, i]));
  const last = order.get('exp.uncategorized')!;
  const beforeUncategorized: Record<Category['kind'], number> = {
    expense: last - 0.5,
    income: order.get('inc.uncategorized')! - 0.5,
    transfer: Infinity,
  };
  const key = (c: Category) => order.get(c.id) ?? beforeUncategorized[c.kind];
  return [...categories].sort((a, b) => key(a) - key(b));
}
