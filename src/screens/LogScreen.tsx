import { useMemo, useState } from 'react';
import type { Expense } from '../types';
import { useCategoryMap, useStore } from '../lib/store';
import { sumCents } from '../lib/stats';
import { formatCents } from '../lib/money';
import { relativeDayLabel, todayISO } from '../lib/dates';
import { ExpenseEditor } from '../components/ExpenseEditor';

interface EditorState {
  expense: Expense | null;
  key: string;
}

export function LogScreen() {
  const { doc } = useStore();
  const categories = useCategoryMap();
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);

  const today = todayISO();
  const currency = doc.settings.currency;

  const groups = useMemo(() => {
    const live = doc.expenses.filter((e) => !e.deleted);
    const needle = query.trim().toLowerCase();
    const matches = needle
      ? live.filter((e) => {
          const catName = categories.get(e.cat)?.name ?? '';
          return e.title.toLowerCase().includes(needle) || catName.toLowerCase().includes(needle);
        })
      : live;

    const byDate = new Map<string, Expense[]>();
    for (const e of matches) {
      const bucket = byDate.get(e.date);
      if (bucket) bucket.push(e);
      else byDate.set(e.date, [e]);
    }

    return [...byDate.keys()]
      .sort()
      .reverse()
      .map((date) => {
        const list = byDate.get(date)!.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return { date, list, total: sumCents(list) };
      });
  }, [doc.expenses, query, categories]);

  const totalCount = useMemo(
    () => doc.expenses.filter((e) => !e.deleted).length,
    [doc.expenses],
  );

  return (
    <div className="screen">
      <div className="screen-head">
        <h1 className="h1">Expenses</h1>
        <span className="muted small">
          {totalCount} {totalCount === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {totalCount > 0 ? (
        <div className="search-wrap">
          <span className="search-icon" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="7" />
              <path d="M16.5 16.5L21 21" strokeLinecap="round" />
            </svg>
          </span>
          <input
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title or category"
            aria-label="Search expenses"
          />
          {query ? (
            <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">
              ✕
            </button>
          ) : null}
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="empty">
          <div className="empty-emoji">{totalCount === 0 ? '🧾' : '🔍'}</div>
          <h3>{totalCount === 0 ? 'No expenses yet' : 'Nothing matches'}</h3>
          <p>
            {totalCount === 0
              ? 'Tap the + button to log your first expense.'
              : 'Try a different word, or clear the search.'}
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <div className="day-group" key={group.date}>
            <div className="day-head">
              <span>{relativeDayLabel(group.date, today)}</span>
              <span className="day-total">{formatCents(group.total, currency)}</span>
            </div>
            <div className="rows">
              {group.list.map((expense) => {
                const cat = categories.get(expense.cat);
                const label = expense.title || cat?.name || 'Expense';
                return (
                  <button
                    className="row-item"
                    key={expense.id}
                    onClick={() => setEditor({ expense, key: expense.id })}
                  >
                    <span className="row-icon">{cat?.icon ?? '•'}</span>
                    <span className="row-main">
                      <span className="row-title">{label}</span>
                      {expense.title ? (
                        <span className="row-sub">{cat?.name ?? 'Uncategorised'}</span>
                      ) : null}
                    </span>
                    <span className="row-amount">{formatCents(expense.amount, currency)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}

      <button
        className="fab"
        onClick={() => setEditor({ expense: null, key: `new-${Date.now()}` })}
        aria-label="Add expense"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M12 5v14M5 12h14" strokeLinecap="round" />
        </svg>
      </button>

      {editor ? (
        <ExpenseEditor
          key={editor.key}
          expense={editor.expense}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </div>
  );
}
