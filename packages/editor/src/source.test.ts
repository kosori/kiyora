import { createEditor, GENERATED_GAP, sourceState } from '@kiyora/editor';
import {
  type Board,
  boundsOfShapes,
  type FigureShape,
  frameStampStyle,
  parseBoard,
  SCHEMA_VERSION,
  type Shape,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const style = {
  corner: 'sharp',
  dash: 'solid',
  fill: 'blue',
  fillStyle: 'pastel',
  stroke: 'ink',
  strokeWidth: 2,
} as const;

const board = (shapes: unknown[]): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes,
    title: 'Source',
    updatedAt: 1_700_000_000_000,
  });

const frame = {
  clip: true,
  h: 300,
  id: 'frame-1',
  kind: 'frame',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style,
  variant: 'plain',
  w: 400,
  x: 100,
  y: 100,
};

const generated = (overrides: Partial<FigureShape> = {}): Shape => ({
  h: 100,
  id: 'rectangle-1',
  kind: 'rectangle',
  locked: false,
  opacity: 1,
  parentId: 'frame-1',
  rotation: 0,
  style,
  text: 'Box',
  w: 160,
  x: 124,
  y: 124,
  ...overrides,
});

const sourcedFrame = (stale = false, generatedIds = ['rectangle-1']) => ({
  ...frame,
  source: { generatedIds, stale, text: 'Box' },
});

const none = { bypassSnap: false, constrain: false } as const;

/** The frame `id` names, or `undefined` when the board holds none. */
const frameOf = (editor: ReturnType<typeof createEditor>, id: string) => {
  const shape = editor.getBoard().shapes.find((one) => one.id === id);

  return shape?.kind === 'frame' ? shape : undefined;
};

describe('the two source states', () => {
  it('reads pending only while the draft differs from the applied text', () => {
    const source = { generatedIds: ['rectangle-1'], stale: false, text: 'Box' };

    expect(sourceState(source, 'Box')).toEqual({
      pending: false,
      stale: false,
    });
    expect(sourceState(source, 'Box and more')).toEqual({
      pending: true,
      stale: false,
    });
  });

  it('keeps pending and stale apart when both are true', () => {
    const source = { generatedIds: ['rectangle-1'], stale: true, text: 'Box' };

    expect(sourceState(source, 'Box and more')).toEqual({
      pending: true,
      stale: true,
    });
    expect(sourceState(source, 'Box')).toEqual({ pending: false, stale: true });
  });
});

describe('a generated shape edited by hand marks its frame stale', () => {
  it('on a nudge', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.nudge(8, 0);

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a move drag', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.pointerDown({ x: 180, y: 160 }, false);
    editor.pointerMove({ x: 200, y: 160 }, none);
    editor.pointerUp();

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a resize', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.pointerDown({ x: 284, y: 224 }, false);
    editor.pointerMove({ x: 300, y: 240 }, none);
    editor.pointerUp();

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a rotate', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.pointerDown({ x: 204, y: 102 }, false);
    editor.pointerMove({ x: 260, y: 160 }, none);
    editor.pointerUp();

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a restyle', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.restyle({ style: { fill: 'red' } });

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a text edit', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));

    editor.setText('rectangle-1', 'Hand written');

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('on a delete', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.deleteSelection();

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
    expect(editor.getBoard().shapes).toHaveLength(1);
  });

  it('leaves a hand-added shape inside the frame out of it', () => {
    const editor = createEditor(
      board([
        sourcedFrame(),
        generated(),
        generated({ id: 'hand-1', parentId: 'frame-1', text: 'Mine' }),
      ])
    );
    editor.setSelection(['hand-1']);

    editor.nudge(8, 0);

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(false);
  });

  it('is restored by undo and set again by redo', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));
    editor.setSelection(['rectangle-1']);

    editor.nudge(8, 0);
    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);

    editor.undo();
    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(false);
    expect(
      editor.getBoard().shapes.find((shape) => shape.id === 'rectangle-1')
    ).toMatchObject({ x: 124 });

    editor.redo();
    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(true);
  });

  it('stays alone when the camera, the selection or the theme changes', () => {
    const editor = createEditor(board([sourcedFrame(), generated()]));

    editor.setCamera({ x: 40, y: 40, zoom: 2 });
    editor.setSelection(['rectangle-1']);
    editor.setBoard({
      ...editor.getBoard(),
      settings: { theme: 'dark' },
    });

    expect(frameOf(editor, 'frame-1')?.source?.stale).toBe(false);
  });
});

describe('applying a source to a frame', () => {
  it('stamps one figure inside the frame as one history entry', () => {
    const editor = createEditor(board([frame]));

    editor.applySource('frame-1', 'Box');

    const next = editor.getBoard();
    const figure = next.shapes.find((shape) => shape.parentId === 'frame-1');

    expect(figure?.kind).toBe('rectangle');
    expect(figure?.text).toBe('Box');
    expect(editor.getHistory().canUndo).toBe(true);

    const frameAfter = next.shapes.find((shape) => shape.id === 'frame-1');
    expect(frameAfter?.kind === 'frame' ? frameAfter.source : null).toEqual({
      generatedIds: [figure?.id, 'text-1'],
      stale: false,
      text: 'Box',
    });

    editor.applySource('frame-1', 'Averylongnodename -> B', {
      measure: (run) => run.text.length * 10,
    });
    const widened = editor.getBoard().shapes;
    const widthOf = (t: string) => widened.find((s) => s.text === t)?.w;
    expect(widthOf('Averylongnodename')).toBe(202);
    expect(widthOf('B')).toBe(160);
  });

  it('stamps a sequence source with its participants, lifelines and messages', () => {
    const editor = createEditor(board([frame]));

    expect(
      editor.applySource(
        'frame-1',
        'sequence\nAlice -> Bob: hello\nBob -> Alice: reply'
      )
    ).toEqual({
      connectors: 4,
      figures: 3,
      frameId: 'frame-1',
      groups: 0,
      status: 'applied',
    });

    const next = editor.getBoard();
    const members = next.shapes.filter((shape) => shape.parentId === 'frame-1');
    const participants = members.filter((shape) => shape.kind === 'rectangle');
    const stored = next.shapes.find((shape) => shape.id === 'frame-1');

    expect(participants.map((shape) => shape.text)).toEqual(['Alice', 'Bob']);
    expect(members.map((shape) => shape.text)).toEqual(
      expect.arrayContaining(['hello', 'reply', 'Sequence diagram'])
    );
    expect(
      stored?.kind === 'frame' ? stored.source?.generatedIds : null
    ).toEqual(members.map((shape) => shape.id));
    expect(members).toHaveLength(7);
  });

  it('takes the whole apply back with one undo, and redo puts it back', () => {
    const editor = createEditor(board([frame]));

    editor.applySource('frame-1', 'Box');
    editor.undo();

    const undone = editor.getBoard();
    expect(undone.shapes).toHaveLength(1);
    expect(
      undone.shapes[0]?.kind === 'frame' ? undone.shapes[0].source : null
    ).toBeUndefined();

    editor.redo();

    const redone = editor.getBoard();
    expect(redone.shapes).toHaveLength(3);
    expect(redone.shapes[1]?.parentId).toBe('frame-1');
  });

  it("replaces the shapes a previous apply generated, and keeps the frame's own", () => {
    const editor = createEditor(board([frame]));

    editor.applySource('frame-1', 'First');
    editor.applySource('frame-1', 'Second');

    const next = editor.getBoard();
    const members = next.shapes.filter((shape) => shape.parentId === 'frame-1');

    expect(members).toHaveLength(2);
    expect(members[0]?.text).toBe('Second');
    expect(members[1]?.text).toBe('Architecture');
    const stored = next.shapes.find((shape) => shape.id === 'frame-1');
    expect(
      stored?.kind === 'frame' ? stored.source?.generatedIds : null
    ).toEqual(members.map((shape) => shape.id));
  });

  it('records an empty source and clears what it generated before', () => {
    const editor = createEditor(board([frame]));

    editor.applySource('frame-1', 'Box');
    editor.applySource('frame-1', '');

    const next = editor.getBoard();

    expect(next.shapes).toHaveLength(1);
    const [stored] = next.shapes;
    expect(stored?.kind === 'frame' ? stored.source : null).toEqual({
      generatedIds: [],
      stale: false,
      text: '',
    });
  });

  it('rejects an unreadable source, leaving the last good shapes and text intact', () => {
    const editor = createEditor(board([frame]));

    expect(editor.applySource('frame-1', 'Box')).toMatchObject({
      status: 'applied',
    });
    const before = editor.getBoard().shapes;
    const { canUndo } = editor.getHistory();

    expect(editor.applySource('frame-1', '->')).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'rejected',
    });

    const next = editor.getBoard();
    expect(next.shapes).toBe(before);
    expect(frameOf(editor, 'frame-1')?.source).toMatchObject({ text: 'Box' });
    expect(frameOf(editor, 'frame-1')?.source?.generatedIds).toEqual([
      'rectangle-1',
      'text-1',
    ]);
    expect(editor.getHistory().canUndo).toBe(canUndo);
  });

  it('asks before it rejects a stale frame, then rejects it once forced', () => {
    const editor = createEditor(board([sourcedFrame(true), generated()]));
    const before = editor.getBoard();

    expect(editor.applySource('frame-1', '->')).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'needs-confirm',
    });
    expect(editor.getBoard()).toBe(before);

    expect(editor.applySource('frame-1', '->', { force: true })).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'rejected',
    });
    expect(editor.getBoard()).toBe(before);
    expect(frameOf(editor, 'frame-1')?.source).toMatchObject({
      stale: true,
      text: 'Box',
    });
    expect(editor.getHistory().canUndo).toBe(false);
  });

  it('does nothing when the id names no frame', () => {
    const editor = createEditor(board([frame]));

    expect(editor.applySource('missing', 'Box')).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'missing',
    });

    expect(editor.getBoard().shapes).toHaveLength(1);
    expect(editor.getHistory().canUndo).toBe(false);
  });
});

describe('the apply contract', () => {
  it('applies a fresh frame silently', () => {
    const editor = createEditor(board([sourcedFrame()]));

    expect(editor.applySource('frame-1', 'Next')).toMatchObject({
      frameId: 'frame-1',
      status: 'applied',
    });
    expect(frameOf(editor, 'frame-1')?.source).toMatchObject({
      stale: false,
      text: 'Next',
    });
  });

  it('asks before it replaces a stale frame, changing nothing until told', () => {
    const editor = createEditor(board([sourcedFrame(true), generated()]));
    const before = editor.getBoard();

    expect(editor.applySource('frame-1', 'Next')).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'needs-confirm',
    });

    expect(editor.getBoard()).toBe(before);
    expect(editor.getHistory().canUndo).toBe(false);
    expect(editor.getBoard().shapes).toHaveLength(2);
  });

  it('applies a stale frame once the caller confirms', () => {
    const editor = createEditor(board([sourcedFrame(true), generated()]));

    expect(editor.applySource('frame-1', 'Next', { force: true })).toEqual({
      connectors: 0,
      figures: 2,
      frameId: 'frame-1',
      groups: 0,
      status: 'applied',
    });

    const stored = frameOf(editor, 'frame-1');
    expect(stored?.source).toMatchObject({ stale: false, text: 'Next' });
    expect(stored?.source?.generatedIds).toEqual(['rectangle-1', 'text-1']);
  });

  it('replaces exactly the generated ids, so a hand-added shape survives', () => {
    const hand = generated({ id: 'hand-1', parentId: 'frame-1', text: 'Mine' });
    const editor = createEditor(
      board([sourcedFrame(false, ['old-1']), generated({ id: 'old-1' }), hand])
    );

    editor.applySource('frame-1', 'Next');

    const { shapes } = editor.getBoard();
    expect(shapes.find((shape) => shape.id === 'hand-1')).toEqual(hand);
    expect(shapes.find((shape) => shape.id === 'old-1')).toBeUndefined();
    expect(shapes.find((shape) => shape.id === 'rectangle-1')).toMatchObject({
      text: 'Next',
    });
  });
});

describe('generating a source into a new frame', () => {
  it('stamps the frame and its shapes as one history entry', () => {
    const editor = createEditor(board([frame]));
    const outcome = editor.generateSource('Box');
    expect(outcome).toEqual({
      connectors: 0,
      figures: 2,
      frameId: 'frame-2',
      groups: 0,
      status: 'generated',
    });
    const next = editor.getBoard();
    const born = frameOf(editor, 'frame-2');
    const members = next.shapes.filter((shape) => shape.parentId === 'frame-2');
    expect(born?.source).toEqual({
      generatedIds: members.map((shape) => shape.id),
      stale: false,
      text: 'Box',
    });
    expect(born?.style).toEqual(frameStampStyle(editor.getStyle()));
    expect(members.map((shape) => shape.text)).toEqual(['Box', 'Architecture']);
    expect(editor.getHistory().canUndo).toBe(true);
    expect(editor.getSelection()).toEqual(['frame-2']);
    editor.undo();
    expect(editor.getBoard().shapes).toEqual([frame]);
  });
  it('lands clear to the right of everything the board holds', () => {
    const editor = createEditor(board([frame]));
    const outcome = editor.generateSource('Box');
    const born = outcome.frameId ? frameOf(editor, outcome.frameId) : undefined;
    // The title stamp sits 12 units under the provisional head, so growing
    // its extent by the source inset lifts the born frame 12 above the
    // provisional top; the right edge keeps the exact generated gap.
    expect(born).toMatchObject({
      x: 100 + 400 + GENERATED_GAP,
      y: 88,
    });
  });
  it('lands at the viewport centre on an empty board', () => {
    const editor = createEditor(board([]));
    const outcome = editor.generateSource('Box', {
      viewport: { h: 600, w: 1000 },
    });
    const born = outcome.frameId ? frameOf(editor, outcome.frameId) : undefined;
    expect(born).toMatchObject({ h: 200, w: 480, x: 500, y: 288 });
  });
  it('rejects a text that stamps nothing, leaving the board alone', () => {
    const editor = createEditor(board([frame]));
    const before = editor.getBoard();
    expect(editor.generateSource('')).toEqual({
      connectors: 0,
      figures: 0,
      groups: 0,
      status: 'rejected',
    });
    expect(editor.getBoard()).toBe(before);
    expect(editor.getHistory().canUndo).toBe(false);
  });
  it('is born holding everything it stamps', () => {
    const editor = createEditor(board([]));
    const outcome = editor.generateSource('A -> B', {
      viewport: { h: 600, w: 1000 },
    });
    const born = outcome.frameId ? frameOf(editor, outcome.frameId) : undefined;
    const members = editor
      .getBoard()
      .shapes.filter((shape) => shape.parentId === outcome.frameId);
    const extent = boundsOfShapes(members, editor.getBoard().shapes);
    expect(born).toBeDefined();
    expect(extent).not.toBeNull();
    if (born !== undefined && extent !== null) {
      expect(born.x).toBeLessThanOrEqual(extent.x + 0.001);
      expect(born.y).toBeLessThanOrEqual(extent.y + 0.001);
      expect(born.x + born.w).toBeGreaterThanOrEqual(
        extent.x + extent.w - 0.001
      );
      expect(born.y + born.h).toBeGreaterThanOrEqual(
        extent.y + extent.h - 0.001
      );
    }
  });
  it('is born tight around a two-message sequence, height included', () => {
    const editor = createEditor(board([]));
    const outcome = editor.generateSource(
      'sequence\nAlice -> Bob: hello\nBob -> Alice: reply'
    );
    const born = outcome.frameId ? frameOf(editor, outcome.frameId) : undefined;
    const members = editor
      .getBoard()
      .shapes.filter((shape) => shape.parentId === outcome.frameId);
    const extent = boundsOfShapes(members, editor.getBoard().shapes);
    expect(born?.h).toBe((extent?.h ?? -1) + 48);
    expect(born?.h).toBeLessThan(360);
    // Exact from the layout: the title sits 12 inside the wrapper head.
    expect(born).toMatchObject({ h: 288, w: 488, x: 0, y: -12 });
  });
  it('counts figures, connectors and groups it stamps', () => {
    const editor = createEditor(board([]));
    const outcome = editor.generateSource(
      'title Pipeline\ndirection right\n\ngroup Staging {\n  Upload [ellipse, blue]\n  Validate [rectangle, green]\n}\nPublish [diamond, orange]\n\nUpload -> Validate: checks\nValidate -> Publish: ready'
    );
    expect(outcome).toMatchObject({
      connectors: 2,
      figures: 4,
      groups: 1,
      status: 'generated',
    });
  });
});
describe('the frame around an applied diagram', () => {
  const smallFrame = { ...frame, h: 100, w: 100 };
  const sizeOf = (editor: ReturnType<typeof createEditor>) => {
    const stored = frameOf(editor, 'frame-1');

    return { h: stored?.h, w: stored?.w };
  };

  it('grows to hold a diagram that does not fit', () => {
    const editor = createEditor(board([smallFrame]));

    editor.applySource('frame-1', 'Box');

    expect(sizeOf(editor)).toEqual({ h: 188, w: 208 });
  });

  it('never shrinks, even when the next source stamps nothing', () => {
    const editor = createEditor(board([smallFrame]));

    editor.applySource('frame-1', 'Box');
    editor.applySource('frame-1', '');

    expect(sizeOf(editor)).toEqual({ h: 188, w: 208 });
  });
});
