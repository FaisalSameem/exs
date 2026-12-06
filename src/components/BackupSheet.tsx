import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import {
  downloadBackup,
  parseBackupText,
  runBackupNow,
  testConnection,
  type ParsedBackup,
} from '../lib/backup';
import {
  loadBackupTarget,
  saveBackupTarget,
  type StoredBackupTarget,
} from '../lib/storage';
import { Sheet } from './Sheet';

type Busy = 'test' | 'save' | 'backup' | 'restore' | 'forget' | null;

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 'just now';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
  const days = Math.round(diff / 86_400_000);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { doc, updateSettings, replaceDoc } = useStore();

  const [target, setTarget] = useState<StoredBackupTarget | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<ParsedBackup | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadBackupTarget().then((stored) => {
      if (cancelled) return;
      setTarget(stored);
      if (stored) {
        setRepo(stored.repo);
        setToken(stored.token);
      }
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function reset() {
    setMessage(null);
    setError(null);
  }

  function fail(err: unknown) {
    setMessage(null);
    setError(err instanceof Error ? err.message : 'Something went wrong.');
  }

  const draft: StoredBackupTarget | null =
    repo.trim() && token.trim() ? { repo: repo.trim(), token: token.trim() } : null;

  async function handleTest() {
    reset();
    if (!draft) {
      setError('Enter a repository and a token first.');
      return;
    }
    setBusy('test');
    try {
      const result = await testConnection(draft);
      setMessage(
        result.fileExists
          ? `Connected as ${result.login}. Backup file found.`
          : `Connected as ${result.login}. No backup file yet — the first backup will create one.`,
      );
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleSave() {
    reset();
    if (!draft) {
      setError('Enter a repository and a token first.');
      return;
    }
    setBusy('save');
    try {
      await saveBackupTarget(draft);
      setTarget(draft);
      setMessage('Saved to this device. The token is not part of your data or any backup.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleForget() {
    reset();
    setBusy('forget');
    try {
      await saveBackupTarget(null);
      setTarget(null);
      setRepo('');
      setToken('');
      setMessage('Credentials removed from this device.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleBackup() {
    reset();
    // Invariant: with nothing configured this must not touch the network at all.
    if (!target) {
      setError('Save a repository and token first.');
      return;
    }
    setBusy('backup');
    try {
      // Same path the header button uses, so there is one code path to trust.
      const { at } = await runBackupNow(doc);
      updateSettings({ lastBackupAt: at });
      setMessage('Backed up.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleRestore() {
    reset();
    if (!target) {
      setError('Save a repository and token first.');
      return;
    }
    setBusy('restore');
    try {
      setPendingRestore(await downloadBackup(target));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleRestoreFile(file: File) {
    reset();
    try {
      setPendingRestore(await parseBackupText(await file.text()));
    } catch (err) {
      fail(err);
    }
  }

  // Also gates the actions, so nothing can be attempted before the stored
  // configuration has been read back from IndexedDB.
  const disabled = busy !== null || !loaded;

  return (
    <Sheet
      title="Cloud backup"
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-wide" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="note" style={{ margin: 0 }}>
        A snapshot of this device is written to one file in a private GitHub repo. That is a
        backup, not sync — restoring on another device forks the data.
      </p>

      <div className="field">
        <span className="field-label">Repository</span>
        <input
          className="input"
          value={repo}
          onChange={(e) => {
            setRepo(e.target.value);
            reset();
          }}
          placeholder="your-name/exs-data (private)"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
        />
      </div>

      <div className="field">
        <span className="field-label">Access token</span>
        <input
          className="input"
          type="password"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            reset();
          }}
          placeholder="github_pat_…"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
        />
      </div>
      <p className="note" style={{ margin: 0 }}>
        Fine-grained token, that repository only, Contents: read and write. It is stored on this
        device and never included in your data, exports or backups.
      </p>

      <div className="chips">
        <button className="btn btn-ghost" onClick={handleTest} disabled={disabled} data-backup-test>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        <button className="btn btn-ghost" onClick={handleSave} disabled={disabled} data-backup-save>
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div className="stat-line">
          <span className="muted">Status</span>
          <span>{target ? 'Configured' : 'Not configured'}</span>
        </div>
        <div className="stat-line">
          <span className="muted">Last backup</span>
          <span>{timeAgo(doc.settings.lastBackupAt)}</span>
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          <button
            className="btn btn-ghost"
            onClick={handleBackup}
            disabled={disabled}
            data-backup-now
          >
            {busy === 'backup' ? 'Backing up…' : 'Back up now'}
          </button>
          <button
            className="btn btn-ghost"
            onClick={handleRestore}
            disabled={disabled}
            data-backup-restore
          >
            {busy === 'restore' ? 'Fetching…' : 'Restore from cloud'}
          </button>
        </div>
        {target ? (
          <button
            className="btn btn-ghost btn-wide"
            style={{ marginTop: 8 }}
            onClick={handleForget}
            disabled={disabled}
          >
            Forget credentials
          </button>
        ) : null}
      </div>

      <div className="field">
        <span className="field-label">Restore from a file</span>
        <input
          className="input"
          type="file"
          accept="application/json,.json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleRestoreFile(file);
            e.target.value = '';
          }}
          disabled={disabled}
        />
      </div>

      {message ? <div className="notice">{message}</div> : null}
      {error ? <div className="error">{error}</div> : null}

      {pendingRestore ? (
        <div className="card" style={{ padding: 14 }}>
          <div className="card-title" style={{ marginBottom: 8 }}>
            Replace this device's data?
          </div>
          <div className="stat-line">
            <span className="muted">Expenses</span>
            <span>{pendingRestore.doc.expenses.filter((e) => !e.deleted).length}</span>
          </div>
          <div className="stat-line">
            <span className="muted">Categories</span>
            <span>{pendingRestore.doc.categories.length}</span>
          </div>
          <div className="stat-line">
            <span className="muted">Backed up</span>
            <span>{pendingRestore.exportedAt ? timeAgo(pendingRestore.exportedAt) : 'unknown'}</span>
          </div>
          <div className="stat-line">
            <span className="muted">From</span>
            <span>{pendingRestore.deviceLabel ?? 'unknown device'}</span>
          </div>
          {pendingRestore.exportedAt && !pendingRestore.checksumVerified ? (
            <div className="notice" style={{ marginTop: 10 }}>
              Checksum not verified — this file may be an older export or may have been edited.
            </div>
          ) : null}
          <div className="chips" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost" onClick={() => setPendingRestore(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                replaceDoc(pendingRestore.doc);
                setPendingRestore(null);
                setMessage('Restored.');
              }}
            >
              Replace
            </button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}
