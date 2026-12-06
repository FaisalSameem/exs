# exs — plan & specification

A personal expense tracker: log what you spend, tag it with a category, and see
where the month went. Mobile-first, installable, and deliberately small — no
accounts, no server, no sync service.

**Status:** v1 built. `npm run selftest` → 89 assertions, `npm run smoke` → 31
render/interaction checks, `npm run build` → clean.

---

## Constraints from the brief

| Requirement | How it's met |
| --- | --- |
| Add categories, log expenses against them | Categories CRUD + expense editor with category chips |
| Date defaults to today, can be reassigned | `date` field, Today/Yesterday shortcuts, native date picker |
| Stats: last week / last month / custom range | Presets + custom range + category filters |
| Not heavy, not serious | ~86 KB gzipped, three screens, no chart library |
| Install on my phone | PWA via GitHub Pages, installed from Chrome |
| Free hosting forever, no "free tier" risk | GitHub Pages for code; data never leaves the device |
| Mobile first | Bottom tab bar, thumb-reachable controls, safe-area insets |

## Architecture decisions

**Local-only. The phone is the database.** There is no backend, no account, and
no network call at runtime. Data lives in IndexedDB on the device. GitHub Pages
serves *code only* — no expense ever leaves the phone.

**One JSON document, not a database.** At ~150 KB after five years of daily use,
a single document loaded into memory at boot and written back on a 250 ms
debounce is simpler, faster, and more exportable than a table store. Two slots
(`doc` + `doc.prev`) mean an interrupted write falls back to a known-good copy.

**Integer cents, always.** `amount` is always an integer number of cents. Floats
exist only at the moment of display.

**Calendar dates, never timestamps.** `date` is a `"YYYY-MM-DD"` local calendar
day, not an instant. Timezone conversion is the most common source of
off-by-one-day bugs in expense apps; storing the day avoids the whole class.

**Soft deletes.** Expenses carry `deleted: true` rather than being spliced out,
so a deletion can't resurrect from an older backup.

## Data contract — the one thing that must not break

The stored document is the only copy of the data. Features may change the UI
freely, but the shape of `Doc` is frozen:

> **Adding is allowed. Renaming, repurposing or removing is not.**

- **`amount` is always an integer number of cents.** Never dollars, never a float.
- **`date` is always a local calendar day, `YYYY-MM-DD`.** Never a timestamp.
- **`id` values are opaque strings** that never change once assigned.
- **`deleted` is a tombstone**, not a removal — deleted rows stay in the array.
- **Field names and meanings never change.** If the meaning has to change, add a
  new field and keep reading the old one.
- **New fields are additive and optional.** `sanitizeDoc()` fills a default when
  one is missing, which is how `statsOrder` and `theme` were added to existing
  data with no migration.
- **`version: 1`** only increments alongside a real migration that reads the old
  shape and writes the new one.
- **`sanitizeDoc()` never throws and is idempotent.** It is the single boundary
  untrusted data crosses, on boot and on JSON import alike.
- **Enumerated *values* may be remapped; fields may not.** When the old "month"
  stats card was folded into budgets, `statsOrder` entries of `month` were
  rewritten to `budgets` (`LEGACY_STATS_BLOCKS` in `doc.ts`) so a saved order
  survived intact. Unknown values are dropped rather than crashing — that is
  validation inside a field, not a schema change.

This is enforced rather than merely documented. `scripts/fixtures/doc-v1.json` is
a frozen sample of real data, and `npm run selftest` asserts that it round-trips
with every field intact, that no required key disappears, that amounts stay
integers, that dates stay real calendar days, and that hostile input never
throws. Because the CI workflow runs that suite **before** the deploy job, a
change that could no longer read existing data fails the build and never reaches
the phone.

One consequence worth knowing: unknown fields are dropped on write. If a future
version adds a field and you then roll back to this one, that field is lost on
the next save — the known data is untouched.

## Data model

```jsonc
{
  "version": 1,
  "settings": {
    "currency": "CAD",
    "weekStart": 1,
    "lastBackupAt": null,
    "statsOrder": ["budgets", "running", "calendar", "period"],
    "theme": "system"
  },
  "categories": [
    { "id": "c_…", "name": "Food", "icon": "🍔", "color": "#f97316",
      "budget": 45000, "archived": false, "createdAt": "…" }
  ],
  "expenses": [
    { "id": "e_…", "title": "Coffee with Sam", "amount": 450, "cat": "c_…",
      "date": "2025-11-14", "createdAt": "…", "updatedAt": "…", "deleted": false }
  ]
}
```

- `budget` — optional recurring monthly amount in cents, `null` for none. Resets
  on the 1st, no carryover.
- `archived` — categories are archived, never deleted, so old expenses keep
  their labels.
- `title` — optional; when blank the row shows the category name instead.

`sanitizeDoc()` is the single boundary all untrusted data passes through (boot
from IndexedDB and JSON import alike). Unknown categories, non-positive amounts,
duplicate ids and invalid dates are dropped or repaired there.

## Screens

**Log** — day-grouped list, newest first, sticky date headers with day totals.
Search by title or category. Filters live behind a funnel button in the header so
they cost one icon of space, not two rows: date (All time / This month / Last
month / custom range) and category chips. The header shows `shown of total` while
a filter is active, the funnel turns accent-coloured, and the empty state offers
Clear filters. Tap a row to edit; `+` to add. Amount → title → category → date, in
that order, with the last-used category preselected. No field is auto-focused, so
the keyboard only appears when you tap one.

**Stats** — four stacked cards, only the category filter is global:

1. **Budgets** — spent / budget per category with what's left and a bar that goes
   amber at 90% and red when over. The card only appears once at least one budget
   exists (or one is selected by the category filter).
2. **Running totals by category** — stacked cumulative area for the month, tap
   the legend to isolate a category.
3. **Calendar** — month grid shaded by daily spend, quantile-scaled so one big
   purchase doesn't wash out the rest. Tap a day for its expenses.
4. **Period** — presets (This week, Last month, This month, …, Custom), entries,
   averages, biggest expense, daily bars, previous-period comparison, category
   breakdown. The month total lives here rather than in a separate card.

There is deliberately no standalone "this month" card: Period already has a This
month preset, so a second card repeating it was redundant.

The card order is yours: **Arrange** in the Stats header moves any card up or
down, and the order is stored in `settings.statsOrder`. The category filter
always stays on top, since it applies to every card.

**Settings** — categories and budgets, week start, appearance, export/import
backup, storage status, clear-all behind a typed confirm.

**One currency: dollars.** Every amount renders as a bare `$` — never `CA$`,
`US$` or a code — so output is identical whatever the phone's locale. `amount` is
still integer cents, and `settings.currency` is retained only for schema
compatibility (see the data contract); it is stored but no longer read.

**Appearance** — Auto (follows the phone), Light, or Dark. The choice is stored in
`settings.theme` and applied as `data-theme` on `<html>`; leaving it off is what
lets the `prefers-color-scheme` rules take over. Note that the dark palette is
declared twice in `styles.css` — once inside the media query, once under
`[data-theme='dark']` — because plain CSS can't share a declaration block between
a media query and an attribute selector. Keep those two lists identical.

On first run the app ships with three categories — Bills, Food, Groceries — and
no budgets. Adding categories is quick; deleting an unwanted eleven-category
picker is not, so the default stays deliberately short.

## Backup

The only real risk in a local-only app is the device. So:

- **Export** writes the document to a JSON file via the Android share sheet
  (falling back to a download) so it can go straight to Drive or email.
- **Import** replaces the device's data after showing what's in the file.
- A nudge appears in Settings if you have expenses and have never backed up, or
  the last backup is 14+ days old.
- `navigator.storage.persist()` is requested on boot to reduce eviction risk.

Export is the document verbatim, so any future tool can read it.

## Stack

Vite + React + TypeScript + hand-written CSS. `vite-plugin-pwa` generates the
manifest and service worker. No UI framework, no chart library, no state
library, no date library — the charts are SVG primitives and the date math is
~200 lines with tests.

Bundle: 82 KB gzipped JS + 3.5 KB CSS.

## Commands

```bash
npm install
npm run dev        # localhost:5173
npm run selftest   # 89 assertions over dates, money, aggregation, sanitising
npm run smoke      # 31 render + interaction checks in a jsdom DOM
npm run build      # typecheck + production build into dist/
npm run icons      # regenerate PNG icons (dependency-free generator)
```

## Deploy & install

The site is built for a project page at `/exs/` (see `base` in `vite.config.ts`).

1. Create a **public** GitHub repo named `exs`.
2. Push, then in the repo: **Settings → Pages → Source: GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds and publishes on every
   push to `main`.
4. On the phone, open `https://<your-username>.github.io/exs/` in Chrome →
   **⋮ → Install app** (or the inline install prompt).

Installed, it gets its own icon, runs full-screen, and works offline.

> **The origin is your data.** IndexedDB is scoped to that exact URL. Renaming
> the repo or the account makes the phone treat it as a different site and your
> expenses appear to vanish (they're still in the old origin's storage). Settle
> the repo name before entering real data, and export before any such move.

If you rename the repo, change `base` in `vite.config.ts` to match.

## Deliberately out of scope

Sync between devices, accounts, receipts or photos, recurring transactions,
multi-currency, income tracking, bank import, per-month budget overrides,
category trend lines, tags. Local-only was a deliberate choice; adding sync
later would mean a git-backed data repo and a merge strategy, which is why the
export format is kept plain and re-importable.

## Verification notes

- `selftest` covers DST-safe day arithmetic, month boundaries, leap years, week
  starts, preset ranges, half-open interval filtering, cumulative sums, heatmap
  quantiles, budget rows, and sanitising malformed input.
- `smoke` mounts the real app in jsdom and drives it: add an expense, back-date
  one, switch tabs, set a budget, confirm it renders in stats.
- Charts were checked to emit real path geometry rather than silently falling
  back to empty states.
- The UI was also driven in real Chrome at phone width, in both light and dark
  themes. That pass caught four layout bugs that the DOM tests could not see —
  inline spans collapsing titles and subtitles onto one line, a settings icon
  that read as a starburst, tab switching inheriting the previous tab's scroll
  offset, and truncated category names — all fixed.
