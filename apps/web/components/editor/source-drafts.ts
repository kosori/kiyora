/**
 * The code drafts a browser keeps beside the board: text typed into the code
 * panel that has not been applied yet. One unbound draft holds the panel's
 * text while no frame is linked; one draft per frame holds a linked frame's
 * text while it differs from what the frame stores. Drafts live in this
 * browser's localStorage under the board's key and never reach the board
 * payload, so a reload restores the typing and nothing more.
 */
export type CodeDrafts = {
  frames?: Record<string, string>;
  unbound?: string;
};

/** The localStorage key holding one board's code drafts. */
const draftKey = (boardId: string): string => `kiyora:code-drafts:${boardId}`;

/** Whether a parsed value is a plain record of draft entries. */
const isFrameDrafts = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => typeof entry === 'string');

/**
 * The drafts stored for `boardId`, guarded field by field: a damaged record
 * yields only the fields that still read, and unreadable storage yields none.
 */
export const loadCodeDrafts = (boardId: string): CodeDrafts => {
  try {
    const raw = localStorage.getItem(draftKey(boardId));
    if (raw === null) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    const drafts: CodeDrafts = {};
    if (typeof record.unbound === 'string') {
      drafts.unbound = record.unbound;
    }
    if (isFrameDrafts(record.frames)) {
      drafts.frames = { ...record.frames };
    }

    return drafts;
  } catch {
    return {};
  }
};

/**
 * Stores `drafts` for `boardId`, answering whether the write landed. A
 * refused write — a full or unavailable storage — is otherwise silent: the
 * typing still shows in this tab, it simply does not survive a reload.
 */
export const saveCodeDrafts = (
  boardId: string,
  drafts: CodeDrafts
): boolean => {
  try {
    localStorage.setItem(draftKey(boardId), JSON.stringify(drafts));

    return true;
  } catch {
    // Storage refused the write; the drafts still hold for this tab.
    return false;
  }
};

/** The drafts for `boardId` with one frame's draft removed, and that removal stored. */
export const clearFrameDraft = (
  boardId: string,
  frameId: string
): CodeDrafts => {
  const loaded = loadCodeDrafts(boardId);
  const frames = Object.fromEntries(
    Object.entries(loaded.frames ?? {}).filter(([id]) => id !== frameId)
  );
  const drafts: CodeDrafts = {
    ...(loaded.unbound === undefined ? {} : { unbound: loaded.unbound }),
    frames,
  };
  saveCodeDrafts(boardId, drafts);

  return drafts;
};

/**
 * The drafts for `boardId` once frame `frameId`'s orphaned draft is dealt
 * with, and that result stored: when no unbound draft holds the panel's text
 * yet, the orphan becomes it, so deleting a linked frame does not strand the
 * typing made inside it. An unbound draft already on record is the person's
 * current work and is never overwritten — the orphan is only deleted.
 */
export const transferOrphanedDraft = (
  boardId: string,
  frameId: string
): CodeDrafts => {
  const loaded = loadCodeDrafts(boardId);
  const orphan = loaded.frames?.[frameId];
  if (orphan === undefined) {
    return loaded;
  }
  const frames = Object.fromEntries(
    Object.entries(loaded.frames ?? {}).filter(([id]) => id !== frameId)
  );
  const drafts: CodeDrafts = { frames, unbound: loaded.unbound ?? orphan };
  saveCodeDrafts(boardId, drafts);

  return drafts;
};

/** The drafts for `boardId` with the unbound draft removed, and that removal stored. */
export const clearUnboundDraft = (boardId: string): CodeDrafts => {
  const loaded = loadCodeDrafts(boardId);
  const drafts: CodeDrafts =
    loaded.frames === undefined ? {} : { frames: loaded.frames };
  saveCodeDrafts(boardId, drafts);

  return drafts;
};

/** The storage key holding `boardId`'s drafts, for listening to other tabs. */
export const codeDraftsKey = draftKey;
