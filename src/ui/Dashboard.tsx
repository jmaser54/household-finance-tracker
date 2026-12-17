/**
 * Home, once there are transactions: one calendar month at a glance. What
 * came in, what went out and what was left over; where it went and where it
 * came from; and whether the month is complete. Every number opens the list
 * of transactions behind it.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { IsoMonth } from '../domain/dates';
import { formatRounded } from '../domain/money';
import type { Category, Id } from '../domain/types';
import { availableMonths, comparisons, dashboardMonth, type Bar, type Comparison } from '../dashboard/month';
import { isReadyToSort } from '../review/edits';
import type { LedgerDocument } from '../storage/ledger';
import { BackupCard } from './Backup';
import { lookFor } from './categoryLook';
import { Header } from './Header';
import { monthLabel, monthName, rangeLabel } from './labels';
import type { Filters } from './Transactions';

const percent = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);
const isUncategorized = (id: Id) => id.endsWith('uncategorized');

/** "You spent $140 less than in February." / "…than last March." */
function comparisonLine(c: Comparison): string {
  const when = c.kind === 'month' ? `in ${monthName(c.against)}` : `last ${monthName(c.against)}`;
  const dollars = formatRounded(Math.abs(c.differenceCents));
  if (dollars === '$0') return `You spent about the same as ${when}.`;
  return `You spent ${dollars} ${c.differenceCents > 0 ? 'more' : 'less'} than ${when}.`;
}

export function Dashboard({
  ledger,
  month,
  onMonth,
  onList,
  onStatements,
  onRules,
  onCategories,
  onLock,
  notices,
  backups,
}: {
  ledger: LedgerDocument;
  month: IsoMonth;
  onMonth: (month: IsoMonth) => void;
  /** Opens the transaction list with these filters; the rest are cleared. */
  onList: (filters: Partial<Filters>) => void;
  onStatements: (files: File[]) => void;
  onRules: () => void;
  onCategories: () => void;
  onLock: () => void;
  notices?: ComponentChildren;
  backups: Parameters<typeof BackupCard>[0];
}) {
  const months = useMemo(() => availableMonths(ledger), [ledger]);
  const view = useMemo(() => dashboardMonth(ledger, month), [ledger, month]);
  const compared = useMemo(() => comparisons(ledger, month), [ledger, month]);
  const toSort = useMemo(() => ledger.transactions.filter(isReadyToSort).length, [ledger]);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [showBackups, setShowBackups] = useState(false);
  useEffect(() => window.scrollTo(0, 0), []);

  const { summary, coverage } = view;
  const position = months.indexOf(month);
  const name = monthName(month);
  const accountName = (id: Id) => ledger.accounts.find((a) => a.id === id)?.displayName ?? 'An account';
  const net = summary.netCashFlowCents;

  return (
    <main
      class={`dashboard${dragging ? ' dashboard-dragging' : ''}`}
      data-screen="dashboard"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length) onStatements(files);
      }}
    >
      <Header
        compact
        actions={
          <button type="button" class="lock-button" onClick={onLock}>
            <span aria-hidden="true">🔒</span> Lock
          </button>
        }
      >
        {notices}
      </Header>

      <nav class="month-bar" aria-label="Choose a month">
        <button
          type="button"
          class="month-step"
          aria-label="Previous month"
          disabled={position <= 0}
          onClick={() => onMonth(months[position - 1]!)}
        >
          <Chevron points="15 5 8 12 15 19" />
        </button>
        <label class="month-pick">
          <span class="visually-hidden">Month</span>
          <select aria-label="Month" value={month} onChange={(e) => onMonth(e.currentTarget.value)}>
            {[...months].reverse().map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          class="month-step"
          aria-label="Next month"
          disabled={position === -1 || position >= months.length - 1}
          onClick={() => onMonth(months[position + 1]!)}
        >
          <Chevron points="9 5 16 12 9 19" />
        </button>
        {coverage.complete ? (
          <span class="coverage-badge coverage-complete" data-testid="coverage-badge">
            ✓ Complete month
          </span>
        ) : (
          <CoverageWarning key={month}>
            {coverage.accountIds.length === 0 ? (
              <p>No statement covers {name} yet, so these totals only include what's been added.</p>
            ) : (
              <>
                <p>Some days of {name} aren't covered by a statement yet, so these totals may be missing transactions.</p>
                <ul>
                  {coverage.gaps.map((gap) => (
                    <li key={gap.accountId}>
                      {accountName(gap.accountId)}: {gap.missing.map(rangeLabel).join(', ')}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CoverageWarning>
        )}
      </nav>

      <section class="month-score" aria-label={`${monthLabel(month)} at a glance`}>
        <div class="score-tile score-in">
          <span class="score-tile-label">Came in</span>
          <span class="score-tile-value" data-testid="came-in">
            {formatRounded(summary.incomeCents)}
          </span>
        </div>
        <div class="score-tile score-out">
          <span class="score-tile-label">Went out</span>
          <span class="score-tile-value" data-testid="went-out">
            {formatRounded(summary.expenseCents)}
          </span>
        </div>
        <div class={`score-tile ${net < 0 ? 'score-short' : 'score-left'}`}>
          <span class="score-tile-label">Left over</span>
          <span class="score-tile-value" data-testid="left-over">
            {net < 0 ? `Spent ${formatRounded(-net)} more than came in` : formatRounded(net)}
          </span>
        </div>
      </section>

      {compared.length > 0 && (
        <ul class="comparisons" aria-label="Compared with other months">
          {compared.map((c) => (
            <li key={c.kind}>{comparisonLine(c)}</li>
          ))}
        </ul>
      )}

      <section class="dash-card" aria-labelledby="went-heading">
        <h2 id="went-heading">Where it went</h2>
        {view.spending.length === 0 ? (
          <p class="hint">No spending in {name}.</p>
        ) : (
          <BarList
            bars={view.spending}
            categories={ledger.categories}
            onOpen={(categoryId) => onList({ month, view: 'spending', categoryId })}
            what="spent"
          />
        )}
      </section>

      <section class="dash-card" aria-labelledby="came-heading">
        <h2 id="came-heading">Where it came from</h2>
        {view.income.length === 0 ? (
          <p class="hint">No money came in during {name}.</p>
        ) : (
          <BarList bars={view.income} categories={ledger.categories} onOpen={(categoryId) => onList({ month, view: 'income', categoryId })} what="came in" />
        )}
      </section>

      {view.movedIds.length > 0 && (
        <button type="button" class="moved-line" onClick={() => onList({ month, view: 'moved' })}>
          <span aria-hidden="true">🔁</span>
          <span>
            {view.movedIds.length} {view.movedIds.length === 1 ? 'move' : 'moves'} between your accounts
            <span class="moved-hint"> — not counted as money in or out</span>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      )}

      <footer class="dash-footer">
        <button type="button" class={toSort ? 'primary-button' : 'secondary-button'} onClick={() => onList({ onlyToSort: true })}>
          {toSort} ready to sort
        </button>
        <button type="button" class="secondary-button" onClick={() => onList({})}>
          All transactions
        </button>
        <button type="button" class="secondary-button" onClick={() => input.current?.click()}>
          Add statements…
        </button>
        <button type="button" class="secondary-button" onClick={onCategories}>
          Categories
        </button>
        <button type="button" class="secondary-button" onClick={onRules}>
          Category rules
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
          class="secondary-button"
          aria-expanded={showBackups}
          onClick={() => setShowBackups((shown) => !shown)}
        >
          Backups
        </button>
      </footer>
      {showBackups && <BackupCard {...backups} />}
    </main>
  );
}

/** A bold arrow for the month buttons: the text arrows were too thin to notice. */
function Chevron({ points }: { points: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <polyline points={points} fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/**
 * "Not a complete month": a small badge by the month that opens, on request,
 * why (which accounts are missing which days). It starts closed for each month.
 */
function CoverageWarning({ children }: { children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  // Before the first paint, so Escape or a click elsewhere closes it at once.
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onPointer = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);
  return (
    <span class="coverage-wrap" ref={wrap}>
      <button
        type="button"
        class="coverage-badge coverage-warn"
        data-testid="coverage-badge"
        aria-expanded={open}
        aria-controls="coverage-details"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">⚠️</span> Not a complete month
      </button>
      {open && (
        <section id="coverage-details" class="coverage-note coverage-pop" aria-label="Why this month isn't complete">
          {children}
        </section>
      )}
    </span>
  );
}

function BarList({
  bars,
  categories,
  onOpen,
  what,
}: {
  bars: Bar[];
  categories: readonly Category[];
  onOpen: (categoryId: Id) => void;
  what: string;
}) {
  const largest = Math.max(...bars.map((b) => b.totalCents), 1);
  // When one row has "Sort these", every row keeps room for it, so the bars line up.
  const sortable = bars.some((b) => isUncategorized(b.categoryId));
  return (
    <ul class="dash-bars">
      {bars.map((bar) => {
        const look = lookFor(categories.find((c) => c.id === bar.categoryId));
        const loose = isUncategorized(bar.categoryId);
        const width = `${(Math.max(0, bar.totalCents) / largest) * 100}%`;
        return (
          <li key={bar.categoryId} class={`dash-bar${loose ? ' dash-bar-loose' : ''}`} style={{ '--hue': String(look.hue) }}>
            <button
              type="button"
              class="dash-bar-button"
              aria-label={`${bar.name}: ${formatRounded(bar.totalCents)} ${what}, ${percent(bar.share)}. Show these transactions`}
              onClick={() => onOpen(bar.categoryId)}
            >
              <span class="dash-bar-name">
                <span aria-hidden="true">{look.icon}</span> {bar.name}
              </span>
              <span class="dash-bar-track" aria-hidden="true">
                <span class="dash-bar-fill" style={{ width }} />
              </span>
              <span class="dash-bar-value">{formatRounded(bar.totalCents)}</span>
              <span class="dash-bar-share">{percent(bar.share)}</span>
            </button>
            {loose ? (
              <button type="button" class="link-button sort-these" onClick={() => onOpen(bar.categoryId)}>
                Sort these
              </button>
            ) : (
              sortable && <span class="sort-these" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ul>
  );
}
