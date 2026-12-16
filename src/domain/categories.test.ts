import { describe, expect, it } from 'vitest';
import { CATCH_ALL_CATEGORY_IDS, DEFAULT_CATEGORIES, refreshBuiltInCategories, RETIRED_BUILT_IN_CATEGORIES, retireBuiltInCategories } from './categories';
import type { Category } from './types';

const byId = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
const visible = (kind: Category['kind']) => DEFAULT_CATEGORIES.filter((c) => c.kind === kind && !c.hidden).map((c) => c.name);

describe('the category list', () => {
  it('has unique ids', () => {
    expect(byId.size).toBe(DEFAULT_CATEGORIES.length);
  });

  it('shows the household\'s plain-English spending list, plus Uncategorized', () => {
    expect(visible('expense')).toEqual([
      'Home', 'Bills & Utilities', 'Groceries', 'Eating Out', 'Transportation', 'Shopping', 'Health', 'Personal Care',
      'Entertainment', 'Travel', 'Pets', 'Gifts & Giving', 'Fees', 'Cash', 'Other', 'Uncategorized',
    ]);
  });

  it('shows money coming in separately, with one Paychecks category for both of us, apart from Gifts', () => {
    expect(visible('income')).toEqual(['Paychecks', 'Gifts', 'Refunds', 'Interest', 'Other Income', 'Uncategorized']);
    expect(byId.get('inc.employment')?.name).toBe('Paychecks');
    expect(byId.get('inc.family_gifts')?.name).toBe('Gifts');
  });

  it('keeps transfers apart: card payments and moves between our accounts are not spending', () => {
    expect(byId.get('xfer.card_payment')?.kind).toBe('transfer');
    expect(byId.get('xfer.internal')?.kind).toBe('transfer');
  });

  it('offers Personal Care by default, and no longer has the four retired categories', () => {
    expect(byId.get('exp.personal')).toEqual({ id: 'exp.personal', name: 'Personal Care', kind: 'expense', builtIn: true });
    // Only subcategories start hidden.
    expect(DEFAULT_CATEGORIES.filter((c) => c.hidden).every((c) => c.parentId !== undefined)).toBe(true);
    for (const id of RETIRED_BUILT_IN_CATEGORIES.keys()) expect(byId.has(id), id).toBe(false);
    expect(DEFAULT_CATEGORIES.some((c) => c.prominent)).toBe(false);
  });

  it('folds subcategories into a visible parent of the same kind, one level deep', () => {
    for (const category of DEFAULT_CATEGORIES) {
      if (!category.parentId) continue;
      const parent = byId.get(category.parentId);
      expect(category.hidden, category.id).toBe(true);
      expect(parent?.hidden, category.id).toBeFalsy();
      expect(parent?.parentId, category.id).toBeUndefined();
      expect(parent?.kind, category.id).toBe(category.kind);
    }
    expect(byId.get('exp.housing.utilities')?.parentId).toBe('exp.bills');
  });

  it('marks only real categories as catch-alls', () => {
    for (const id of CATCH_ALL_CATEGORY_IDS) expect(byId.has(id), id).toBe(true);
  });
});

describe('refreshing an existing household\'s built-in categories', () => {
  // As saved by earlier versions: older names, Utilities under Housing.
  const older: Category[] = [
    { id: 'exp.housing', name: 'Housing', kind: 'expense', builtIn: true },
    { id: 'exp.housing.utilities', name: 'Utilities', kind: 'expense', parentId: 'exp.housing', builtIn: true },
    { id: 'exp.personal', name: 'Personal', kind: 'expense', builtIn: true },
    { id: 'inc.employment', name: 'Employment Income', kind: 'income', builtIn: true },
    { id: 'custom.1', name: 'Our own', kind: 'expense', builtIn: false },
  ];

  it('updates names, grouping and visibility by id, adds missing built-ins and keeps the household\'s own', () => {
    const refreshed = refreshBuiltInCategories(older);
    const get = (id: string) => refreshed.find((c) => c.id === id);
    expect(get('exp.housing')?.name).toBe('Home');
    expect(get('exp.housing.utilities')?.parentId).toBe('exp.bills');
    expect(get('exp.personal')).toMatchObject({ name: 'Personal Care' });
    expect(get('exp.personal')?.hidden).toBeUndefined();
    expect(get('inc.employment')?.name).toBe('Paychecks');
    expect(get('custom.1')).toEqual(older[4]);
    for (const c of DEFAULT_CATEGORIES) expect(get(c.id), c.id).toBeDefined();
  });

  it('shows Personal Care to a household that has it hidden as earlier versions set it up, but not if they hid it themselves', () => {
    const asSaved: Category = { id: 'exp.personal', name: 'Personal Care', kind: 'expense', builtIn: true, hidden: true };
    const shown = refreshBuiltInCategories([...DEFAULT_CATEGORIES.filter((c) => c.id !== 'exp.personal'), asSaved]);
    expect(shown.find((c) => c.id === 'exp.personal')?.hidden).toBeUndefined();
    const theirs: Category = { ...asSaved, setByHousehold: { hidden: true } };
    const kept = refreshBuiltInCategories([...DEFAULT_CATEGORIES.filter((c) => c.id !== 'exp.personal'), theirs]);
    expect(kept.find((c) => c.id === 'exp.personal')).toMatchObject({ hidden: true, setByHousehold: { hidden: true } });
  });

  it('changes nothing when already current', () => {
    const current = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    expect(refreshBuiltInCategories(current)).toBe(current);
  });
});

describe('retiring Childcare & School, Kids & Family, Insurance and Taxes', () => {
  const withRetired: Category[] = [
    ...DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    { id: 'exp.childcare_school', name: 'Childcare & School', kind: 'expense', builtIn: true, prominent: true, hidden: true },
    { id: 'exp.kids', name: 'Kids & Family', kind: 'expense', builtIn: true, hidden: true },
    { id: 'exp.insurance', name: 'Home Insurance', kind: 'expense', builtIn: true, setByHousehold: { name: true, hidden: true } },
    { id: 'exp.taxes', name: 'Taxes', kind: 'expense', builtIn: true, hidden: true, icon: '🧾' },
  ];

  it('drops the ones nothing refers to', () => {
    const next = retireBuiltInCategories(withRetired, new Set(['exp.groceries']));
    expect(next).toEqual(DEFAULT_CATEGORIES);
  });

  it("keeps the ones with history as the household's own, with their id, name, visibility and icon", () => {
    const next = retireBuiltInCategories(withRetired, new Set(['exp.childcare_school', 'exp.insurance', 'exp.taxes']));
    const get = (id: string) => next.find((c) => c.id === id);
    expect(get('exp.childcare_school')).toEqual({ id: 'exp.childcare_school', name: 'Childcare & School', kind: 'expense', builtIn: false, hidden: true, icon: '🎒' });
    expect(get('exp.insurance')).toEqual({ id: 'exp.insurance', name: 'Home Insurance', kind: 'expense', builtIn: false, icon: '☂️' });
    expect(get('exp.taxes')?.icon).toBe('🧾');
    expect(get('exp.kids')).toBeUndefined();
    // The refresh on opening never brings them back as built-ins.
    expect(refreshBuiltInCategories(next).filter((c) => RETIRED_BUILT_IN_CATEGORIES.has(c.id)).every((c) => !c.builtIn)).toBe(true);
    expect(refreshBuiltInCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c }))).some((c) => RETIRED_BUILT_IN_CATEGORIES.has(c.id))).toBe(false);
  });

  it('keeps one a subcategory points to, and leaves a list without them as it is', () => {
    const child: Category = { id: 'own.x', name: 'Lessons', kind: 'expense', builtIn: false, parentId: 'exp.kids' };
    expect(retireBuiltInCategories([...withRetired, child], new Set()).find((c) => c.id === 'exp.kids')?.builtIn).toBe(false);
    const current = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    expect(retireBuiltInCategories(current, new Set())).toBe(current);
  });
});
