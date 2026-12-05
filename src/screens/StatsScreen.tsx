import { useMemo, useState, type ReactNode } from 'react';
import type { Expense, StatsBlock } from '../types';
import { useCategoryMap, useStore } from '../lib/store';
import { formatCents } from '../lib/money';
import { DEFAULT_STATS_ORDER } from '../lib/doc';
import {
  addDays,
  endInclusive,
  firstOfNextMonth,
  monthLabel,
  PRESET_LABELS,
  PRESET_ORDER,
  previousRange,
  rangeDayCount,
  rangeForPreset,
  rangeLabel,
  relativeDayLabel,
  startOfMonth,
  startOfPrevMonth,
  todayISO,
  type DateRange,
  type RangePreset,
} from '../lib/dates';
import {
  biggestExpense,
  budgetRows,
  bucketsFor,
  byCategories,
  categoryTotals,
  comparePeriods,
  cumulative,
  cumulativeByCategory,
  dailyPoints,
  heatThresholds,
  inRange,
  liveExpenses,
  monthToDate,
  spentByCategory,
  sumCents,
  type BudgetRow,
} from '../lib/stats';
import { CumulativeArea, DayBars, MonthHeatmap, StackedCumulative } from '../components/charts';
import { Sheet } from '../components/Sheet';
import { ExpenseEditor } from '../components/ExpenseEditor';
import { cx } from '../lib/util';

const BLOCK_LABELS: Record<StatsBlock, string> = {
  month: 'This month',
  running: 'Running totals by category',
  calendar: 'Calendar',
  period: 'Period analysis',
};

function BudgetLine({ row, currency }: { row: BudgetRow; currency: string }) {
  const pct = Math.min(100, Math.round(row.ratio * 100));
  const fill = cx('bar-fill', row.over ? 'is-over' : row.ratio >= 0.9 ? 'is-near' : '');
  return (
    <div className="budget-row">
      <div className="budget-top">
        <span className="budget-name">
          <span>{row.cat.icon}</span>
          <span>{row.cat.name}</span>
        </span>
        <span className="budget-figs">
          {formatCents(row.spent, currency)} / {formatCents(row.budget, currency)}
        </span>
      </div>
      <div className="bar">
        <div className={fill} style={{ width: `${pct}%` }} />
      </div>
      <span className="muted small">
        {row.over
          ? `${formatCents(-row.remaining, currency)} over budget`
          : `${formatCents(row.remaining, currency)} left`}
      </span>
    </div>
  );
}

function avgOfMonth(total: number, dayOfMonth: number): number {
  return Math.round(total / Math.max(1, dayOfMonth));
}

export function StatsScreen() {
  const { doc, updateSettings } = useStore();
  const categories = useCategoryMap();
  const today = todayISO();
  const weekStart = doc.settings.weekStart;
  const currency = doc.settings.currency;

  const [catFilter, setCatFilter] = useState<Set<string>>(() => new Set());
  const [preset, setPreset] = useState<RangePreset>('this-month');
  const [from, setFrom] = useState(() => startOfMonth(today));
  const [to, setTo] = useState(() => today);
  const [calMonth, setCalMonth] = useState(() => startOfMonth(today));
  const [isolated, setIsolated] = useState<string | null>(null);
  const [dayPick, setDayPick] = useState<string | null>(null);
  const [dayEdit, setDayEdit] = useState<Expense | null>(null);
  const [arranging, setArranging] = useState(false);

  const order = doc.settings.statsOrder ?? DEFAULT_STATS_ORDER;

  const range = useMemo<DateRange>(() => {
    if (preset === 'custom') {
      const start = from <= to ? from : to;
      const end = addDays(from <= to ? to : from, 1);
      return { start, end };
    }
    return rangeForPreset(preset, today, weekStart);
  }, [preset, from, to, today, weekStart]);

  const all = useMemo(() => liveExpenses(doc.expenses), [doc.expenses]);
  const filterIds = catFilter.size > 0 ? catFilter : null;
  const filtered = useMemo(() => byCategories(all, filterIds), [all, filterIds]);

  /* ── block 1: this month + budgets ─────────────────────────────────────── */

  const monthRange = useMemo(() => monthToDate(today), [today]);
  const monthList = useMemo(() => inRange(filtered, monthRange), [filtered, monthRange]);
  const monthTotal = sumCents(monthList);
  const monthPoints = useMemo(() => dailyPoints(monthList, monthRange), [monthList, monthRange]);
  const monthCumulative = useMemo(() => cumulative(monthPoints), [monthPoints]);
  const monthSpent = useMemo(() => spentByCategory(monthList), [monthList]);

  const budgets = useMemo(() => {
    const rows = budgetRows(doc.categories, monthSpent);
    return filterIds ? rows.filter((r) => filterIds.has(r.cat.id)) : rows;
  }, [doc.categories, monthSpent, filterIds]);

  const budgetTotal = budgets.reduce((sum, r) => sum + r.budget, 0);
  const budgetLeft = budgetTotal - budgets.reduce((sum, r) => sum + r.spent, 0);

  /* ── block 2: running totals by category ───────────────────────────────── */

  const series = useMemo(() => {
    const ranked = doc.categories
      .filter((c) => (monthSpent.get(c.id) ?? 0) > 0)
      .sort((a, b) => (monthSpent.get(b.id) ?? 0) - (monthSpent.get(a.id) ?? 0))
      .slice(0, 8);
    if (ranked.length === 0) return [];
    const columns = cumulativeByCategory(
      monthPoints,
      ranked.map((c) => c.id),
    );
    return ranked.map((c, i) => ({ id: c.id, name: c.name, color: c.color, values: columns[i] }));
  }, [doc.categories, monthSpent, monthPoints]);

  /* ── block 3: calendar ─────────────────────────────────────────────────── */

  const calRange = useMemo<DateRange>(
    () => ({ start: calMonth, end: firstOfNextMonth(calMonth) }),
    [calMonth],
  );
  const calList = useMemo(() => inRange(filtered, calRange), [filtered, calRange]);
  const calValues = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of calList) map.set(e.date, (map.get(e.date) ?? 0) + e.amount);
    return map;
  }, [calList]);
  const calThresholds = useMemo(() => heatThresholds([...calValues.values()]), [calValues]);

  /* ── block 4: period analysis ──────────────────────────────────────────── */

  const periodList = useMemo(() => inRange(filtered, range), [filtered, range]);
  const periodTotal = sumCents(periodList);
  const prevRange = useMemo(() => previousRange(range), [range]);
  const prevTotal = useMemo(() => sumCents(inRange(filtered, prevRange)), [filtered, prevRange]);
  const comparison = comparePeriods(periodTotal, prevTotal);
  const slices = useMemo(() => categoryTotals(periodList), [periodList]);
  const bars = useMemo(() => bucketsFor(periodList, range), [periodList, range]);
  const biggest = biggestExpense(periodList);
  const avgPerDay = Math.round(periodTotal / Math.max(1, rangeDayCount(range)));

  const chipCategories = useMemo(() => {
    const used = new Set(all.map((e) => e.cat));
    return doc.categories.filter((c) => !c.archived || used.has(c.id));
  }, [doc.categories, all]);

  const dayList = useMemo(() => {
    if (!dayPick) return [];
    return filtered
      .filter((e) => e.date === dayPick)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [filtered, dayPick]);

  function toggleCategory(id: string) {
    setCatFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectPreset(next: RangePreset) {
    if (next === 'custom' && preset !== 'custom') {
      setFrom(range.start);
      setTo(endInclusive(range));
    }
    setPreset(next);
  }

  function moveBlock(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const moved = next[index];
    next[index] = next[target];
    next[target] = moved;
    updateSettings({ statsOrder: next });
  }

  if (all.length === 0) {
    return (
      <div className="screen">
        <div className="screen-head">
          <h1 className="h1">Stats</h1>
        </div>
        <div className="empty">
          <div className="empty-emoji">📊</div>
          <h3>Nothing to chart yet</h3>
          <p>Log a few expenses on the Log tab and this page fills in.</p>
        </div>
      </div>
    );
  }

  const dayOfMonth = Number(today.slice(8));
  const canGoForward = calMonth < startOfMonth(today);

  const blocks: Record<StatsBlock, ReactNode> = {
    /* block 1 ── this month */
    month: (
      <section className="card" key="month">
        <div className="card-head">
          <span className="card-title">This month</span>
          <span className="muted small">{monthLabel(today)}</span>
        </div>
        <div className="big-amount">{formatCents(monthTotal, currency)}</div>
        <div className="muted small">
          {monthList.length} {monthList.length === 1 ? 'expense' : 'expenses'} over {dayOfMonth}{' '}
          {dayOfMonth === 1 ? 'day' : 'days'} ·{' '}
          {formatCents(avgOfMonth(monthTotal, dayOfMonth), currency)}/day
        </div>

        <CumulativeArea values={monthCumulative} currency={currency} />

        {budgets.length > 0 ? (
          <div style={{ marginTop: 14 }}>
            <div className="card-head" style={{ marginBottom: 2 }}>
              <span className="card-title">Budgets</span>
              <span className="muted small">
                {budgetLeft >= 0
                  ? `${formatCents(budgetLeft, currency)} left of ${formatCents(budgetTotal, currency)}`
                  : `${formatCents(-budgetLeft, currency)} over`}
              </span>
            </div>
            {budgets.map((row) => (
              <BudgetLine key={row.cat.id} row={row} currency={currency} />
            ))}
          </div>
        ) : null}
      </section>
    ),

    /* block 2 ── running totals by category */
    running: (
      <section className="card" key="running">
        <div className="card-head">
          <span className="card-title">Running totals by category</span>
        </div>
        <StackedCumulative
          series={series}
          currency={currency}
          isolated={isolated}
          onIsolate={setIsolated}
        />
      </section>
    ),

    /* block 3 ── calendar */
    calendar: (
      <section className="card" key="calendar">
        <div className="heat-month">
          <span className="card-title">Calendar</span>
          <div className="month-nav">
            <button
              className="month-btn"
              onClick={() => setCalMonth(startOfPrevMonth(calMonth))}
              aria-label="Previous month"
            >
              ‹
            </button>
            <span className="muted small" style={{ minWidth: 92, textAlign: 'center' }}>
              {monthLabel(calMonth)}
            </span>
            <button
              className="month-btn"
              onClick={() => setCalMonth(firstOfNextMonth(calMonth))}
              disabled={!canGoForward}
              aria-label="Next month"
            >
              ›
            </button>
          </div>
        </div>
        <MonthHeatmap
          month={calMonth}
          weekStart={weekStart}
          values={calValues}
          thresholds={calThresholds}
          today={today}
          onPick={setDayPick}
        />
      </section>
    ),

    /* block 4 ── period analysis */
    period: (
      <section className="card" key="period">
        <div className="card-head">
          <span className="card-title">Period</span>
          <span className="muted small">{rangeLabel(range)}</span>
        </div>

        <div className="chips-scroll" style={{ marginBottom: 8 }}>
          {PRESET_ORDER.map((item) => (
            <button
              key={item}
              className={cx('chip', preset === item && 'is-active')}
              onClick={() => selectPreset(item)}
            >
              {PRESET_LABELS[item]}
            </button>
          ))}
          <button
            className={cx('chip', preset === 'custom' && 'is-active')}
            onClick={() => selectPreset('custom')}
          >
            Custom
          </button>
        </div>

        {preset === 'custom' ? (
          <div className="date-row" style={{ marginBottom: 10 }}>
            <input
              className="input"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              aria-label="From date"
            />
            <input
              className="input"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              aria-label="To date"
            />
          </div>
        ) : null}

        <div className="big-amount">{formatCents(periodTotal, currency)}</div>

        <div className="kpis" style={{ marginTop: 10 }}>
          <div className="kpi">
            <div className="kpi-label">Entries</div>
            <div className="kpi-value">{periodList.length}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Avg / day</div>
            <div className="kpi-value">{formatCents(avgPerDay, currency)}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Biggest</div>
            <div className="kpi-value">
              {biggest ? formatCents(biggest.amount, currency) : '—'}
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Avg / entry</div>
            <div className="kpi-value">
              {periodList.length
                ? formatCents(Math.round(periodTotal / periodList.length), currency)
                : '—'}
            </div>
          </div>
        </div>

        <DayBars buckets={bars} currency={currency} />

        <div style={{ marginTop: 12 }}>
          <div className="stat-line">
            <span className="muted">Previous period</span>
            <span className="tabular muted">
              {formatCents(prevTotal, currency)} · {rangeLabel(prevRange)}
            </span>
          </div>
          <div className="stat-line">
            <span className="muted">Change</span>
            <span
              className={cx(
                'tabular',
                comparison.delta > 0 ? 'delta-up' : comparison.delta < 0 ? 'delta-down' : '',
              )}
            >
              {comparison.pct === null
                ? comparison.delta === 0
                  ? '—'
                  : formatCents(comparison.delta, currency)
                : `${comparison.delta >= 0 ? '+' : ''}${Math.round(comparison.pct * 100)}%`}
            </span>
          </div>
        </div>

        {slices.length > 0 ? (
          <div className="cat-breakdown">
            <div className="card-title" style={{ marginTop: 4 }}>
              By category
            </div>
            {slices.map((slice) => {
              const category = categories.get(slice.id);
              const share = periodTotal > 0 ? slice.total / periodTotal : 0;
              return (
                <div className="cb-row" key={slice.id}>
                  <div className="cb-top">
                    <span className="cb-name">
                      <span>{category?.icon ?? '•'}</span>
                      <span>{category?.name ?? 'Unknown'}</span>
                      <span className="cb-pct">
                        · {Math.round(share * 100)}% · {slice.count}
                      </span>
                    </span>
                    <span className="cb-figs">{formatCents(slice.total, currency)}</span>
                  </div>
                  <div className="bar">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.max(2, share * 100)}%`,
                        background: category?.color ?? 'var(--accent)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="note" style={{ marginTop: 12, marginBottom: 0 }}>
            No expenses in this range.
          </p>
        )}
      </section>
    ),
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <h1 className="h1">Stats</h1>
        <button className="chip" onClick={() => setArranging(true)}>
          Arrange
        </button>
      </div>

      {/* global category filter */}
      <div className="chips-scroll">
        <button
          className={cx('chip', catFilter.size === 0 && 'is-active')}
          onClick={() => setCatFilter(new Set())}
        >
          All
        </button>
        {chipCategories.map((category) => (
          <button
            key={category.id}
            className={cx('chip', catFilter.has(category.id) && 'is-active')}
            onClick={() => toggleCategory(category.id)}
          >
            <span>{category.icon}</span>
            {category.name}
          </button>
        ))}
      </div>

      {order.map((id) => blocks[id])}

      {dayEdit ? (
        <ExpenseEditor expense={dayEdit} onClose={() => setDayEdit(null)} />
      ) : dayPick ? (
        <Sheet title={relativeDayLabel(dayPick, today)} onClose={() => setDayPick(null)}>
          <div className="big-amount">{formatCents(sumCents(dayList), currency)}</div>
          <div className="muted small">
            {dayList.length} {dayList.length === 1 ? 'expense' : 'expenses'}
          </div>
          {dayList.length > 0 ? (
            <div className="rows">
              {dayList.map((expense) => {
                const category = categories.get(expense.cat);
                return (
                  <button className="row-item" key={expense.id} onClick={() => setDayEdit(expense)}>
                    <span className="row-icon">{category?.icon ?? '•'}</span>
                    <span className="row-main">
                      <span className="row-title">
                        {expense.title || category?.name || 'Expense'}
                      </span>
                      {expense.title ? (
                        <span className="row-sub">{category?.name ?? 'Uncategorised'}</span>
                      ) : null}
                    </span>
                    <span className="row-amount">{formatCents(expense.amount, currency)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="note" style={{ margin: 0 }}>
              Nothing logged on this day.
            </p>
          )}
        </Sheet>
      ) : null}

      {arranging ? (
        <Sheet title="Arrange stats" onClose={() => setArranging(false)}>
          <p className="note" style={{ margin: 0 }}>
            Move cards up or down to change the order they appear in. The category filter always
            stays on top.
          </p>
          <div className="list">
            {order.map((id, index) => (
              <div className="list-item" key={id}>
                <span className="list-label">
                  <span className="list-title">{BLOCK_LABELS[id]}</span>
                  <span className="list-sub">Position {index + 1}</span>
                </span>
                <div className="month-nav">
                  <button
                    className="month-btn"
                    onClick={() => moveBlock(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move ${BLOCK_LABELS[id]} up`}
                  >
                    ↑
                  </button>
                  <button
                    className="month-btn"
                    onClick={() => moveBlock(index, 1)}
                    disabled={index === order.length - 1}
                    aria-label={`Move ${BLOCK_LABELS[id]} down`}
                  >
                    ↓
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
