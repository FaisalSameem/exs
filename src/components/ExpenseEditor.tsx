import { useState } from 'react';
import type { Expense } from '../types';
import { useStore } from '../lib/store';
import { centsToInput, currencySymbol, parseAmountToCents } from '../lib/money';
import { addDays, todayISO } from '../lib/dates';
import { Sheet } from './Sheet';

/** New or edit an expense. Mounted only while open, so state starts clean. */
export function ExpenseEditor({
  expense,
  onClose,
}: {
  expense: Expense | null;
  onClose: () => void;
}) {
  const { doc, addExpense, updateExpense, deleteExpense } = useStore();
  const today = todayISO();
  const activeCategories = doc.categories.filter((c) => !c.archived);

  // Editing an expense whose category was retired: keep that category in the
  // picker so the selection is visible, rather than showing nothing selected.
  const archivedCategory = expense
    ? (doc.categories.find((c) => c.id === expense.cat && c.archived) ?? null)
    : null;
  const pickerCategories = archivedCategory
    ? [archivedCategory, ...activeCategories]
    : activeCategories;

  const [amount, setAmount] = useState(() => (expense ? centsToInput(expense.amount) : ''));
  const [title, setTitle] = useState(() => expense?.title ?? '');
  const [cat, setCat] = useState(() => {
    if (expense) return expense.cat;
    // Pre-select whatever you logged last: most entries repeat a category.
    const recent = [...doc.expenses]
      .filter((e) => !e.deleted)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (recent && activeCategories.some((c) => c.id === recent.cat)) return recent.cat;
    return activeCategories[0]?.id ?? '';
  });
  const [date, setDate] = useState(() => expense?.date ?? today);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const noCategories = pickerCategories.length === 0;

  function submit() {
    const cents = parseAmountToCents(amount);
    if (cents === null || cents <= 0) {
      setError('Enter an amount above zero.');
      return;
    }
    if (!cat) {
      setError('Pick a category first.');
      return;
    }
    if (expense) {
      updateExpense(expense.id, { title, amount: cents, cat, date });
    } else {
      addExpense({ title, amount: cents, cat, date });
    }
    onClose();
  }

  return (
    <Sheet
      title={expense ? 'Edit expense' : 'New expense'}
      onClose={onClose}
      footer={
        <>
          {expense ? (
            <button
              className="btn btn-danger"
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                deleteExpense(expense.id);
                onClose();
              }}
            >
              {confirmDelete ? 'Confirm' : 'Delete'}
            </button>
          ) : null}
          <button className="btn btn-primary btn-wide" onClick={submit} disabled={noCategories}>
            Save
          </button>
        </>
      }
    >
      {noCategories ? (
        <div className="notice">
          All your categories are archived. Un-archive one in Settings, or add a new one.
        </div>
      ) : null}

      <div className="amount-wrap">
        <span className="amount-symbol">{currencySymbol(doc.settings.currency)}</span>
        <input
          className="amount-input"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          inputMode="decimal"
          autoFocus
          placeholder="0.00"
          aria-label="Amount"
        />
      </div>

      <label className="field">
        <span className="field-label">What was it?</span>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Optional"
          maxLength={120}
        />
      </label>

      <div className="field">
        <span className="field-label">Category</span>
        {archivedCategory ? (
          <div className="notice">
            This expense’s category is archived. Pick a current one, or save to keep it as it is.
          </div>
        ) : null}
        <div className="cat-grid">
          {pickerCategories.map((c) => (
            <button
              key={c.id}
              className={`cat-btn${cat === c.id ? ' is-active' : ''}${
                c.archived ? ' is-archived' : ''
              }`}
              onClick={() => setCat(c.id)}
            >
              <span>{c.icon}</span>
              <span>{c.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Date</span>
        <div className="date-row">
          <input
            className="input"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Expense date"
          />
        </div>
        <div className="chips">
          <button
            className={`chip${date === today ? ' is-active' : ''}`}
            onClick={() => setDate(today)}
          >
            Today
          </button>
          <button
            className={`chip${date === addDays(today, -1) ? ' is-active' : ''}`}
            onClick={() => setDate(addDays(today, -1))}
          >
            Yesterday
          </button>
          <button
            className={`chip${date === addDays(today, -2) ? ' is-active' : ''}`}
            onClick={() => setDate(addDays(today, -2))}
          >
            2 days ago
          </button>
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}
      {confirmDelete ? (
        <div className="note">Tap Confirm to delete this expense, or Save to keep it.</div>
      ) : null}
    </Sheet>
  );
}
