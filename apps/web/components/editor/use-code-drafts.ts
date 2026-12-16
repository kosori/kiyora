'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  type CodeDrafts,
  codeDraftsKey,
  loadCodeDrafts,
  saveCodeDrafts,
} from './source-drafts';

/**
 * The code panel's drafts for one board: loaded on open, refreshed when
 * another tab stores its own, and held in this tab whatever storage does.
 * A write storage refuses — a full or unavailable localStorage — sets
 * `saveFailed`, and the next write it accepts clears it; the typing itself
 * never waits on either answer.
 */
export const useCodeDrafts = (
  boardId: string
): {
  drafts: CodeDrafts;
  reloadDrafts: () => void;
  replaceDrafts: (next: CodeDrafts) => void;
  saveFailed: boolean;
} => {
  const [drafts, setDrafts] = useState<CodeDrafts>({});
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    setDrafts(loadCodeDrafts(boardId));
    const onStorage = (event: StorageEvent) => {
      if (event.key === codeDraftsKey(boardId)) {
        setDrafts(loadCodeDrafts(boardId));
      }
    };
    window.addEventListener('storage', onStorage);

    return () => window.removeEventListener('storage', onStorage);
  }, [boardId]);

  /** Re-reads the stored drafts, for when they changed without a storage event. */
  const reloadDrafts = useCallback(() => {
    setDrafts(loadCodeDrafts(boardId));
  }, [boardId]);

  /** Holds `next` on screen and stores it, noting whether storage took it. */
  const replaceDrafts = useCallback(
    (next: CodeDrafts) => {
      setDrafts(next);
      setSaveFailed(!saveCodeDrafts(boardId, next));
    },
    [boardId]
  );

  return { drafts, reloadDrafts, replaceDrafts, saveFailed };
};
