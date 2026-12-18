/**
 * Keyword rules on the Rules pane ("When the statement says … → category"):
 * the new-rule form with its live count, the optional and previewed step of
 * sorting past matches, and the list of rules that disagree. Saving a rule
 * changes no past transaction; sorting past matches is its own step, with one
 * preview and one confirmation (PROJECT_PRINCIPLES.md §11).
 */
import { useMemo, useState } from 'preact/hooks';
import { formatExact } from '../domain/money';
import type { CategorizationRule, Category, Id } from '../domain/types';
import { newId } from '../import/ids';
import { addCategory, type CategoryProblem, type OwnKind } from '../review/categories';
import { isKeywordRule } from '../review/edits';
import {
  addKeywordRule,
  applyToPast,
  previewApplyToPast,
  previewKeywordRule,
  ruleConflicts,
  type ApplyToPastPreview,
  type RuleProblem,
} from '../review/rules';
import type { LedgerDocument } from '../storage/ledger';
import { lookFor } from './categoryLook';
import { dateLabel } from './labels';
import { NewCategoryDialog, type NewCategoryInput } from './NewCategory';
import './rules-extra.css';

/** The picker's "+ New category" entry; never a category id (those are built-in ids or `own.<uuid>`). */
const NEW_CATEGORY = 'new-category';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const signed = (cents: number) => `${cents > 0 ? '+' : ''}${formatExact(cents)}`;

/** How a rule is named in lists: keyword rules say what the statement says. */
export function ruleLabel(rule: CategorizationRule): string {
  return isKeywordRule(rule) ? `Statement says “${rule.match.text}”` : `“${rule.match.text}”`;
}

const KIND_LABEL: Record<Category['kind'], string> = { expense: 'Spending', income: 'Money in', transfer: 'Moved between your accounts' };

/**
 * The category picker used by rules, with "+ New category" opening the same
 * dialog and `addCategory` as the transaction panel. The new category becomes
 * the choice in the form; saving is still the person's own step.
 */
export function CategoryPicker({
  ledger,
  value,
  label,
  kinds,
  newKind,
  placeholder,
  onPick,
  onChange,
}: {
  ledger: LedgerDocument;
  value: Id;
  label: string;
  kinds: readonly Category['kind'][];
  newKind: OwnKind;
  placeholder?: string;
  onPick: (id: Id) => void;
  onChange: (ledger: LedgerDocument) => void;
}) {
  const [adding, setAdding] = useState(false);
  const pickable = ledger.categories.filter((c) => !c.hidden || c.id === value);
  const create = (input: NewCategoryInput): CategoryProblem | null => {
    const result = addCategory(ledger, input, newId);
    if ('problem' in result) return result.problem;
    onChange(result.ledger);
    onPick(result.category.id);
    return null;
  };
  return (
    <>
      <label class="detail-field">
        {label}
        <select
          value={value}
          onChange={(e) => {
            const next = e.currentTarget.value;
            if (next === NEW_CATEGORY) {
              // Keep showing the current choice until a new category exists.
              e.currentTarget.value = value;
              setAdding(true);
            } else onPick(next);
          }}
        >
          {placeholder !== undefined && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {kinds.map((kind) => (
            <optgroup key={kind} label={KIND_LABEL[kind]}>
              {pickable
                .filter((c) => c.kind === kind)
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
      {adding && <NewCategoryDialog initialKind={newKind} onCreate={create} onClose={() => setAdding(false)} />}
    </>
  );
}

/** "Matches 12 past transactions: 8 would change; 3 are yours and stay as they are; …" */
export function matchSummary(preview: ApplyToPastPreview): string {
  if (preview.matched === 0) return 'Matches no past transactions yet.';
  const parts = [`${preview.changes.length} would change`];
  const { yours, move, other_rule, disagree, already } = preview.left;
  if (yours) parts.push(`${yours} ${yours === 1 ? 'is yours and stays as it is' : 'are yours and stay as they are'}`);
  if (move) parts.push(`${move} ${move === 1 ? 'is a move' : 'are moves'} between your accounts`);
  if (other_rule) parts.push(`${other_rule} ${other_rule === 1 ? 'is' : 'are'} sorted by another rule first`);
  if (disagree) parts.push(`${disagree} ${disagree === 1 ? 'matches' : 'match'} another rule that disagrees, so neither applies`);
  if (already) parts.push(`${already} ${already === 1 ? 'is' : 'are'} already there`);
  return `Matches ${plural(preview.matched, 'past transaction')}: ${parts.join('; ')}.`;
}

const DIRECTIONS = [
  { value: 'out', label: 'Money going out' },
  { value: 'in', label: 'Money coming in' },
  { value: 'either', label: 'Either' },
] as const;

/** The compact "+ New keyword rule" form, and the optional step after saving. */
export function NewKeywordRule({
  ledger,
  problems,
  onChange,
}: {
  ledger: LedgerDocument;
  problems: Record<RuleProblem, string>;
  onChange: (ledger: LedgerDocument) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [categoryId, setCategoryId] = useState<Id>('');
  const [way, setWay] = useState<'out' | 'in' | 'either'>('out');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<Id | null>(null);
  const [sorting, setSorting] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const input = { text, categoryId, ...(way === 'either' ? {} : { direction: way }) };
  const preview = useMemo(
    () => (text.trim() && categoryId ? previewKeywordRule(ledger, input) : null),
    [ledger, text, categoryId, way],
  );
  const savedRule = saved ? ledger.rules.find((r) => r.id === saved) : undefined;
  const savedPreview = savedRule && !savedRule.deletedAt ? previewApplyToPast(ledger, savedRule.id) : null;
  const toSort = savedPreview && !('problem' in savedPreview) ? savedPreview.changes.length : 0;

  const reset = () => {
    setText('');
    setCategoryId('');
    setWay('out');
    setProblem(null);
  };
  const save = () => {
    const result = addKeywordRule(ledger, input, new Date(), newId);
    if ('problem' in result) {
      setProblem(problems[result.problem]);
      return;
    }
    onChange(result.ledger);
    reset();
    setOpen(false);
    setSaved(result.rule.id);
    setSorting(false);
    setDone(null);
  };

  if (!open) {
    return (
      <div class="keyword-new">
        <button
          type="button"
          class="secondary-button"
          onClick={() => {
            setOpen(true);
            setSaved(null);
            setDone(null);
          }}
        >
          ＋ New keyword rule
        </button>
        {savedRule && (
          <div class="keyword-after" role="status">
            <p class="form-success">
              Rule saved: {ruleLabel(savedRule)}. It sorts transactions imported from now on. Past transactions were not changed.
            </p>
            {done ? (
              <p class="form-success">{done}</p>
            ) : sorting ? (
              <SortPastConfirm
                ledger={ledger}
                rule={savedRule}
                onChange={onChange}
                onDone={(message) => {
                  setSorting(false);
                  setDone(message);
                }}
                onCancel={() => setSorting(false)}
              />
            ) : (
              toSort > 0 && (
                <p>
                  <span class="hint">Optional:</span>{' '}
                  <button type="button" class="secondary-button" onClick={() => setSorting(true)}>
                    Also sort the {plural(toSort, 'past transaction')}…
                  </button>
                </p>
              )
            )}
          </div>
        )}
      </div>
    );
  }

  const tie = preview && !('problem' in preview) && preview.disagreesWith.length > 0 ? preview.disagreesWith : [];
  return (
    <form
      class="rules-card keyword-form"
      aria-label="New keyword rule"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3>New keyword rule</h3>
      <div class="keyword-fields">
        <label class="detail-field">
          When the statement says
          <input value={text} placeholder="e.g. ATM Surcharge" onInput={(e) => setText(e.currentTarget.value)} />
        </label>
        <CategoryPicker
          ledger={ledger}
          value={categoryId}
          label="put it in"
          kinds={['expense', 'income']}
          newKind={way === 'in' ? 'income' : 'expense'}
          placeholder="Choose a category"
          onPick={setCategoryId}
          onChange={onChange}
        />
        <label class="detail-field">
          for
          <select value={way} onChange={(e) => setWay(e.currentTarget.value as typeof way)}>
            {DIRECTIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p class="hint">
        Matches the words anywhere in the statement's own description, ignoring capitals. A rule for a transaction's exact
        name comes first; when two keywords match, the longer one wins.
      </p>
      {preview && !('problem' in preview) && (
        <p class="keyword-live" role="status">
          {matchSummary(preview)}
        </p>
      )}
      {tie.length > 0 && (
        <p class="warning" role="note">
          This would tie with {tie.map((r) => ruleLabel(r)).join(', ')} on some past transactions, and the rules disagree, so
          neither would sort those. Use a longer keyword, or change the other rule.
        </p>
      )}
      {problem && (
        <p class="form-error" role="alert">
          {problem}
        </p>
      )}
      <div class="button-row">
        <button type="submit" class="primary-button">
          Save rule
        </button>
        <button
          type="button"
          class="secondary-button"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The preview of sorting a rule's past matches, then Confirm or Cancel. Only
 * the listed transactions change, and `applyToPast` checks each one again.
 */
export function SortPastConfirm({
  ledger,
  rule,
  onChange,
  onDone,
  onCancel,
}: {
  ledger: LedgerDocument;
  rule: CategorizationRule;
  onChange: (ledger: LedgerDocument) => void;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const preview = previewApplyToPast(ledger, rule.id);
  const nameOf = (id: Id | undefined) => (id && ledger.categories.find((c) => c.id === id)?.name) || 'Uncategorized';
  if ('problem' in preview) return null;
  const count = preview.changes.length;
  return (
    <div class="rule-confirm" role="alertdialog" aria-label="Check before sorting past transactions">
      <p>
        <strong>Sort {plural(count, 'past transaction')} into {nameOf(preview.toCategoryId)}?</strong> {matchSummary(preview)} Only
        the ones listed change, and they'll count as sorted by this rule. Names, notes and everything else stay as they are.
      </p>
      <ul class="rule-preview">
        {preview.changes.map((c) => (
          <li key={c.transaction.id}>
            {dateLabel(c.transaction.postedDate)} · {c.transaction.merchant} · {signed(c.transaction.amountCents)}:{' '}
            {nameOf(c.fromCategoryId)} → <strong>{nameOf(preview.toCategoryId)}</strong>
          </li>
        ))}
      </ul>
      <div class="button-row">
        <button
          type="button"
          class="primary-button"
          disabled={count === 0}
          onClick={() => {
            const result = applyToPast(
              ledger,
              rule.id,
              preview.changes.map((c) => c.transaction.id),
            );
            onChange(result.ledger);
            onDone(`${plural(result.changed, 'past transaction')} sorted into ${nameOf(preview.toCategoryId)}.`);
          }}
        >
          Confirm
        </button>
        <button type="button" class="secondary-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "Sort past matches…" on a keyword rule's own page. */
export function SortPastMatches({
  ledger,
  rule,
  onChange,
}: {
  ledger: LedgerDocument;
  rule: CategorizationRule;
  onChange: (ledger: LedgerDocument) => void;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const preview = previewApplyToPast(ledger, rule.id);
  if ('problem' in preview) return null;
  return (
    <div class="rule-section">
      <h4>Past transactions it matches</h4>
      <p class="hint">{matchSummary(preview)}</p>
      {done && (
        <p class="form-success" role="status">
          {done}
        </p>
      )}
      {open ? (
        <SortPastConfirm
          ledger={ledger}
          rule={rule}
          onChange={onChange}
          onDone={(message) => {
            setOpen(false);
            setDone(message);
          }}
          onCancel={() => setOpen(false)}
        />
      ) : (
        <div class="button-row">
          <button type="button" class="secondary-button" disabled={preview.changes.length === 0} onClick={() => setOpen(true)}>
            Sort past matches…
          </button>
        </div>
      )}
    </div>
  );
}

/** "These rules disagree": keyword rules that tie on a saved transaction and point to different categories. */
export function RuleConflictList({ ledger, onOpen }: { ledger: LedgerDocument; onOpen: (id: Id) => void }) {
  const conflicts = useMemo(() => ruleConflicts(ledger), [ledger]);
  if (conflicts.length === 0) return null;
  const nameOf = (id: Id | undefined) => (id && ledger.categories.find((c) => c.id === id)?.name) || 'Uncategorized';
  return (
    <section class="rules-card keyword-conflicts" aria-labelledby="conflicts-heading">
      <h3 id="conflicts-heading">These rules disagree</h3>
      <p class="hint">
        Each set matches the same transactions with keywords of the same length but sorts them into different categories, so
        none of them sorts those. Change or delete one of them.
      </p>
      <ul class="rules-list">
        {conflicts.map((conflict) => {
          const sample = conflict.transactions[0]!;
          return (
            <li key={conflict.rules.map((r) => r.id).join(' ')}>
              <div class="keyword-conflict">
                {conflict.rules.map((r) => (
                  <button key={r.id} type="button" class="link-button" onClick={() => onOpen(r.id)}>
                    {ruleLabel(r)} → {nameOf(r.set.categoryId)}
                  </button>
                ))}
                <span class="rule-meta">
                  For example: {dateLabel(sample.postedDate)} · <code>{sample.originalDescription}</code>
                  {conflict.transactions.length > 1 && ` (and ${plural(conflict.transactions.length - 1, 'other')})`}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
