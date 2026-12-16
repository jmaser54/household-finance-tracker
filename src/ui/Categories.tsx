/**
 * "Categories": add the household's own, rename, choose an icon, and hide the
 * ones not in use (or show them again). Nothing here moves a transaction:
 * hidden categories keep everything already in them, and a category with any
 * history can't be deleted. Uncategorized and moves between accounts are
 * shown but locked.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { CATEGORY_ICONS, DEFAULT_ICON, iconEntry } from '../domain/icons';
import type { Category, Id } from '../domain/types';
import {
  addCategory,
  categoryUse,
  deleteCategory,
  isManageable,
  MAX_NAME_LENGTH,
  renameCategory,
  setCategoryHidden,
  setCategoryIcon,
  type CategoryProblem,
  type OwnKind,
} from '../review/categories';
import { newId } from '../import/ids';
import type { LedgerDocument } from '../storage/ledger';
import { lookFor, usualLook, type Look } from './categoryLook';
import type { SaveState } from './saveQueue';

const PROBLEM: Record<CategoryProblem, string> = {
  not_found: "This category couldn't be found.",
  system: "This category is part of how the app works, so it can't be changed.",
  folded: "This category is counted as part of another one, so it can't be changed on its own.",
  empty_name: 'Type a name.',
  too_long: `Keep the name to ${MAX_NAME_LENGTH} characters or fewer.`,
  same_name: 'There’s already a category with that name. Choose a different name.',
  same_name_hidden: 'A hidden category already has that name. You can show it again under “Hidden”.',
  unknown_icon: 'Choose one of the icons shown.',
  unchanged: 'Nothing has changed yet.',
  built_in: 'Built-in categories can be hidden, but not deleted.',
  has_history: 'This category has been used, so it can’t be deleted. You can hide it instead.',
};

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

      <AddCategory ledger={ledger} onAdded={(next, category) => done(next, `Added ${category.name}.`)} />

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
        {hidden.length === 0 ? (
          <p class="hint">Nothing is hidden. Categories you hide are listed here so you can show them again.</p>
        ) : (
          <>
            <p class="hint">
              Not offered when you choose a category. Anything already in them stays there and still counts in your totals.
            </p>
            <ul class="rules-list category-list">{hidden.map(row)}</ul>
          </>
        )}
      </section>
    </main>
  );
}

function AddCategory({ ledger, onAdded }: { ledger: LedgerDocument; onAdded: (ledger: LedgerDocument, category: Category) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OwnKind | ''>('');
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);

  const add = (e: Event) => {
    e.preventDefault();
    if (!kind) {
      setProblem(name.trim() ? 'Choose Spending or Money in.' : 'Type a name, and choose Spending or Money in.');
      return;
    }
    const result = addCategory(ledger, { name, kind, ...(icon !== undefined ? { icon } : {}) }, newId);
    if ('problem' in result) {
      setProblem(PROBLEM[result.problem]);
      return;
    }
    setName('');
    setKind('');
    setIcon(undefined);
    setProblem(null);
    onAdded(result.ledger, result.category);
  };

  const usual = kind ? usualIcon(DEFAULT_ICON[kind]) : usualIcon(DEFAULT_ICON.expense);
  return (
    <section class="rules-card" aria-labelledby="add-category-heading">
      <h3 id="add-category-heading">Add a category</h3>
      <form class="add-category" onSubmit={add}>
        <label class="detail-field">
          Name
          <input value={name} maxLength={MAX_NAME_LENGTH + 10} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <fieldset class="kind-choice">
          <legend>Type</legend>
          <label>
            <input type="radio" name="new-kind" checked={kind === 'expense'} onChange={() => setKind('expense')} /> Spending
          </label>
          <label>
            <input type="radio" name="new-kind" checked={kind === 'income'} onChange={() => setKind('income')} /> Money in
          </label>
        </fieldset>
        <IconPicker value={icon} usual={usual} onPick={setIcon} />
        {problem && (
          <p class="warning" role="alert">
            {problem}
          </p>
        )}
        <div>
          <button type="submit" class="primary-button">
            Add category
          </button>
        </div>
      </form>
      <p class="hint">A new category starts empty. Nothing already sorted moves into it.</p>
    </section>
  );
}

function usualIcon(icon: string): Look {
  return { icon, hue: iconEntry(icon)?.hue ?? 40 };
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
      <div class="category-row">
        <span class="category-chip" style={{ '--hue': String(look.hue) }}>
          <span aria-hidden="true">{look.icon}</span> {category.name}
        </span>
        <span class="rule-meta">
          {plural(count, 'transaction')}
          {!category.builtIn && ' · yours'}
        </span>
        {manageable ? (
          category.hidden ? (
            <span class="category-actions">
              <button
                type="button"
                class="secondary-button"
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
              <button type="button" class="link-button" aria-expanded={editing} onClick={() => onEdit(!editing)}>
                {editing ? 'Close' : 'Change'}
              </button>
            </span>
          ) : (
            <button type="button" class="link-button" aria-expanded={editing} onClick={() => onEdit(!editing)}>
              {editing ? 'Close' : 'Change'}
            </button>
          )
        ) : (
          <span class="rule-meta category-locked">
            <span aria-hidden="true">🔒</span> Always available
          </span>
        )}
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

/** A compact icon chooser: the current icon, and the app's small icon list on request. */
function IconPicker({ value, usual, onPick }: { value: string | undefined; usual: Look; onPick: (icon: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const current = iconEntry(value) ?? usual;
  const pick = (icon: string | undefined) => {
    onPick(icon);
    setOpen(false);
  };
  return (
    <div class="icon-picker">
      <span class="icon-picker-current">
        Icon{' '}
        <span class="category-chip" style={{ '--hue': String(current.hue) }} aria-hidden="true">
          {current.icon}
        </span>
        <button type="button" class="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Choose icon'}
        </button>
      </span>
      {open && (
        <div class="icon-grid" role="group" aria-label="Icons">
          <button
            type="button"
            class={`icon-option${value === undefined ? ' active' : ''}`}
            style={{ '--hue': String(usual.hue) }}
            aria-pressed={value === undefined}
            aria-label="Usual icon"
            title="Usual icon"
            onClick={() => pick(undefined)}
          >
            {usual.icon}
          </button>
          {CATEGORY_ICONS.filter((entry) => entry.icon !== usual.icon).map((entry) => (
            <button
              type="button"
              key={entry.icon}
              class={`icon-option${value === entry.icon ? ' active' : ''}`}
              style={{ '--hue': String(entry.hue) }}
              aria-pressed={value === entry.icon}
              aria-label={entry.label}
              title={entry.label}
              onClick={() => pick(entry.icon)}
            >
              {entry.icon}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
