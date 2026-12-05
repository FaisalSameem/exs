import { useState } from 'react';
import type { Category } from '../types';
import { useStore } from '../lib/store';
import { CATEGORY_COLORS, isCategoryNameTaken } from '../lib/doc';
import { centsToInput, parseAmountToCents } from '../lib/money';
import { Sheet } from './Sheet';

const EMOJI_CHOICES = [
  '🍔', '🍕', '🥗', '☕', '🍺', '🛒', '🚌', '⛽', '🚕',
  '🏠', '💡', '📱', '🎬', '🎮', '🎧', '💊', '🏥', '👕',
  '🛍️', '🎁', '✈️', '🐶', '📚', '💳', '✂️', '🧾', '🎯',
  '🌱', '✨',
];

export function CategoryEditor({
  category,
  onClose,
}: {
  category: Category | null;
  onClose: () => void;
}) {
  const { doc, addCategory, updateCategory, setCategoryArchived } = useStore();

  const [name, setName] = useState(() => category?.name ?? '');
  const [icon, setIcon] = useState(() => category?.icon ?? '✨');
  const [color, setColor] = useState(() => category?.color ?? CATEGORY_COLORS[0]);
  const [budget, setBudget] = useState(() =>
    category?.budget ? centsToInput(category.budget) : '',
  );
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the category a name.');
      return;
    }
    if (isCategoryNameTaken(doc.categories, trimmed, category?.id)) {
      setError('An active category already uses that name.');
      return;
    }

    let budgetCents: number | null = null;
    if (budget.trim()) {
      const parsed = parseAmountToCents(budget);
      if (parsed === null || parsed <= 0) {
        setError('Enter a budget amount, or leave it empty for none.');
        return;
      }
      budgetCents = parsed;
    }

    if (category) {
      updateCategory(category.id, { name: trimmed, icon, color, budget: budgetCents });
    } else {
      addCategory({ name: trimmed, icon, color, budget: budgetCents });
    }
    onClose();
  }

  const useCount = category
    ? doc.expenses.filter((e) => !e.deleted && e.cat === category.id).length
    : 0;

  return (
    <Sheet
      title={category ? 'Edit category' : 'New category'}
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-wide" onClick={submit}>
          Save
        </button>
      }
    >
      <label className="field">
        <span className="field-label">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          placeholder="e.g. Groceries"
          maxLength={40}
          autoFocus
        />
      </label>

      <div className="field">
        <span className="field-label">Icon</span>
        <div className="emoji-picker">
          {EMOJI_CHOICES.map((choice) => (
            <button
              key={choice}
              className={`emoji-btn${icon === choice ? ' is-active' : ''}`}
              onClick={() => setIcon(choice)}
              aria-label={`Icon ${choice}`}
            >
              {choice}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Color</span>
        <div className="swatches">
          {CATEGORY_COLORS.map((swatch) => (
            <button
              key={swatch}
              className={`swatch${color === swatch ? ' is-active' : ''}`}
              style={{ background: swatch }}
              onClick={() => setColor(swatch)}
              aria-label={`Color ${swatch}`}
            />
          ))}
        </div>
      </div>

      <label className="field">
        <span className="field-label">Monthly budget (optional)</span>
        <input
          className="input"
          value={budget}
          onChange={(e) => {
            setBudget(e.target.value);
            setError(null);
          }}
          inputMode="decimal"
          placeholder="Leave empty for no budget"
        />
      </label>
      <p className="note">
        Budgets apply to every calendar month and reset on the 1st. Leftover money does not carry
        over.
      </p>

      {error ? <div className="error">{error}</div> : null}

      {category ? (
        <>
          <button
            className="btn btn-ghost btn-wide"
            onClick={() => {
              setCategoryArchived(category.id, !category.archived);
              onClose();
            }}
          >
            {category.archived ? 'Un-archive category' : 'Archive category'}
          </button>
          <p className="note">
            {category.archived
              ? 'Archived categories are hidden from the expense picker.'
              : `Archiving hides this from the picker but keeps it on ${
                  useCount === 1 ? '1 expense' : `${useCount} expenses`
                }. Nothing gets deleted.`}
          </p>
        </>
      ) : null}
    </Sheet>
  );
}
