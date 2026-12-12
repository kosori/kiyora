import {
  type ContextMenuHit,
  contextMenu,
  createEditor,
  type Editor,
} from '@kiyora/editor';
import { type Board, parseBoard, SCHEMA_VERSION } from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const style = {
  corner: 'sharp',
  dash: 'solid',
  fill: 'blue',
  fillStyle: 'pastel',
  stroke: 'ink',
  strokeWidth: 2,
} as const;

const square = {
  h: 100,
  id: 'square',
  kind: 'rectangle',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style,
  w: 100,
  x: 0,
  y: 0,
};

/** A one-shape board, so a hit has something to name. */
const board = (): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes: [square],
    title: 'Board',
    updatedAt: 1_700_000_000_000,
  });

/** The labels the menu for `hit` offers, in reading order. */
const labelsOf = (editor: Editor, hit: ContextMenuHit): string[] =>
  contextMenu({
    board: editor.getBoard(),
    canPaste: false,
    hit,
    selection: editor.getSelection(),
  }).flatMap((section) => section.items.map((item) => item.label));

describe('the context menu hits', () => {
  it('offers only select-all and the camera on empty canvas', () => {
    const editor = createEditor(board());

    expect(labelsOf(editor, { kind: 'empty' })).toEqual([
      'Select all',
      'Zoom to fit',
      'Reset 100%',
    ]);
  });

  it('offers only Unlock for a locked hit', () => {
    const editor = createEditor(board());
    editor.setSelection(['square']);
    editor.setLocked(true);

    expect(labelsOf(editor, { kind: 'locked' })).toEqual(['Unlock']);
  });

  it('adds Edit as code for a frame and for a generated shape', () => {
    const editor = createEditor(board());
    editor.setSelection(['square']);

    expect(labelsOf(editor, { frameId: 'frame-9', kind: 'frame' })).toContain(
      'Edit as code'
    );
    expect(
      labelsOf(editor, { frameId: 'frame-9', kind: 'generated' })
    ).toContain('Edit as code');
    expect(labelsOf(editor, { kind: 'shape' })).not.toContain('Edit as code');
    expect(labelsOf(editor, { kind: 'connector' })).not.toContain(
      'Edit as code'
    );
  });

  it('names the app item by its frame, outside the command kinds', () => {
    const editor = createEditor(board());
    const sections = contextMenu({
      board: editor.getBoard(),
      canPaste: false,
      hit: { frameId: 'frame-9', kind: 'generated' },
      selection: [],
    });
    const app = sections
      .flatMap((section) => section.items)
      .filter((item) => item.type === 'app');

    expect(app).toEqual([
      {
        disabled: false,
        frameId: 'frame-9',
        kind: 'edit-as-code',
        label: 'Edit as code',
        type: 'app',
      },
    ]);
  });
});
