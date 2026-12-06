/**
 * Assertion suite for the pure modules. Run with `npm run selftest`.
 *
 * The date range and aggregation code is where every number on the stats page
 * comes from, so it gets checked directly rather than by eyeballing the UI.
 */

import {
  addDays,
  daysInMonth,
  diffDays,
  eachDay,
  endInclusive,
  firstOfNextMonth,
  isISODate,
  previousRange,
  rangeDayCount,
  rangeForPreset,
  rangeLabel,
  startOfMonth,
  startOfWeek,
  startOfPrevMonth,
} from '../src/lib/dates';
import { centsToInput, formatAxis, formatCents, parseAmountToCents } from '../src/lib/money';
import {
  budgetRows,
  bucketsFor,
  byCategories,
  categoryTotals,
  cumulative,
  dailyPoints,
  heatLevel,
  heatThresholds,
  inRange,
  sumCents,
} from '../src/lib/stats';
import { createInitialDoc, DEFAULT_STATS_ORDER, isCategoryNameTaken, sanitizeDoc } from '../src/lib/doc';
import type { Category, Expense } from '../src/types';
import fixture from './fixtures/doc-v1.json';
import {
  buildEnvelopeText,
  downloadBackup,
  parseBackupText,
  testConnection,
  uploadBackup,
} from '../src/lib/backup';
import type { Doc } from '../src/types';

// Declared locally so the suite needs no @types/node.
declare const process: { exit(code: number): never };

let passed = 0;
const failures: string[] = [];

function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failures.push(`${name}\n    expected: ${e}\n    actual:   ${a}`);
  }
}

/* ── date arithmetic ──────────────────────────────────────────────────────── */

check('addDays crosses month end', addDays('2025-01-31', 1), '2025-02-01');
check('addDays crosses year end', addDays('2025-12-31', 1), '2026-01-01');
check('addDays leap day', addDays('2024-02-28', 1), '2024-02-29');
check('addDays negative', addDays('2025-03-01', -1), '2025-02-28');
check('diffDays full month', diffDays('2025-03-01', '2025-04-01'), 31);
check('diffDays across February', diffDays('2025-02-01', '2025-03-01'), 28);
check('diffDays across leap February', diffDays('2024-02-01', '2024-03-01'), 29);
check('daysInMonth feb', daysInMonth('2025-02-10'), 28);
check('daysInMonth feb leap', daysInMonth('2024-02-10'), 29);
check('isISODate rejects overflow', isISODate('2025-02-30'), false);
check('isISODate accepts valid', isISODate('2025-02-28'), true);
check('startOfMonth', startOfMonth('2025-11-14'), '2025-11-01');
check('firstOfNextMonth', firstOfNextMonth('2025-12-14'), '2026-01-01');
check('startOfPrevMonth', startOfPrevMonth('2025-01-14'), '2024-12-01');

// 2025-11-16 is a Sunday.
check('startOfWeek monday-start on sunday', startOfWeek('2025-11-16', 1), '2025-11-10');
check('startOfWeek sunday-start on sunday', startOfWeek('2025-11-16', 0), '2025-11-16');
check('startOfWeek on monday', startOfWeek('2025-11-10', 1), '2025-11-10');

check('eachDay count', eachDay('2025-11-01', '2025-11-05'), [
  '2025-11-01',
  '2025-11-02',
  '2025-11-03',
  '2025-11-04',
]);
check('eachDay empty for inverted range', eachDay('2025-11-05', '2025-11-01'), []);

/* ── presets (2025-11-14 is a Friday) ─────────────────────────────────────── */

const TODAY = '2025-11-14';

check('this-week', rangeForPreset('this-week', TODAY, 1), {
  start: '2025-11-10',
  end: '2025-11-15',
});
check('last-week', rangeForPreset('last-week', TODAY, 1), {
  start: '2025-11-03',
  end: '2025-11-10',
});
check('this-month clamps to today', rangeForPreset('this-month', TODAY, 1), {
  start: '2025-11-01',
  end: '2025-11-15',
});
check('last-month', rangeForPreset('last-month', TODAY, 1), {
  start: '2025-10-01',
  end: '2025-11-01',
});
check('last-30', rangeForPreset('last-30', TODAY, 1), {
  start: '2025-10-16',
  end: '2025-11-15',
});
check('ytd', rangeForPreset('ytd', TODAY, 1), {
  start: '2025-01-01',
  end: '2025-11-15',
});
check('custom is respected', rangeForPreset('custom', TODAY, 1, {
  start: '2025-09-01',
  end: '2025-09-30',
}), { start: '2025-09-01', end: '2025-09-30' });
check('custom inverted is repaired', rangeForPreset('custom', TODAY, 1, {
  start: '2025-09-10',
  end: '2025-09-01',
}), { start: '2025-09-10', end: '2025-09-11' });

check('last-month starts on the 1st across a year boundary', rangeForPreset('last-month', '2025-01-15', 1), {
  start: '2024-12-01',
  end: '2025-01-01',
});

/* ── previous period ──────────────────────────────────────────────────────── */

const prev = previousRange({ start: '2025-11-01', end: '2025-11-15' });
check('previousRange start', prev.start, '2025-10-18');
check('previousRange end', prev.end, '2025-11-01');
check('previousRange same length', rangeDayCount(prev), rangeDayCount({ start: '2025-11-01', end: '2025-11-15' }));

/* ── labels ───────────────────────────────────────────────────────────────── */

check('label whole month', rangeLabel({ start: '2025-10-01', end: '2025-11-01' }), 'October 2025');
check('label same-month span', rangeLabel({ start: '2025-11-01', end: '2025-11-15' }), 'Nov 1 – 14');
check('label cross-month span', rangeLabel({ start: '2025-11-28', end: '2025-12-03' }), 'Nov 28 – Dec 2');
check('label single day', rangeLabel({ start: '2025-11-14', end: '2025-11-15' }), 'Fri, Nov 14');
check('endInclusive', endInclusive({ start: '2025-11-01', end: '2025-11-15' }), '2025-11-14');

/* ── money ────────────────────────────────────────────────────────────────── */

check('parse plain', parseAmountToCents('12'), 1200);
check('parse decimals', parseAmountToCents('12.34'), 1234);
check('parse one decimal', parseAmountToCents('12.5'), 1250);
check('parse leading dot', parseAmountToCents('.99'), 99);
check('parse with symbol and commas', parseAmountToCents('$1,234.56'), 123456);
check('parse rounds third decimal', parseAmountToCents('0.005'), 1);
check('parse truncates extra decimals', parseAmountToCents('0.004'), 0);
check('parse negative', parseAmountToCents('-5.25'), -525);
check('parse empty', parseAmountToCents('   '), null);
check('parse garbage', parseAmountToCents('abc'), null);
check('parse too large', parseAmountToCents('99999999.99'), null);
check('centsToInput', centsToInput(1234), '12.34');
check('centsToInput pads', centsToInput(5), '0.05');
check('centsToInput whole', centsToInput(2000), '20.00');
// One currency, always a bare "$" — no "CA$", no codes, whatever the locale.
check('formatCents renders a bare dollar amount', formatCents(123456).startsWith('$'), true);
check('formatCents never shows a currency code', /[A-Z]{2}\$/.test(formatCents(123456)), false);
check('formatCents keeps two decimals', formatCents(5).replace(/[^0-9]/g, ''), '005');
check('formatCents signs negatives before the symbol', formatCents(-500).startsWith('-$'), true);
check('formatAxis renders a bare dollar amount', formatAxis(100_000).startsWith('$'), true);
check('formatAxis never shows a currency code', /[A-Z]{2}\$/.test(formatAxis(100_000)), false);

/* ── aggregation ──────────────────────────────────────────────────────────── */

const catA = 'c_a';
const catB = 'c_b';

function expense(id: string, amount: number, cat: string, date: string, deleted = false): Expense {
  return {
    id,
    title: '',
    amount,
    cat,
    date,
    createdAt: `${date}T12:00:00.000Z`,
    updatedAt: `${date}T12:00:00.000Z`,
    deleted,
  };
}

const sample: Expense[] = [
  expense('1', 1000, catA, '2025-11-01'),
  expense('2', 2500, catA, '2025-11-01'),
  expense('3', 400, catB, '2025-11-03'),
  expense('4', 9999, catB, '2025-11-15'), // on/after end, must be excluded
  expense('5', 7777, catA, '2025-10-31'), // before start
  expense('6', 500, catA, '2025-11-04', true), // deleted
];

const range = { start: '2025-11-01', end: '2025-11-15' };
const scoped = inRange(sample.filter((e) => !e.deleted), range);
check('inRange is half-open', scoped.map((e) => e.id), ['1', '2', '3']);
check('sumCents', sumCents(scoped), 3900);

check('byCategories empty set means all', byCategories(scoped, new Set()).length, 3);
check('byCategories filters', byCategories(scoped, new Set([catB])).map((e) => e.id), ['3']);

check('categoryTotals sorted desc', categoryTotals(scoped), [
  { id: catA, total: 3500, count: 2 },
  { id: catB, total: 400, count: 1 },
]);

const points = dailyPoints(scoped, range);
check('dailyPoints length', points.length, 14);
check('dailyPoints first day', points[0], { date: '2025-11-01', total: 3500, byCat: { [catA]: 3500 } });
check('dailyPoints gap day', points[1].total, 0);

const cum = cumulative(points);
check('cumulative ends at total', cum[cum.length - 1], 3900);
check('cumulative is monotonic', cum.every((v, i) => i === 0 || v >= cum[i - 1]), true);
check('cumulative day 1', cum[0], 3500);

/* ── heatmap thresholds ───────────────────────────────────────────────────── */

const thresholds = heatThresholds([100, 200, 300, 400, 500, 600, 700, 800]);
check('heatLevel zero', heatLevel(0, thresholds), 0);
check('heatLevel max', heatLevel(800, thresholds), 4);
check('heatLevel monotonic', heatLevel(150, thresholds) <= heatLevel(450, thresholds), true);
check('heatThresholds empty', heatThresholds([0, 0, 0]), [0, 0, 0, 0]);
check('heatThresholds few values', heatThresholds([100]).length, 4);

/* ── budgets ──────────────────────────────────────────────────────────────── */

const category = (id: string, name: string, budget: number | null, archived = false): Category => ({
  id,
  name,
  icon: '•',
  color: '#22c55e',
  budget,
  archived,
  createdAt: '2025-01-01T12:00:00.000Z',
});

const spent = new Map<string, number>([
  [catA, 3500],
  [catB, 400],
]);

const rows = budgetRows(
  [category(catA, 'A', 2000), category(catB, 'B', null), category('c_c', 'C', 500, true)],
  spent,
);
check('budgetRows only budgeted, non-archived', rows.map((r) => r.cat.id), [catA]);
check('budgetRows over flag', rows[0].over, true);
check('budgetRows remaining is negative when over', rows[0].remaining, -1500);
check('budgetRows ratio', rows[0].ratio, 1.75);

/* ── buckets ──────────────────────────────────────────────────────────────── */

const longRange = { start: '2025-01-01', end: '2025-04-11' }; // 100 days
const longExpenses = [expense('x', 1000, catA, '2025-01-05'), expense('y', 2000, catA, '2025-04-10')];
const weekly = bucketsFor(longExpenses, longRange);
check('bucketsFor aggregates long ranges', weekly.length < 100, true);
check('bucketsFor preserves total', sumCents(longExpenses), weekly.reduce((n, b) => n + b.total, 0));
check('bucketsFor covers whole range', weekly.reduce((n, b) => n + b.days, 0), 100);

const daily = bucketsFor(longExpenses, { start: '2025-01-01', end: '2025-01-10' });
check('bucketsFor stays daily for short ranges', daily.length, 9);

/* ── sanitising untrusted input ───────────────────────────────────────────── */

const seeded = createInitialDoc();
check(
  'seed ships only three categories',
  seeded.categories.map((c) => c.name),
  ['Bills', 'Food', 'Groceries'],
);
check(
  'seed categories have no budgets',
  seeded.categories.every((c) => c.budget === null),
  true,
);
check('seed is empty of expenses', seeded.expenses.length, 0);
check('default stats order', seeded.settings.statsOrder, [
  'budgets',
  'running',
  'calendar',
  'period',
]);
check('seed theme follows the system', seeded.settings.theme, 'system');
check('compatibility field: seed still stores a currency', seeded.settings.currency, 'CAD');

const goodCat = seeded.categories[0];

const dirty = {
  version: 1,
  settings: { currency: 'EUR', weekStart: 0, lastBackupAt: '2025-01-01T00:00:00.000Z' },
  categories: [goodCat, { id: 'bad', name: '' }, { id: 'ok', name: 'Ok', color: 'nope' }],
  expenses: [
    { id: 'e1', amount: 100, cat: goodCat.id, date: '2025-11-01', title: 'fine' },
    { id: 'e2', amount: -5, cat: goodCat.id, date: '2025-11-01' },
    { id: 'e3', amount: 100, cat: 'missing-cat', date: '2025-11-01' },
    { id: 'e4', amount: 100, cat: goodCat.id, date: 'not-a-date' },
    { id: 'e1', amount: 200, cat: goodCat.id, date: '2025-11-02' },
  ],
};

const clean = sanitizeDoc(dirty);
check('sanitize keeps settings', clean.settings.currency, 'EUR');
check('sanitize keeps weekStart 0', clean.settings.weekStart, 0);
check('sanitize drops nameless category', clean.categories.map((c) => c.id), [goodCat.id, 'ok']);
check('sanitize repairs bad color', clean.categories[1].color, '#64748b');
check('sanitize drops non-positive amount', clean.expenses.some((e) => e.id === 'e2'), false);
check('sanitize drops unknown category', clean.expenses.some((e) => e.id === 'e3'), false);
check('sanitize repairs invalid date', clean.expenses.find((e) => e.id === 'e4')?.date !== 'not-a-date', true);
check('sanitize dedupes ids', clean.expenses.filter((e) => e.id === 'e1').length, 1);
check('sanitize respects an empty category list', sanitizeDoc({ categories: [], expenses: [] }).categories.length, 0);
check('sanitize on garbage returns seed', sanitizeDoc('nonsense').categories.length, seeded.categories.length);
check('sanitize on null returns seed', sanitizeDoc(null).categories.length, seeded.categories.length);
check('sanitize drops expense with unknown cat even if list empty', sanitizeDoc({
  categories: [],
  expenses: [{ id: 'z', amount: 100, cat: 'gone', date: '2025-11-01' }],
}).expenses.length, 0);

/* ── stats card order ─────────────────────────────────────────────────────── */

const emptyDoc = (settings: unknown) => sanitizeDoc({ categories: [], expenses: [], settings });

check('statsOrder defaults when absent', emptyDoc({}).settings.statsOrder, DEFAULT_STATS_ORDER);
check(
  'statsOrder keeps a custom head and appends the rest',
  emptyDoc({ statsOrder: ['period', 'calendar'] }).settings.statsOrder,
  ['period', 'calendar', 'budgets', 'running'],
);
check(
  'statsOrder drops duplicates and unknown ids',
  emptyDoc({ statsOrder: ['calendar', 'calendar', 'nope', 42] }).settings.statsOrder,
  ['calendar', 'budgets', 'running', 'period'],
);
check(
  'the retired "month" card id maps to budgets and keeps its slot',
  emptyDoc({ statsOrder: ['month', 'running', 'calendar', 'period'] }).settings.statsOrder,
  ['budgets', 'running', 'calendar', 'period'],
);
check(
  'statsOrder survives a non-array',
  emptyDoc({ statsOrder: 'nope' }).settings.statsOrder,
  DEFAULT_STATS_ORDER,
);
check(
  'a legacy order with month last keeps budgets last',
  emptyDoc({ statsOrder: ['period', 'calendar', 'running', 'month'] }).settings.statsOrder,
  ['period', 'calendar', 'running', 'budgets'],
);
check(
  'a full statsOrder is preserved verbatim',
  emptyDoc({ statsOrder: ['period', 'calendar', 'budgets', 'running'] }).settings.statsOrder,
  ['period', 'calendar', 'budgets', 'running'],
);

/* ── appearance ───────────────────────────────────────────────────────────── */

check('theme defaults to system', emptyDoc({}).settings.theme, 'system');
check('theme accepts dark', emptyDoc({ theme: 'dark' }).settings.theme, 'dark');
check('theme accepts light', emptyDoc({ theme: 'light' }).settings.theme, 'light');
check('theme ignores unknown values', emptyDoc({ theme: 'purple' }).settings.theme, 'system');
check('theme ignores a non-string', emptyDoc({ theme: 42 }).settings.theme, 'system');

/* ── category name rules ──────────────────────────────────────────────────── */

const nameCases: Category[] = [
  category('n1', 'Food', null),
  category('n2', 'Fun', null, true),
];

check('active category name is taken', isCategoryNameTaken(nameCases, 'Food'), true);
check('name matching is case and space insensitive', isCategoryNameTaken(nameCases, '  fOOd '), true);
check('archived category does not reserve its name', isCategoryNameTaken(nameCases, 'Fun'), false);
check('own name is allowed when editing', isCategoryNameTaken(nameCases, 'Food', 'n1'), false);
check('blank names are never taken', isCategoryNameTaken(nameCases, '   '), false);

/* ── data contract ─────────────────────────────────────────────────────────
 *
 * These assertions are the guard rail for the stored document format. A change
 * that renames a field, changes its units, or drops one from the output fails
 * here — and because CI runs this suite before the deploy job, such a change
 * cannot reach the phone.
 *
 * The rule is *additive only*: new fields are allowed (they get a default when
 * missing), removing or repurposing an existing one is not.
 */

const EXPENSE_KEYS = [
  'id',
  'title',
  'amount',
  'cat',
  'date',
  'createdAt',
  'updatedAt',
  'deleted',
] as const;
const CATEGORY_KEYS = ['id', 'name', 'color', 'icon', 'budget', 'archived', 'createdAt'] as const;
const SETTINGS_KEYS = ['currency', 'weekStart', 'lastBackupAt', 'statsOrder', 'theme'] as const;

function missingKeys(record: object, required: readonly string[]): string[] {
  return required.filter((key) => !(key in record));
}

// A document as written by this version, restored through the same path the app
// uses on boot. Every field must come back unchanged.
const restored = sanitizeDoc(fixture);

check(
  'contract: expense ids survive a round trip',
  restored.expenses.map((e) => e.id),
  fixture.expenses.map((e) => e.id),
);
check(
  'contract: amounts survive as integer cents',
  restored.expenses.map((e) => e.amount),
  fixture.expenses.map((e) => e.amount),
);
check(
  'contract: dates survive byte for byte',
  restored.expenses.map((e) => e.date),
  fixture.expenses.map((e) => e.date),
);
check(
  'contract: titles survive (including empty)',
  restored.expenses.map((e) => e.title),
  fixture.expenses.map((e) => e.title),
);
check(
  'contract: tombstones survive',
  restored.expenses.map((e) => e.deleted),
  fixture.expenses.map((e) => e.deleted),
);
check(
  'contract: category ids survive',
  restored.categories.map((c) => c.id),
  fixture.categories.map((c) => c.id),
);
check(
  'contract: budgets survive, including null',
  restored.categories.map((c) => c.budget),
  fixture.categories.map((c) => c.budget),
);
check(
  'contract: archived flags survive',
  restored.categories.map((c) => c.archived),
  fixture.categories.map((c) => c.archived),
);
check('contract: currency survives', restored.settings.currency, fixture.settings.currency);
check('contract: weekStart survives', restored.settings.weekStart, fixture.settings.weekStart);
check(
  'contract: lastBackupAt survives',
  restored.settings.lastBackupAt,
  fixture.settings.lastBackupAt,
);
// The fixture predates the "month" card being folded into budgets. Old data must
// still read; the retired id is remapped rather than dropped, so ordering is kept.
check(
  'contract: legacy statsOrder ids are remapped, not lost',
  restored.settings.statsOrder,
  ['period', 'budgets', 'calendar', 'running'],
);
check('contract: theme survives', restored.settings.theme, fixture.settings.theme);
check('contract: version stays 1', restored.version, 1);

check(
  'contract: reading is idempotent',
  JSON.stringify(sanitizeDoc(restored)) === JSON.stringify(restored),
  true,
);

// No record may lose a required field. Extra fields are fine — this is a
// superset check so additive changes keep passing.
check(
  'contract: expenses keep every required field',
  restored.expenses.flatMap((e) => missingKeys(e, EXPENSE_KEYS)),
  [],
);
check(
  'contract: categories keep every required field',
  restored.categories.flatMap((c) => missingKeys(c, CATEGORY_KEYS)),
  [],
);
check('contract: settings keep every required field', missingKeys(restored.settings, SETTINGS_KEYS), []);

check(
  'contract: every amount is an integer',
  restored.expenses.every((e) => Number.isInteger(e.amount)),
  true,
);
check(
  'contract: every date is a real calendar day',
  restored.expenses.every((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && isISODate(e.date)),
  true,
);

// A future version adding a field must not be fatal for this one.
const withExtraField = sanitizeDoc({
  ...fixture,
  expenses: [{ ...fixture.expenses[0], note: 'a field from a later version' }],
});
check('contract: unknown fields do not reduce the record count', withExtraField.expenses.length, 1);
check(
  'contract: known fields survive next to unknown ones',
  withExtraField.expenses[0].amount,
  fixture.expenses[0].amount,
);

// A document claiming a newer schema still has to be readable.
const newerVersion = sanitizeDoc({ ...fixture, version: 2 });
check(
  'contract: a doc from a newer version still reads',
  newerVersion.expenses.length,
  fixture.expenses.length,
);

// Being total matters more than being strict: the app must boot on anything.
const hostileInputs: unknown[] = [
  null,
  undefined,
  0,
  Number.NaN,
  '',
  'doc',
  true,
  [],
  [1, 2, 3],
  { expenses: 'nope' },
  { categories: {} },
  { settings: [] },
  { version: 'x', expenses: [null, {}, { id: 'x' }] },
  { categories: [{ id: 'c', name: 'Ok', budget: Number.NaN }] },
];
const neverThrows = hostileInputs.every((input) => {
  try {
    const doc = sanitizeDoc(input);
    return doc.version === 1 && Array.isArray(doc.categories) && Array.isArray(doc.expenses);
  } catch {
    return false;
  }
});
check('contract: sanitising hostile input never throws and always yields a Doc', neverThrows, true);

/* ── cloud backup ─────────────────────────────────────────────────────────
 *
 * The envelope is what actually leaves the device, so it is checked the same way
 * the stored document is: round-trip, tamper detection, and tolerance for the
 * older bare-document export.
 */

const fixtureDoc = fixture as unknown as Doc;

const envelopeText = await buildEnvelopeText(fixtureDoc, 'Test device');
const parsedEnvelope = await parseBackupText(envelopeText);

check('backup: the checksum verifies', parsedEnvelope.checksumVerified, true);
check(
  'backup: the document survives the envelope',
  parsedEnvelope.doc.expenses.map((e) => e.id),
  fixtureDoc.expenses.map((e) => e.id),
);
check('backup: exportedAt is recorded', typeof parsedEnvelope.exportedAt, 'string');
check('backup: the device label is recorded', parsedEnvelope.deviceLabel, 'Test device');

// A single changed amount must be caught before it can replace local data.
const tampered = envelopeText.replace('"amount": 9250', '"amount": 9999');
check('backup: tampering is detected', (await parseBackupText(tampered)).checksumVerified, false);

// An export written before the envelope existed still restores.
const fromBareDoc = await parseBackupText(JSON.stringify(fixture));
check('backup: a bare document still restores', fromBareDoc.doc.expenses.length, fixtureDoc.expenses.length);
check('backup: a bare document has no checksum', fromBareDoc.checksumVerified, false);
check('backup: a bare document reports no timestamp', fromBareDoc.exportedAt, null);

let formatErrorName = 'none';
try {
  await parseBackupText('this is not json');
} catch (err) {
  formatErrorName = (err as Error).constructor.name;
}
check('backup: invalid JSON is rejected', formatErrorName, 'BackupFormatError');

// ── the invariant: no configuration means no network, ever ──────────────────
let requestCount = 0;
const countingFetch = (async () => {
  requestCount++;
  throw new Error('network must not be used without configuration');
}) as unknown as typeof fetch;

let noConfigMessage = '';
try {
  await uploadBackup(null, envelopeText, 'msg', countingFetch);
} catch (err) {
  noConfigMessage = (err as Error).message;
}
check('backup: writing without configuration is refused', noConfigMessage, 'No backup target configured.');
check('backup: writing without configuration makes zero requests', requestCount, 0);

requestCount = 0;
try {
  await testConnection(null, countingFetch);
} catch {
  // expected
}
check('backup: connection test without configuration makes zero requests', requestCount, 0);

// ── the GitHub call shapes, against a stub ─────────────────────────────────

function toB64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const target = { repo: 'someone/exs-data', token: 'test-token' };

// First backup: the file does not exist, so the write must not carry a sha.
let lastPut: { content?: string; sha?: string; message?: string } | null = null;
const createFetch = (async (_url: string, init?: RequestInit) => {
  if (init?.method === 'PUT') {
    lastPut = JSON.parse(String(init.body)) as typeof lastPut;
    return new Response('{}', { status: 201 });
  }
  return new Response('', { status: 404 });
}) as unknown as typeof fetch;

await uploadBackup(target, envelopeText, 'first backup', createFetch);
check('backup: the first write omits the sha', lastPut !== null && 'sha' in (lastPut as object), false);
check(
  'backup: the write carries the envelope',
  lastPut !== null &&
    new TextDecoder().decode(
      Uint8Array.from(atob((lastPut as { content: string }).content), (c) => c.charCodeAt(0)),
    ) === envelopeText,
  true,
);

// Existing file: the sha from the read is echoed back, or GitHub rejects the write.
const existingFetch = (async (_url: string, init?: RequestInit) => {
  if (init?.method === 'PUT') {
    lastPut = JSON.parse(String(init.body)) as typeof lastPut;
    return new Response('{}', { status: 200 });
  }
  return new Response(JSON.stringify({ sha: 'abc123', content: toB64(envelopeText) }), {
    status: 200,
  });
}) as unknown as typeof fetch;

await uploadBackup(target, envelopeText, 'second backup', existingFetch);
check('backup: a stale-proof sha is sent on update', (lastPut as { sha: string } | null)?.sha, 'abc123');

const fromCloud = await downloadBackup(target, existingFetch);
check('backup: download returns the document', fromCloud.doc.expenses.length, fixtureDoc.expenses.length);
check('backup: download verifies the checksum', fromCloud.checksumVerified, true);

// Connection check: identifies the token and reports whether a file already exists.
const okFetch = (async (url: string) => {
  if (url.endsWith('/user')) return new Response(JSON.stringify({ login: 'someone' }), { status: 200 });
  return new Response('', { status: 404 });
}) as unknown as typeof fetch;

const connection = await testConnection(target, okFetch);
check('backup: the connection test reports the token login', connection.login, 'someone');
check('backup: the connection test reports a missing file', connection.fileExists, false);

/* ── report ───────────────────────────────────────────────────────────────── */

if (failures.length > 0) {
  console.error(`\n✗ ${failures.length} failed, ${passed} passed\n`);
  for (const failure of failures) console.error(`  • ${failure}\n`);
  process.exit(1);
}

console.log(`✓ ${passed} assertions passed`);
