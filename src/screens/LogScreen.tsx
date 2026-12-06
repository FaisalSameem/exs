import { useMemo, useState } from 'react';
import type { Expense } from '../types';
import { useCategoryMap, useStore } from '../lib/store';
import { sumCents } from '../lib/stats';
import { formatCents } from '../lib/money';
import {
  addDays,
  isISODate,
  rangeForPreset,
  relativeDayLabel,
  startOfMonth,
  todayISO,
  type DateRange,
} from '../lib/dates';
import { ExpenseEditor } from '../components/ExpenseEditor';

interface EditorState {
  expense: Expense | null;
  key: string;
}

type LogDateFilter = 'all' | 'this-month' | 'last-month' | 'custom';

const DATE_FILTERS: ReadonlyArray<{ id: LogDateFilter; label: string }> = [
  { id: 'all', label: 'All time' },
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
  { id: 'custom', label: 'Custom' },
];

export function LogScreen() {
  const { doc } = useStore();
  const categories = useCategoryMap();
  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<LogDateFilter>('all');
  const [fromDate, setFromDate] = useState(() => startOfMonth(todayISO()));
  const [toDate, setToDate] = useState(() => todayISO());
  const [catFilter, setCatFilter] = useState<Set<string>>(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);

  const today = todayISO();
  const weekStart = doc.settings.weekStart;

  const activeRange = useMemo<DateRange | null>(() => {
    if (dateFilter === 'all') return null;
    if (dateFilter === 'this-month') return rangeForPreset('this-month', today, weekStart);
    if (dateFilter === 'last-month') return rangeForPreset('last-month', today, weekStart);

    const start = fromDate <= toDate ? fromDate : toDate;
    const last = fromDate <= toDate ? toDate : fromDate;
    if (!isISODate(start) || !isISODate(last)) return null;
    return { start, end: addDays(last, 1) };
  }, [dateFilter, fromDate, toDate, today, weekStart]);

  const liveExpenses = useMemo(() => doc.expenses.filter((e) => !e.deleted), [doc.expenses]);

  /** Categories offered as filters: everything with history, archived included. */
  const filterCategories = useMemo(() => {
    const used = new Set(liveExpenses.map((e) => e.cat));
    return doc.categories.filter((c) => !c.archived || used.has(c.id));
  }, [doc.categories, liveExpenses]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return liveExpenses.filter((e) => {
      if (catFilter.size > 0 && !catFilter.has(e.cat)) return false;
      if (activeRange && (e.date < activeRange.start || e.date >= activeRange.end)) return false;
      if (!needle) return true;
      const catName = categories.get(e.cat)?.name ?? '';
      return e.title.toLowerCase().includes(needle) || catName.toLowerCase().includes(needle);
    });
  }, [liveExpenses, catFilter, activeRange, query, categories]);

  const groups = useMemo(() => {
    const byDate = new Map<string, Expense[]>();
    for (const e of filtered) {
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
  }, [filtered]);

  const totalCount = liveExpenses.length;
  const hasFilters = query.trim() !== '' || catFilter.size > 0 || dateFilter !== 'all';

  function toggleCategory(id: string) {
    setCatFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearFilters() {
    setQuery('');
    setCatFilter(new Set());
    setDateFilter('all');
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1 className="h1">Expenses</h1>
        <div className="head-actions">
          <span className="muted small">
            {hasFilters ? `${filtered.length} of ${totalCount}` : `${totalCount}`}{' '}
            {totalCount === 1 ? 'entry' : 'entries'}
          </span>
          {totalCount > 0 ? (
            <button
              className={`icon-btn${filtersOpen || hasFilters ? ' is-active' : ''}`}
              data-filter-toggle
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-label={filtersOpen ? 'Hide filters' : 'Show filters'}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null}
        </div>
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

      {totalCount > 0 && filtersOpen ? (
        <div className="filters">
          <div className="chips-scroll">
            {DATE_FILTERS.map((option) => (
              <button
                key={option.id}
                data-date-filter={option.id}
                className={`chip${dateFilter === option.id ? ' is-active' : ''}`}
                onClick={() => setDateFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="chips-scroll">
            <button
              data-cat-filter="all"
              className={`chip${catFilter.size === 0 ? ' is-active' : ''}`}
              onClick={() => setCatFilter(new Set())}
            >
              All
            </button>
            {filterCategories.map((category) => (
              <button
                key={category.id}
                data-cat-filter={category.id}
                className={`chip${catFilter.has(category.id) ? ' is-active' : ''}`}
                onClick={() => toggleCategory(category.id)}
              >
                <span>{category.icon}</span>
                {category.name}
              </button>
            ))}
          </div>

          {dateFilter === 'custom' ? (
            <div className="date-row">
              <input
                className="input"
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
              />
              <input
                className="input"
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
              />
            </div>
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
              : 'Try a different date range or category.'}
          </p>
          {hasFilters ? (
            <button className="btn btn-ghost" style={{ marginTop: 14 }} onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        groups.map((group) => (
          <div className="day-group" key={group.date}>
            <div className="day-head">
              <span>{relativeDayLabel(group.date, today)}</span>
              <span className="day-total">{formatCents(group.total)}</span>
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
                    <span className="row-amount">{formatCents(expense.amount)}</span>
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
