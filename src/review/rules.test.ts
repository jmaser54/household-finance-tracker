// Managing category rules, on a small SYNTHETIC ledger.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/types';
import { emptyLedger, parseLedger, serializeLedger, type LedgerDocument } from '../storage/ledger';
import { looksRight, ruleFor, setCategory, winningRule } from './edits';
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
} from './rules';

let n = 0;
const now = new Date('2026-04-02T12:00:00Z');
const options = (alsoOthers: boolean) => ({ now, newId: () => `id-${++n}`, alsoOthers });

function tx(id: string, merchant: string, amountCents: number, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    accountId: 'acct-checking',
    statementIds: [],
    postedDate: '2026-03-10',
    amountCents,
    originalDescription: `${merchant.toUpperCase()} #0412`,
    merchant,
    kind: amountCents < 0 ? 'purchase' : 'income',
    classification: { categoryId: amountCents < 0 ? 'exp.uncategorized' : 'inc.uncategorized', source: 'heuristic', confidence: 0, reasons: [] },
    needsReview: true,
    dedupeKey: id,
    ...extra,
  };
}

function ledgerWith(transactions: Transaction[]): LedgerDocument {
  const ledger = emptyLedger();
  ledger.accounts.push({ id: 'acct-checking', displayName: 'Checking', kind: 'checking', institution: '', archived: false });
  ledger.transactions.push(...transactions);
  return ledger;
}
const find = (ledger: LedgerDocument, id: string) => ledger.transactions.find((t) => t.id === id)!;
const valid = (ledger: LedgerDocument) => parseLedger(serializeLedger(ledger));
function ok<T>(result: T): Exclude<T, { problem: unknown }> {
  if (typeof result === 'object' && result !== null && 'problem' in result) throw new Error(`refused: ${String(result.problem)}`);
  return result as Exclude<T, { problem: unknown }>;
}

/** Five "Corner Market" purchases; the person sorts one as Shopping and ticks "also". */
function withRule() {
  const base = ledgerWith([
    tx('a', 'Corner Market', -1_000),
    tx('b', 'Corner Market', -2_000),
    tx('c', 'Corner Market', -3_000),
    tx('d', 'Corner Market', -4_000, { classification: { categoryId: 'exp.dining', source: 'user', confidence: 1, reasons: [] } }),
    tx('e', 'Other Shop', -500),
  ]);
  const ledger = setCategory(base, 'a', 'exp.shopping', options(true)).ledger;
  return { ledger, ruleId: ledger.rules[0]!.id };
}

describe('making rules', () => {
  it('a one-time choice changes one transaction and makes no rule', () => {
    const base = ledgerWith([tx('a', 'Corner Market', -1_000), tx('b', 'Corner Market', -2_000)]);
    const { ledger } = setCategory(base, 'a', 'exp.groceries', options(false));
    expect(ledger.rules).toEqual([]);
    expect(find(ledger, 'b').classification.categoryId).toBe('exp.uncategorized');
  });

  it('"also" saves one rule, sorts the others with it, and lists it', () => {
    const { ledger, ruleId } = withRule();
    expect(activeRules(ledger)).toEqual([
      expect.objectContaining({ id: ruleId, match: expect.objectContaining({ text: 'Corner Market', direction: 'out' }), set: { categoryId: 'exp.shopping' } }),
    ]);
    // The one chosen is the person's own; b and c were sorted by the rule; d was set by hand and left alone.
    const usage = ruleUsage(ledger, ruleId);
    expect(usage.sorted.map((t) => t.id)).toEqual(['b', 'c']);
    expect(find(ledger, 'a').classification).toMatchObject({ source: 'user' });
    expect(find(ledger, 'd').classification).toMatchObject({ source: 'user', categoryId: 'exp.dining' });
    valid(ledger);
  });
});

describe('editing a rule', () => {
  it('changes only what it does to future imports; past transactions stay as they are', () => {
    const { ledger, ruleId } = withRule();
    const edited = ok(editRule(ledger, ruleId, { categoryId: 'exp.groceries' }, now)).ledger;
    expect(edited.transactions).toEqual(ledger.transactions);
    expect(edited.rules[0]).toMatchObject({ set: { categoryId: 'exp.groceries' }, updatedAt: now.toISOString() });
    expect(winningRule(ruleFor(edited.rules, { merchant: 'corner market', originalDescription: '', amountCents: -100 }))?.set.categoryId).toBe('exp.groceries');
    // The two it sorted now differ from what it says, and are shown as such.
    expect(ruleUsage(edited, ruleId).differs.map((t) => t.id)).toEqual(['b', 'c']);
    valid(edited);
  });

  it('can change the name it matches, but not to one another rule already has', () => {
    let { ledger, ruleId } = withRule();
    ledger = setCategory(ledger, 'e', 'exp.health', options(true)).ledger;
    const renamed = ok(editRule(ledger, ruleId, { name: '  Corner Mkt ' }, now)).ledger;
    expect(renamed.rules.find((r) => r.id === ruleId)!.match.text).toBe('Corner Mkt');
    expect(winningRule(ruleFor(renamed.rules, { merchant: 'Corner Market', originalDescription: '', amountCents: -100 }))).toBeUndefined();
    expect(renamed.transactions).toEqual(ledger.transactions);
    expect(editRule(ledger, ruleId, { name: 'other shop' }, now)).toEqual({ problem: 'same_as_another_rule' });
    expect(editRule(ledger, ruleId, { name: '   ' }, now)).toEqual({ problem: 'empty_name' });
    expect(editRule(ledger, ruleId, { categoryId: 'no.such' }, now)).toEqual({ problem: 'unknown_category' });
    expect(editRule(ledger, ruleId, {}, now)).toEqual({ problem: 'unchanged' });
  });
});

describe('deleting a rule', () => {
  it('stops it sorting future imports and changes no transaction', () => {
    const { ledger, ruleId } = withRule();
    const deleted = ok(deleteRule(ledger, ruleId, now)).ledger;
    expect(deleted.transactions).toEqual(ledger.transactions);
    expect(activeRules(deleted)).toEqual([]);
    expect(winningRule(ruleFor(deleted.rules, { merchant: 'Corner Market', originalDescription: '', amountCents: -100 }))).toBeUndefined();
    // Kept, so what it sorted can still be traced and reviewed.
    expect(deleted.rules).toHaveLength(1);
    expect(ruleUsage(deleted, ruleId).sorted.map((t) => t.id)).toEqual(['b', 'c']);
    expect(editRule(deleted, ruleId, { categoryId: 'exp.groceries' }, now)).toEqual({ problem: 'deleted' });
    valid(deleted);
  });

  it('ticking "also" again afterwards makes a new rule rather than reviving the deleted one', () => {
    const { ledger, ruleId } = withRule();
    const deleted = ok(deleteRule(ledger, ruleId, now)).ledger;
    const again = setCategory(deleted, 'b', 'exp.groceries', options(true)).ledger;
    expect(again.rules).toHaveLength(2);
    expect(again.rules.find((r) => r.id === ruleId)).toMatchObject({ deletedAt: now.toISOString(), set: { categoryId: 'exp.shopping' } });
    expect(winningRule(ruleFor(again.rules, { merchant: 'Corner Market', originalDescription: '', amountCents: -100 }))?.id).not.toBe(ruleId);
  });
});

describe('correcting past transactions', () => {
  it('previews, then moves only the chosen ones the rule sorted into its current category', () => {
    const { ledger, ruleId } = withRule();
    const edited = ok(editRule(ledger, ruleId, { categoryId: 'exp.groceries' }, now)).ledger;
    // Asking for everything, including the person's own and an unrelated one.
    const preview = ok(previewBringInLine(edited, ruleId, ['a', 'b', 'd', 'e']));
    expect(preview.changes.map((c) => [c.transaction.id, c.fromCategoryId])).toEqual([['b', 'exp.shopping']]);
    expect(preview.skipped).toBe(3);
    expect(find(edited, 'b').classification.categoryId).toBe('exp.shopping'); // a preview changes nothing

    const { ledger: fixed, changed } = bringInLine(edited, ruleId, ['a', 'b', 'd', 'e']);
    expect(changed).toBe(1);
    expect(find(fixed, 'b').classification).toMatchObject({ categoryId: 'exp.groceries', source: 'rule', ruleId });
    expect(find(fixed, 'c').classification.categoryId).toBe('exp.shopping'); // not chosen
    expect(find(fixed, 'a')).toEqual(find(edited, 'a'));
    expect(find(fixed, 'd')).toEqual(find(edited, 'd'));
    expect(find(fixed, 'e')).toEqual(find(edited, 'e'));
    valid(fixed);
  });

  it('sends chosen ones back to sort, even after the rule is deleted, keeping names and notes', () => {
    const { ledger, ruleId } = withRule();
    const named = {
      ...ledger,
      transactions: ledger.transactions.map((t) => (t.id === 'b' ? { ...t, merchant: 'My market', note: 'Birthday cake' } : t)),
    };
    const deleted = ok(deleteRule(named, ruleId, now)).ledger;
    const preview = ok(previewSendBack(deleted, ruleId, ['b', 'a']));
    expect(preview.map((p) => [p.toCategoryId, p.changes.map((c) => c.transaction.id)])).toEqual([['exp.uncategorized', ['b']]]);

    const { ledger: back, changed } = sendBack(deleted, ruleId, ['b', 'a']);
    expect(changed).toBe(1);
    expect(find(back, 'b')).toMatchObject({
      merchant: 'My market',
      note: 'Birthday cake',
      originalDescription: 'CORNER MARKET #0412',
      classification: { categoryId: 'exp.uncategorized', source: 'default' },
    });
    expect(find(back, 'b').classification.ruleId).toBeUndefined();
    expect(ruleUsage(back, ruleId).sorted.map((t) => t.id)).toEqual(['c']);
    expect(find(back, 'a')).toEqual(find(deleted, 'a'));
    valid(back);
  });

  it("never touches one the person confirmed, even if the rule sorted it first", () => {
    const { ledger, ruleId } = withRule();
    const confirmed = looksRight(ledger, 'c');
    expect(ruleUsage(confirmed, ruleId)).toMatchObject({ sorted: [expect.objectContaining({ id: 'b' })], yours: [expect.objectContaining({ id: 'c' })] });
    const edited = ok(editRule(confirmed, ruleId, { categoryId: 'exp.groceries' }, now)).ledger;
    expect(bringInLine(edited, ruleId, ['b', 'c']).ledger.transactions.find((t) => t.id === 'c')).toEqual(find(edited, 'c'));
    expect(sendBack(edited, ruleId, ['c']).changed).toBe(0);
  });
});

describe('attribution that is not recorded', () => {
  it('is counted, shown under no rule, and never changed by rule actions', () => {
    const { ledger, ruleId } = withRule();
    const odd = ledgerWith([
      tx('x', 'Corner Market', -700, { needsReview: false, classification: { categoryId: 'exp.shopping', source: 'rule', confidence: 0.9, reasons: [] } }),
      tx('y', 'Corner Market', -800, { needsReview: false, classification: { categoryId: 'exp.shopping', source: 'rule', confidence: 0.9, ruleId: 'gone', reasons: [] } }),
    ]);
    const mixed = { ...ledger, transactions: [...ledger.transactions, ...odd.transactions] };
    expect(unknownRuleTransactions(mixed).map((t) => t.id)).toEqual(['x', 'y']);
    expect(ruleUsage(mixed, ruleId).sorted.map((t) => t.id)).toEqual(['b', 'c']);
    expect(sendBack(mixed, ruleId, ['x', 'y']).changed).toBe(0);
    expect(bringInLine(mixed, ruleId, ['x', 'y']).changed).toBe(0);
  });
});

describe('searching rules', () => {
  it('matches the name a rule looks for, ignoring capitals and extra spaces, and changes nothing', () => {
    const { ledger } = withRule();
    const rule = ledger.rules[0]!;
    const before = serializeLedger(ledger);
    expect(ruleMatches(rule, 'corner')).toBe(true);
    expect(ruleMatches(rule, 'CORNER   market')).toBe(true);
    expect(ruleMatches(rule, '  ')).toBe(true);
    expect(ruleMatches(rule, 'market corner')).toBe(false);
    expect(ruleMatches(rule, 'shopping')).toBe(false); // the category's name isn't searched
    expect(serializeLedger(ledger)).toBe(before);
  });
});
