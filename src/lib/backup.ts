/**
 * Cloud backup: envelope building and the GitHub REST client.
 *
 * Deliberately narrow — one file in one repository, overwritten. This is a
 * snapshot tool, not sync: no merge, no diff, no conflict resolution. Git's own
 * history is the version archive.
 *
 * SECURITY INVARIANTS (see BACKUP-PLAN.md §2):
 *   - no repository or credential is built in; both are per-device configuration
 *     held outside the `Doc`, so they never reach an export or a backup file;
 *   - with no configuration, nothing here performs a network request.
 */

import type { Doc } from '../types';
import { loadBackupTarget } from './storage';

const API = 'https://api.github.com';
const BACKUP_PATH = 'data.json';

export interface BackupConfig {
  /** "owner/repo" — a private repository. */
  repo: string;
  /** Fine-grained PAT: that repository only, Contents read/write. */
  token: string;
}

export interface Envelope {
  format: 'exs-backup';
  formatVersion: 1;
  exportedAt: string;
  deviceLabel: string;
  checksum: string;
  doc: Doc;
}

/** Injectable for tests; never overridden in the app. */
export type FetchLike = typeof fetch;

/* ── envelope ─────────────────────────────────────────────────────────────── */

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function base64ToUtf8(value: string): string {
  return new TextDecoder().decode(base64ToBytes(value));
}

/** Deterministic: JSON.stringify of the parsed doc reproduces the original text. */
export async function checksumOf(doc: Doc): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(doc)));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

export function defaultDeviceLabel(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Device';
}

export async function buildEnvelopeText(doc: Doc, deviceLabel: string): Promise<string> {
  const envelope: Envelope = {
    format: 'exs-backup',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    deviceLabel,
    checksum: await checksumOf(doc),
    doc,
  };
  return JSON.stringify(envelope, null, 2);
}

export interface ParsedBackup {
  doc: Doc;
  exportedAt: string | null;
  deviceLabel: string | null;
  checksumVerified: boolean;
}

export class BackupFormatError extends Error {}

/**
 * Accepts both the envelope and a bare document (today's manual export), so an
 * older export file still restores.
 */
export async function parseBackupText(text: string): Promise<ParsedBackup> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupFormatError('That file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') throw new BackupFormatError('That file is empty.');

  const candidate = raw as Partial<Envelope> & Partial<Doc>;
  if (candidate.format === 'exs-backup' && candidate.doc) {
    const expected = typeof candidate.checksum === 'string' ? candidate.checksum : null;
    const actual = await checksumOf(candidate.doc as Doc);
    return {
      doc: candidate.doc as Doc,
      exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : null,
      deviceLabel: typeof candidate.deviceLabel === 'string' ? candidate.deviceLabel : null,
      checksumVerified: expected === null ? false : expected === actual,
    };
  }

  // Bare document: an export written before the envelope existed.
  if (Array.isArray(candidate.expenses) || Array.isArray(candidate.categories)) {
    return { doc: raw as Doc, exportedAt: null, deviceLabel: null, checksumVerified: false };
  }

  throw new BackupFormatError('That file does not look like an exs backup.');
}

/* ── client ───────────────────────────────────────────────────────────────── */

function requestHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/** Throws a human-readable Error for the four failures that actually happen. */
function explain(status: number, action: string, repo: string): string {
  if (status === 401) return 'The token was rejected. Check it has not expired and was copied in full.';
  if (status === 403) return 'GitHub refused the request. The token needs Contents: read and write on this repo.';
  if (status === 404) return `Not found: the repo "${repo}" or the file "${BACKUP_PATH}". Check the repo name and the token's repository access.`;
  if (status === 409 || status === 422) return 'The remote file changed while writing. Try again.';
  return `GitHub returned ${status} while ${action}.`;
}

function validate(config: BackupConfig | null): BackupConfig {
  if (!config || !config.repo.trim() || !config.token.trim()) {
    throw new Error('No backup target configured.');
  }
  return config;
}

export interface RemoteFile {
  sha: string;
  text: string;
}

/** Null when the file does not exist yet — that is the normal first backup. */
export async function fetchRemote(
  config: BackupConfig | null,
  fetchImpl: FetchLike = fetch,
): Promise<RemoteFile | null> {
  const { repo, token } = validate(config);
  const response = await fetchImpl(`${API}/repos/${repo}/contents/${BACKUP_PATH}`, {
    headers: requestHeaders(token),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(explain(response.status, 'reading the backup file', repo));

  const body = (await response.json()) as { sha: string; content: string };
  return { sha: body.sha, text: base64ToUtf8(body.content) };
}

export interface ConnectionResult {
  login: string;
  fileExists: boolean;
}

export async function testConnection(
  config: BackupConfig | null,
  fetchImpl: FetchLike = fetch,
): Promise<ConnectionResult> {
  const { repo, token } = validate(config);

  const userResponse = await fetchImpl(`${API}/user`, { headers: requestHeaders(token) });
  if (!userResponse.ok) throw new Error(explain(userResponse.status, 'checking the token', repo));
  const user = (await userResponse.json()) as { login?: string };

  const remote = await fetchRemote(config, fetchImpl);
  return { login: user.login ?? 'unknown', fileExists: remote !== null };
}

/** One PUT, one commit. Returns the file's new sha. */
export async function uploadBackup(
  config: BackupConfig | null,
  envelopeText: string,
  message: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const { repo, token } = validate(config);

  // The sha has to be fetched immediately before writing; GitHub rejects a stale one.
  const existing = await fetchRemote(config, fetchImpl);

  const response = await fetchImpl(`${API}/repos/${repo}/contents/${BACKUP_PATH}`, {
    method: 'PUT',
    headers: { ...requestHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: utf8ToBase64(envelopeText),
      ...(existing ? { sha: existing.sha } : {}),
    }),
  });

  if (!response.ok) throw new Error(explain(response.status, 'writing the backup file', repo));
}

/** One-shot: read the remote file and parse it. */
export async function downloadBackup(
  config: BackupConfig | null,
  fetchImpl: FetchLike = fetch,
): Promise<ParsedBackup> {
  const remote = await fetchRemote(config, fetchImpl);
  if (!remote) throw new Error('No backup file exists in that repository yet.');
  return parseBackupText(remote.text);
}

/* ── the action the header button runs ────────────────────────────────────── */

export async function isBackupConfigured(): Promise<boolean> {
  return (await loadBackupTarget()) !== null;
}

export interface BackupRunResult {
  at: string;
}

/**
 * Reads the stored target and pushes one snapshot. Throws *before* any network
 * call when nothing is configured, which is what lets the header button fall
 * back to opening the setup sheet instead of silently failing.
 */
export async function runBackupNow(
  doc: Doc,
  fetchImpl: FetchLike = fetch,
): Promise<BackupRunResult> {
  const target = await loadBackupTarget();
  if (!target) throw new Error('Cloud backup is not set up yet.');

  const text = await buildEnvelopeText(doc, defaultDeviceLabel());
  const at = new Date().toISOString();
  await uploadBackup(target, text, `exs backup ${at}`, fetchImpl);
  return { at };
}
