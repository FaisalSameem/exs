/**
 * Hand-rolled SVG charts. No chart library: everything here is lines, rects and
 * paths over an array of numbers, which keeps the bundle small and the styling
 * on the same CSS variables as the rest of the app.
 */

import { useEffect, useId, useRef, useState } from 'react';
import type { WeekStart } from '../lib/dates';
import { eachDay, firstOfNextMonth, formatDayShort, weekdayIndex } from '../lib/dates';
import { formatAxis, formatCents } from '../lib/money';
import { heatLevel, type Bucket } from '../lib/stats';
import { cx } from '../lib/util';

/** Round a max value up to a 1/2/5 x 10^n step so axis labels are readable. */
function niceMax(value: number): number {
  if (value <= 0) return 100;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function useWidth<T extends HTMLElement>(): {
  ref: React.RefObject<T | null>;
  width: number;
} {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.floor(el.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

/* ─── cumulative area (this month) ────────────────────────────────────────── */

export function CumulativeArea({ values, currency }: { values: number[]; currency: string }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const gradientId = `cum${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const height = 92;
  const count = values.length;
  const max = niceMax(Math.max(0, ...values));
  const hasData = max > 0 && count > 0 && width > 0;

  const px = (i: number) => (count <= 1 ? width : (i / (count - 1)) * width);
  const py = (v: number) => height - (v / max) * height;

  let line = '';
  if (hasData) {
    line = values
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(v).toFixed(1)}`)
      .join(' ');
  }

  return (
    <div ref={ref} style={{ marginTop: 10 }}>
      {hasData ? (
        <svg
          className="chart"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Cumulative spending this month"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.3" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0.33, 0.66].map((f) => (
            <line
              key={f}
              x1={0}
              x2={width}
              y1={height * f}
              y2={height * f}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray="2 4"
            />
          ))}
          <path d={`${line} L${width},${height} L0,${height} Z`} fill={`url(#${gradientId})`} />
          <path
            d={line}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2.2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={px(count - 1)} cy={py(values[count - 1])} r={3.2} fill="var(--accent)" />
          <text x={2} y={10} fontSize={10} fill="var(--muted)">
            {formatAxis(max, currency)}
          </text>
        </svg>
      ) : (
        <div className="chart-empty">Nothing logged yet this month</div>
      )}
    </div>
  );
}

/* ─── stacked cumulative by category (this month) ─────────────────────────── */

export interface StackSeries {
  id: string;
  name: string;
  color: string;
  values: number[];
}

export function StackedCumulative({
  series,
  currency,
  isolated,
  onIsolate,
}: {
  series: StackSeries[];
  currency: string;
  isolated: string | null;
  onIsolate: (id: string | null) => void;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const height = 118;
  const count = series[0]?.values.length ?? 0;

  const totals = new Array<number>(count).fill(0);
  for (const s of series) {
    for (let i = 0; i < count; i++) totals[i] += s.values[i] ?? 0;
  }
  const max = niceMax(Math.max(0, ...totals));
  const hasData = max > 0 && count > 0 && width > 0;

  const px = (i: number) => (count <= 1 ? width : (i / (count - 1)) * width);
  const py = (v: number) => height - (v / max) * height;

  const bands = series.map((s, k) => {
    const lower = new Array<number>(count).fill(0);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let j = 0; j < k; j++) sum += series[j].values[i] ?? 0;
      lower[i] = sum;
    }
    const topEdge = s.values
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(lower[i] + v).toFixed(1)}`)
      .join(' ');
    const bottomEdge = lower
      .map((v, i) => `L${px(i).toFixed(1)},${py(v).toFixed(1)}`)
      .reverse()
      .join(' ');
    return { series: s, d: `${topEdge} ${bottomEdge} Z` };
  });

  return (
    <div ref={ref}>
      {hasData ? (
        <svg
          className="chart"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Cumulative spending by category this month"
        >
          {bands.map(({ series: s, d }) => (
            <path
              key={s.id}
              d={d}
              fill={s.color}
              opacity={isolated && isolated !== s.id ? 0.12 : 0.82}
              style={{ transition: 'opacity 0.15s ease' }}
            />
          ))}
          <line
            x1={0}
            x2={width}
            y1={height}
            y2={height}
            stroke="var(--border)"
            strokeWidth={1}
          />
          <text x={2} y={10} fontSize={10} fill="var(--muted)">
            {formatAxis(max, currency)}
          </text>
        </svg>
      ) : (
        <div className="chart-empty">No spending yet this month</div>
      )}

      {series.length > 1 ? (
        <div className="legend">
          {series.map((s) => (
            <button
              key={s.id}
              className={cx(
                'legend-item',
                isolated === s.id && 'is-active',
                isolated && isolated !== s.id && 'is-dim',
              )}
              onClick={() => onIsolate(isolated === s.id ? null : s.id)}
            >
              <span className="chip-dot" style={{ background: s.color }} />
              {s.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ─── per-day bars (arbitrary range) ──────────────────────────────────────── */

export function DayBars({ buckets, currency }: { buckets: Bucket[]; currency: string }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const height = 74;
  const count = buckets.length;
  const max = niceMax(Math.max(0, ...buckets.map((b) => b.total)));
  const gap = count > 40 ? 1 : 2;
  const barWidth = count > 0 && width > 0 ? Math.max(1, (width - gap * (count - 1)) / count) : 0;
  const hasData = count > 0 && width > 0 && buckets.some((b) => b.total > 0);

  if (!hasData) {
    return (
      <div ref={ref}>
        <div className="chart-empty">No spending in this range</div>
      </div>
    );
  }

  return (
    <div ref={ref} style={{ marginTop: 12 }}>
      <svg
        className="chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Spending per day"
      >
        <line x1={0} x2={width} y1={height} y2={height} stroke="var(--border)" strokeWidth={1} />
        {buckets.map((b, i) => {
          const h = (b.total / max) * height;
          return (
            <rect
              key={b.start}
              x={(i * (barWidth + gap)).toFixed(1)}
              // Zero-spend days keep a 2px stub so the axis reads as
              // "nothing spent" rather than "chart missing".
              y={(height - Math.max(2, h)).toFixed(1)}
              width={barWidth.toFixed(1)}
              height={Math.max(2, h).toFixed(1)}
              rx={Math.min(2, barWidth / 2)}
              fill="var(--accent)"
              opacity={b.total > 0 ? 0.85 : 0.18}
            />
          );
        })}
        <text x={2} y={10} fontSize={10} fill="var(--muted)">
          {formatAxis(max, currency)}
        </text>
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
        <span className="muted small">{formatDayShort(buckets[0].start)}</span>
        <span className="muted small">{formatDayShort(buckets[count - 1].start)}</span>
      </div>
    </div>
  );
}

/* ─── calendar heatmap ───────────────────────────────────────────────────── */

const WEEKDAY_BASE = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function weekdayLabels(weekStart: WeekStart): string[] {
  return [...WEEKDAY_BASE.slice(weekStart), ...WEEKDAY_BASE.slice(0, weekStart)];
}

export function MonthHeatmap({
  month,
  weekStart,
  values,
  thresholds,
  today,
  onPick,
}: {
  /** Any date inside the month, ideally the 1st. */
  month: string;
  weekStart: WeekStart;
  values: Map<string, number>;
  thresholds: number[];
  today: string;
  onPick: (day: string) => void;
}) {
  const days = eachDay(month, firstOfNextMonth(month));
  const lead = weekdayIndex(month, weekStart);

  return (
    <>
      <div className="heat-head">
        {weekdayLabels(weekStart).map((label, i) => (
          <div className="heat-wd" key={`${label}-${i}`}>
            {label}
          </div>
        ))}
      </div>
      <div className="heat">
        {Array.from({ length: lead }, (_, i) => (
          <div className="heat-cell is-blank" key={`blank-${i}`} />
        ))}
        {days.map((day) => {
          const value = values.get(day) ?? 0;
          const level = heatLevel(value, thresholds);
          return (
            <button
              key={day}
              className={cx(
                'heat-cell',
                `lvl-${level}`,
                day === today && 'is-today',
                day > today && 'is-future',
              )}
              onClick={() => onPick(day)}
              aria-label={`${day}: ${value > 0 ? formatCents(value) : 'no spending'}`}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="legend" aria-hidden="true">
        <span className="muted small">Less</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <span
            key={level}
            className={`heat-cell lvl-${level}`}
            style={{ width: 16, height: 16, borderRadius: 4 }}
          />
        ))}
        <span className="muted small">More</span>
      </div>
    </>
  );
}
