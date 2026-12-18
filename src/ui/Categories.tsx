/**
 * "Categories": add the household's own, rename, choose an icon, and hide the
 * ones not in use (or show them again). Nothing here moves a transaction:
 * hidden categories keep everything already in them, and a category with any
 * history can't be deleted. Uncategorized and moves between accounts are
 * shown but locked.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Category, Id } from '../domain/types';
import { newId } from '../import/ids';
import {
  addCategory,
  categoryUse,
  deleteCategory,
  isManageable,
  MAX_NAME_LENGTH,
  renameCategory,
  setCategoryHidden,
  setCategoryIcon,
} from '../review/categories';
import type { LedgerDocument } from '../storage/ledger';
import { lookFor, usualLook } from './categoryLook';
import { CategoryKindSwitch } from './CategoryKind';
import { CATEGORY_PROBLEM as PROBLEM, CategoryForm, IconPicker } from './NewCategory';
import type { SaveState } from './saveQueue';

const KIND_LABEL: Record<Category['kind'], string> = {
  expense: 'Spending',
  income: 'Money in',
  transfer: 'Moved between your accounts',
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function CategoriesScreen({
  ledger,
  saveState,
  onChange,
  onHome,
  onLock,
}: {
  ledger: LedgerDocument;
  saveState: SaveState;
  onChange: (ledger: LedgerDocument) => void;
  onHome: () => void;
  onLock: () => void;
}) {
  const [editingId, setEditingId] = useState<Id | null>(null);
  const [notice, setNotice] = useState<{ text: string; problem?: true } | null>(null);
  useEffect(() => window.scrollTo(0, 0), []);

  // Subcategories never appear on their own: reports count them in their parent.
  const top = ledger.categories.filter((c) => c.parentId === undefined);
  const counts = useMemo(() => {
    const byId = new Map<Id, number>();
    for (const t of ledger.transactions) {
      const ids = new Set([t.classification.categoryId, ...(t.splits ?? []).map((s) => s.categoryId)]);
      for (const id of ids) byId.set(id, (byId.get(id) ?? 0) + 1);
    }
    return byId;
  }, [ledger.transactions]);
  const done = (next: LedgerDocument, message: string) => {
    onChange(next);
    setNotice({ text: message });
  };

  const row = (category: Category) => (
    <CategoryRow
      key={category.id}
      ledger={ledger}
      category={category}
      count={counts.get(category.id) ?? 0}
      editing={editingId === category.id}
      onEdit={(open) => {
        setEditingId(open ? category.id : null);
        setNotice(null);
      }}
      onDone={(next, message) => {
        setEditingId(null);
        done(next, message);
      }}
      onProblem={(text) => setNotice({ text, problem: true })}
    />
  );

  const hidden = top.filter((c) => c.hidden && isManageable(c));
  return (
    <main class="rules-screen categories-screen" data-screen="categories">
      <header class="screen-header">
        <button type="button" class="secondary-button" onClick={onHome}>
          ← Home
        </button>
        <h2>Categories</h2>
        <span class={`save-status save-${saveState}`} role="status">
          {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? '✓ Saved' : saveState === 'error' ? "Couldn't save — will try again" : ''}
        </span>
        <button type="button" class="lock-button" onClick={onLock}>
          <span aria-hidden="true">🔒</span> Lock
        </button>
      </header>

      <p class="rules-intro">
        Add your own categories, rename them, choose an icon, or hide the ones you don't use. Hiding only takes a category
        out of the lists you choose from: whatever is already in it stays there and still counts in your totals.
      </p>

      {notice && (
        <p class={notice.problem ? 'warning' : 'notice notice-success'} role={notice.problem ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <section class="rules-card" aria-labelledby="add-category-heading">
        <h3 id="add-category-heading">Add a category</h3>
        <CategoryForm
          id="add-category"
          submitLabel="Add category"
          onCreate={(input) => {
            const result = addCategory(ledger, input, newId);
            if ('problem' in result) return result.problem;
            done(result.ledger, `Added ${result.category.name}.`);
            return null;
          }}
        />
        <p class="hint">A new category starts empty. Nothing already sorted moves into it.</p>
      </section>

      {(['expense', 'income'] as const).map((kind) => (
        <section key={kind} class="rules-card" aria-labelledby={`categories-${kind}`}>
          <h3 id={`categories-${kind}`}>{KIND_LABEL[kind]}</h3>
          <ul class="rules-list category-list">{top.filter((c) => c.kind === kind && !c.hidden).map(row)}</ul>
        </section>
      ))}

      <section class="rules-card" aria-labelledby="categories-transfer">
        <h3 id="categories-transfer">{KIND_LABEL.transfer}</h3>
        <p class="hint">These are never counted as spending or money in, so they always stay as they are.</p>
        <ul class="rules-list category-list">{top.filter((c) => c.kind === 'transfer').map(row)}</ul>
      </section>

      <section class="rules-card rules-deleted" aria-labelledby="categories-hidden">
        <h3 id="categories-hidden">Hidden ({hidden.length})</h3>
        <p class="hint">
          {hidden.length === 0
            ? 'Nothing is hidden. Categories you hide are listed here so you can show them again.'
            : 'Not offered when you choose a category. What’s already in them stays there and still counts in your totals.'}
        </p>
        {hidden.length > 0 && <ul class="rules-list category-list">{hidden.map(row)}</ul>}
      </section>
    </main>
  );
}

function CategoryRow({
  ledger,
  category,
  count,
  editing,
  onEdit,
  onDone,
  onProblem,
}: {
  ledger: LedgerDocument;
  category: Category;
  count: number;
  editing: boolean;
  onEdit: (open: boolean) => void;
  onDone: (ledger: LedgerDocument, message: string) => void;
  onProblem: (message: string) => void;
}) {
  const look = lookFor(category);
  const manageable = isManageable(category);
  return (
    <li data-category={category.name}>
      <div class={`category-row${category.hidden ? ' category-row-hidden' : ''}`}>
        <span class="category-row-name">
          <span class="category-chip" style={{ '--hue': String(look.hue) }}>
            <span aria-hidden="true">{look.icon}</span> {category.name}
          </span>
          <span class="rule-meta">
            {plural(count, 'transaction')}
            {!category.builtIn && ' · yours'}
          </span>
        </span>
        <span class="category-actions">
          {!manageable ? (
            <span class="rule-meta category-locked">
              <span aria-hidden="true">🔒</span> Always available
            </span>
          ) : (
            <>
              {category.hidden && (
                <button
                  type="button"
                  class="small-button"
                  onClick={() => {
                    const result = setCategoryHidden(ledger, category.id, false);
                    if ('problem' in result) {
                      onProblem(
                        result.problem === 'same_name'
                          ? `${category.name} can’t be shown again while another category has the same name. Rename one of them first.`
                          : PROBLEM[result.problem],
                      );
                    } else onDone(result.ledger, `${category.name} is shown again.`);
                  }}
                >
                  Show again
                </button>
              )}
              <button type="button" class="link-button" aria-expanded={editing} onClick={() => onEdit(!editing)}>
                {editing ? 'Close' : 'Change'}
              </button>
            </>
          )}
        </span>
      </div>
      {editing && manageable && <CategoryEditor ledger={ledger} category={category} count={count} onDone={onDone} />}
    </li>
  );
}

function CategoryEditor({
  ledger,
  category,
  count,
  onDone,
}: {
  ledger: LedgerDocument;
  category: Category;
  count: number;
  onDone: (ledger: LedgerDocument, message: string) => void;
}) {
  const [name, setName] = useState(category.name);
  const [problem, setProblem] = useState<string | null>(null);
  const use = categoryUse(ledger, category.id);
  const deletable = !category.builtIn && use.transactions === 0 && use.rules === 0;

  const rename = (e: Event) => {
    e.preventDefault();
    const result = renameCategory(ledger, category.id, name);
    if ('problem' in result) setProblem(PROBLEM[result.problem]);
    else onDone(result.ledger, `Renamed to ${result.category.name}. Everything in it keeps its place.`);
  };
  const pickIcon = (icon: string | undefined) => {
    const result = setCategoryIcon(ledger, category.id, icon);
    if ('problem' in result) setProblem(result.problem === 'unchanged' ? null : PROBLEM[result.problem]);
    else onDone(result.ledger, `New icon for ${category.name}.`);
  };
  const hide = () => {
    const result = setCategoryHidden(ledger, category.id, true);
    if ('problem' in result) setProblem(PROBLEM[result.problem]);
    else onDone(result.ledger, `${category.name} is hidden. Its ${plural(count, 'transaction')} stay where they are.`);
  };
  const remove = () => {
    const result = deleteCategory(ledger, category.id);
    if ('problem' in result) setProblem(PROBLEM[result.problem]);
    else onDone(result.ledger, `Deleted ${category.name}.`);
  };

  return (
    <div class="category-editor">
      <form class="category-rename" onSubmit={rename}>
        <label class="detail-field">
          Name
          <input value={name} maxLength={MAX_NAME_LENGTH + 10} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <button type="submit" class="primary-button" disabled={name.trim() === category.name}>
          Save name
        </button>
      </form>
      <IconPicker value={category.icon} usual={usualLook(category)} onPick={pickIcon} />
      {problem && (
        <p class="warning" role="alert">
          {problem}
        </p>
      )}
      {!category.hidden && (
        <div class="category-hide">
          <button type="button" class="secondary-button" onClick={hide}>
            Hide {category.name}
          </button>
          <p class="hint">
            {count > 0
              ? `Its ${plural(count, 'transaction')} stay in ${category.name} and still count in your totals.`
              : 'You can show it again at any time.'}
            {use.activeRules > 0 &&
              ` ${plural(use.activeRules, 'rule')} still ${use.activeRules === 1 ? 'sorts' : 'sort'} new transactions into it; you can change ${use.activeRules === 1 ? 'it' : 'them'} under Category rules.`}
          </p>
        </div>
      )}
      <CategoryKindSwitch ledger={ledger} category={category} onDone={onDone} />
      {deletable && (
        <div class="category-hide">
          <button type="button" class="link-button danger-link" onClick={remove}>
            Delete {category.name}
          </button>
          <p class="hint">Nothing has used it yet, so it can be deleted.</p>
        </div>
      )}
    </div>
  );
}
