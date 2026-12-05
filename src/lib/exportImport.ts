/**
 * Backup and restore. The export is the document verbatim, so an export is
 * re-importable and readable by any future tool — no bespoke envelope format.
 */

import type { Doc } from '../types';
import { todayISO } from './dates';
import { sanitizeDoc } from './doc';

export function exportFilename(): string {
  return `exs-backup-${todayISO()}.json`;
}

export function serializeDoc(doc: Doc): string {
  return JSON.stringify(doc, null, 2);
}

export type ShareResult = 'shared' | 'downloaded' | 'cancelled';

function downloadFile(file: File, filename: string): void {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Prefer the Android share sheet (save to Drive, mail to yourself), fall back to
 * a plain download on desktop. Cancelling the sheet is not a backup.
 */
export async function shareDoc(doc: Doc): Promise<ShareResult> {
  const filename = exportFilename();
  const file = new File([serializeDoc(doc)], filename, { type: 'application/json' });

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
    share?: (data: ShareData) => Promise<void>;
  };

  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'exs backup' });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return cancelled();
      // Any other share failure falls through to a normal download.
    }
  }

  downloadFile(file, filename);
  return 'downloaded';
}

function cancelled(): 'cancelled' {
  return 'cancelled';
}

export interface ImportPreview {
  doc: Doc;
  expenseCount: number;
  categoryCount: number;
}

/** Parse + sanitise an arbitrary JSON file into something safe to install. */
export async function readImportFile(file: File): Promise<ImportPreview> {
  const text = await file.text();
  const parsed: unknown = JSON.parse(text);
  const doc = sanitizeDoc(parsed);
  return {
    doc,
    expenseCount: doc.expenses.filter((e) => !e.deleted).length,
    categoryCount: doc.categories.length,
  };
}
