/**
 * Pure aggregation over the expense array. No React, no IO — this is the module
 * that gets unit tested, because every number on the stats page comes from here.
 */

import type { Category, Expense } from '../types';
import { addDays, diffDays, eachDay, startOfMonth, type DateRange } from './dates';

export function liveExpenses(list: Expense[]): Expense[] {
  return list.filter((e) => !e.deleted);
}

/** Half-open interval: start <= date < end. ISO strings compare correctly. */
export function inRange(list: Expense[], range: DateRange): Expense[] {
  return list.filter((e) => e.date >= range.start && e.date < range.end);
}

/** Empty set means "no filter", matching the All chip. */
export function byCategories(list: Expense[], catIds: Set<string> | null): Expense[] {
  if (!catIds || catIds.size === 0) return list;
  return list.filter((e) => catIds.has(e.cat));
}

export function sumCents(list: Expense[]): number {
  let n = 0;
  for (const e of list) n += e.amount;
  return n;
}

export interface CatSlice {
  id: string;
  total: number;
  count: number;
}

export function categoryTotals(list: Expense[]): CatSlice[] {
  const map = new Map<string, CatSlice>();
  for (const e of list) {
    let slice = map.get(e.cat);
    if (!slice) {
      slice = { id: e.cat, total: 0, count: 0 };
      map.set(e.cat, slice);
    }
    slice.total += e.amount;
    slice.count += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function spentByCategory(list: Expense[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of list) map.set(e.cat, (map.get(e.cat) ?? 0) + e.amount);
  return map;
}

export interface DayPoint {
  date: string;
  total: number;
  byCat: Record<string, number>;
}

/** One point per calendar day in the range, zero-filled. Charts depend on this. */
export function dailyPoints(list: Expense[], range: DateRange): DayPoint[] {
  const points: DayPoint[] = eachDay(range.start, range.end).map((date) => ({
    date,
    total: 0,
    byCat: {},
  }));
  const index = new Map(points.map((p) => [p.date, p]));
  for (const e of list) {
    const p = index.get(e.date);
    if (!p) continue;
    p.total += e.amount;
    p.byCat[e.cat] = (p.byCat[e.cat] ?? 0) + e.amount;
  }
  return points;
}

/** Running total per day. */
export function cumulative(points: DayPoint[], catId?: string): number[] {
  let running = 0;
  const out: number[] = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    running += catId ? p.byCat[catId] ?? 0 : p.total;
    out[i] = running;
  }
  return out;
}

/** Row per category id, column per day, already accumulated. */
export function cumulativeByCategory(points: DayPoint[], catIds: string[]): number[][] {
  return catIds.map((id) => cumulative(points, id));
}

/** Calendar month containing `today`, clamped to today so future days are empty. */
export function monthToDate(today: string): DateRange {
  return { start: startOfMonth(today), end: addDays(today, 1) };
}

export interface BudgetRow {
  cat: Category;
  spent: number;
  budget: number;
  remaining: number;
  ratio: number;
  over: boolean;
}

export function budgetRows(cats: Category[], spent: Map<string, number>): BudgetRow[] {
  return cats
    .filter((c) => !c.archived && typeof c.budget === 'number' && c.budget > 0)
    .map((c) => {
      const budget = c.budget as number;
      const used = spent.get(c.id) ?? 0;
      return {
        cat: c,
        spent: used,
        budget,
        remaining: budget - used,
        ratio: used / budget,
        over: used > budget,
      };
    })
    .sort((a, b) => b.ratio - a.ratio);
}

export interface Bucket {
  /** ISO date of the bucket's first day. */
  start: string;
  end: string;
  total: number;
  days: number;
}

/**
 * Bars for an arbitrary range: one per day up to `maxBars`, then whole weeks so
 * a 2-year custom range doesn't try to draw 730 slivers.
 */
export function bucketsFor(list: Expense[], range: DateRange, maxBars = 62): Bucket[] {
  const days = eachDay(range.start, range.end);

  if (days.length <= maxBars) {
    const byDay = new Map<string, number>();
    for (const e of list) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount);
    return days.map((d) => ({
      start: d,
      end: addDays(d, 1),
      total: byDay.get(d) ?? 0,
      days: 1,
    }));
  }

  const out: Bucket[] = [];
  let cursor = range.start;
  let guard = 0;
  while (cursor < range.end && guard++ < 2000) {
    const weekEnd = addDays(cursor, 7);
    const next = weekEnd < range.end ? weekEnd : range.end;
    out.push({ start: cursor, end: next, total: 0, days: diffDays(cursor, next) });
    cursor = next;
  }

  const dayToBucket = new Map<string, Bucket>();
  for (const b of out) for (const d of eachDay(b.start, b.end)) dayToBucket.set(d, b);
  for (const e of list) {
    const b = dayToBucket.get(e.date);
    if (b) b.total += e.amount;
  }
  return out;
}

/**
 * Quantile thresholds for the heatmap. Rent day must not make every other day
 * look empty, so shading is relative to *this* month's distribution.
 */
export function heatThresholds(values: number[]): number[] {
  const nonzero = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (nonzero.length === 0) return [0, 0, 0, 0];
  const max = nonzero[nonzero.length - 1];
  if (nonzero.length < 4) return [max * 0.25, max * 0.5, max * 0.75, max];
  const at = (q: number): number => nonzero[Math.min(nonzero.length - 1, Math.floor(q * nonzero.length))];
  return [at(0.25), at(0.5), at(0.75), at(0.9)];
}

/** 0 = nothing spent, 1..4 = quartile of intensity. */
export function heatLevel(value: number, thresholds: number[]): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0) return 0;
  if (value <= thresholds[0]) return 1;
  if (value <= thresholds[1]) return 2;
  if (value <= thresholds[2]) return 3;
  return 4;
}

export function biggestExpense(list: Expense[]): Expense | null {
  let best: Expense | null = null;
  for (const e of list) if (!best || e.amount > best.amount) best = e;
  return best;
}

export interface Comparison {
  delta: number;
  /** null when the previous period had no spend, so a % would be meaningless. */
  pct: number | null;
}

export function comparePeriods(current: number, previous: number): Comparison {
  const delta = current - previous;
  return { delta, pct: previous === 0 ? null : delta / previous };
}
