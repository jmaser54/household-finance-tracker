/**
 * Managing saved category rules (PROJECT_PRINCIPLES.md §11, "Category rules").
 *
 * Three separate operations, never mixed:
 * - editing a rule changes only what it does to **future** imports;
 * - deleting a rule stops it sorting future imports, and changes no transaction;
 * - correcting past transactions is its own explicit step, on transactions
 *   the person picks, and only ever on ones whose category demonstrably came
 *   from that rule.
 *
 * Attribution: a transaction counts as sorted by a rule only when its current
 * category came from that rule (`classification.source === 'rule'` with that
 * `ruleId`). Anything the person set or confirmed themselves is theirs and is
 * never changed here. Nothing is inferred from names alone.
 */
import type { CategorizationRule, Category, Id, Transaction } from '../domain/types';
import type { LedgerDocument } from '../storage/ledger';
import { direction, placeIn, sameName } from './edits';

export type RuleProblem = 'not_found' | 'deleted' | 'empty_name' | 'unknown_category' | 'same_as_another_rule' | 'unchanged';

export interface RuleUsage {
  /** Current category came from this rule: the only ones rule actions may change. */
  sorted: Transaction[];
  /** Of `sorted`, those no longer in the rule's category (the rule was changed after sorting them). */
  differs: Transaction[];
  /** Once sorted by this rule, then set or confirmed by the person: theirs, left alone. */
  yours: Transaction[];
}

const ruleCategory = (rule: CategorizationRule) => rule.set.categoryId;

/** Rules still in use, oldest first. */
export function activeRules(ledger: LedgerDocument): CategorizationRule[] {
  return ledger.rules.filter((r) => !r.deletedAt);
}

/** What one rule has done to the transactions saved now. */
export function ruleUsage(ledger: LedgerDocument, ruleId: Id): RuleUsage {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  const mine = ledger.transactions.filter((t) => t.classification.ruleId === ruleId);
  const sorted = mine.filter((t) => t.classification.source === 'rule');
  return {
    sorted,
    differs: rule ? sorted.filter((t) => t.classification.categoryId !== ruleCategory(rule)) : [],
    yours: mine.filter((t) => t.classification.source === 'user'),
  };
}

/**
 * Transactions that say a rule sorted them but don't record a rule that
 * exists. None are made by this version; they are counted, never changed.
 */
export function unknownRuleTransactions(ledger: LedgerDocument): Transaction[] {
  const ids = new Set(ledger.rules.map((r) => r.id));
  return ledger.transactions.filter(
    (t) => t.classification.source === 'rule' && (!t.classification.ruleId || !ids.has(t.classification.ruleId)),
  );
}

export interface RuleChange {
  /** The name to match, as the person typed it. */
  name?: string;
  categoryId?: Id;
}

/**
 * Changes what a rule does to future imports. No transaction changes: those
 * it already sorted keep their category until `bringInLine` is chosen.
 */
export function editRule(
  ledger: LedgerDocument,
  ruleId: Id,
  change: RuleChange,
  now: Date,
): { ledger: LedgerDocument } | { problem: RuleProblem } {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  if (!rule) return { problem: 'not_found' };
  if (rule.deletedAt) return { problem: 'deleted' };
  const name = (change.name ?? rule.match.text).trim();
  const categoryId = change.categoryId ?? ruleCategory(rule);
  if (!name) return { problem: 'empty_name' };
  if (!categoryId || !ledger.categories.some((c) => c.id === categoryId)) return { problem: 'unknown_category' };
  if (name === rule.match.text && categoryId === ruleCategory(rule)) return { problem: 'unchanged' };
  const clash = activeRules(ledger).some(
    (r) => r.id !== rule.id && r.match.field === rule.match.field && sameName(r.match.text, name) && r.match.direction === rule.match.direction,
  );
  if (clash) return { problem: 'same_as_another_rule' };
  const next: CategorizationRule = {
    ...rule,
    match: { ...rule.match, text: name },
    set: { ...rule.set, categoryId },
    updatedAt: now.toISOString(),
  };
  return { ledger: { ...ledger, rules: ledger.rules.map((r) => (r.id === rule.id ? next : r)) } };
}

/** Stops a rule sorting future imports. No transaction changes. */
export function deleteRule(ledger: LedgerDocument, ruleId: Id, now: Date): { ledger: LedgerDocument } | { problem: RuleProblem } {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  if (!rule) return { problem: 'not_found' };
  if (rule.deletedAt) return { problem: 'deleted' };
  return { ledger: { ...ledger, rules: ledger.rules.map((r) => (r.id === ruleId ? { ...r, deletedAt: now.toISOString() } : r)) } };
}

/** Of the chosen ids, the ones a rule action may change: sorted by this rule, not the person's own. */
function eligible(ledger: LedgerDocument, ruleId: Id, ids: Iterable<Id>): Set<Id> {
  const sorted = new Set(ruleUsage(ledger, ruleId).sorted.map((t) => t.id));
  return new Set([...ids].filter((id) => sorted.has(id)));
}

export interface PastPreview {
  /** Transactions that would change, with their category now. */
  changes: { transaction: Transaction; fromCategoryId: Id }[];
  /** Chosen, but left alone: not sorted by this rule, or already as asked. */
  skipped: number;
  toCategoryId: Id;
}

/** "Move to the rule's category": what would change, without changing anything. */
export function previewBringInLine(ledger: LedgerDocument, ruleId: Id, ids: readonly Id[]): PastPreview | { problem: RuleProblem } {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  if (!rule) return { problem: 'not_found' };
  if (rule.deletedAt) return { problem: 'deleted' };
  const toCategoryId = ruleCategory(rule);
  if (!toCategoryId || !ledger.categories.some((c) => c.id === toCategoryId)) return { problem: 'unknown_category' };
  const ok = eligible(ledger, ruleId, ids);
  const changes = ledger.transactions
    .filter((t) => ok.has(t.id) && t.classification.categoryId !== toCategoryId)
    .map((transaction) => ({ transaction, fromCategoryId: transaction.classification.categoryId }));
  return { changes, skipped: ids.length - changes.length, toCategoryId };
}

/** Moves the chosen past transactions this rule sorted into its current category. */
export function bringInLine(ledger: LedgerDocument, ruleId: Id, ids: readonly Id[]): { ledger: LedgerDocument; changed: number } {
  const preview = previewBringInLine(ledger, ruleId, ids);
  if ('problem' in preview || preview.changes.length === 0) return { ledger, changed: 0 };
  const rule = ledger.rules.find((r) => r.id === ruleId)!;
  const category = ledger.categories.find((c) => c.id === preview.toCategoryId)!;
  const ids_ = new Set(preview.changes.map((c) => c.transaction.id));
  const transactions = ledger.transactions.map((t) =>
    ids_.has(t.id)
      ? placeIn(t, category, {
          categoryId: category.id,
          source: 'rule',
          confidence: 0.9,
          ruleId: rule.id,
          reasons: [`You chose ${category.name} for every "${rule.match.text}"`],
        })
      : t,
  );
  return { ledger: { ...ledger, transactions }, changed: ids_.size };
}

/** Where "send back to sort" puts a transaction: Uncategorized, by direction. */
export function uncategorizedFor(categories: readonly Category[], t: Pick<Transaction, 'amountCents'>): Category | undefined {
  const id = direction(t) === 'out' ? 'exp.uncategorized' : 'inc.uncategorized';
  return categories.find((c) => c.id === id);
}

/** "Send back to sort": what would change, without changing anything. Works for deleted rules too. */
export function previewSendBack(ledger: LedgerDocument, ruleId: Id, ids: readonly Id[]): PastPreview[] | { problem: RuleProblem } {
  if (!ledger.rules.some((r) => r.id === ruleId)) return { problem: 'not_found' };
  const ok = eligible(ledger, ruleId, ids);
  const byTarget = new Map<Id, PastPreview>();
  for (const t of ledger.transactions) {
    if (!ok.has(t.id)) continue;
    const target = uncategorizedFor(ledger.categories, t);
    if (!target) continue;
    const entry = byTarget.get(target.id) ?? { changes: [], skipped: 0, toCategoryId: target.id };
    entry.changes.push({ transaction: t, fromCategoryId: t.classification.categoryId });
    byTarget.set(target.id, entry);
  }
  return [...byTarget.values()];
}

/**
 * Takes the chosen past transactions out of a rule's hands: they go back to
 * Uncategorized and wait to be sorted. They no longer count as sorted by it.
 */
export function sendBack(ledger: LedgerDocument, ruleId: Id, ids: readonly Id[]): { ledger: LedgerDocument; changed: number } {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  if (!rule) return { ledger, changed: 0 };
  const ok = eligible(ledger, ruleId, ids);
  let changed = 0;
  const transactions = ledger.transactions.map((t) => {
    if (!ok.has(t.id)) return t;
    const target = uncategorizedFor(ledger.categories, t);
    if (!target) return t;
    changed++;
    return placeIn(t, target, {
      categoryId: target.id,
      source: 'default',
      confidence: 0,
      reasons: [`Taken back from your rule for "${rule.match.text}"`],
    });
  });
  return { ledger: { ...ledger, transactions }, changed };
}

/**
 * Does the name a rule matches contain this search text, ignoring capitals and
 * extra spaces? Used only to narrow the list; it never changes a rule.
 */
export function ruleMatches(rule: CategorizationRule, query: string): boolean {
  const tidy = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const wanted = tidy(query);
  return wanted === '' || tidy(rule.match.text).includes(wanted);
}
