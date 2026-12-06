/**
 * Render + interaction smoke test against a real DOM (jsdom).
 *
 * Covers what the pure-module suite can't: that the app mounts, that logging an
 * expense actually writes through the store, and that every tab renders without
 * throwing. Run with `npm run smoke`.
 */

import './smoke-env';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App';
import { StoreProvider } from '../src/lib/store';

declare const process: { exit(code: number): never };

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed++;
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function text(selector: string): string {
  return document.querySelector(selector)?.textContent?.trim() ?? '';
}

function count(selector: string): number {
  return document.querySelectorAll(selector).length;
}

async function click(selector: string): Promise<void> {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`click target not found: ${selector}`);
  await act(async () => {
    (element as HTMLElement).click();
    await Promise.resolve();
  });
}

/** Click the first element matching `selector` whose text contains `label`. */
async function clickByLabel(selector: string, label: string): Promise<void> {
  const element = Array.from(document.querySelectorAll(selector)).find((node) =>
    (node.textContent ?? '').trim().includes(label),
  );
  if (!element) throw new Error(`no "${selector}" matching "${label}"`);
  await act(async () => {
    (element as HTMLElement).click();
    await Promise.resolve();
  });
}

/** Set an input's value the way React's synthetic events expect. */
async function fillElement(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await Promise.resolve();
  });
}

async function fill(selector: string, value: string): Promise<void> {
  const input = document.querySelector(selector);
  if (!(input instanceof window.HTMLInputElement)) {
    throw new Error(`input not found: ${selector}`);
  }
  await fillElement(input, value);
}

async function settle(ms = 40): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

const container = document.getElementById('root');
if (!container) throw new Error('missing #root');
const root = createRoot(container);

await act(async () => {
  root.render(
    <StoreProvider>
      <App />
    </StoreProvider>,
  );
});
await settle(120);

/* ── boot ─────────────────────────────────────────────────────────────────── */

check('app mounts and titles the log screen', text('.h1') === 'Expenses', text('.h1'));
check('empty state before any expense', text('.empty h3') === 'No expenses yet', text('.empty h3'));
check('tab bar has three tabs', count('.tabbar .tab') === 3, String(count('.tabbar .tab')));
check('no expense rows yet', count('.row-item') === 0, String(count('.row-item')));

/* ── logging an expense ───────────────────────────────────────────────────── */

await click('.fab');
check('editor sheet opens', count('.sheet') === 1);
check(
  'editor lists seeded categories',
  count('.cat-grid .cat-btn') > 0,
  String(count('.cat-grid .cat-btn')),
);

await fill('.amount-input', '12.34');
await fill('.sheet-body .input', 'Coffee with Sam');
await click('.cat-grid .cat-btn');
await click('.sheet-foot .btn-primary');
await settle(120);

check('sheet closed after save', count('.sheet') === 0);
check('expense row rendered', count('.row-item') === 1, String(count('.row-item')));
check('amount formatted correctly', text('.row-amount').includes('12.34'), text('.row-amount'));
check(
  'amount shows a bare dollar sign, never a currency code',
  text('.row-amount').startsWith('$') && !text('.row-amount').includes('CA$'),
  text('.row-amount'),
);
check('title shown', text('.row-title') === 'Coffee with Sam', text('.row-title'));
check('day total shown', text('.day-total').includes('12.34'), text('.day-total'));

/* ── a second expense, back-dated ─────────────────────────────────────────── */

await click('.fab');
await fill('.amount-input', '40');
await click('.cat-grid .cat-btn');
await settle(30);
// Pick "Yesterday" to prove the date override path works.
const yesterday = Array.from(document.querySelectorAll('.chip')).find(
  (chip) => chip.textContent?.trim() === 'Yesterday',
);
if (!yesterday) throw new Error('Yesterday chip missing');
await act(async () => {
  (yesterday as HTMLElement).click();
  await Promise.resolve();
});
await click('.sheet-foot .btn-primary');
await settle(120);

check('two expenses logged', count('.row-item') === 2, String(count('.row-item')));
check('two day groups', count('.day-group') === 2, String(count('.day-group')));

/* ── log filters, behind a toggle ────────────────────────────────────────── */

check('filter panel hidden by default', count('[data-cat-filter]') === 0, String(count('[data-cat-filter]')));
await click('[data-filter-toggle]');
check('filter toggle reveals the panel', count('[data-cat-filter]') > 0, String(count('[data-cat-filter]')));

await clickByLabel('[data-cat-filter]', 'Food');
check('category filter narrows the list', count('.row-item') === 0, String(count('.row-item')));
check('filtered empty state explains itself', text('.empty h3') === 'Nothing matches', text('.empty h3'));
check(
  'header counts filtered against total',
  text('.screen-head .muted').includes('of'),
  text('.screen-head .muted'),
);

await click('[data-cat-filter="all"]');
check('clearing the category filter restores rows', count('.row-item') === 2, String(count('.row-item')));

// Today's expense is always in this month, so "last month" must exclude it.
await click('[data-date-filter="last-month"]');
check('date filter excludes rows from this month', count('.row-item') <= 1, String(count('.row-item')));

await click('[data-date-filter="all"]');
check('clearing the date filter restores rows', count('.row-item') === 2, String(count('.row-item')));

/* ── stats tab ────────────────────────────────────────────────────────────── */

await click('.tabbar .tab:nth-child(2)');
await settle(150);

check('stats tab shows month total', text('.big-amount').includes('52.34'), text('.big-amount'));

const chartPaths = Array.from(document.querySelectorAll('svg.chart path'));
check('cumulative chart drew a real path', chartPaths.length > 0, String(chartPaths.length));
check(
  'chart path has geometry',
  chartPaths.some((path) => (path.getAttribute('d') ?? '').length > 20),
  'all paths were empty',
);

const shadedCells = document.querySelectorAll(
  '.heat-cell.lvl-1, .heat-cell.lvl-2, .heat-cell.lvl-3, .heat-cell.lvl-4',
).length;
check('heatmap rendered', count('.heat .heat-cell') >= 28, String(count('.heat .heat-cell')));
check('heatmap has shaded days', shadedCells > 0, 'no cell above level 0');
check('category filter chips rendered', count('.chips-scroll .chip') > 0);
check('budget rows shown', (document.body.textContent ?? '').includes('/ month') || count('.bar') > 0);

const statsBody = document.body.textContent ?? '';
check('no react error text in stats', !statsBody.includes('Cannot read'), 'found runtime error text');

/* ── settings tab ─────────────────────────────────────────────────────────── */

await click('.tabbar .tab:nth-child(3)');
await settle(100);

check('settings lists categories', count('.list .list-item') >= 4, String(count('.list .list-item')));
check('add category row present', (document.body.textContent ?? '').includes('Add category'));
check('export row present', (document.body.textContent ?? '').includes('Export backup'));
check('storage row present', (document.body.textContent ?? '').includes('Storage'));

/* ── cloud backup ─────────────────────────────────────────────────────────── */

check(
  'the quick-backup control sits in the settings header',
  count('.screen-head [data-quick-backup]') === 1,
  String(count('.screen-head [data-quick-backup]')),
);
check(
  'cloud setup lives in the data section',
  count('[data-cloud-setup]') === 1,
  String(count('[data-cloud-setup]')),
);
check('no sheet is open yet', count('[data-backup-test]') === 0, String(count('[data-backup-test]')));

// The invariant from the plan: with nothing configured there is no destination,
// so the header button must fall back to opening setup and touch no network.
let backupRequests = 0;
const realFetch = globalThis.fetch;
(globalThis as { fetch: unknown }).fetch = async () => {
  backupRequests += 1;
  throw new Error('network used without configuration');
};
await click('[data-quick-backup]');
await settle(140);
(globalThis as { fetch: unknown }).fetch = realFetch;

check('quick backup with no configuration makes no request', backupRequests === 0, `${backupRequests}`);
check(
  'quick backup with no configuration opens setup instead',
  count('[data-backup-test]') === 1,
  String(count('[data-backup-test]')),
);
check(
  'a fresh install has no backup target',
  (document.body.textContent ?? '').includes('Not configured'),
  'no status line',
);

await click('.sheet .icon-btn');
await settle(80);
check(
  'the backup sheet closes',
  count('[data-backup-test]') === 0,
  String(count('[data-backup-test]')),
);

// The Data row is the other way in.
await click('[data-cloud-setup]');
await settle(120);
check(
  'the data row also opens setup',
  count('[data-backup-test]') === 1,
  String(count('[data-backup-test]')),
);
await click('.sheet .icon-btn');
await settle(80);

/* ── appearance toggle ───────────────────────────────────────────────────── */

check(
  'no theme override by default',
  document.documentElement.dataset.theme === undefined,
  String(document.documentElement.dataset.theme),
);

await click('[data-theme-choice="dark"]');
await settle(80);
check(
  'choosing dark sets the document theme',
  document.documentElement.dataset.theme === 'dark',
  String(document.documentElement.dataset.theme),
);

await click('[data-theme-choice="light"]');
await settle(80);
check(
  'choosing light sets the document theme',
  document.documentElement.dataset.theme === 'light',
  String(document.documentElement.dataset.theme),
);

await click('[data-theme-choice="system"]');
await settle(80);
check(
  'choosing auto clears the override',
  document.documentElement.dataset.theme === undefined,
  String(document.documentElement.dataset.theme),
);

/* ── budgets: set one through the category editor, then see it in stats ──── */

await click('.list .list-item');
await settle(80);
check('category editor opens', count('.sheet') === 1, String(count('.sheet')));

const editorInputs = Array.from(document.querySelectorAll('.sheet-body input.input'));
check('category editor has name and budget fields', editorInputs.length === 2, String(editorInputs.length));

await fillElement(editorInputs[1] as HTMLInputElement, '250');
await click('.sheet-foot .btn-primary');
await settle(100);
check('category editor closed after save', count('.sheet') === 0);
check(
  'budget persisted to settings list',
  (document.body.textContent ?? '').includes('250.00 / month'),
  'budget label missing',
);

await click('.tabbar .tab:nth-child(2)');
await settle(150);

check('budget row rendered in stats', count('.budget-row') > 0, String(count('.budget-row')));
check(
  'budget shows remaining',
  (document.body.textContent ?? '').includes('left') ||
    (document.body.textContent ?? '').includes('over'),
  'no remaining/over text',
);

/* ── reordering the stats cards ──────────────────────────────────────────── */

check('first card starts as Budgets', text('.card-title') === 'Budgets', text('.card-title'));

await click('.screen-head .chip');
await settle(100);
check(
  'arrange sheet lists all four cards',
  count('.sheet .list-item') === 4,
  String(count('.sheet .list-item')),
);

await click('[aria-label="Move Budgets down"]');
await settle(120);
check(
  'order changed after moving a card',
  text('.card-title') === 'Running totals by category',
  text('.card-title'),
);

await click('.sheet .icon-btn');
await settle(80);
check('arrange sheet closed', count('.sheet') === 0, String(count('.sheet')));

/* ── editing an expense whose category was archived ──────────────────────── */

await click('.tabbar .tab:nth-child(3)');
await settle(100);
await click('.list .list-item');
await settle(80);
await click('.sheet-body .btn-ghost');
await settle(120);
check('archive closed the category editor', count('.sheet') === 0, String(count('.sheet')));

await click('.tabbar .tab:nth-child(1)');
await settle(100);
await click('.row-item');
await settle(100);
check(
  'archived category stays visible in the picker',
  count('.cat-grid .cat-btn') === 3,
  String(count('.cat-grid .cat-btn')),
);
check(
  'editor explains the archived category',
  text('.sheet .notice').toLowerCase().includes('archived'),
  text('.sheet .notice'),
);

/* ── report ───────────────────────────────────────────────────────────────── */

if (failures.length > 0) {
  console.error(`\n✗ ${failures.length} failed, ${passed} passed\n`);
  for (const failure of failures) console.error(`  • ${failure}\n`);
  process.exit(1);
}

console.log(`✓ ${passed} smoke checks passed`);
process.exit(0);
