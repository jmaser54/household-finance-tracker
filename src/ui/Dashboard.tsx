/**
 * Home, once there are transactions: one calendar month at a glance. What
 * came in, what went out and what was left over; where it went and where it
 * came from; and whether the month is complete. Every bar opens, in place,
 * the transactions it counts, and from there the full list.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { IsoMonth } from '../domain/dates';
import { formatExact, formatRounded, sumCents } from '../domain/money';
import type { Category, Id } from '../domain/types';
import {
  availableMonths,
  categoryLines,
  comparisons,
  dashboardMonth,
  type Bar,
  type CategoryLine,
  type Comparison,
} from '../dashboard/month';
import { isReadyToSort } from '../review/edits';
import type { LedgerDocument } from '../storage/ledger';
import { lookFor } from './categoryLook';
import { monthLabel, monthName, rangeLabel } from './labels';
import './dashboard-expand.css';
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
  expanded,
  onExpand,
  onList,
  onStatements,
  notices,
}: {
  ledger: LedgerDocument;
  month: IsoMonth;
  onMonth: (month: IsoMonth) => void;
  /** The category shown expanded in place, if any. */
  expanded?: Id | undefined;
  /** Expands a category in place, or closes it (`null`). */
  onExpand?: (id: Id | null) => void;
  /**
   * Opens the transaction list with these filters (the rest are cleared),
   * and with `selectedId`'s side panel open, when given.
   */
  onList: (filters: Partial<Filters>, selectedId?: Id) => void;
  /** Statement PDFs dropped onto Home. */
  onStatements: (files: File[]) => void;
  notices?: ComponentChildren;
}) {
  const months = useMemo(() => availableMonths(ledger), [ledger]);
  const view = useMemo(() => dashboardMonth(ledger, month), [ledger, month]);
  const compared = useMemo(() => comparisons(ledger, month), [ledger, month]);
  const toSort = useMemo(
    () => ledger.transactions.filter((t) => t.postedDate.startsWith(month) && isReadyToSort(t)).length,
    [ledger, month],
  );
  const [dragging, setDragging] = useState(false);
  useEffect(() => window.scrollTo(0, 0), []);

  const { summary, coverage } = view;
  const position = months.indexOf(month);
  const name = monthName(month);
  const accountName = (id: Id) => ledger.accounts.find((a) => a.id === id)?.displayName ?? 'An account';
  const net = summary.netCashFlowCents;
  const barProps = { ledger, month, expanded, onExpand: onExpand ?? (() => {}), onList, accountName };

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
      {notices}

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

      {toSort > 0 && (
        <p class="to-sort-line">
          {toSort} {toSort === 1 ? 'transaction' : 'transactions'} in {name} {toSort === 1 ? 'needs' : 'need'} a category ·{' '}
          <button type="button" class="link-button" onClick={() => onList({ month, onlyToSort: true })}>
            Sort them
          </button>
        </p>
      )}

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
            kind="expense"
            what="spent"
            {...barProps}
          />
        )}
      </section>

      <section class="dash-card" aria-labelledby="came-heading">
        <h2 id="came-heading">Where it came from</h2>
        {view.income.length === 0 ? (
          <p class="hint">No money came in during {name}.</p>
        ) : (
          <BarList bars={view.income} kind="income" what="came in" {...barProps} />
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

/** More rows than this open with "Show all N". */
const FIRST_ROWS = 25;
const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Mar 4" */
const shortDay = (iso: string) => SHORT_DAY.format(new Date(`${iso}T12:00:00Z`));
/** "$12.50", or "−$20.00" for money back. */
const signed = (cents: number) => (cents < 0 ? `−${formatExact(-cents)}` : formatExact(cents));
const barId = (categoryId: Id) => `bar-${categoryId}`;
const panelId = (categoryId: Id) => `bar-panel-${categoryId}`;

function BarList({
  bars,
  kind,
  what,
  ledger,
  month,
  expanded,
  onExpand,
  onList,
  accountName,
}: {
  bars: Bar[];
  kind: 'income' | 'expense';
  what: string;
  ledger: LedgerDocument;
  month: IsoMonth;
  expanded: Id | undefined;
  onExpand: (id: Id | null) => void;
  onList: (filters: Partial<Filters>, selectedId?: Id) => void;
  accountName: (id: Id) => string;
}) {
  const largest = Math.max(...bars.map((b) => b.totalCents), 1);
  // When one row has "Sort these", every row keeps room for it, so the bars line up.
  const sortable = bars.some((b) => isUncategorized(b.categoryId));
  const view = kind === 'income' ? 'income' : 'spending';
  const close = (categoryId: Id) => {
    onExpand(null);
    document.getElementById(barId(categoryId))?.focus();
  };
  return (
    <ul class="dash-bars">
      {bars.map((bar) => {
        const look = lookFor(ledger.categories.find((c) => c.id === bar.categoryId));
        const loose = isUncategorized(bar.categoryId);
        const open = expanded === bar.categoryId;
        const width = `${(Math.max(0, bar.totalCents) / largest) * 100}%`;
        const list = (selectedId?: Id) => onList({ month, view, categoryId: bar.categoryId }, selectedId);
        return (
          <li key={bar.categoryId} class={`dash-bar-item${open ? ' dash-bar-open' : ''}`} style={{ '--hue': String(look.hue) }}>
            <div class={`dash-bar${loose ? ' dash-bar-loose' : ''}`}>
              <button
                type="button"
                id={barId(bar.categoryId)}
                class="dash-bar-button"
                aria-label={`${bar.name}: ${formatRounded(bar.totalCents)} ${what}, ${percent(bar.share)}. Show these transactions`}
                aria-expanded={open}
                aria-controls={panelId(bar.categoryId)}
                onClick={() => onExpand(open ? null : bar.categoryId)}
              >
                <span class="dash-bar-name">
                  <span aria-hidden="true">{look.icon}</span> {bar.name}
                </span>
                <span class="dash-bar-track" aria-hidden="true">
                  <span class="dash-bar-fill" style={{ width }} />
                </span>
                <span class="dash-bar-value">{formatRounded(bar.totalCents)}</span>
                <span class="dash-bar-share">{percent(bar.share)}</span>
                <span class="dash-bar-chevron" aria-hidden="true">
                  ▾
                </span>
              </button>
              {loose ? (
                <button type="button" class="link-button sort-these" onClick={() => list()}>
                  Sort these
                </button>
              ) : (
                sortable && <span class="sort-these" aria-hidden="true" />
              )}
            </div>
            {open && (
              <BarPanel
                key={bar.categoryId}
                id={panelId(bar.categoryId)}
                label={`${bar.name} in ${monthLabel(month)}`}
                lines={categoryLines(ledger, month, bar.categoryId, kind)}
                accountName={accountName}
                onRow={(transactionId) => list(transactionId)}
                onSeeAll={() => list()}
                onClose={() => close(bar.categoryId)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The transactions behind one bar, opened beneath it: exactly what each one
 * counted toward the bar (`categoryLines`), so the rows add up to it.
 */
function BarPanel({
  id,
  label,
  lines,
  accountName,
  onRow,
  onSeeAll,
  onClose,
}: {
  id: string;
  label: string;
  lines: CategoryLine[];
  accountName: (id: Id) => string;
  onRow: (transactionId: Id) => void;
  onSeeAll: () => void;
  onClose: () => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, FIRST_ROWS);
  const total = sumCents(lines.map((l) => l.amountCents));
  return (
    <section
      id={id}
      class="bar-panel"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <ul class="bar-panel-rows">
        {shown.map((line) => {
          const account = accountName(line.accountId);
          const notes = [line.isRefund ? 'refund' : '', line.isSplitPart ? `part of ${formatExact(line.wholeCents ?? 0)}` : '']
            .filter(Boolean)
            .join(', ');
          return (
            <li key={line.transactionId}>
              <button
                type="button"
                class="bar-panel-row"
                aria-label={`${shortDay(line.postedDate)}, ${line.merchant}, ${account}, ${signed(line.amountCents)}${notes ? ` (${notes})` : ''}. Open in Transactions`}
                onClick={() => onRow(line.transactionId)}
              >
                <span class="bar-panel-date">{shortDay(line.postedDate)}</span>
                <span class="bar-panel-name">
                  <span class="bar-panel-merchant">{line.merchant}</span>
                  <span class="bar-panel-account">{account}</span>
                </span>
                <span class="bar-panel-amount">
                  {line.isRefund && <span class="bar-panel-tag">refund</span>}
                  {line.isSplitPart && <span class="bar-panel-note">part of {formatExact(line.wholeCents ?? 0)}</span>}
                  <span class="bar-panel-value">{signed(line.amountCents)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {lines.length > FIRST_ROWS && (
        <button type="button" class="link-button bar-panel-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? `Show the first ${FIRST_ROWS}` : `Show all ${lines.length}`}
        </button>
      )}
      <div class="bar-panel-foot">
        <span class="bar-panel-total">
          {lines.length} {lines.length === 1 ? 'transaction' : 'transactions'} ·{' '}
          <span data-testid="bar-panel-total">{signed(total)}</span>
        </span>
        <button type="button" class="link-button" onClick={onSeeAll}>
          See all in Transactions ›
        </button>
        <button type="button" class="bar-panel-close" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
