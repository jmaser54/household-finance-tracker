/**
 * The one bar along the top of every screen of an open household that has
 * transactions: the app's name, the three main places (Home, Transactions,
 * Categories), and the everyday actions (add statements, backups, lock), with
 * the save status between them.
 */
import { useRef } from 'preact/hooks';
import type { SaveState } from './saveQueue';
import './appbar.css';

export type View = 'home' | 'transactions' | 'categories' | 'backups';

const TABS: readonly [Exclude<View, 'backups'>, string][] = [
  ['home', 'Home'],
  ['transactions', 'Transactions'],
  ['categories', 'Categories'],
];

const SAVE_TEXT: Record<SaveState, string> = {
  idle: '',
  saving: 'Saving…',
  saved: '✓ Saved',
  error: "Couldn't save — will try again",
};

export function AppBar({
  view,
  toSort,
  saveState,
  onView,
  onStatements,
  onLock,
}: {
  view: View;
  /** How many transactions are ready to sort; shown on the Transactions tab when there are any. */
  toSort: number;
  saveState: SaveState;
  onView: (view: View) => void;
  onStatements: (files: File[]) => void;
  onLock: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <header class="app-bar">
      <div class="app-brand">
        <span class="logo" aria-hidden="true">
          🏡
        </span>
        <h1>Our Household Money</h1>
      </div>
      <nav class="app-tabs" aria-label="Main">
        {TABS.map(([id, label]) => {
          const badge = id === 'transactions' && toSort > 0;
          return (
            <button
              key={id}
              type="button"
              class={`app-tab${view === id ? ' app-tab-active' : ''}`}
              aria-current={view === id ? 'page' : undefined}
              aria-label={badge ? `${label}, ${toSort} ready to sort` : undefined}
              onClick={() => onView(id)}
            >
              {label}
              {badge && (
                <span class="app-badge" aria-hidden="true">
                  {toSort}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div class="app-actions">
        <span class={`save-status save-${saveState}`} role="status">
          {SAVE_TEXT[saveState]}
        </span>
        <button type="button" class="app-action" onClick={() => input.current?.click()}>
          <span aria-hidden="true">＋</span> Add statements
        </button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          data-testid="statement-input"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            if (files.length) onStatements(files);
          }}
        />
        <button
          type="button"
          class={`app-action${view === 'backups' ? ' app-action-active' : ''}`}
          aria-current={view === 'backups' ? 'page' : undefined}
          onClick={() => onView('backups')}
        >
          Backups
        </button>
        <button type="button" class="lock-button" onClick={onLock}>
          <span aria-hidden="true">🔒</span> Lock
        </button>
      </div>
    </header>
  );
}

/** "Categories · Rules": the two halves of the Categories tab. */
export function PaneSwitch({
  pane,
  onPane,
}: {
  pane: 'categories' | 'rules';
  onPane: (pane: 'categories' | 'rules') => void;
}) {
  return (
    <nav class="pane-switch" aria-label="Categories or rules">
      {(['categories', 'rules'] as const).map((id) => (
        <button
          key={id}
          type="button"
          class={`pane-option${pane === id ? ' pane-option-active' : ''}`}
          aria-pressed={pane === id}
          onClick={() => onPane(id)}
        >
          {id === 'categories' ? 'Categories' : 'Rules'}
        </button>
      ))}
    </nav>
  );
}
