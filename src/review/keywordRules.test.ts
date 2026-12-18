// Keyword rules ("the statement says …"), on small SYNTHETIC ledgers.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/types';
import { emptyLedger, parseLedger, serializeLedger, type LedgerDocument } from '../storage/ledger';
import { looksRight, ruleFor, setCategory, upgradeLedger, winningRule } from './edits';
import {
  addKeywordRule,
  applyToPast,
  bringInLine,
  deleteRule,
  editRule,
  previewApplyToPast,
  previewBringInLine,
  previewKeywordRule,
  previewSendBack,
  ruleConflicts,
  ruleMatches,
  ruleUsage,
  sendBack,
} from './rules';

let n = 0;
const now = new Date('2026-04-02T12:00:00Z');
const newId = () => `id-${++n}`;

function tx(id: string, description: string, amountCents: number, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    accountId: 'acct-checking',
    statementIds: [],
    postedDate: '2026-03-10',
    amountCents,
    originalDescription: description,
    merchant: description.split(' ')[0]!,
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
const add = (ledger: LedgerDocument, text: string, categoryId: string, direction?: 'in' | 'out') =>
  ok(addKeywordRule(ledger, { text, categoryId, ...(direction ? { direction } : {}) }, now, newId));

/** Bank surcharges, a person's own choice, a confirmed one, a transfer and a split. */
function history() {
  return ledgerWith([
    tx('a', 'ATM SURCHARGE 123 MAIN ST', -300),
    tx('b', 'atm   surcharge 9 elm', -250),
    tx('c', 'ATM SURCHARGE REFUND', 300), // money coming in
    tx('d', 'ATM SURCHARGE 77', -300, { classification: { categoryId: 'exp.fees', source: 'user', confidence: 1, reasons: [] }, needsReview: false }),
    tx('e', 'ATM SURCHARGE 88', -300, { classification: { categoryId: 'exp.other', source: 'heuristic', confidence: 0.5, reasons: [] } }),
    tx('f', 'ATM SURCHARGE XFER', -300, { kind: 'transfer', transferGroupId: 'g1', classification: { categoryId: 'xfer.internal', source: 'heuristic', confidence: 0.9, reasons: [] } }),
    tx('g', 'ATM SURCHARGE SPLIT', -300, { splits: [{ categoryId: 'exp.fees', amountCents: -100 }, { categoryId: 'exp.other', amountCents: -200 }] }),
    tx('h', 'COFFEE', -450),
  ]);
}

describe('ruleFor: which rule sorts a transaction', () => {
  const subject = (originalDescription: string, amountCents = -100, merchant = 'Somewhere') => ({ merchant, originalDescription, amountCents });

  it('matches the keyword anywhere in the statement description, ignoring capitals and repeated spaces', () => {
    const { ledger, rule } = add(emptyLedger(), '  ATM   Surcharge ', 'exp.cash', 'out');
    expect(rule.match).toEqual({ field: 'description', mode: 'contains', text: 'ATM Surcharge', direction: 'out' });
    expect(winningRule(ruleFor(ledger.rules, subject('POS atm  SURCHARGE 12')))?.id).toBe(rule.id);
    expect(ruleFor(ledger.rules, subject('ATM WITHDRAWAL'))).toBeUndefined();
    expect(ruleFor(ledger.rules, subject('ATM SURCHARGE', 100))).toBeUndefined(); // money coming in
  });

  it('an exact name rule beats a keyword rule; the longest keyword beats shorter ones', () => {
    let ledger = ledgerWith([tx('a', 'ATM SURCHARGE', -300, { merchant: 'Bank' })]);
    ledger = setCategory(ledger, 'a', 'exp.fees', { now, newId, alsoOthers: true }).ledger;
    const named = ledger.rules[0]!;
    ledger = add(ledger, 'ATM SURCHARGE', 'exp.cash').ledger;
    const longer = add(ledger, 'ATM', 'exp.other').ledger;
    expect(winningRule(ruleFor(longer.rules, subject('ATM SURCHARGE', -1, 'Bank')))?.id).toBe(named.id);
    expect(winningRule(ruleFor(longer.rules, subject('ATM SURCHARGE', -1, 'Other')))?.set.categoryId).toBe('exp.cash');
    expect(winningRule(ruleFor(longer.rules, subject('ATM FEE', -1, 'Other')))?.set.categoryId).toBe('exp.other');
  });

  it('equal-length keywords into different categories conflict; into the same category the oldest wins', () => {
    const two = add(add(emptyLedger(), 'ATM', 'exp.cash').ledger, 'FEE', 'exp.fees').ledger;
    const match = ruleFor(two.rules, subject('ATM FEE'));
    expect(match && 'conflict' in match && match.conflict.map((r) => r.match.text)).toEqual(['ATM', 'FEE']);
    const same = add(add(emptyLedger(), 'ATM', 'exp.fees').ledger, 'FEE', 'exp.fees').ledger;
    expect(winningRule(ruleFor(same.rules, subject('ATM FEE')))?.match.text).toBe('ATM');
  });

  it('deleted rules never match', () => {
    const { ledger, rule } = add(emptyLedger(), 'ATM', 'exp.cash');
    const deleted = ok(deleteRule(ledger, rule.id, now)).ledger;
    expect(ruleFor(deleted.rules, subject('ATM'))).toBeUndefined();
  });

  it('upgrading an opened household never applies rules to saved transactions', () => {
    const ledger = add(history(), 'ATM SURCHARGE', 'exp.cash').ledger;
    expect(upgradeLedger(ledger).transactions).toEqual(ledger.transactions);
  });
});

describe('adding and editing keyword rules', () => {
  it('adds one, changing no transaction', () => {
    const base = history();
    const { ledger, rule } = add(base, 'ATM Surcharge', 'exp.cash', 'out');
    expect(ledger.transactions).toEqual(base.transactions);
    expect(rule).toMatchObject({ origin: 'user_created', set: { categoryId: 'exp.cash' }, createdAt: now.toISOString() });
    valid(ledger);
  });

  it('refuses empty text, unknown or moves-between-accounts categories, and a duplicate keyword', () => {
    const ledger = add(emptyLedger(), 'ATM Surcharge', 'exp.cash', 'out').ledger;
    const attempt = (text: string, categoryId: string, direction?: 'in' | 'out') =>
      addKeywordRule(ledger, { text, categoryId, ...(direction ? { direction } : {}) }, now, newId);
    expect(attempt('   ', 'exp.cash')).toEqual({ problem: 'empty_name' });
    expect(attempt('FEE', 'no.such')).toEqual({ problem: 'unknown_category' });
    expect(attempt('FEE', 'xfer.internal')).toEqual({ problem: 'moves_category' });
    expect(attempt(' atm  SURCHARGE', 'exp.fees', 'out')).toEqual({ problem: 'same_as_another_rule' });
    expect('ledger' in attempt('atm surcharge', 'exp.fees', 'in')).toBe(true); // another direction is another rule
    expect('ledger' in attempt('atm surcharge', 'exp.fees')).toBe(true);
  });

  it('a keyword rule and an exact name rule with the same text are not the same rule', () => {
    let ledger = ledgerWith([tx('a', 'ATM', -300, { merchant: 'ATM' }), tx('b', 'ATM', -300, { merchant: 'ATM' })]);
    ledger = setCategory(ledger, 'a', 'exp.fees', { now, newId, alsoOthers: true }).ledger;
    const named = ledger.rules[0]!;
    const { ledger: withKeyword, rule } = add(ledger, 'CASH', 'exp.cash', 'out');
    expect(editRule(withKeyword, rule.id, { name: 'atm' }, now)).toHaveProperty('ledger');
    expect(editRule(withKeyword, named.id, { name: 'Cash' }, now)).toHaveProperty('ledger');
  });

  it('edits change future imports only, and keep the keyword rule a keyword rule', () => {
    const base = add(history(), 'ATM Surcharge', 'exp.cash', 'out');
    const edited = ok(editRule(base.ledger, base.rule.id, { name: '  ATM   fee ', categoryId: 'exp.fees' }, now)).ledger;
    expect(edited.transactions).toEqual(base.ledger.transactions);
    expect(edited.rules[0]).toMatchObject({ match: { field: 'description', mode: 'contains', text: 'ATM fee', direction: 'out' }, set: { categoryId: 'exp.fees' } });
    expect(editRule(base.ledger, base.rule.id, { categoryId: 'xfer.card_payment' }, now)).toEqual({ problem: 'moves_category' });
    const two = add(base.ledger, 'FEE', 'exp.fees', 'out');
    expect(editRule(two.ledger, two.rule.id, { name: 'atm surcharge' }, now)).toEqual({ problem: 'same_as_another_rule' });
  });

  it('round-trips through saving and opening unchanged (no schema change needed)', () => {
    const ledger = add(history(), 'ATM Surcharge', 'exp.cash', 'out').ledger;
    const saved = serializeLedger(ledger);
    expect(parseLedger(saved)).toEqual(ledger);
    expect(serializeLedger(parseLedger(saved))).toBe(saved);
  });
});

describe('sorting past matches', () => {
  it('previews what would change and why the rest stay, changing nothing', () => {
    const { ledger, rule } = add(history(), 'ATM Surcharge', 'exp.cash', 'out');
    const before = serializeLedger(ledger);
    const preview = ok(previewApplyToPast(ledger, rule.id));
    expect(preview.matched).toBe(6); // not c (money coming in) or h
    expect(preview.changes.map((c) => [c.transaction.id, c.fromCategoryId])).toEqual([
      ['a', 'exp.uncategorized'],
      ['b', 'exp.uncategorized'],
      ['e', 'exp.other'],
    ]);
    expect(preview.left).toEqual({ yours: 2, other_rule: 0, move: 1, disagree: 0, already: 0 });
    expect(serializeLedger(ledger)).toBe(before);
  });

  it('applies to the chosen ones only, recorded as sorted by the rule', () => {
    const { ledger, rule } = add(history(), 'ATM Surcharge', 'exp.cash', 'out');
    const { ledger: after, changed } = applyToPast(ledger, rule.id, ['a', 'b', 'd', 'f', 'g', 'h']);
    expect(changed).toBe(2);
    expect(find(after, 'a')).toMatchObject({
      kind: 'purchase',
      needsReview: false,
      classification: { categoryId: 'exp.cash', source: 'rule', ruleId: rule.id, confidence: 0.9, reasons: ['Your rule: statement says “ATM Surcharge”'] },
    });
    for (const id of ['c', 'd', 'e', 'f', 'g', 'h']) expect(find(after, id)).toEqual(find(ledger, id));
    expect(ruleUsage(after, rule.id).sorted.map((t) => t.id)).toEqual(['a', 'b']);
    valid(after);
  });

  it('never touches a transaction the person set or confirmed with "Looks right"', () => {
    const base = history();
    const confirmed = looksRight(base, 'e'); // the app's guess (Other), confirmed by the person
    const { ledger, rule } = add(confirmed, 'ATM Surcharge', 'exp.cash', 'out');
    const preview = ok(previewApplyToPast(ledger, rule.id));
    expect(preview.changes.map((c) => c.transaction.id)).toEqual(['a', 'b']);
    expect(preview.left.yours).toBe(3);
    const after = applyToPast(ledger, rule.id, ['a', 'b', 'd', 'e']).ledger;
    expect(find(after, 'd')).toEqual(find(ledger, 'd'));
    expect(find(after, 'e')).toEqual(find(ledger, 'e'));
  });

  it('respects precedence and disagreements on past transactions too', () => {
    let ledger = history();
    ledger = add(ledger, 'ATM', 'exp.other', 'out').ledger;
    const longer = add(ledger, 'SURCHARGE 123', 'exp.fees');
    // "ATM" loses to the longer keyword on a, and sorts the others.
    const atm = longer.ledger.rules[0]!;
    const atmPreview = ok(previewApplyToPast(longer.ledger, atm.id));
    expect(atmPreview.changes.map((c) => c.transaction.id)).toEqual(['b']); // e is already in Other
    expect(atmPreview.left).toMatchObject({ other_rule: 1, already: 1 });
    expect(applyToPast(longer.ledger, atm.id, ['a']).changed).toBe(0);

    // A tie with a different category: neither applies, and both are reported.
    const tie = add(ledger, 'SURCHARGE', 'exp.fees', 'out');
    const tieOther = add(tie.ledger, 'surcharge', 'exp.cash');
    const preview = ok(previewApplyToPast(tieOther.ledger, tie.rule.id));
    expect(preview.changes).toEqual([]);
    expect(preview.left.disagree).toBe(3); // a, b and e
    expect(preview.disagreesWith.map((r) => r.id)).toEqual([tieOther.rule.id]);
    expect(applyToPast(tieOther.ledger, tie.rule.id, ['a', 'b', 'e']).changed).toBe(0);
    expect(ruleConflicts(tieOther.ledger)).toEqual([
      { rules: [tie.rule, tieOther.rule], transactions: expect.arrayContaining([expect.objectContaining({ id: 'a' })]) },
    ]);
    expect(ruleConflicts(tieOther.ledger)[0]!.transactions).toHaveLength(6);
    // Deleting one ends the disagreement.
    expect(ruleConflicts(ok(deleteRule(tieOther.ledger, tieOther.rule.id, now)).ledger)).toEqual([]);
  });

  it('the form preview counts what a new keyword would do, and warns about ties', () => {
    const ledger = add(history(), 'SURCHARGE', 'exp.fees', 'out').ledger;
    const preview = ok(previewKeywordRule(ledger, { text: 'Surcharge', categoryId: 'exp.cash' }));
    expect(preview.left.disagree).toBe(3); // a, b and e; c (money coming in) only the new one matches
    expect(preview.changes.map((c) => c.transaction.id)).toEqual(['c']);
    expect(preview.disagreesWith.map((r) => r.match.text)).toEqual(['SURCHARGE']);
    expect(previewKeywordRule(ledger, { text: '', categoryId: 'exp.cash' })).toEqual({ problem: 'empty_name' });
    expect(ledger.rules).toHaveLength(1);
  });
});

describe('the other rule tools work for keyword rules', () => {
  const sorted = () => {
    const { ledger, rule } = add(history(), 'ATM Surcharge', 'exp.cash', 'out');
    return { ledger: applyToPast(ledger, rule.id, ['a', 'b', 'e']).ledger, rule };
  };

  it('usage, bringing in line and sending back', () => {
    const { ledger, rule } = sorted();
    expect(ruleUsage(ledger, rule.id).sorted.map((t) => t.id)).toEqual(['a', 'b', 'e']);
    const edited = ok(editRule(ledger, rule.id, { categoryId: 'exp.fees' }, now)).ledger;
    expect(ruleUsage(edited, rule.id).differs.map((t) => t.id)).toEqual(['a', 'b', 'e']);
    expect(ok(previewBringInLine(edited, rule.id, ['a', 'd'])).changes.map((c) => c.transaction.id)).toEqual(['a']);
    const lined = bringInLine(edited, rule.id, ['a', 'd']);
    expect(lined.changed).toBe(1);
    expect(find(lined.ledger, 'a').classification).toMatchObject({ categoryId: 'exp.fees', reasons: ['Your rule: statement says “ATM Surcharge”'] });
    const deleted = ok(deleteRule(lined.ledger, rule.id, now)).ledger;
    expect(deleted.transactions).toEqual(lined.ledger.transactions);
    expect(ok(previewSendBack(deleted, rule.id, ['b', 'd'])).flatMap((p) => p.changes.map((c) => c.transaction.id))).toEqual(['b']);
    const back = sendBack(deleted, rule.id, ['b', 'd']);
    expect(back.changed).toBe(1);
    expect(find(back.ledger, 'b').classification).toMatchObject({ categoryId: 'exp.uncategorized', source: 'default' });
    expect(find(back.ledger, 'd')).toEqual(find(deleted, 'd'));
  });

  it('search finds them by keyword', () => {
    const { rule } = sorted();
    expect(ruleMatches(rule, 'surcharge')).toBe(true);
    expect(ruleMatches(rule, 'coffee')).toBe(false);
  });
});
