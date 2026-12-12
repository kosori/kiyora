import type { Board } from '@kiyora/model';
import { arrangementOf } from './align';
import type { Command } from './commands';
import {
  type Selection,
  selectedLocked,
  selectedRoots,
  selectedShapes,
} from './selection';

/**
 * The context menu's structure: which commands it offers, in which order, and
 * which of them can act on the selection it opened over. The rules live here
 * rather than in the app so they are proven in Node and so the menu is data — a
 * surface renders it, and a new entry is one line.
 */

/** One entry: a command it runs, or an app action, with copy and whether it can run now. */
export type ContextMenuItem =
  | { command: Command; disabled: boolean; label: string; type: 'command' }
  | {
      disabled: boolean;
      frameId: string;
      kind: 'edit-as-code';
      label: string;
      type: 'app';
    };

/** One titled group of entries, in reading order. */
export type ContextMenuSection = {
  items: readonly ContextMenuItem[];
  label: string;
};

/** What the pointer hit when the menu opened, so the menu can offer only what that hit allows. */
export type ContextMenuHit = {
  frameId?: string;
  kind: 'empty' | 'shape' | 'frame' | 'generated' | 'connector' | 'locked';
};

/** What the menu reads to decide what is available: never a board write. */
export type ContextMenuState = {
  board: Board;
  /** Whether the clipboard holds a fragment, so paste has somewhere to go. */
  canPaste: boolean;
  hit?: ContextMenuHit;
  selection: Selection;
};

/** The entries that need a selection, and the one that needs only a clipboard. */
export const contextMenu = ({
  board,
  canPaste,
  hit,
  selection,
}: ContextMenuState): ContextMenuSection[] => {
  const hasSelection = selection.length > 0;
  const roots = selectedRoots(board, selection);
  const { canAlign } = arrangementOf(board, selection);
  const hasGroup = selectedShapes(board, selection).some(
    (shape) => shape.kind === 'group'
  );
  const locked = selectedLocked(board, selection);

  const entry = (
    command: Command,
    label: string,
    disabled = false
  ): ContextMenuItem => ({ command, disabled, label, type: 'command' });

  if (hit?.kind === 'locked') {
    return [
      {
        items: [entry({ kind: 'lock' }, 'Unlock')],
        label: 'Selection',
      },
    ];
  }

  // Empty canvas offers no paste (paste-at-point does not exist), clear (which
  // needs confirm infra), export or toggles: only selecting everything and the
  // camera, which need no target at the pointer.
  if (hit?.kind === 'empty') {
    const empty = board.shapes.length === 0;

    return [
      {
        items: [
          entry({ kind: 'select-all' }, 'Select all', empty),
          entry({ action: 'fit', kind: 'camera' }, 'Zoom to fit', empty),
          entry({ action: 'reset', kind: 'camera' }, 'Reset 100%', empty),
        ],
        label: 'Board',
      },
    ];
  }

  return [
    {
      items: [
        entry({ kind: 'cut' }, 'Cut', !hasSelection),
        entry({ kind: 'copy' }, 'Copy', !hasSelection),
        entry({ kind: 'copy-png' }, 'Copy as PNG', !hasSelection),
        entry({ kind: 'duplicate' }, 'Duplicate', !hasSelection),
        entry({ kind: 'paste' }, 'Paste', !canPaste),
      ],
      label: 'Clipboard',
    },
    {
      items: [
        entry({ kind: 'group' }, 'Group', roots.length < 2),
        entry({ kind: 'ungroup' }, 'Ungroup', !hasGroup),
        entry({ kind: 'lock' }, locked ? 'Unlock' : 'Lock', !hasSelection),
        entry({ kind: 'delete' }, 'Delete', !hasSelection),
      ],
      label: 'Selection',
    },
    {
      items: [
        entry({ alignment: 'left', kind: 'align' }, 'Align left', !canAlign),
        entry(
          { alignment: 'center-horizontal', kind: 'align' },
          'Align centre horizontally',
          !canAlign
        ),
        entry({ alignment: 'right', kind: 'align' }, 'Align right', !canAlign),
        entry({ alignment: 'top', kind: 'align' }, 'Align top', !canAlign),
        entry(
          { alignment: 'center-vertical', kind: 'align' },
          'Align centre vertically',
          !canAlign
        ),
        entry(
          { alignment: 'bottom', kind: 'align' },
          'Align bottom',
          !canAlign
        ),
      ],
      label: 'Align',
    },
    {
      items: [
        entry({ kind: 'bring-to-front' }, 'Bring to front', !hasSelection),
        entry({ kind: 'bring-forward' }, 'Bring forward', !hasSelection),
        entry({ kind: 'send-backward' }, 'Send backward', !hasSelection),
        entry({ kind: 'send-to-back' }, 'Send to back', !hasSelection),
      ],
      label: 'Order',
    },
    ...((hit?.kind === 'frame' || hit?.kind === 'generated') &&
    hit.frameId !== undefined
      ? [
          {
            items: [
              {
                disabled: false,
                frameId: hit.frameId,
                kind: 'edit-as-code',
                label: 'Edit as code',
                type: 'app',
              } satisfies ContextMenuItem,
            ],
            label: 'Frame',
          },
        ]
      : []),
  ];
};
