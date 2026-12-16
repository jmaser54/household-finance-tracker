/**
 * Adding a category: one form, used on the Categories screen and, in a small
 * dialog, wherever a transaction's category is chosen. Both go through
 * `addCategory` (src/review/categories.ts); this file only collects the name,
 * type and optional icon and shows any problem without losing what was typed.
 */
import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CATEGORY_ICONS, DEFAULT_ICON, iconEntry } from '../domain/icons';
import { MAX_NAME_LENGTH, type CategoryProblem, type OwnKind } from '../review/categories';
import type { Look } from './categoryLook';

export const CATEGORY_PROBLEM: Record<CategoryProblem, string> = {
  not_found: "This category couldn't be found.",
  system: "This category is part of how the app works, so it can't be changed.",
  folded: "This category is counted as part of another one, so it can't be changed on its own.",
  empty_name: 'Type a name.',
  too_long: `Keep the name to ${MAX_NAME_LENGTH} characters or fewer.`,
  same_name: 'There’s already a category with that name. Choose a different name.',
  same_name_hidden: 'A hidden category already has that name. You can show it again under Categories.',
  unknown_icon: 'Choose one of the icons shown.',
  unchanged: 'Nothing has changed yet.',
  built_in: 'Built-in categories can be hidden, but not deleted.',
  has_history: 'This category has been used, so it can’t be deleted. You can hide it instead.',
};

export interface NewCategoryInput {
  name: string;
  kind: OwnKind;
  icon?: string;
}

/** Returns a problem to show, or null once the category was added. */
export type CreateCategory = (input: NewCategoryInput) => CategoryProblem | null;

export function usualIcon(icon: string): Look {
  return { icon, hue: iconEntry(icon)?.hue ?? 40 };
}

export function CategoryForm({
  id,
  initialKind,
  submitLabel,
  onCreate,
  autoFocus = false,
  children,
}: {
  /** Distinguishes the form's radio group from any other on the page. */
  id: string;
  initialKind?: OwnKind;
  submitLabel: string;
  onCreate: CreateCategory;
  autoFocus?: boolean;
  children?: ComponentChildren;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OwnKind | ''>(initialKind ?? '');
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (autoFocus) nameInput.current?.focus();
  }, [autoFocus]);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!kind) {
      setProblem(name.trim() ? 'Choose Spending or Money in.' : 'Type a name, and choose Spending or Money in.');
      return;
    }
    const outcome = onCreate({ name, kind, ...(icon !== undefined ? { icon } : {}) });
    if (outcome) {
      setProblem(CATEGORY_PROBLEM[outcome]);
      nameInput.current?.focus();
      return;
    }
    setName('');
    setKind(initialKind ?? '');
    setIcon(undefined);
    setProblem(null);
  };

  const usual = usualIcon(DEFAULT_ICON[kind || 'expense']);
  return (
    <form class="add-category" onSubmit={submit}>
      <label class="detail-field">
        Name
        <input ref={nameInput} value={name} maxLength={MAX_NAME_LENGTH + 10} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <fieldset class="kind-choice">
        <legend>Type</legend>
        <label>
          <input type="radio" name={`${id}-kind`} checked={kind === 'expense'} onChange={() => setKind('expense')} /> Spending
        </label>
        <label>
          <input type="radio" name={`${id}-kind`} checked={kind === 'income'} onChange={() => setKind('income')} /> Money in
        </label>
      </fieldset>
      <IconPicker value={icon} usual={usual} onPick={setIcon} />
      {problem && (
        <p class="warning" role="alert">
          {problem}
        </p>
      )}
      <div class="form-actions">
        <button type="submit" class="primary-button">
          {submitLabel}
        </button>
        {children}
      </div>
    </form>
  );
}

/**
 * A small dialog over the current screen, so choosing a category for a
 * transaction carries on where it was. It closes once the category exists.
 */
export function NewCategoryDialog({
  initialKind,
  onCreate,
  onClose,
}: {
  initialKind: OwnKind;
  onCreate: CreateCategory;
  onClose: () => void;
}) {
  const opener = useRef<Element | null>(document.activeElement);
  const close = useRef(onClose);
  close.current = onClose;
  // Set up before the first paint, so an early Escape already closes only this
  // dialog: caught on the way down, it never reaches the transaction panel's
  // own Escape handler. Focus goes back to where it was when it closes.
  useLayoutEffect(() => {
    const back = opener.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div class="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-category-heading"
      >
        <h3 id="new-category-heading">New category</h3>
        <CategoryForm
          id="dialog-new-category"
          initialKind={initialKind}
          submitLabel="Add and choose"
          autoFocus
          onCreate={(input) => {
            const outcome = onCreate(input);
            if (!outcome) onClose();
            return outcome;
          }}
        >
          <button type="button" class="secondary-button" onClick={onClose}>
            Cancel
          </button>
        </CategoryForm>
      </div>
    </div>,
    document.body,
  );
}

/** A compact icon chooser: the current icon, and the app's small icon list on request. */
export function IconPicker({ value, usual, onPick }: { value: string | undefined; usual: Look; onPick: (icon: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const current = iconEntry(value) ?? usual;
  const pick = (icon: string | undefined) => {
    onPick(icon);
    setOpen(false);
  };
  return (
    <div class="icon-picker">
      <span class="icon-picker-current">
        Icon{' '}
        <span class="category-chip" style={{ '--hue': String(current.hue) }} aria-hidden="true">
          {current.icon}
        </span>
        <button type="button" class="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Choose icon'}
        </button>
      </span>
      {open && (
        <div class="icon-grid" role="group" aria-label="Icons">
          <button
            type="button"
            class={`icon-option${value === undefined ? ' active' : ''}`}
            style={{ '--hue': String(usual.hue) }}
            aria-pressed={value === undefined}
            aria-label="Usual icon"
            title="Usual icon"
            onClick={() => pick(undefined)}
          >
            {usual.icon}
          </button>
          {CATEGORY_ICONS.filter((entry) => entry.icon !== usual.icon).map((entry) => (
            <button
              type="button"
              key={entry.icon}
              class={`icon-option${value === entry.icon ? ' active' : ''}`}
              style={{ '--hue': String(entry.hue) }}
              aria-pressed={value === entry.icon}
              aria-label={entry.label}
              title={entry.label}
              onClick={() => pick(entry.icon)}
            >
              {entry.icon}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
