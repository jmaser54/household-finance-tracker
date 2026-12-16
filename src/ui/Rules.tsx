/**
 * "Category rules": the rules saved when the person ticks "Also use my
 * choice…", what each one does, and what it has sorted. Editing, deleting and
 * correcting past transactions are separate steps, and past transactions only
 * ever change after a preview and an explicit confirmation.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatExact } from '../domain/money';
import type { CategorizationRule, Category, Id, Transaction } from '../domain/types';
import {
  activeRules,
  bringInLine,
  deleteRule,
  editRule,
  previewBringInLine,
  previewSendBack,
  ruleMatches,
  ruleUsage,
  sendBack,
  unknownRuleTransactions,
  type RuleProblem,
} from '../review/rules';
import type { LedgerDocument } from '../storage/ledger';
import { newId } from '../import/ids';
import { addCategory, type CategoryProblem, type OwnKind } from '../review/categories';
import { lookFor, shownCategory } from './categoryLook';
import { NewCategoryDialog, type NewCategoryInput } from './NewCategory';
import { dateLabel } from './labels';
import type { SaveState } from './saveQueue';
import { CategoryChip } from './Transactions';

/** The picker's "+ New category" entry; never a category id (those are built-in ids or `own.<uuid>`). */
const NEW_CATEGORY = 'new-category';

const PROBLEM: Record<RuleProblem, string> = {
  not_found: "This rule couldn't be found.",
  deleted: 'This rule has been deleted, so it can no longer be changed.',
  empty_name: 'Type the name the rule should match.',
  unknown_category: 'Choose a category.',
  same_as_another_rule: 'Another rule already matches that name. Change or delete that one instead.',
  unchanged: 'Nothing has changed yet.',
};

const signed = (cents: number) => `${cents > 0 ? '+' : ''}${formatExact(cents)}`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const directionText = (rule: CategorizationRule) =>
  rule.match.direction === 'in' ? 'money coming in' : rule.match.direction === 'out' ? 'money going out' : 'either direction';

export function RulesScreen({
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
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  // Kept here, so it's still there after opening a rule and coming back.
  const [query, setQuery] = useState('');
  const unknown = useMemo(() => unknownRuleTransactions(ledger), [ledger]);
  const selected = ledger.rules.find((r) => r.id === selectedId);
  // Open at the top, and again when going between the list and one rule.
  useEffect(() => window.scrollTo(0, 0), [selectedId]);

  return (
    <main class="rules-screen" data-screen="rules">
      <header class="screen-header">
        <button type="button" class="secondary-button" onClick={onHome}>
          ← Home
        </button>
        <h2>Category rules</h2>
        <span class={`save-status save-${saveState}`} role="status">
          {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? '✓ Saved' : saveState === 'error' ? "Couldn't save — will try again" : ''}
        </span>
        <button type="button" class="lock-button" onClick={onLock}>
          <span aria-hidden="true">🔒</span> Lock
        </button>
      </header>

      <p class="rules-intro">
        A rule is saved only when you tick <strong>“Also use my choice…”</strong> while choosing a category. It sorts new
        transactions with the same name as they're imported. Choosing a category without ticking it changes just that one
        transaction and saves no rule.
      </p>

      {unknown.length > 0 && (
        <p class="warning" role="note">
          {plural(unknown.length, 'transaction')} {unknown.length === 1 ? 'says' : 'say'} a rule sorted{' '}
          {unknown.length === 1 ? 'it' : 'them'}, but which rule isn't recorded. They aren't listed under any rule here and
          rule actions never change them. You can still change them one at a time in the transaction list.
        </p>
      )}

      {selected ? (
        <RuleDetail key={selected.id} ledger={ledger} rule={selected} onChange={onChange} onBack={() => setSelectedId(null)} />
      ) : (
        <RuleList ledger={ledger} query={query} onQuery={setQuery} onOpen={setSelectedId} />
      )}
    </main>
  );
}

function RuleList({
  ledger,
  query,
  onQuery,
  onOpen,
}: {
  ledger: LedgerDocument;
  query: string;
  onQuery: (query: string) => void;
  onOpen: (id: Id) => void;
}) {
  const allActive = activeRules(ledger);
  // Deleted rules are listed only while past transactions still trace back to them.
  const allDeleted = ledger.rules.filter((r) => r.deletedAt && ruleUsage(ledger, r.id).sorted.length > 0);
  // Searching only narrows what's listed; it never changes a rule.
  const active = allActive.filter((r) => ruleMatches(r, query));
  const deleted = allDeleted.filter((r) => ruleMatches(r, query));
  const searching = query.trim() !== '';
  const row = (rule: CategorizationRule) => {
    const usage = ruleUsage(ledger, rule.id);
    return (
      <li key={rule.id}>
        <button type="button" class="rule-row" onClick={() => onOpen(rule.id)} data-rule={rule.match.text}>
          <span class="rule-name">
            “{rule.match.text}”<span class="rule-meta">{directionText(rule)}</span>
          </span>
          <CategoryChip category={shownCategory(ledger.categories, rule.set.categoryId ?? '')} movement={false} />
          <span class="rule-meta rule-count">
            {plural(usage.sorted.length, 'past transaction')}
            {usage.differs.length > 0 && !rule.deletedAt && <span class="rule-differs"> · {usage.differs.length} in another category</span>}
          </span>
          <span aria-hidden="true">›</span>
        </button>
      </li>
    );
  };

  return (
    <>
      {allActive.length + allDeleted.length > 0 && (
        <label class="rules-search">
          <span class="visually-hidden">Search rules</span>
          <input
            type="search"
            aria-label="Search rules"
            placeholder="Search rules by name"
            value={query}
            onInput={(e) => onQuery(e.currentTarget.value)}
          />
        </label>
      )}
      <section class="rules-card" aria-labelledby="rules-heading">
        <h3 id="rules-heading">
          Rules in use ({searching ? `${active.length} of ${allActive.length}` : active.length})
        </h3>
        {allActive.length === 0 ? (
          <p class="hint">No rules yet. They appear here when you tick “Also use my choice…” while sorting.</p>
        ) : active.length === 0 ? (
          <p class="hint" role="status">
            No rules match “{query.trim()}”.{' '}
            <button type="button" class="link-button" onClick={() => onQuery('')}>
              Clear search
            </button>
          </p>
        ) : (
          <ul class="rules-list">{active.map(row)}</ul>
        )}
      </section>
      {deleted.length > 0 && (
        <section class="rules-card rules-deleted" aria-labelledby="deleted-heading">
          <h3 id="deleted-heading">Deleted rules ({deleted.length})</h3>
          <p class="hint">
            These no longer sort anything new. They're listed so you can still review the past transactions they sorted.
          </p>
          <ul class="rules-list">{deleted.map(row)}</ul>
        </section>
      )}
    </>
  );
}

type Pending = { action: 'bring_in_line' | 'send_back'; ids: Id[] } | { action: 'delete' } | null;

function RuleDetail({
  ledger,
  rule,
  onChange,
  onBack,
}: {
  ledger: LedgerDocument;
  rule: CategorizationRule;
  onChange: (ledger: LedgerDocument) => void;
  onBack: () => void;
}) {
  const categories = ledger.categories;
  const nameOf = (id: Id | undefined) => (id && categories.find((c) => c.id === id)?.name) || 'Uncategorized';
  const usage = useMemo(() => ruleUsage(ledger, rule.id), [ledger, rule.id]);
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a.displayName]));
  const [name, setName] = useState(rule.match.text);
  const [categoryId, setCategoryId] = useState(rule.set.categoryId ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<Set<Id>>(new Set());
  const [pending, setPending] = useState<Pending>(null);
  const deleted = Boolean(rule.deletedAt);
  const ruleCategory = rule.set.categoryId;

  const nameChanged = name.trim() !== rule.match.text;
  const categoryChanged = categoryId !== ruleCategory;
  const pickable = categories.filter((c) => !c.hidden || c.id === ruleCategory);
  // "+ New category": the same dialog and addCategory as the transaction panel.
  // The new category becomes this rule's choice in the form; saving the rule
  // is still the person's own step, with its explanation shown first.
  const current = categories.find((c) => c.id === categoryId);
  const newKind: OwnKind =
    current?.kind === 'income' || (current?.kind !== 'expense' && rule.match.direction === 'in') ? 'income' : 'expense';
  const create = (input: NewCategoryInput): CategoryProblem | null => {
    const result = addCategory(ledger, input, newId);
    if ('problem' in result) return result.problem;
    onChange(result.ledger);
    setCategoryId(result.category.id);
    return null;
  };

  const save = () => {
    const result = editRule(ledger, rule.id, { name, categoryId }, new Date());
    if ('problem' in result) {
      setProblem(PROBLEM[result.problem]);
      return;
    }
    setProblem(null);
    setDone('Rule saved. It applies to transactions imported from now on. Past transactions were not changed.');
    onChange(result.ledger);
  };

  const confirmDelete = () => {
    const result = deleteRule(ledger, rule.id, new Date());
    if ('problem' in result) {
      setProblem(PROBLEM[result.problem]);
      return;
    }
    setPending(null);
    setDone('Rule deleted. It no longer sorts new imports. Past transactions were not changed.');
    onChange(result.ledger);
  };

  const confirmPast = (action: 'bring_in_line' | 'send_back', ids: Id[]) => {
    const result = action === 'bring_in_line' ? bringInLine(ledger, rule.id, ids) : sendBack(ledger, rule.id, ids);
    setPending(null);
    setChosen(new Set());
    setDone(
      action === 'bring_in_line'
        ? `${plural(result.changed, 'transaction')} moved to ${nameOf(ruleCategory)}.`
        : `${plural(result.changed, 'transaction')} sent back to be sorted. ${result.changed === 1 ? 'It waits' : 'They wait'} in “ready to sort”.`,
    );
    onChange(result.ledger);
  };

  const chosenIds = usage.sorted.filter((t) => chosen.has(t.id)).map((t) => t.id);
  const toAlign = deleted ? [] : chosenIds.filter((id) => usage.differs.some((t) => t.id === id));
  const allChosen = usage.sorted.length > 0 && chosenIds.length === usage.sorted.length;
  const toggle = (id: Id) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section class="rules-card rule-detail" aria-labelledby="rule-heading">
      <button type="button" class="link-button" onClick={onBack}>
        ← All rules
      </button>
      <h3 id="rule-heading">
        “{rule.match.text}” <span class="rule-meta">{directionText(rule)}</span>
      </h3>
      <p class="rule-now">
        {deleted ? (
          <>
            <strong>Deleted on {dateLabel(rule.deletedAt!)}.</strong> It no longer sorts new imports.
          </>
        ) : (
          <>
            New transactions named “{rule.match.text}” ({directionText(rule)}) are put in <strong>{nameOf(ruleCategory)}</strong> as
            they're imported. Anything you've set yourself is never changed by it.
          </>
        )}
      </p>
      <p class="rule-meta">
        Saved {dateLabel(rule.createdAt)}
        {rule.updatedAt && ` · changed ${dateLabel(rule.updatedAt)}`}
      </p>
      {done && (
        <p class="form-success" role="status">
          {done}
        </p>
      )}

      {!deleted && (
        <div class="rule-section">
          <h4>Change what it does from now on</h4>
          <div class="rule-edit">
            <label class="detail-field">
              Name to match
              <input value={name} onInput={(e) => setName(e.currentTarget.value)} />
            </label>
            <label class="detail-field">
              Category
              <select
                value={categoryId}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  if (value === NEW_CATEGORY) {
                    // Keep showing the current choice until a new category exists.
                    e.currentTarget.value = categoryId;
                    setAdding(true);
                  } else setCategoryId(value);
                }}
              >
                {(['expense', 'income', 'transfer'] as const).map((kind) => (
                  <optgroup key={kind} label={kind === 'expense' ? 'Spending' : kind === 'income' ? 'Money in' : 'Moved between your accounts'}>
                    {pickable
                      .filter((c: Category) => c.kind === kind)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {lookFor(c).icon} {c.name}
                          {c.hidden ? ' (hidden)' : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
                <option value={NEW_CATEGORY}>＋ New category…</option>
              </select>
            </label>
          </div>
          {adding && <NewCategoryDialog initialKind={newKind} onCreate={create} onClose={() => setAdding(false)} />}
          {(nameChanged || categoryChanged) && (
            <div class="rule-explain" role="note">
              <p>If you save:</p>
              <ul>
                {nameChanged && (
                  <li>
                    New imports named “{name.trim() || '…'}” are matched instead of “{rule.match.text}”.
                  </li>
                )}
                {categoryChanged && (
                  <li>
                    New matches go to {nameOf(categoryId)} instead of {nameOf(ruleCategory)}.
                  </li>
                )}
                <li>
                  <strong>No past transaction changes.</strong> The {plural(usage.sorted.length, 'transaction')} it already sorted
                  keep their categories. You can update them below afterwards if you want to.
                </li>
              </ul>
            </div>
          )}
          {problem && (
            <p class="form-error" role="alert">
              {problem}
            </p>
          )}
          <div class="button-row">
            <button type="button" class="primary-button" onClick={save} disabled={!nameChanged && !categoryChanged}>
              Save change
            </button>
            {(nameChanged || categoryChanged) && (
              <button
                type="button"
                class="secondary-button"
                onClick={() => {
                  setName(rule.match.text);
                  setCategoryId(ruleCategory ?? '');
                  setProblem(null);
                }}
              >
                Undo
              </button>
            )}
            {pending?.action !== 'delete' && (
              <button type="button" class="secondary-button rule-delete" onClick={() => setPending({ action: 'delete' })}>
                Delete rule…
              </button>
            )}
          </div>
          {pending?.action === 'delete' && (
            <div class="rule-confirm" role="alertdialog" aria-label="Delete this rule?">
              <p>
                <strong>Delete this rule?</strong> It will stop sorting new imports. Deleting it does{' '}
                <strong>not</strong> undo anything it already did: the {plural(usage.sorted.length, 'transaction')} it sorted keep
                their categories. You can still find this rule under “Deleted rules” to review them or send them back to be sorted.
              </p>
              <div class="button-row">
                <button type="button" class="danger-button" onClick={confirmDelete}>
                  Delete rule
                </button>
                <button type="button" class="secondary-button" onClick={() => setPending(null)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div class="rule-section">
        <h4>Past transactions it sorted ({usage.sorted.length})</h4>
        <p class="hint">
          These are all the saved transactions whose category currently comes from this rule; the app records which rule
          sorted each one. Not included: ones you chose or confirmed yourself, and ones later sorted another way (for example,
          matched as a move between your accounts).
        </p>
        {usage.sorted.length === 0 ? (
          <p class="hint">None right now.</p>
        ) : (
          <>
            <label class="checkbox">
              <input
                type="checkbox"
                checked={allChosen}
                onChange={() => setChosen(allChosen ? new Set() : new Set(usage.sorted.map((t) => t.id)))}
              />
              Select all
            </label>
            <ul class="rule-transactions" aria-label="Past transactions sorted by this rule">
              {usage.sorted.map((t) => (
                <PastRow
                  key={t.id}
                  t={t}
                  account={accounts.get(t.accountId) ?? ''}
                  category={shownCategory(categories, t.classification.categoryId)}
                  differs={!deleted && t.classification.categoryId !== ruleCategory}
                  checked={chosen.has(t.id)}
                  onToggle={() => toggle(t.id)}
                />
              ))}
            </ul>
            {!pending || pending.action === 'delete' ? (
              <div class="button-row">
                {!deleted && (
                  <button
                    type="button"
                    class="secondary-button"
                    disabled={toAlign.length === 0}
                    onClick={() => setPending({ action: 'bring_in_line', ids: toAlign })}
                  >
                    Move {toAlign.length || ''} to {nameOf(ruleCategory)}…
                  </button>
                )}
                <button
                  type="button"
                  class="secondary-button"
                  disabled={chosenIds.length === 0}
                  onClick={() => setPending({ action: 'send_back', ids: chosenIds })}
                >
                  Send {chosenIds.length || ''} back to be sorted…
                </button>
              </div>
            ) : (
              <PastPreviewBox ledger={ledger} rule={rule} pending={pending} nameOf={nameOf} onConfirm={confirmPast} onCancel={() => setPending(null)} />
            )}
            {!deleted && usage.sorted.length > 0 && chosenIds.length > 0 && toAlign.length === 0 && (
              <p class="hint">The ones you've picked are already in {nameOf(ruleCategory)}.</p>
            )}
          </>
        )}
      </div>

      {usage.yours.length > 0 && (
        <details class="rule-section">
          <summary>
            Set or confirmed by you ({usage.yours.length}) — never changed by rule actions
          </summary>
          <p class="hint">This rule sorted these first; then you chose or confirmed a category yourself, so they're yours.</p>
          <ul class="rule-transactions">
            {usage.yours.map((t) => (
              <PastRow key={t.id} t={t} account={accounts.get(t.accountId) ?? ''} category={shownCategory(categories, t.classification.categoryId)} differs={false} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function PastRow({
  t,
  account,
  category,
  differs,
  checked,
  onToggle,
}: {
  t: Transaction;
  account: string;
  category: Category | undefined;
  differs: boolean;
  checked?: boolean;
  onToggle?: () => void;
}) {
  return (
    <li class="past-row">
      {onToggle && <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Choose ${t.merchant}, ${dateLabel(t.postedDate)}`} />}
      <span class="row-name">
        {t.merchant}
        <span class="row-account">
          {dateLabel(t.postedDate)} · {account}
        </span>
      </span>
      <span class="past-category">
        <CategoryChip category={category} movement={false} />
        {differs && <span class="rule-differs">not the rule's category</span>}
      </span>
      <span class={`row-amount${t.amountCents > 0 ? ' money-in' : ''}`}>{signed(t.amountCents)}</span>
    </li>
  );
}

function PastPreviewBox({
  ledger,
  rule,
  pending,
  nameOf,
  onConfirm,
  onCancel,
}: {
  ledger: LedgerDocument;
  rule: CategorizationRule;
  pending: { action: 'bring_in_line' | 'send_back'; ids: Id[] };
  nameOf: (id: Id | undefined) => string;
  onConfirm: (action: 'bring_in_line' | 'send_back', ids: Id[]) => void;
  onCancel: () => void;
}) {
  const changes =
    pending.action === 'bring_in_line'
      ? (() => {
          const p = previewBringInLine(ledger, rule.id, pending.ids);
          return 'problem' in p ? [] : p.changes.map((c) => ({ ...c, toCategoryId: p.toCategoryId }));
        })()
      : (() => {
          const p = previewSendBack(ledger, rule.id, pending.ids);
          return 'problem' in p ? [] : p.flatMap((group) => group.changes.map((c) => ({ ...c, toCategoryId: group.toCategoryId })));
        })();
  const count = changes.length;
  return (
    <div class="rule-confirm" role="alertdialog" aria-label="Check before changing past transactions">
      <p>
        <strong>
          {pending.action === 'bring_in_line'
            ? `Move ${plural(count, 'past transaction')} to ${nameOf(rule.set.categoryId)}?`
            : `Send ${plural(count, 'past transaction')} back to be sorted?`}
        </strong>{' '}
        {pending.action === 'bring_in_line'
          ? 'They will still count as sorted by this rule.'
          : "They go to Uncategorized and wait in “ready to sort”, and no longer count as sorted by this rule. If they were moves between your accounts, they'll count as spending or money in until you sort them."}{' '}
        Names, notes and everything else stay as they are. Nothing else changes.
      </p>
      <ul class="rule-preview">
        {changes.map((c) => (
          <li key={c.transaction.id}>
            {dateLabel(c.transaction.postedDate)} · {c.transaction.merchant} · {signed(c.transaction.amountCents)}:{' '}
            {nameOf(c.fromCategoryId)} → <strong>{nameOf(c.toCategoryId)}</strong>
          </li>
        ))}
      </ul>
      <div class="button-row">
        <button type="button" class="primary-button" disabled={count === 0} onClick={() => onConfirm(pending.action, changes.map((c) => c.transaction.id))}>
          {pending.action === 'bring_in_line' ? `Move ${count}` : `Send ${count} back`}
        </button>
        <button type="button" class="secondary-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
