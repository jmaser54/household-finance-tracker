/**
 * "Your transactions": every imported transaction in one list, with one
 * search box, three simple filters and a "ready to sort" toggle. Clicking a
 * transaction opens a side panel to pick its category, rename it or add a
 * note. Every change is applied at once and saved in the background.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { summarize } from '../domain/calculations';
import { monthRange } from '../domain/dates';
import { formatExact } from '../domain/money';
import type { Category, Id, Transaction } from '../domain/types';
import { newId } from '../import/ids';
import { isReadyToSort, looksRight, othersLike, setCategory, setName, setNote } from '../review/edits';
import type { LedgerDocument } from '../storage/ledger';
import { addCategory, type CategoryProblem, type OwnKind } from '../review/categories';
import { lookFor, shownCategory } from './categoryLook';
import { NewCategoryDialog, type NewCategoryInput } from './NewCategory';
import { monthLabel } from './labels';
import type { SaveState } from './saveQueue';

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (iso: string) => DAY_FORMAT.format(new Date(`${iso}T12:00:00Z`));
const signedAmount = (cents: number) => `${cents > 0 ? '+' : ''}${formatExact(cents)}`;
const VIEW_LABEL: Record<Exclude<ListView, ''>, string> = {
  spending: 'Spending only',
  income: 'Money in only',
  moved: 'Moved between your accounts',
};

/**
 * `view` narrows the list to what the dashboard counted: the spending or
 * money coming in behind its totals (by category when one is chosen), or the
 * moves between the household's own accounts that the totals leave out.
 */
export type ListView = '' | 'spending' | 'income' | 'moved';

export interface Filters {
  search: string;
  month: string;
  categoryId: string;
  accountId: string;
  onlyToSort: boolean;
  view: ListView;
}
export const NO_FILTERS: Filters = { search: '', month: '', categoryId: '', accountId: '', onlyToSort: false, view: '' };

const ALL_TIME = { start: '0000-01-01', end: '9999-12-31' };

/**
 * The transactions behind a dashboard number, and its total in cents, from
 * the same `summarize()` the dashboard uses, so the list always matches it.
 */
export function viewTotal(ledger: LedgerDocument, filters: Pick<Filters, 'month' | 'categoryId' | 'view'>): { ids: Set<Id>; totalCents: number } {
  const summary = summarize(ledger.transactions, ledger.categories, filters.month ? monthRange(filters.month) : ALL_TIME);
  if (filters.view === 'moved') return { ids: new Set(summary.excludedTransactionIds), totalCents: 0 };
  const buckets = (filters.view === 'income' ? summary.incomeByCategory : summary.expenseByCategory).filter(
    (b) => !filters.categoryId || b.categoryId === filters.categoryId,
  );
  return {
    ids: new Set(buckets.flatMap((b) => b.transactionIds)),
    totalCents: buckets.reduce((sum, b) => sum + b.totalCents, 0),
  };
}

/** Whether a transaction matches the search box: its name, the statement's text, its note, or its amount. */
export function matchesSearch(t: Transaction, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const text = [t.merchant, t.originalDescription, t.note ?? ''].join(' ').toLowerCase();
  if (text.includes(q)) return true;
  const amount = q.replace(/[$,\s+-]/g, '');
  return /^\d+(\.\d{0,2})?$/.test(amount) && (Math.abs(t.amountCents) / 100).toFixed(2).startsWith(amount);
}

export function filterTransactions(ledger: LedgerDocument, filters: Filters): Transaction[] {
  // In a view, the category is the one summarize() counted it under (a split counts in each of its categories).
  const inView = filters.view ? viewTotal(ledger, filters).ids : null;
  return ledger.transactions
    .filter((t) => {
      if (filters.month && !t.postedDate.startsWith(filters.month)) return false;
      if (filters.accountId && t.accountId !== filters.accountId) return false;
      if (inView && !inView.has(t.id)) return false;
      if (!inView && filters.categoryId && shownCategory(ledger.categories, t.classification.categoryId)?.id !== filters.categoryId) return false;
      if (filters.onlyToSort && !isReadyToSort(t)) return false;
      return matchesSearch(t, filters.search);
    })
    .sort((a, b) => b.postedDate.localeCompare(a.postedDate) || a.id.localeCompare(b.id));
}

/** The line above a dashboard drilldown, matching the number it came from. Omitted once the list is narrowed further. */
function totalLine(ledger: LedgerDocument, filters: Filters, count: number): string | null {
  if (!filters.view || filters.search.trim() || filters.accountId || filters.onlyToSort) return null;
  const when = filters.month ? monthLabel(filters.month) : 'all months';
  if (filters.view === 'moved') {
    return `${count} ${count === 1 ? 'move' : 'moves'} between your accounts in ${when}. These aren't counted as spending or money coming in.`;
  }
  const { totalCents } = viewTotal(ledger, filters);
  const name = filters.categoryId
    ? (ledger.categories.find((c) => c.id === filters.categoryId)?.name ?? 'Uncategorized')
    : filters.view === 'spending'
      ? 'All spending'
      : 'All money in';
  return `${name}, ${when}: ${formatExact(totalCents)} ${filters.view === 'spending' ? 'spent' : 'came in'}`;
}

export function CategoryChip({ category, movement }: { category: Category | undefined; movement: boolean }) {
  const look = lookFor(category);
  return (
    <span class={`category-chip${movement ? ' category-chip-quiet' : ''}`} style={{ '--hue': String(look.hue) }}>
      <span aria-hidden="true">{look.icon}</span> {movement ? 'Moved between your accounts' : (category?.name ?? 'Uncategorized')}
    </span>
  );
}

/**
 * Keeps `--pinned-height` on `host` equal to the pinned bar's height, so
 * headings and the side panel can pin just below it however the bar wraps.
 */
export function usePinnedHeight(host: { current: HTMLElement | null }, bar: { current: HTMLElement | null }) {
  useEffect(() => {
    const el = bar.current;
    if (!el || !host.current) return;
    const update = () => host.current?.style.setProperty('--pinned-height', `${el.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [host, bar]);
}

export function TransactionsScreen({
  ledger,
  saveState,
  onChange,
  onHome,
  onLock,
  initialFilters = NO_FILTERS,
}: {
  ledger: LedgerDocument;
  saveState: SaveState;
  onChange: (ledger: LedgerDocument) => void;
  onHome: () => void;
  onLock: () => void;
  initialFilters?: Filters;
}) {
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  // Picking a row starts the panel afresh, at its top. When sorting opens the
  // next one waiting, the same panel stays, scrolled where it was.
  const [opened, setOpened] = useState(0);
  const open = (id: Id) => {
    if (id === selectedId) return;
    setSelectedId(id);
    setOpened((n) => n + 1);
  };
  const shown = useMemo(() => filterTransactions(ledger, filters), [ledger, filters]);
  const toSort = useMemo(() => ledger.transactions.filter(isReadyToSort).length, [ledger]);
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a]));
  const months = useMemo(
    () => [...new Set(ledger.transactions.map((t) => t.postedDate.slice(0, 7)))].sort().reverse(),
    [ledger],
  );
  const pickable = ledger.categories.filter((c) => !c.hidden);
  // Hidden categories stay findable while anything is in them.
  const filterable = useMemo(() => {
    const used = new Set(ledger.transactions.map((t) => shownCategory(ledger.categories, t.classification.categoryId)?.id));
    return ledger.categories.filter((c) => c.parentId === undefined && (!c.hidden || used.has(c.id) || c.id === filters.categoryId));
  }, [ledger, filters.categoryId]);
  const selected = ledger.transactions.find((t) => t.id === selectedId) ?? null;
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const total = useMemo(() => totalLine(ledger, filters, shown.length), [ledger, filters, shown.length]);
  // Edits start from the latest ledger, including one made a moment ago that
  // hasn't been drawn yet, so quick edits (a name, then a note) never undo each other.
  const latest = useRef(ledger);
  latest.current = ledger;
  const edit = (change: (ledger: LedgerDocument) => LedgerDocument) => {
    const next = change(latest.current);
    latest.current = next;
    onChange(next);
    return next;
  };
  const screen = useRef<HTMLElement>(null);
  const pinned = useRef<HTMLDivElement>(null);
  usePinnedHeight(screen, pinned);
  // Open at the top, not wherever the previous screen was scrolled to.
  useEffect(() => window.scrollTo(0, 0), []);

  // Day headings over a list that is already newest first.
  const groups: { day: string; items: Transaction[] }[] = [];
  for (const t of shown) {
    const last = groups[groups.length - 1];
    if (last?.day === t.postedDate) last.items.push(t);
    else groups.push({ day: t.postedDate, items: [t] });
  }

  /** Adds a category from the panel's "+ New category", on top of the latest ledger. */
  const createCategory = (input: NewCategoryInput): Category | CategoryProblem => {
    const result = addCategory(latest.current, input, newId);
    if ('problem' in result) return result.problem;
    edit(() => result.ledger);
    return result.category;
  };

  /** After a category is chosen while sorting, the next one waiting opens by itself. */
  const chooseCategory = (categoryId: Id, alsoOthers: boolean) => {
    if (!selected) return;
    const position = shown.findIndex((t) => t.id === selected.id);
    const next = edit((l) => setCategory(l, selected.id, categoryId, { now: new Date(), newId, alsoOthers }).ledger);
    // While sorting (or working through Uncategorized), the next one waiting opens by itself.
    if (filters.onlyToSort || filters.categoryId.endsWith('uncategorized')) {
      const remaining = filterTransactions(next, filters);
      setSelectedId(remaining[Math.min(position, remaining.length - 1)]?.id ?? null);
    }
  };

  return (
    <main class="transactions-screen" data-screen="transactions" ref={screen}>
      {/* The title row and the filters stay pinned; day headings pin just below them. */}
      <div class="pinned-top" ref={pinned}>
      <header class="screen-header">
        <button type="button" class="secondary-button" onClick={onHome}>
          ← Home
        </button>
        <h2>Your transactions</h2>
        <span class={`save-status save-${saveState}`} role="status">
          {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? '✓ Saved' : saveState === 'error' ? "Couldn't save — will try again" : ''}
        </span>
        <button type="button" class="lock-button" onClick={onLock}>
          <span aria-hidden="true">🔒</span> Lock
        </button>
      </header>

      <section class="filters" aria-label="Find transactions">
        <label class="search">
          <input
            type="search"
            aria-label="Search"
            placeholder="Search names or amounts"
            value={filters.search}
            onInput={(e) => set({ search: e.currentTarget.value })}
          />
        </label>
        <label>
          <select aria-label="Month" value={filters.month} onChange={(e) => set({ month: e.currentTarget.value })}>
            <option value="">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <select aria-label="Category" value={filters.categoryId} onChange={(e) => set({ categoryId: e.currentTarget.value })}>
            <option value="">All categories</option>
            {filterable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.kind === 'income' && c.id === 'inc.uncategorized' ? 'Uncategorized money in' : c.name}
                {c.hidden ? ' (hidden)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          <select aria-label="Account" value={filters.accountId} onChange={(e) => set({ accountId: e.currentTarget.value })}>
            <option value="">All accounts</option>
            {ledger.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          class={`toggle-chip${filters.onlyToSort ? ' toggle-chip-on' : ''}`}
          aria-pressed={filters.onlyToSort}
          onClick={() => set({ onlyToSort: !filters.onlyToSort })}
        >
          Only ready to sort <span class="count-badge">{toSort}</span>
        </button>
        {filters.view && (
          <button
            type="button"
            class="toggle-chip toggle-chip-on"
            aria-label={`${VIEW_LABEL[filters.view]}: show everything instead`}
            onClick={() => set({ view: '' })}
          >
            {VIEW_LABEL[filters.view]} <span aria-hidden="true">×</span>
          </button>
        )}
      </section>
      </div>

      <div class={`transactions-body${selected ? ' with-panel' : ''}`}>
        <section class="transaction-list" aria-label="Transactions">
          {total && <p class="view-total" data-testid="view-total">{total}</p>}
          {shown.length === 0 &&
            (filters.onlyToSort && toSort === 0 ? (
              <p class="empty-state">
                <span aria-hidden="true">⚾</span> All sorted — nice work!
              </p>
            ) : (
              <p class="empty-state">Nothing matches. Try a different search or filter.</p>
            ))}
          {groups.map((group) => (
            <div class="day-group" key={group.day}>
              <h3 class="day-heading">{dayLabel(group.day)}</h3>
              <ul>
                {group.items.map((t) => {
                  const movement = t.kind === 'transfer' || t.kind === 'card_payment';
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        class={`transaction-row${t.id === selectedId ? ' selected' : ''}${movement ? ' movement' : ''}`}
                        data-transaction-id={t.id}
                        onClick={() => open(t.id)}
                      >
                        <span class="row-name">
                          {t.merchant}
                          <span class="row-account">{accounts.get(t.accountId)?.displayName}</span>
                        </span>
                        <CategoryChip category={shownCategory(ledger.categories, t.classification.categoryId)} movement={movement} />
                        {isReadyToSort(t) && <span class="sort-dot" title="Ready to sort" aria-label="Ready to sort" />}
                        <span class={`row-amount${t.amountCents > 0 ? ' money-in' : ''}`}>{signedAmount(t.amountCents)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>

        {selected && (
          <DetailPanel
            key={opened}
            ledger={ledger}
            transaction={selected}
            categories={pickable}
            accountName={accounts.get(selected.accountId)?.displayName ?? ''}
            onClose={() => setSelectedId(null)}
            onChooseCategory={chooseCategory}
            onCreateCategory={createCategory}
            onEdit={edit}
          />
        )}
      </div>
    </main>
  );
}

type DetailProps = {
  ledger: LedgerDocument;
  transaction: Transaction;
  categories: Category[];
  accountName: string;
  onClose: () => void;
  onChooseCategory: (categoryId: Id, alsoOthers: boolean) => void;
  onCreateCategory: (input: NewCategoryInput) => Category | CategoryProblem;
  onEdit: (change: (ledger: LedgerDocument) => LedgerDocument) => void;
};

/**
 * The side panel. It stays in place while the next transaction opens in it
 * (when sorting, each choice opens the next one waiting), so the category
 * list keeps its scroll position. Rebuilding it, or even just its contents,
 * would empty it for a moment and send it back to the top.
 */
function DetailPanel(props: DetailProps) {
  const { onClose } = props;
  const panel = useRef<HTMLElement>(null);

  // Focus moves to the panel once, when it opens. `onClose` is a new function on
  // every render of the list (each keystroke in the search, each save), so the
  // effect must not depend on it: re-running it pulled focus out of whatever
  // field the person was typing in. The Escape handler reads the latest one.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside class="detail-panel" aria-label="Transaction details" tabIndex={-1} ref={panel}>
      <button type="button" class="close-button" aria-label="Close" onClick={onClose}>
        ×
      </button>
      <DetailContent {...props} />
    </aside>
  );
}

interface Draft {
  id: Id;
  name: string;
  note: string;
  alsoOthers: boolean;
  message: string | null;
  newKind: OwnKind | null;
}
const freshDraft = (t: Transaction): Draft => ({ id: t.id, name: t.merchant, note: t.note ?? '', alsoOthers: false, message: null, newKind: null });

function DetailContent({
  ledger,
  transaction: t,
  categories,
  accountName,
  onChooseCategory,
  onCreateCategory,
  onEdit,
}: DetailProps) {
  // What's being typed or ticked belongs to one transaction. When the next one
  // opens in this panel it starts fresh, worked out here as it is drawn rather
  // than by rebuilding the panel, which would lose its scroll position.
  const [stored, setStored] = useState(() => freshDraft(t));
  const { name, note, alsoOthers, message, newKind } = stored.id === t.id ? stored : freshDraft(t);
  const update = (patch: Partial<Draft>) => setStored((s) => ({ ...(s.id === t.id ? s : freshDraft(t)), ...patch }));
  const setAlsoOthers = (alsoOthers: boolean) => update({ alsoOthers });
  const setNameInput = (name: string) => update({ name });
  const setNoteInput = (note: string) => update({ note });
  const setMessage = (message: string | null) => update({ message });
  const setNewKind = (newKind: OwnKind | null) => update({ newKind });
  const others = othersLike(ledger, t.id).length;
  const current = shownCategory(ledger.categories, t.classification.categoryId);
  const movement = t.kind === 'transfer' || t.kind === 'card_payment';
  const rule = t.classification.source === 'rule' ? ledger.rules.find((r) => r.id === t.classification.ruleId) : undefined;

  const choose = (category: Category) => {
    const wasMovement = movement;
    onChooseCategory(category.id, alsoOthers && others > 0);
    if (wasMovement && category.kind !== 'transfer') setMessage(`This now counts as ${category.kind === 'income' ? 'money in' : 'spending'}.`);
    else if (!wasMovement && category.kind === 'transfer') setMessage("This no longer counts as spending or money in.");
    else setMessage(null);
  };

  // A category added here is chosen for this transaction straight away,
  // exactly as if its button had been clicked (with "also" as ticked).
  const create = (input: NewCategoryInput) => {
    const created = onCreateCategory(input);
    if (typeof created === 'string') return created;
    choose(created);
    return null;
  };

  const section = (title: string, list: Category[], kind?: OwnKind) => (
    <div class="category-section">
      <h4>{title}</h4>
      <div class="category-grid">
        {list.map((c) => {
          const look = lookFor(c);
          const active = current?.id === c.id;
          return (
            <button
              type="button"
              key={c.id}
              class={`category-button${active ? ' active' : ''}`}
              style={{ '--hue': String(look.hue) }}
              aria-pressed={active}
              onClick={() => choose(c)}
            >
              <span class="category-icon" aria-hidden="true">
                {look.icon}
              </span>
              {c.name}
            </button>
          );
        })}
        {kind && (
          <button type="button" class="category-button category-new" onClick={() => setNewKind(kind)}>
            <span class="category-icon" aria-hidden="true">
              ＋
            </span>
            New category
          </button>
        )}
      </div>
    </div>
  );

  const flagged = t.needsReview && current && !current.id.endsWith('uncategorized');

  return (
    <>
      <p class={`detail-amount${t.amountCents > 0 ? ' money-in' : ''}`}>{signedAmount(t.amountCents)}</p>
      <p class="detail-meta">
        {dayLabel(t.postedDate)} · {accountName}
      </p>

      <label class="detail-field">
        Name
        <input
          value={name}
          onInput={(e) => {
            const value = e.currentTarget.value;
            setNameInput(value);
            if (value.trim() && value.trim() !== t.merchant) onEdit((l) => setName(l, t.id, value));
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <p class="original-text">
        From your statement: <code>{t.originalDescription}</code>
      </p>
      {rule && (
        <p class="hint rule-note">
          Sorted by your rule for {rule.match.mode === 'contains' ? 'statements that say ' : ''}“{rule.match.text}”{rule.deletedAt ? ' (since deleted)' : ''}. Rules are listed under Category
          rules on the home screen.
        </p>
      )}

      {flagged && (
        <div class="check-this">
          <p>
            <strong>Is {current!.name} right?</strong> {t.classification.reasons[0] ?? ''}
          </p>
          <button type="button" class="primary-button" onClick={() => onEdit((l) => looksRight(l, t.id))}>
            Looks right
          </button>
        </div>
      )}

      {others > 0 && (
        <label class="checkbox also-others">
          <input type="checkbox" checked={alsoOthers} onChange={(e) => setAlsoOthers(e.currentTarget.checked)} />
          Also use my choice for the {others} other "{t.merchant}" {others === 1 ? 'transaction' : 'transactions'}, and
          future ones
        </label>
      )}
      {others > 0 && (
        <p class="hint also-hint">
          {alsoOthers
            ? 'Your choice will be saved as a rule. You can review, change or delete it under Category rules.'
            : 'Unticked, your choice changes only this transaction and saves no rule.'}
        </p>
      )}

      {t.amountCents < 0 ? (
        <>
          {section('Spending', categories.filter((c) => c.kind === 'expense'), 'expense')}
          {section('Money in', categories.filter((c) => c.kind === 'income'), 'income')}
        </>
      ) : (
        <>
          {section('Money in', categories.filter((c) => c.kind === 'income'), 'income')}
          {section('Spending (a refund or return)', categories.filter((c) => c.kind === 'expense'), 'expense')}
        </>
      )}
      {section('Moved between your accounts', categories.filter((c) => c.kind === 'transfer'))}
      {newKind && <NewCategoryDialog initialKind={newKind} onCreate={create} onClose={() => setNewKind(null)} />}
      {message && (
        <p class="hint" role="status">
          {message}
        </p>
      )}

      <label class="detail-field">
        Note
        <textarea
          rows={2}
          value={note}
          placeholder="Add a note (optional)"
          onInput={(e) => {
            const value = e.currentTarget.value;
            setNoteInput(value);
            if (value.trim() !== (t.note ?? '')) onEdit((l) => setNote(l, t.id, value));
          }}
        />
      </label>
    </>
  );
}
