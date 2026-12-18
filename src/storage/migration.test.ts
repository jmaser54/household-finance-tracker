// Upgrading from the previous data model (schema version 1), with a SYNTHETIC
// household written exactly as version 1 of the app saved it. Every name,
// amount and note is invented.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../domain/categories';
import { summarize } from '../domain/calculations';
import { SCHEMA_VERSION, type Category, type Transaction } from '../domain/types';
import { ruleFor, setCategory, upgradeLedger, winningRule } from '../review/edits';
import { addCategory, renameCategory, setCategoryHidden, setCategoryIcon } from '../review/categories';
import { activeRules, ruleUsage, unknownRuleTransactions } from '../review/rules';
import { confirmRestore, makeBackup, openBackup, openHousehold, saveHousehold } from './household';
import { parseLedger, serializeLedger } from './ledger';
import { memoryBackend } from './vault';

const PASS = 'a long enough passphrase';

const t = (id: string, extra: Partial<Transaction> & Pick<Transaction, 'amountCents' | 'merchant' | 'originalDescription' | 'classification'>): Transaction => ({
  id,
  accountId: 'acct-1',
  statementIds: ['stmt-1'],
  postedDate: '2026-03-05',
  kind: extra.amountCents < 0 ? 'purchase' : 'income',
  needsReview: false,
  dedupeKey: `key-${id}`,
  ...extra,
});

/** The categories as versions 1 to 3 saved them: today's (with Personal Care hidden), plus the four built-ins retired in version 4. */
const OLD_DEFAULTS: Category[] = [
  // Personal Care was hidden until version 4's app offered it again.
  ...DEFAULT_CATEGORIES.map((c) => (c.id === 'exp.personal' ? { ...c, hidden: true } : { ...c })),
  { id: 'exp.childcare_school', name: 'Childcare & School', kind: 'expense', builtIn: true, prominent: true, hidden: true },
  { id: 'exp.kids', name: 'Kids & Family', kind: 'expense', builtIn: true, hidden: true },
  { id: 'exp.insurance', name: 'Insurance', kind: 'expense', builtIn: true, hidden: true },
  { id: 'exp.taxes', name: 'Taxes', kind: 'expense', builtIn: true, hidden: true },
];

/** A version 1 household: statements, renamed and noted transactions, one-time choices, a rule and what it sorted. */
const V1 = {
  schemaVersion: 1,
  accounts: [{ id: 'acct-1', displayName: 'Checking ending 0000', kind: 'checking', institution: 'Example Bank', last4: '0000', parserId: 'generic', archived: false }],
  statements: [
    {
      id: 'stmt-1', accountId: 'acct-1', periodStart: '2026-03-01', periodEnd: '2026-03-31', openingBalanceCents: 100_000, closingBalanceCents: 91_000,
      fileSha256: 'synthetic-sha-1', parserId: 'generic', parserVersion: 3, transactionCount: 6,
      validation: { status: 'verified', checks: [{ label: 'Opening + activity = closing balance', passed: true }] },
      importedAt: '2026-04-01T10:00:00.000Z', importBatchId: 'batch-1',
    },
  ],
  transactions: [
    // A one-time choice, renamed, with a note.
    t('t-user', {
      amountCents: -4_500, merchant: 'Our bakery', note: 'Cake for the party', originalDescription: 'SAMPLE BAKERY 0123',
      classification: { categoryId: 'exp.dining', source: 'user', confidence: 1, reasons: ['You chose this'] },
    }),
    // The one the person chose when ticking "also" (their own), and the two the rule sorted.
    t('t-chosen', {
      amountCents: -2_000, merchant: 'Corner Market', originalDescription: 'CORNER MARKET 1',
      classification: { categoryId: 'exp.shopping', source: 'user', confidence: 1, reasons: ['You chose this'] },
    }),
    t('t-rule-1', {
      amountCents: -3_000, merchant: 'Corner Market', originalDescription: 'CORNER MARKET 2',
      classification: { categoryId: 'exp.shopping', source: 'rule', confidence: 0.9, ruleId: 'rule-1', reasons: ['You chose Shopping for every "Corner Market"'] },
    }),
    t('t-rule-2', {
      amountCents: -1_000, merchant: 'Corner Market', originalDescription: 'CORNER MARKET 3', postedDate: '2026-03-20',
      classification: { categoryId: 'exp.shopping', source: 'rule', confidence: 0.9, ruleId: 'rule-1', reasons: ['You chose Shopping for every "Corner Market"'] },
    }),
    // Sorted by the rule, then confirmed with "Looks right".
    t('t-confirmed', {
      amountCents: -500, merchant: 'Corner Market', originalDescription: 'CORNER MARKET 4',
      classification: { categoryId: 'exp.shopping', source: 'user', confidence: 1, ruleId: 'rule-1', reasons: ['You confirmed this'] },
    }),
    // A built-in guess, still waiting to be sorted.
    t('t-waiting', {
      amountCents: -900, merchant: 'Example Outfitters', originalDescription: 'EXAMPLE OUTFITTERS', needsReview: true,
      classification: { categoryId: 'exp.uncategorized', source: 'heuristic', confidence: 0.3, reasons: [] },
    }),
  ],
  categories: OLD_DEFAULTS,
  rules: [
    {
      id: 'rule-1', match: { field: 'merchant', mode: 'equals', text: 'Corner Market', direction: 'out' }, set: { categoryId: 'exp.shopping' },
      origin: 'user_correction', createdAt: '2026-04-01T11:00:00.000Z',
    },
  ],
  settings: { householdName: '', reviewThreshold: 0.8, lastBackupAt: '2026-04-02T09:00:00.000Z' },
};
const V1_JSON = JSON.stringify(V1);

describe('opening data saved by version 1', () => {
  it('keeps every statement, transaction, name, note, choice and rule; only the version number and unused retired categories change', () => {
    const opened = parseLedger(V1_JSON);
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect({ ...opened, schemaVersion: 1, categories: OLD_DEFAULTS }).toEqual(V1);
    // Opening also offers Personal Care again, as the household never hid it itself.
    expect(upgradeLedger(opened).categories).toEqual(DEFAULT_CATEGORIES);
    // The app's on-open upgrade doesn't touch any of it either.
    expect(upgradeLedger(opened).transactions).toEqual(V1.transactions);
  });

  it('shows the old rule as in use, with exactly the transactions it recorded sorting, and nothing unknown', () => {
    const opened = parseLedger(V1_JSON);
    expect(activeRules(opened).map((r) => r.id)).toEqual(['rule-1']);
    expect(ruleUsage(opened, 'rule-1')).toMatchObject({
      sorted: [expect.objectContaining({ id: 't-rule-1' }), expect.objectContaining({ id: 't-rule-2' })],
      differs: [],
      yours: [expect.objectContaining({ id: 't-confirmed' })],
    });
    expect(unknownRuleTransactions(opened)).toEqual([]);
    // It still sorts future imports.
    expect(winningRule(ruleFor(opened.rules, { merchant: 'CORNER MARKET', originalDescription: '', amountCents: -100 }))?.id).toBe('rule-1');
  });

  it('survives the encrypted save, a restart and a backup restore unchanged', async () => {
    const vault = memoryBackend();
    await vault.create(PASS, V1_JSON); // as version 1 left it on disk
    await vault.lock();
    const opened = (await openHousehold(vault, PASS)).ledger;
    await saveHousehold(vault, opened);
    await vault.lock();
    const reopened = (await openHousehold(vault, PASS)).ledger;
    expect(reopened).toEqual(opened);
    expect({ ...reopened, schemaVersion: 1, categories: OLD_DEFAULTS }).toEqual(V1);

    const backedUp = await makeBackup(vault, reopened, new Date('2026-12-16T10:00:00Z'));
    await openBackup(vault, PASS);
    const restored = (await confirmRestore(vault, parseLedger(serializeLedger(backedUp)))).ledger;
    expect(restored.transactions).toEqual(V1.transactions);
    expect(restored.rules).toEqual(V1.rules);
  });

  it('is saved as the current version afterwards, which version 1 of the app refuses rather than misreads', () => {
    const saved = JSON.parse(serializeLedger(parseLedger(V1_JSON))) as { schemaVersion: number };
    expect(saved.schemaVersion).toBe(SCHEMA_VERSION);
    // Version 1 of the app refused anything newer than 1 ("saved by a newer version").
    expect(saved.schemaVersion > 1).toBe(true);
  });
});

/** Version 2: as version 1, plus a deleted rule. No categories of the household's own yet. */
const V2 = {
  ...V1,
  schemaVersion: 2,
  rules: [
    ...V1.rules,
    {
      id: 'rule-2', match: { field: 'merchant', mode: 'equals', text: 'Example Outfitters', direction: 'out' }, set: { categoryId: 'exp.shopping' },
      origin: 'user_correction', createdAt: '2026-04-01T11:00:00.000Z', updatedAt: '2026-04-02T11:00:00.000Z', deletedAt: '2026-04-03T11:00:00.000Z',
    },
  ],
};

describe('opening data saved by version 2', () => {
  it('keeps everything; only the version number and unused retired categories change, and the on-open upgrade changes no category', () => {
    const opened = parseLedger(JSON.stringify(V2));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect({ ...opened, schemaVersion: 2, categories: OLD_DEFAULTS }).toEqual(V2);
    const upgraded = upgradeLedger(opened);
    expect(upgraded.categories).toEqual(DEFAULT_CATEGORIES);
    expect(upgraded.transactions).toEqual(V2.transactions);
  });

  it("keeps the household's own categories, icons and renamed or hidden built-ins through saves, restarts, app updates and a backup restore", async () => {
    let ledger = upgradeLedger(parseLedger(JSON.stringify(V2))); // as the app opens it
    const own = ok(addCategory(ledger, { name: 'Childcare', kind: 'expense', icon: '🧒' }, () => 'cc'));
    ledger = own.ledger;
    ledger = setCategory(ledger, 't-user', own.category.id, { now: new Date('2026-12-16T10:00:00Z'), newId: () => 'r', alsoOthers: false }).ledger;
    ledger = ok(renameCategory(ledger, 'exp.dining', 'Restaurants')).ledger;
    ledger = ok(setCategoryHidden(ledger, 'exp.travel', true)).ledger;
    ledger = ok(setCategoryHidden(ledger, 'exp.personal', true)).ledger;
    ledger = ok(setCategoryIcon(ledger, 'exp.groceries', '🍼')).ledger;

    const vault = memoryBackend();
    await vault.create(PASS, serializeLedger(ledger));
    await vault.lock();
    const reopened = upgradeLedger((await openHousehold(vault, PASS)).ledger);
    expect(reopened).toEqual(ledger);
    const get = (id: string) => reopened.categories.find((c) => c.id === id);
    expect(get('own.cc')).toMatchObject({ name: 'Childcare', kind: 'expense', icon: '🧒', builtIn: false });
    expect(get('exp.dining')?.name).toBe('Restaurants');
    expect(get('exp.travel')?.hidden).toBe(true);
    expect(get('exp.personal')?.hidden).toBe(true);
    expect(get('exp.groceries')?.icon).toBe('🍼');
    expect(reopened.transactions.find((x) => x.id === 't-user')?.classification.categoryId).toBe('own.cc');

    const backedUp = await makeBackup(vault, reopened, new Date('2026-12-16T10:00:00Z'));
    await openBackup(vault, PASS);
    const restored = upgradeLedger((await confirmRestore(vault, parseLedger(serializeLedger(backedUp)))).ledger);
    expect(restored.categories).toEqual(reopened.categories);
    expect(restored.transactions).toEqual(reopened.transactions);
    expect(restored.rules).toEqual(reopened.rules);
  });

  it('is saved as the current version, which version 2 of the app refuses rather than resetting the household\'s categories', () => {
    const saved = JSON.parse(serializeLedger(parseLedger(JSON.stringify(V2)))) as { schemaVersion: number };
    expect(saved.schemaVersion).toBe(SCHEMA_VERSION);
    // Version 2 of the app refused anything newer than 2 ("saved by a newer version").
    expect(saved.schemaVersion > 2).toBe(true);
  });
});

/**
 * Version 3: the household used Childcare & School (shown again, with a
 * transaction), has a rule into Kids & Family and a deleted rule into Taxes,
 * never used Insurance, and renamed Eating Out.
 */
const V3 = {
  ...V2,
  schemaVersion: 3,
  categories: OLD_DEFAULTS.map((c): Category => {
    if (c.id === 'exp.childcare_school') return { id: c.id, name: c.name, kind: c.kind, builtIn: true, prominent: true, setByHousehold: { hidden: true } };
    if (c.id === 'exp.dining') return { ...c, name: 'Restaurants', setByHousehold: { name: true } };
    return c;
  }).concat([{ id: 'own.vet', name: 'Vet', kind: 'expense', builtIn: false, icon: '🐾' }]),
  transactions: V1.transactions.map((x) =>
    x.id === 't-user' ? { ...x, classification: { ...x.classification, categoryId: 'exp.childcare_school' } } : x,
  ),
  rules: [
    ...V2.rules,
    {
      id: 'rule-3', match: { field: 'merchant', mode: 'equals', text: 'Example Toy Shop', direction: 'out' }, set: { categoryId: 'exp.kids' },
      origin: 'user_correction', createdAt: '2026-05-01T11:00:00.000Z',
    },
    {
      id: 'rule-4', match: { field: 'merchant', mode: 'equals', text: 'Example County', direction: 'out' }, set: { categoryId: 'exp.taxes' },
      origin: 'user_correction', createdAt: '2026-05-01T11:00:00.000Z', deletedAt: '2026-05-02T11:00:00.000Z',
    },
  ],
};
const V3_JSON = JSON.stringify(V3);

describe('opening data saved by version 3 (four built-in categories retired)', () => {
  const MARCH = { start: '2026-03-01', end: '2026-03-31' };

  it('removes the retired categories nothing used, and keeps the used ones as the household\'s own; nothing else changes', () => {
    const opened = upgradeLedger(parseLedger(V3_JSON));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    const get = (id: string) => opened.categories.find((c) => c.id === id);
    expect(get('exp.childcare_school')).toEqual({ id: 'exp.childcare_school', name: 'Childcare & School', kind: 'expense', builtIn: false, icon: '🎒' });
    expect(get('exp.kids')).toEqual({ id: 'exp.kids', name: 'Kids & Family', kind: 'expense', builtIn: false, hidden: true, icon: '🧸' });
    expect(get('exp.taxes')).toMatchObject({ builtIn: false, hidden: true, icon: '🏛️' });
    expect(get('exp.insurance')).toBeUndefined();
    expect(get('exp.dining')).toMatchObject({ name: 'Restaurants', builtIn: true });
    expect(get('own.vet')).toEqual(V3.categories.find((c) => c.id === 'own.vet'));
    expect(opened.categories.filter((c) => c.builtIn).map((c) => c.id)).toEqual(DEFAULT_CATEGORIES.map((c) => c.id));

    // Every transaction, rule and total is exactly as it was.
    expect(opened.transactions).toEqual(V3.transactions);
    expect(opened.rules).toEqual(V3.rules);
    expect(summarize(opened.transactions, opened.categories, MARCH)).toEqual(summarize(V3.transactions, V3.categories, MARCH));
    // The rule into Kids & Family keeps sorting new imports there.
    expect(winningRule(ruleFor(opened.rules, { merchant: 'Example Toy Shop', originalDescription: '', amountCents: -100 }))?.set.categoryId).toBe('exp.kids');
  });

  it('survives the encrypted save, a restart and a backup restore, and is never put back as built-in', async () => {
    const vault = memoryBackend();
    await vault.create(PASS, V3_JSON);
    await vault.lock();
    const opened = upgradeLedger((await openHousehold(vault, PASS)).ledger);
    await saveHousehold(vault, opened);
    await vault.lock();
    const reopened = upgradeLedger((await openHousehold(vault, PASS)).ledger);
    expect(reopened).toEqual(opened);

    const backedUp = await makeBackup(vault, reopened, new Date('2026-12-16T10:00:00Z'));
    await openBackup(vault, PASS);
    const restored = upgradeLedger((await confirmRestore(vault, parseLedger(serializeLedger(backedUp)))).ledger);
    expect(restored.categories).toEqual(reopened.categories);
    expect(restored.transactions).toEqual(V3.transactions);
    expect(restored.rules).toEqual(V3.rules);
    // A version 3 backup restored later goes through the same steps.
    const oldBackup = upgradeLedger(parseLedger(V3_JSON));
    expect(oldBackup.categories).toEqual(reopened.categories);
  });

  it('is saved as version 4, which version 3 of the app refuses rather than adding the retired categories back', () => {
    const saved = JSON.parse(serializeLedger(parseLedger(V3_JSON))) as { schemaVersion: number };
    expect(saved.schemaVersion).toBe(4);
  });
});

function ok<T>(result: T): Exclude<T, { problem: unknown }> {
  if (typeof result === 'object' && result !== null && 'problem' in result) throw new Error(String(result.problem));
  return result as Exclude<T, { problem: unknown }>;
}
