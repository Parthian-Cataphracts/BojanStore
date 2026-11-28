'use client';

import { useEffect, useRef, useCallback } from 'react';

const AUTOSAVE_INTERVAL = 5_000;

interface FormGuardOptions {
  /** localStorage key — unique per form instance. */
  storageKey: string;
  /** The form element ref to read values from. */
  formRef: React.RefObject<HTMLFormElement | null>;
  /** Extra state not in the form's FormData (pickers, toggles, images). */
  getExtraState: () => Record<string, unknown>;
  /** Restore extra state when a draft is recovered. */
  setExtraState: (state: Record<string, unknown>) => void;
  /** Whether the form has been successfully saved to the server. */
  saved: boolean;
}

function readFormFields(form: HTMLFormElement): Record<string, string> {
  const data = new FormData(form);
  const fields: Record<string, string> = {};
  for (const [key, value] of data.entries()) {
    if (typeof value === 'string') fields[key] = value;
  }
  return fields;
}

function snapshotForm(form: HTMLFormElement, extra: Record<string, unknown>) {
  return { fields: readFormFields(form), extra, _ts: Date.now() };
}

type Snapshot = ReturnType<typeof snapshotForm>;

/**
 * Auto-saves form state to localStorage and warns before navigating away
 * with unsaved changes.
 *
 * Returns `{ hasDraft, restoreDraft, discardDraft }` so the form can show
 * a recovery banner when a draft exists.
 */
export function useFormGuard({
  storageKey,
  formRef,
  getExtraState,
  saved,
  setExtraState,
}: FormGuardOptions) {
  const dirtyRef = useRef(false);
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const getExtra = useRef(getExtraState);
  getExtra.current = getExtraState;

  const setExtra = useRef(setExtraState);
  setExtra.current = setExtraState;

  const save = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    try {
      const snapshot = snapshotForm(form, getExtra.current());
      localStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch { /* quota exceeded — silent */ }
  }, [formRef, storageKey]);

  // Mark dirty on any input.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const mark = () => { dirtyRef.current = true; };
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);
    return () => {
      form.removeEventListener('input', mark);
      form.removeEventListener('change', mark);
    };
  }, [formRef]);

  // Clear dirty flag and draft when saved successfully.
  useEffect(() => {
    if (saved) {
      dirtyRef.current = false;
      try { localStorage.removeItem(storageKey); } catch { /* ok */ }
    }
  }, [saved, storageKey]);

  // Auto-save on interval.
  useEffect(() => {
    const id = setInterval(() => {
      if (dirtyRef.current && !savedRef.current) save();
    }, AUTOSAVE_INTERVAL);
    return () => clearInterval(id);
  }, [save]);

  // Auto-save when tab loses focus.
  useEffect(() => {
    const onBlur = () => {
      if (dirtyRef.current && !savedRef.current) save();
    };
    window.addEventListener('visibilitychange', onBlur);
    return () => window.removeEventListener('visibilitychange', onBlur);
  }, [save]);

  // Warn on close/reload.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current && !savedRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Draft recovery helpers.
  function hasDraft(): boolean {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return false;
      const snapshot = JSON.parse(raw) as Snapshot;
      return Date.now() - snapshot._ts < 24 * 60 * 60 * 1000;
    } catch { return false; }
  }

  function restoreDraft() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const snapshot = JSON.parse(raw) as Snapshot;
      const form = formRef.current;
      if (!form) return;

      for (const [key, value] of Object.entries(snapshot.fields)) {
        const el = form.elements.namedItem(key);
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
          el.value = value;
        }
      }

      if (snapshot.extra) setExtra.current(snapshot.extra);
      dirtyRef.current = true;
    } catch { /* corrupt draft — ignore */ }
  }

  function discardDraft() {
    try { localStorage.removeItem(storageKey); } catch { /* ok */ }
  }

  function markDirty() {
    dirtyRef.current = true;
  }

  return { hasDraft, restoreDraft, discardDraft, markDirty };
}
