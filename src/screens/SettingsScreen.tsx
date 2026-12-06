import { useEffect, useRef, useState } from 'react';
import type { Category, Theme } from '../types';
import { useStore } from '../lib/store';
import { formatCents } from '../lib/money';
import { isBackupConfigured, runBackupNow } from '../lib/backup';
import { readImportFile, shareDoc, type ImportPreview } from '../lib/exportImport';
import { storageInfo, type StorageInfo } from '../lib/storage';
import { CategoryEditor } from '../components/CategoryEditor';
import { BackupSheet } from '../components/BackupSheet';
import { Sheet } from '../components/Sheet';

const BACKUP_STALE_DAYS = 14;

const THEME_OPTIONS: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const day = 86_400_000;
  if (!Number.isFinite(diff) || diff < 0) return 'just now';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < day) return `${Math.round(diff / 3_600_000)} h ago`;
  const days = Math.round(diff / day);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsScreen() {
  const { doc, updateSettings, replaceDoc, resetAll } = useStore();

  const [editing, setEditing] = useState<{ category: Category | null; key: string } | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<ImportPreview | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickStatus, setQuickStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [hasBackupTarget, setHasBackupTarget] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const liveCount = doc.expenses.filter((e) => !e.deleted).length;

  useEffect(() => {
    let cancelled = false;
    void storageInfo().then((info) => {
      if (!cancelled) setStorage(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-checked whenever the cloud sheet closes, so the row's subtitle reflects a
  // target that was just saved or forgotten.
  useEffect(() => {
    let cancelled = false;
    void isBackupConfigured().then((configured) => {
      if (!cancelled) setHasBackupTarget(configured);
    });
    return () => {
      cancelled = true;
    };
  }, [backupOpen, doc.settings.lastBackupAt]);

  /**
   * The header button: back up immediately. When nothing is configured yet there
   * is no destination to write to, so it opens the setup sheet instead — and
   * makes no network request on the way.
   */
  async function handleQuickBackup() {
    setQuickStatus(null);
    setQuickBusy(true);
    try {
      if (!(await isBackupConfigured())) {
        setBackupOpen(true);
        return;
      }
      const { at } = await runBackupNow(doc);
      updateSettings({ lastBackupAt: at });
      setQuickStatus({ text: 'Backed up just now.', error: false });
    } catch (err) {
      setQuickStatus({
        text: err instanceof Error ? err.message : 'Backup failed.',
        error: true,
      });
    } finally {
      setQuickBusy(false);
    }
  }

  const sortedCategories = [...doc.categories].sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  const lastBackup = doc.settings.lastBackupAt;
  const backupAgeDays = lastBackup
    ? Math.floor((Date.now() - new Date(lastBackup).getTime()) / 86_400_000)
    : null;
  const backupIsStale =
    liveCount > 0 && (lastBackup === null || (backupAgeDays !== null && backupAgeDays >= BACKUP_STALE_DAYS));

  async function handleExport() {
    setBusy('export');
    setMessage(null);
    try {
      const result = await shareDoc(doc);
      if (result === 'cancelled') {
        setMessage('Export cancelled — no backup was saved.');
      } else {
        updateSettings({ lastBackupAt: new Date().toISOString() });
        setMessage(result === 'shared' ? 'Backup shared.' : 'Backup file downloaded.');
      }
    } catch {
      setMessage('Could not export. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function handleFile(file: File) {
    setBusy('import');
    setMessage(null);
    try {
      const preview = await readImportFile(file);
      setPendingImport(preview);
    } catch {
      setMessage('That file is not valid JSON.');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1 className="h1">Settings</h1>
        <div className="head-actions">
          <span className="muted small">exs 1.0</span>
          <button
            className={`icon-btn${quickBusy ? ' is-busy' : ''}`}
            data-quick-backup
            onClick={handleQuickBackup}
            disabled={quickBusy}
            aria-label="Back up now"
            title="Back up now"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20.4 12a8.4 8.4 0 1 1-2.5-6" />
              <path d="M20.4 4.6V10H15" />
            </svg>
          </button>
        </div>
      </div>

      {quickStatus ? (
        quickStatus.error ? (
          <div className="error">{quickStatus.text}</div>
        ) : (
          <div className="notice">{quickStatus.text}</div>
        )
      ) : null}

      {message ? <div className="notice">{message}</div> : null}

      <div className="section-title">Categories</div>
      <div className="list">
        {sortedCategories.map((category) => (
          <button
            className="list-item"
            key={category.id}
            onClick={() => setEditing({ category, key: category.id })}
          >
            <span className="row-icon">{category.icon}</span>
            <span className="list-label">
              <span className="list-title">
                {category.name}
                {category.archived ? <span className="muted small"> · archived</span> : null}
              </span>
              <span className="list-sub">
                {category.budget
                  ? `${formatCents(category.budget)} / month`
                  : 'No budget'}
              </span>
            </span>
            <span className="muted">›</span>
          </button>
        ))}
        <button
          className="list-item"
          onClick={() => setEditing({ category: null, key: `new-${Date.now()}` })}
        >
          <span className="row-icon">＋</span>
          <span className="list-label">
            <span className="list-title">Add category</span>
          </span>
        </button>
      </div>

      <div className="section-title">Preferences</div>
      <div className="list">
        <div className="list-item">
          <span className="list-label">
            <span className="list-title">Week starts on</span>
            <span className="list-sub">Used by week ranges and the calendar</span>
          </span>
          <div className="chips">
            <button
              className={`chip${doc.settings.weekStart === 1 ? ' is-active' : ''}`}
              onClick={() => updateSettings({ weekStart: 1 })}
            >
              Mon
            </button>
            <button
              className={`chip${doc.settings.weekStart === 0 ? ' is-active' : ''}`}
              onClick={() => updateSettings({ weekStart: 0 })}
            >
              Sun
            </button>
          </div>
        </div>
        <div className="list-item">
          <span className="list-label">
            <span className="list-title">Appearance</span>
            <span className="list-sub">Auto follows your phone</span>
          </span>
          <div className="chips">
            {THEME_OPTIONS.map((option) => (
              <button
                key={option.value}
                data-theme-choice={option.value}
                className={`chip${doc.settings.theme === option.value ? ' is-active' : ''}`}
                onClick={() => updateSettings({ theme: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="list-item">
          <span className="list-label">
            <span className="list-title">Currency</span>
            <span className="list-sub">Amounts display in dollars</span>
          </span>
          <span className="muted">$</span>
        </div>
      </div>

      <div className="section-title">Data</div>
      {backupIsStale ? (
        <div className="notice">
          {lastBackup
            ? `Last backup was ${backupAgeDays} days ago.`
            : 'You have not backed up yet.'}{' '}
          This device is the only copy — export a backup to be safe.
        </div>
      ) : null}
      <div className="list">
        <button className="list-item" data-cloud-setup onClick={() => setBackupOpen(true)}>
          <span className="row-icon">☁️</span>
          <span className="list-label">
            <span className="list-title">Cloud backup</span>
            <span className="list-sub">
              {hasBackupTarget
                ? `Private repo · last backup ${relativeTime(lastBackup ?? '')}`
                : 'Not set up — add a private repo and token'}
            </span>
          </span>
          <span className="muted">›</span>
        </button>
        <button className="list-item" onClick={handleExport} disabled={busy !== null}>
          <span className="row-icon">⬇</span>
          <span className="list-label">
            <span className="list-title">Export backup</span>
            <span className="list-sub">
              {lastBackup ? `Last backup ${relativeTime(lastBackup)}` : 'JSON file via share sheet'}
            </span>
          </span>
        </button>
        <button
          className="list-item"
          onClick={() => fileRef.current?.click()}
          disabled={busy !== null}
        >
          <span className="row-icon">⬆</span>
          <span className="list-label">
            <span className="list-title">Import backup</span>
            <span className="list-sub">Replaces everything on this device</span>
          </span>
        </button>
        <div className="list-item">
          <span className="row-icon">💾</span>
          <span className="list-label">
            <span className="list-title">
              {storage?.persisted ? 'Storage protected' : 'Storage not protected'}
            </span>
            <span className="list-sub">
              {liveCount} expenses · {formatBytes(storage?.usage ?? null)} used
            </span>
          </span>
        </div>
        <button
          className="list-item"
          onClick={() => {
            if (!confirmClear) {
              setConfirmClear(true);
              return;
            }
            resetAll();
            setConfirmClear(false);
            setMessage('All data cleared.');
          }}
        >
          <span className="row-icon">🗑</span>
          <span className="list-label">
            <span className="list-title" style={{ color: 'var(--danger)' }}>
              {confirmClear ? 'Tap again to erase everything' : 'Clear all data'}
            </span>
            <span className="list-sub">
              {confirmClear ? 'This cannot be undone' : 'Deletes every expense'}
            </span>
          </span>
        </button>
      </div>

      <div className="section-title">About</div>
      <div className="card">
        <p className="note" style={{ margin: 0 }}>
          exs keeps everything in this browser on this device. There is no account and no server —
          nothing is uploaded anywhere. Installing it to your home screen protects the data from
          casual tab-clearing, but the only real safety net is an exported backup.
        </p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      {editing ? (
        <CategoryEditor
          key={editing.key}
          category={editing.category}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {backupOpen ? <BackupSheet onClose={() => setBackupOpen(false)} /> : null}

      {pendingImport ? (
        <Sheet
          title="Replace all data?"
          onClose={() => setPendingImport(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setPendingImport(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary btn-wide"
                onClick={() => {
                  replaceDoc(pendingImport.doc);
                  setPendingImport(null);
                  setMessage('Backup imported.');
                }}
              >
                Replace
              </button>
            </>
          }
        >
          <p className="note" style={{ margin: 0 }}>
            This backup contains {pendingImport.expenseCount}{' '}
            {pendingImport.expenseCount === 1 ? 'expense' : 'expenses'} across{' '}
            {pendingImport.categoryCount}{' '}
            {pendingImport.categoryCount === 1 ? 'category' : 'categories'}.
          </p>
          <div className="notice">
            Everything currently on this device will be replaced. Export a backup first if you want
            to keep it.
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
