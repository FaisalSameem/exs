/** A spending category. Archived categories stay visible on old expenses. */
export interface Category {
  id: string;
  name: string;
  /** Hex color, drives charts + heatmap accents. */
  color: string;
  /** Single emoji, shown in lists and chips. */
  icon: string;
  /** Optional recurring monthly budget in cents. null = no budget. */
  budget: number | null;
  archived: boolean;
  createdAt: string;
}

/** One logged expense. Amounts are integer cents. Dates are local calendar days. */
export interface Expense {
  id: string;
  /** Optional free-text label, shown in the log list. */
  title: string;
  /** POSITIVE integer cents. Never a float, never a timestamp. */
  amount: number;
  /** Category id. */
  cat: string;
  /** Local calendar date, YYYY-MM-DD. Not a moment in time. */
  date: string;
  createdAt: string;
  updatedAt: string;
  /** Soft delete so deletions survive future sync / restore. */
  deleted: boolean;
}

/** The four cards on the stats screen, in a user-reorderable order. */
export type StatsBlock = 'month' | 'running' | 'calendar' | 'period';

/** Appearance preference. 'system' tracks the OS setting. */
export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  /**
   * Retained for schema compatibility. Display is always a bare "$", so this
   * value is no longer read anywhere.
   */
  currency: string;
  /** 0 = Sunday, 1 = Monday. Affects week ranges and the heatmap grid. */
  weekStart: 0 | 1;
  /** ISO timestamp of the last JSON export, drives the backup nudge. */
  lastBackupAt: string | null;
  /** Display order of the stats cards. */
  statsOrder: StatsBlock[];
  /** Light/dark appearance, or 'system' to follow the OS. */
  theme: Theme;
}

/** The whole database: one JSON document, persisted as a unit. */
export interface Doc {
  version: 1;
  settings: Settings;
  categories: Category[];
  expenses: Expense[];
}

export type Tab = 'log' | 'stats' | 'settings';
