/**
 * Document creation and sanitising. `sanitizeDoc` is the single boundary that
 * untrusted data passes through — both on boot from IndexedDB and on JSON
 * import — so nothing downstream has to defend itself against a malformed file.
 *
 * DATA CONTRACT: features may change the UI freely, but the shape of `Doc` is
 * frozen. Fields may be *added* (optional, defaulted here when missing); existing
 * fields must never be renamed, repurposed or dropped, because that would strand
 * data already sitting on the phone. `scripts/fixtures/doc-v1.json` plus the
 * contract assertions in `scripts/selftest.ts` enforce this, and CI runs them
 * before deciding to deploy.
 */

import type { Category, Doc, Expense, Settings, StatsBlock } from '../types';
import { isISODate, todayISO } from './dates';
import { newId, nowISO } from './util';

/** Ten distinguishable hues, checked against both light and dark surfaces. */
export const CATEGORY_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#64748b',
] as const;

const DEFAULT_SETTINGS: Settings = {
  currency: 'CAD',
  weekStart: 1,
  lastBackupAt: null,
  statsOrder: ['budgets', 'running', 'calendar', 'period'],
  theme: 'system',
};

export const DEFAULT_STATS_ORDER: StatsBlock[] = ['budgets', 'running', 'calendar', 'period'];

/**
 * Deliberately short: three categories to start with. Anything else is easier to
 * add yourself than to delete, and an eleven-category picker you didn't choose is
 * clutter on day one.
 */
const SEED_CATEGORIES: ReadonlyArray<readonly [string, string, string]> = [
  ['Bills', '🧾', '#a855f7'],
  ['Food', '🍔', '#f97316'],
  ['Groceries', '🛒', '#22c55e'],
];

export function createInitialDoc(): Doc {
  const createdAt = nowISO();
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    categories: SEED_CATEGORIES.map(([name, icon, color]) => ({
      id: newId('c_'),
      name,
      icon,
      color,
      budget: null,
      archived: false,
      createdAt,
    })),
    expenses: [],
  };
}

/**
 * Names only need to be unique among *active* categories. Ignoring archived ones
 * means retiring "Coffee" doesn't permanently block reusing the name.
 */
export function isCategoryNameTaken(
  categories: Category[],
  name: string,
  exceptId?: string,
): boolean {
  const needle = name.trim().toLowerCase();
  if (!needle) return false;
  return categories.some(
    (c) => c.id !== exceptId && !c.archived && c.name.toLowerCase() === needle,
  );
}

/**
 * Retired block ids mapped to their replacement. The old "this month" card was
 * folded into "period" (which has a This month preset) — budgets, which used to
 * live inside it, is now its own card. Documents saved before the change keep
 * their ordering.
 */
const LEGACY_STATS_BLOCKS: Record<string, StatsBlock> = { month: 'budgets' };

/** Keep known block ids, drop duplicates/unknowns, append anything missing. */
function sanitizeStatsOrder(raw: unknown): StatsBlock[] {
  const known = new Set<string>(DEFAULT_STATS_ORDER);
  const order: StatsBlock[] = [];
  if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value !== 'string') continue;
      const id = LEGACY_STATS_BLOCKS[value] ?? value;
      if (known.has(id) && !order.includes(id as StatsBlock)) order.push(id as StatsBlock);
    }
  }
  for (const id of DEFAULT_STATS_ORDER) {
    if (!order.includes(id)) order.push(id);
  }
  return order;
}

function sanitizeCategory(raw: unknown, today: string): Category | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<Category>;
  if (typeof c.id !== 'string' || !c.id) return null;
  const name = typeof c.name === 'string' ? c.name.trim() : '';
  if (!name) return null;
  const budget =
    typeof c.budget === 'number' && Number.isFinite(c.budget) && c.budget > 0
      ? Math.round(c.budget)
      : null;
  return {
    id: c.id,
    name: name.slice(0, 40),
    color: typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#64748b',
    icon: typeof c.icon === 'string' && c.icon ? c.icon.slice(0, 8) : '•',
    budget,
    archived: c.archived === true,
    createdAt: typeof c.createdAt === 'string' ? c.createdAt : `${today}T12:00:00.000Z`,
  };
}

function sanitizeExpense(raw: unknown, today: string): Expense | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<Expense>;
  if (typeof e.id !== 'string' || !e.id) return null;
  if (typeof e.amount !== 'number' || !Number.isFinite(e.amount)) return null;
  const amount = Math.round(e.amount);
  if (amount <= 0) return null;
  if (typeof e.cat !== 'string' || !e.cat) return null;
  return {
    id: e.id,
    title: typeof e.title === 'string' ? e.title.slice(0, 120) : '',
    amount,
    cat: e.cat,
    date: typeof e.date === 'string' && isISODate(e.date) ? e.date : today,
    createdAt: typeof e.createdAt === 'string' ? e.createdAt : nowISO(),
    updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : nowISO(),
    deleted: e.deleted === true,
  };
}

/**
 * Coerce anything into a valid Doc. Unknown/invalid records are dropped rather
 * than guessed at; a missing `categories` key reseeds the defaults, but an
 * empty array is respected (you're allowed to archive everything).
 */
export function sanitizeDoc(raw: unknown): Doc {
  const base = createInitialDoc();
  if (!raw || typeof raw !== 'object') return base;

  const r = raw as Partial<Doc>;
  const today = todayISO();

  const settings: Settings = {
    currency:
      typeof r.settings?.currency === 'string' && /^[A-Z]{3}$/.test(r.settings.currency)
        ? r.settings.currency
        : base.settings.currency,
    weekStart: r.settings?.weekStart === 0 ? 0 : 1,
    lastBackupAt:
      typeof r.settings?.lastBackupAt === 'string' ? r.settings.lastBackupAt : null,
    statsOrder: sanitizeStatsOrder(r.settings?.statsOrder),
    theme:
      r.settings?.theme === 'light' || r.settings?.theme === 'dark'
        ? r.settings.theme
        : 'system',
  };

  const categories = Array.isArray(r.categories)
    ? r.categories
        .map((c) => sanitizeCategory(c, today))
        .filter((c): c is Category => c !== null)
    : base.categories;

  // Drop expenses pointing at categories that no longer exist — otherwise they'd
  // show up in totals but be unlabelled and unfilterable.
  const knownCats = new Set(categories.map((c) => c.id));
  const seen = new Set<string>();
  const expenses = Array.isArray(r.expenses)
    ? r.expenses
        .map((e) => sanitizeExpense(e, today))
        .filter((e): e is Expense => e !== null)
        .filter((e) => knownCats.has(e.cat) && !seen.has(e.id) && Boolean(seen.add(e.id)))
    : [];

  return { version: 1, settings, categories, expenses };
}
