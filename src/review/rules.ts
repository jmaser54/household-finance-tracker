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
import { direction, isKeywordRule, sameName, placeIn, ruleFor, ruleMatchesTransaction, ruleReason, tidyText } from './edits';

export type RuleProblem =
  | 'not_found'
  | 'deleted'
  | 'empty_name'
  | 'unknown_category'
  /** Keyword rules sort into Spending or Money in only, never into moves between accounts. */
  | 'moves_category'
  | 'same_as_another_rule'
  | 'unchanged';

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
  const keyword = isKeywordRule(rule);
  const name = keyword ? tidyKeyword(change.name ?? rule.match.text) : (change.name ?? rule.match.text).trim();
  const categoryId = change.categoryId ?? ruleCategory(rule);
  if (!name) return { problem: 'empty_name' };
  const category = categoryId ? ledger.categories.find((c) => c.id === categoryId) : undefined;
  if (!category) return { problem: 'unknown_category' };
  if (keyword && category.kind === 'transfer') return { problem: 'moves_category' };
  if (name === rule.match.text && categoryId === ruleCategory(rule)) return { problem: 'unchanged' };
  const clash = activeRules(ledger).some(
    (r) =>
      r.id !== rule.id &&
      r.match.field === rule.match.field &&
      r.match.mode === rule.match.mode &&
      (keyword ? tidyText(r.match.text) === tidyText(name) : sameName(r.match.text, name)) &&
      r.match.direction === rule.match.direction,
  );
  if (clash) return { problem: 'same_as_another_rule' };
  const next: CategorizationRule = {
    ...rule,
    match: { ...rule.match, text: name },
    set: { ...rule.set, categoryId: category.id },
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
          reasons: [ruleReason(rule, category)],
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
  const wanted = tidyText(query);
  return wanted === '' || tidyText(rule.match.text).includes(wanted);
}

/** A keyword as saved: outer spaces gone and inner runs of spaces made one, capitals kept. */
const tidyKeyword = (text: string) => text.trim().replace(/\s+/g, ' ');

export interface KeywordRuleInput {
  /** What the statement says, anywhere in its original description. */
  text: string;
  categoryId: Id;
  /** Money going out, coming in, or either when absent. */
  direction?: 'in' | 'out';
}

/**
 * Saves a keyword rule: transactions imported from now on whose statement
 * description contains the keyword go to its category (see `ruleFor` for
 * which rule wins). No past transaction changes; that is `applyToPast`.
 */
export function addKeywordRule(
  ledger: LedgerDocument,
  input: KeywordRuleInput,
  now: Date,
  newId: () => Id,
): { ledger: LedgerDocument; rule: CategorizationRule } | { problem: RuleProblem } {
  const text = tidyKeyword(input.text);
  if (!text) return { problem: 'empty_name' };
  const category = ledger.categories.find((c) => c.id === input.categoryId);
  if (!category) return { problem: 'unknown_category' };
  if (category.kind === 'transfer') return { problem: 'moves_category' };
  const clash = activeRules(ledger).some(
    (r) => isKeywordRule(r) && tidyText(r.match.text) === tidyText(text) && r.match.direction === input.direction,
  );
  if (clash) return { problem: 'same_as_another_rule' };
  const rule: CategorizationRule = {
    id: newId(),
    match: { field: 'description', mode: 'contains', text, ...(input.direction ? { direction: input.direction } : {}) },
    set: { categoryId: category.id },
    origin: 'user_created',
    createdAt: now.toISOString(),
  };
  return { ledger: { ...ledger, rules: [...ledger.rules, rule] }, rule };
}

/** Why a past transaction the rule matches would be left as it is. */
export type LeftAloneReason =
  /** Set or confirmed by the person, or split by them. */
  | 'yours'
  /** Another rule outranks this one for it (an exact name, or a longer keyword). */
  | 'other_rule'
  /** One side of a move between the household's accounts. */
  | 'move'
  /** Rules tied for it disagree, so none applies. */
  | 'disagree'
  /** Already in the rule's category. */
  | 'already';

export interface ApplyToPastPreview {
  toCategoryId: Id;
  /** Every saved transaction the rule matches on its own. */
  matched: number;
  /** Those that would change, with their category now. */
  changes: { transaction: Transaction; fromCategoryId: Id }[];
  /** How many matches are left as they are, and why. */
  left: Record<LeftAloneReason, number>;
  /** The other rules this one ties with on some past transaction. */
  disagreesWith: CategorizationRule[];
}

/** What sorting past matches with this rule would do, without changing anything. */
export function previewApplyToPast(ledger: LedgerDocument, ruleId: Id): ApplyToPastPreview | { problem: RuleProblem } {
  const rule = ledger.rules.find((r) => r.id === ruleId);
  if (!rule) return { problem: 'not_found' };
  if (rule.deletedAt) return { problem: 'deleted' };
  const toCategoryId = ruleCategory(rule);
  if (!toCategoryId || !ledger.categories.some((c) => c.id === toCategoryId)) return { problem: 'unknown_category' };
  const rules = activeRules(ledger);
  const left: Record<LeftAloneReason, number> = { yours: 0, other_rule: 0, move: 0, disagree: 0, already: 0 };
  const changes: ApplyToPastPreview['changes'] = [];
  const disagreesWith = new Map<Id, CategorizationRule>();
  let matched = 0;
  for (const t of ledger.transactions) {
    if (!ruleMatchesTransaction(rule, t)) continue;
    matched++;
    const winner = ruleFor(rules, t);
    if (t.classification.source === 'user' || t.splits) left.yours++;
    else if (t.transferGroupId || t.kind === 'transfer' || t.kind === 'card_payment') left.move++;
    else if (winner && 'conflict' in winner) {
      left.disagree++;
      for (const r of winner.conflict) if (r.id !== rule.id) disagreesWith.set(r.id, r);
    } else if (winner?.rule.id !== rule.id) left.other_rule++;
    else if (t.classification.categoryId === toCategoryId) left.already++;
    else changes.push({ transaction: t, fromCategoryId: t.classification.categoryId });
  }
  return { toCategoryId, matched, changes, left, disagreesWith: [...disagreesWith.values()] };
}

/**
 * Sorts the chosen past transactions with this rule, after `previewApplyToPast`.
 * Eligibility is checked again here: anything the person set or confirmed,
 * moves between accounts, split transactions, and ones another rule outranks
 * or rules disagree about are never changed.
 */
export function applyToPast(ledger: LedgerDocument, ruleId: Id, ids: readonly Id[]): { ledger: LedgerDocument; changed: number } {
  const preview = previewApplyToPast(ledger, ruleId);
  if ('problem' in preview) return { ledger, changed: 0 };
  const chosen = new Set(ids);
  const ok = new Set(preview.changes.map((c) => c.transaction.id).filter((id) => chosen.has(id)));
  if (ok.size === 0) return { ledger, changed: 0 };
  const rule = ledger.rules.find((r) => r.id === ruleId)!;
  const category = ledger.categories.find((c) => c.id === preview.toCategoryId)!;
  const transactions = ledger.transactions.map((t) =>
    ok.has(t.id)
      ? placeIn(t, category, { categoryId: category.id, source: 'rule', confidence: 0.9, ruleId: rule.id, reasons: [ruleReason(rule, category)] })
      : t,
  );
  return { ledger: { ...ledger, transactions }, changed: ok.size };
}

const PREVIEW_ID = 'keyword-rule-preview';

/**
 * The live line under the new keyword rule form: what the rule would match
 * among saved transactions if it were saved now. Changes nothing.
 */
export function previewKeywordRule(ledger: LedgerDocument, input: KeywordRuleInput): ApplyToPastPreview | { problem: RuleProblem } {
  const added = addKeywordRule(ledger, input, new Date(0), () => PREVIEW_ID);
  if ('problem' in added) return added;
  return previewApplyToPast(added.ledger, PREVIEW_ID);
}

export interface RuleConflict {
  /** Keyword rules in use that tie on these transactions and point to different categories. */
  rules: CategorizationRule[];
  /** Saved transactions they disagree about. */
  transactions: Transaction[];
}

/** Sets of keyword rules that disagree about at least one saved transaction. */
export function ruleConflicts(ledger: LedgerDocument): RuleConflict[] {
  const rules = activeRules(ledger);
  if (!rules.some(isKeywordRule)) return [];
  const byRules = new Map<string, RuleConflict>();
  for (const t of ledger.transactions) {
    const match = ruleFor(rules, t);
    if (!match || !('conflict' in match)) continue;
    const key = match.conflict.map((r) => r.id).join(' ');
    const entry = byRules.get(key) ?? { rules: match.conflict, transactions: [] };
    entry.transactions.push(t);
    byRules.set(key, entry);
  }
  return [...byRules.values()];
}
