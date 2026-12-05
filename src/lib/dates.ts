/**
 * Calendar-date math over `YYYY-MM-DD` strings.
 *
 * Every date here is a *local calendar day*, never a moment in time. Internally
 * days are anchored at 12:00 local so DST transitions can shift an instant by an
 * hour without ever moving the day. Ranges are half-open: [start, end).
 */

export type WeekStart = 0 | 1;

export type RangePreset =
  | 'this-week'
  | 'last-week'
  | 'this-month'
  | 'last-month'
  | 'last-30'
  | 'ytd'
  | 'custom';

export interface DateRange {
  /** Inclusive, YYYY-MM-DD. */
  start: string;
  /** Exclusive, YYYY-MM-DD. */
  end: string;
}

const DAY_MS = 86_400_000;

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayISO(): string {
  return toISO(new Date());
}

/** Parse to a Date pinned at local noon. */
export function fromISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

export function isISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = fromISO(s);
  return toISO(d) === s;
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** b - a, in whole days. Rounded so a 23/25-hour DST day still counts as one. */
export function diffDays(a: string, b: string): number {
  return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / DAY_MS);
}

export function startOfMonth(iso: string): string {
  const d = fromISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth(), 1, 12));
}

export function firstOfNextMonth(iso: string): string {
  const d = fromISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth() + 1, 1, 12));
}

export function startOfPrevMonth(iso: string): string {
  return startOfMonth(addDays(startOfMonth(iso), -1));
}

export function daysInMonth(iso: string): number {
  const d = fromISO(iso);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** 'YYYY-MM' */
export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthLabel(iso: string): string {
  return fromISO(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** Position within the week, 0-based, honouring the configured first day. */
export function weekdayIndex(iso: string, weekStart: WeekStart): number {
  return (fromISO(iso).getDay() - weekStart + 7) % 7;
}

export function startOfWeek(iso: string, weekStart: WeekStart): string {
  return addDays(iso, -weekdayIndex(iso, weekStart));
}

/** All days in [start, end), inclusive of start and exclusive of end. */
export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  if (start >= end) return out;
  let cur = start;
  let guard = 0;
  while (cur < end && guard++ < 4000) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

export function rangeDayCount(range: DateRange): number {
  return Math.max(0, diffDays(range.start, range.end));
}

export function endInclusive(range: DateRange): string {
  return addDays(range.end, -1);
}

/** Clamp a range so it never extends past today. Used for presets. */
export function clampToToday(range: DateRange, today: string): DateRange {
  const limit = addDays(today, 1);
  const end = range.end > limit ? limit : range.end;
  return { start: range.start, end: end >= range.start ? end : range.start };
}

export function rangeForPreset(
  preset: RangePreset,
  today: string,
  weekStart: WeekStart,
  custom?: DateRange,
): DateRange {
  const thisMonthStart = startOfMonth(today);

  switch (preset) {
    case 'this-week': {
      const s = startOfWeek(today, weekStart);
      return clampToToday({ start: s, end: addDays(s, 7) }, today);
    }
    case 'last-week': {
      const s = addDays(startOfWeek(today, weekStart), -7);
      return { start: s, end: addDays(s, 7) };
    }
    case 'this-month':
      return clampToToday({ start: thisMonthStart, end: firstOfNextMonth(today) }, today);
    case 'last-month':
      return { start: startOfPrevMonth(today), end: thisMonthStart };
    case 'last-30':
      return { start: addDays(today, -29), end: addDays(today, 1) };
    case 'ytd': {
      const y = today.slice(0, 4);
      return { start: `${y}-01-01`, end: addDays(today, 1) };
    }
    case 'custom': {
      const fallback = { start: thisMonthStart, end: addDays(today, 1) };
      if (!custom) return fallback;
      const start = isISODate(custom.start) ? custom.start : fallback.start;
      const end = isISODate(custom.end) ? custom.end : fallback.end;
      return start < end ? { start, end } : { start, end: addDays(start, 1) };
    }
  }
}

/** The equally long window immediately before this one. */
export function previousRange(range: DateRange): DateRange {
  const len = Math.max(1, diffDays(range.start, range.end));
  return { start: addDays(range.start, -len), end: range.start };
}

export const PRESET_LABELS: Record<RangePreset, string> = {
  'this-week': 'This week',
  'last-week': 'Last week',
  'this-month': 'This month',
  'last-month': 'Last month',
  'last-30': 'Last 30 days',
  ytd: 'This year',
  custom: 'Custom',
};

export const PRESET_ORDER: RangePreset[] = [
  'this-week',
  'last-week',
  'this-month',
  'last-month',
  'last-30',
  'ytd',
];

function sameYear(a: string, b: string): boolean {
  return a.slice(0, 4) === b.slice(0, 4);
}

/** "Nov 1 – 14" / "Nov 1 – Dec 14" / "November 2025" for whole months. */
export function rangeLabel(range: DateRange): string {
  const last = endInclusive(range);

  // A whole month runs from day 1 to the first of the following month.
  if (range.start === startOfMonth(range.start) && range.end === firstOfNextMonth(last)) {
    return monthLabel(range.start);
  }

  const s = fromISO(range.start);
  const e = fromISO(last);
  const sMonth = s.toLocaleDateString(undefined, { month: 'short' });
  const eMonth = e.toLocaleDateString(undefined, { month: 'short' });

  if (range.start === last) {
    return formatDayLong(range.start);
  }
  if (sameYear(range.start, last)) {
    if (s.getMonth() === e.getMonth()) {
      return `${sMonth} ${s.getDate()} – ${e.getDate()}`;
    }
    return `${sMonth} ${s.getDate()} – ${eMonth} ${e.getDate()}`;
  }
  return `${sMonth} ${s.getDate()}, ${s.getFullYear()} – ${eMonth} ${e.getDate()}, ${e.getFullYear()}`;
}

export function formatDayShort(iso: string): string {
  const d = fromISO(iso);
  return `${d.toLocaleDateString(undefined, { month: 'short' })} ${d.getDate()}`;
}

export function formatDayLong(iso: string): string {
  const d = fromISO(iso);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function relativeDayLabel(iso: string, today: string): string {
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  if (iso === addDays(today, -1)) return 'Yesterday';
  const d = fromISO(iso);
  const t = fromISO(today);
  if (d.getFullYear() !== t.getFullYear()) {
    return d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return formatDayLong(iso);
}
