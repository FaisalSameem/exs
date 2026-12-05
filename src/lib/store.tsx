/**
 * The app store: one in-memory Doc, persisted to IndexedDB on a short debounce.
 *
 * Every mutation is a pure updater over the previous document, so there is a
 * single source of truth and no partial-write paths. Saves are debounced (250ms)
 * and flushed when the page is hidden, which matters on mobile where the tab can
 * be discarded without warning.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Doc, Settings } from '../types';
import { createInitialDoc, sanitizeDoc } from './doc';
import { clearStorage, loadDoc, requestPersistence, saveDoc } from './storage';
import { newId, nowISO } from './util';

export interface ExpenseInput {
  title: string;
  /** Integer cents, positive. */
  amount: number;
  cat: string;
  date: string;
}

export interface CategoryInput {
  name: string;
  icon: string;
  color: string;
  budget: number | null;
}

export interface StoreApi {
  doc: Doc;
  addExpense(input: ExpenseInput): void;
  updateExpense(id: string, patch: Partial<ExpenseInput>): void;
  deleteExpense(id: string): void;
  addCategory(input: CategoryInput): void;
  updateCategory(id: string, patch: Partial<CategoryInput>): void;
  setCategoryArchived(id: string, archived: boolean): void;
  updateSettings(patch: Partial<Settings>): void;
  replaceDoc(next: Doc): void;
  resetAll(): void;
}

const StoreContext = createContext<StoreApi | null>(null);

const SAVE_DEBOUNCE_MS = 250;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const persistedRef = useRef<Doc | null>(null);
  const timerRef = useRef<number | null>(null);
  const docRef = useRef<Doc | null>(null);

  // Boot: load (or seed) exactly once.
  useEffect(() => {
    let cancelled = false;
    loadDoc()
      .then((saved) => {
        if (cancelled) return;
        if (saved) {
          const next = sanitizeDoc(saved);
          persistedRef.current = next;
          setDoc(next);
        } else {
          const seeded = createInitialDoc();
          // Leave persistedRef null so the seeding itself gets written.
          persistedRef.current = null;
          setDoc(seeded);
        }
      })
      .catch(() => {
        if (cancelled) return;
        persistedRef.current = null;
        setDoc(createInitialDoc());
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  // Persist on change, debounced.
  useEffect(() => {
    if (!doc) return;
    if (persistedRef.current === doc) return;

    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const previous = persistedRef.current;
      persistedRef.current = doc;
      void saveDoc(doc, previous).catch(() => {
        // A failed write keeps the doc dirty relative to the backup slot; the
        // next edit retries. Nothing destructive has happened either way.
      });
    }, SAVE_DEBOUNCE_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [doc]);

  // Flush pending work if the app is backgrounded or closed abruptly.
  useEffect(() => {
    const flush = () => {
      const current = docRef.current;
      if (!current || persistedRef.current === current) return;
      const previous = persistedRef.current;
      persistedRef.current = current;
      void saveDoc(current, previous).catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  // Ask for persistent storage once; without it a stressed browser may evict us.
  useEffect(() => {
    void requestPersistence();
  }, []);

  const mutate = useCallback((fn: (current: Doc) => Doc) => {
    setDoc((current) => (current ? fn(current) : current));
  }, []);

  const addExpense = useCallback(
    (input: ExpenseInput) => {
      const stamp = nowISO();
      mutate((current) => ({
        ...current,
        expenses: [
          ...current.expenses,
          {
            id: newId('e_'),
            title: input.title.trim(),
            amount: Math.max(1, Math.round(input.amount)),
            cat: input.cat,
            date: input.date,
            createdAt: stamp,
            updatedAt: stamp,
            deleted: false,
          },
        ],
      }));
    },
    [mutate],
  );

  const updateExpense = useCallback(
    (id: string, patch: Partial<ExpenseInput>) => {
      const stamp = nowISO();
      mutate((current) => ({
        ...current,
        expenses: current.expenses.map((e) =>
          e.id === id
            ? {
                ...e,
                ...patch,
                title: patch.title !== undefined ? patch.title.trim() : e.title,
                amount:
                  patch.amount !== undefined
                    ? Math.max(1, Math.round(patch.amount))
                    : e.amount,
                updatedAt: stamp,
              }
            : e,
        ),
      }));
    },
    [mutate],
  );

  const deleteExpense = useCallback(
    (id: string) => {
      const stamp = nowISO();
      mutate((current) => ({
        ...current,
        expenses: current.expenses.map((e) =>
          e.id === id ? { ...e, deleted: true, updatedAt: stamp } : e,
        ),
      }));
    },
    [mutate],
  );

  const addCategory = useCallback(
    (input: CategoryInput) => {
      mutate((current) => ({
        ...current,
        categories: [
          ...current.categories,
          {
            id: newId('c_'),
            name: input.name.trim().slice(0, 40),
            icon: input.icon || '•',
            color: input.color,
            budget: input.budget,
            archived: false,
            createdAt: nowISO(),
          },
        ],
      }));
    },
    [mutate],
  );

  const updateCategory = useCallback(
    (id: string, patch: Partial<CategoryInput>) => {
      mutate((current) => ({
        ...current,
        categories: current.categories.map((c) =>
          c.id === id
            ? {
                ...c,
                ...patch,
                name: patch.name !== undefined ? patch.name.trim().slice(0, 40) : c.name,
              }
            : c,
        ),
      }));
    },
    [mutate],
  );

  const setCategoryArchived = useCallback(
    (id: string, archived: boolean) => {
      mutate((current) => ({
        ...current,
        categories: current.categories.map((c) => (c.id === id ? { ...c, archived } : c)),
      }));
    },
    [mutate],
  );

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      mutate((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
    },
    [mutate],
  );

  const replaceDoc = useCallback((next: Doc) => {
    persistedRef.current = null;
    setDoc(sanitizeDoc(next));
  }, []);

  const resetAll = useCallback(() => {
    void clearStorage();
    persistedRef.current = null;
    setDoc(createInitialDoc());
  }, []);

  const value = useMemo<StoreApi | null>(() => {
    if (!doc) return null;
    return {
      doc,
      addExpense,
      updateExpense,
      deleteExpense,
      addCategory,
      updateCategory,
      setCategoryArchived,
      updateSettings,
      replaceDoc,
      resetAll,
    };
  }, [
    doc,
    addExpense,
    updateExpense,
    deleteExpense,
    addCategory,
    updateCategory,
    setCategoryArchived,
    updateSettings,
    replaceDoc,
    resetAll,
  ]);

  if (!value) {
    return (
      <div className="boot">
        <div className="boot-mark">exs</div>
      </div>
    );
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>');
  return ctx;
}

/** Category lookup with a safe fallback for ids that no longer resolve. */
export function useCategoryMap(): Map<string, { name: string; icon: string; color: string }> {
  const { doc } = useStore();
  return useMemo(() => {
    const map = new Map<string, { name: string; icon: string; color: string }>();
    for (const c of doc.categories) {
      map.set(c.id, { name: c.name, icon: c.icon, color: c.color });
    }
    return map;
  }, [doc.categories]);
}
