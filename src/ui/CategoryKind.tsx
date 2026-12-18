/**
 * "Move to Money in" / "Move to Spending" for one of the household's own
 * categories: one inline preview (how many transactions, over which months,
 * totals before and after, and what happens to rules), then the person
 * confirms. Totals follow the category's type, so everything in it moves
 * from one total to the other in every month (PROJECT_PRINCIPLES.md §10–§11).
 */
import { useState } from 'preact/hooks';
import { formatExact } from '../domain/money';
import type { CategorizationRule, Category } from '../domain/types';
import { canSwitchKind, previewCategoryKind, setCategoryKind, type OwnKind } from '../review/categories';
import type { LedgerDocument } from '../storage/ledger';
import { ruleLabel } from './KeywordRules';
import { monthLabel } from './labels';
import { CATEGORY_PROBLEM } from './NewCategory';
import './rules-extra.css';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const KIND_NAME: Record<OwnKind, string> = { expense: 'Spending', income: 'Money In' };
const COUNTS_AS: Record<OwnKind, string> = { expense: 'spending', income: 'money in' };
const way = (rule: CategorizationRule) =>
  rule.match.direction === 'in' ? 'money coming in' : rule.match.direction === 'out' ? 'money going out' : 'either direction';

export function CategoryKindSwitch({
  ledger,
  category,
  onDone,
}: {
  ledger: LedgerDocument;
  category: Category;
  onDone: (ledger: LedgerDocument, message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (category.kind !== 'expense' && category.kind !== 'income') return null;
  if (!canSwitchKind(category)) {
    return (
      <p class="hint">
        Built-in categories keep their type ({category.kind === 'expense' ? 'Spending' : 'Money in'}). You can add your own
        category of the other type instead.
      </p>
    );
  }
  const from: OwnKind = category.kind;
  const to: OwnKind = from === 'expense' ? 'income' : 'expense';
  const label = `Move to ${KIND_NAME[to]}`;
  const preview = open ? previewCategoryKind(ledger, category.id, to) : null;

  const confirm = () => {
    const result = setCategoryKind(ledger, category.id, to, new Date());
    if ('problem' in result) {
      setProblem(sameNameText(result.problem, category.name, to) ?? CATEGORY_PROBLEM[result.problem]);
      return;
    }
    setOpen(false);
    const off = result.rulesTurnedOff ? ` ${plural(result.rulesTurnedOff, 'rule')} turned off.` : '';
    onDone(result.ledger, `${category.name} now counts as ${COUNTS_AS[to]}. Everything in it keeps its place.${off}`);
  };

  return (
    <div class="category-hide kind-switch">
      {!open ? (
        <>
          <button type="button" class="secondary-button" onClick={() => setOpen(true)}>
            {label}…
          </button>
          <p class="hint">Counts everything in {category.name} as {COUNTS_AS[to]} instead, in every month. You'll see what changes first.</p>
        </>
      ) : preview && 'problem' in preview ? (
        <>
          <p class="warning" role="alert">
            {sameNameText(preview.problem, category.name, to) ?? CATEGORY_PROBLEM[preview.problem]}
          </p>
          <div class="button-row">
            <button type="button" class="secondary-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        preview && (
          <div class="rule-confirm" role="alertdialog" aria-label={`${label}?`}>
            {preview.transactions === 0 ? (
              <p>Nothing is in {category.name} yet, so no totals change.</p>
            ) : (
              <>
                <p>
                  <strong>
                    {plural(preview.transactions, 'transaction')} from {monthLabel(preview.firstMonth!)} to {monthLabel(preview.lastMonth!)} will
                    count as {COUNTS_AS[to]} instead of {COUNTS_AS[from]}.
                  </strong>{' '}
                  Spending over that time goes from {formatExact(preview.before.spendingCents)} to {formatExact(preview.after.spendingCents)};
                  money in from {formatExact(preview.before.moneyInCents)} to {formatExact(preview.after.moneyInCents)}. Left over stays the
                  same.
                </p>
                {preview.months.length > 0 && (
                  <ul class="kind-months" aria-label="Months that change">
                    {preview.months.map((m) => (
                      <li key={m.month}>
                        {monthLabel(m.month)}: came in {formatExact(m.before.moneyInCents)} → {formatExact(m.after.moneyInCents)}; went out{' '}
                        {formatExact(m.before.spendingCents)} → {formatExact(m.after.spendingCents)}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {preview.keptRules.length + preview.offRules.length > 0 && (
              <p>
                {preview.keptRules.length > 0 &&
                  `${plural(preview.keptRules.length, 'rule')} will keep sorting here${preview.offRules.length ? '; ' : '.'}`}
                {preview.offRules.length > 0 &&
                  `${plural(preview.offRules.length, 'rule')} (${preview.offRules.map((r) => `${ruleLabel(r)}, ${way(r)}`).join('; ')}) will be turned off because ${
                    preview.offRules.length === 1 ? 'it' : 'they'
                  } would put ${to === 'income' ? 'money going out into Money In' : 'money coming in into Spending'}. What ${
                    preview.offRules.length === 1 ? 'it' : 'they'
                  } already sorted stays as it is.`}
              </p>
            )}
            <p class="hint">Each transaction keeps its category, notes and dates.</p>
            {problem && (
              <p class="warning" role="alert">
                {problem}
              </p>
            )}
            <div class="button-row">
              <button type="button" class="primary-button" onClick={confirm}>
                {label}
              </button>
              <button
                type="button"
                class="secondary-button"
                onClick={() => {
                  setOpen(false);
                  setProblem(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
}

function sameNameText(problem: string, name: string, to: OwnKind): string | null {
  if (problem !== 'same_name' && problem !== 'same_name_hidden') return null;
  return `There's already a ${KIND_NAME[to]} category called ${name}${problem === 'same_name_hidden' ? ' (hidden)' : ''}. Rename one of them first.`;
}
