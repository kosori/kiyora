import { createEditor, fitCamera, toScreen } from '@kiyora/editor';
import {
  type Board,
  type FrameShape,
  parseBoard,
  SCHEMA_VERSION,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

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

/** The frame `id` names, or `undefined` when the board holds none. */
const frameOf = (editor: ReturnType<typeof createEditor>, id: string) =>
  editor
    .getBoard()
    .shapes.find(
      (shape): shape is FrameShape => shape.id === id && shape.kind === 'frame'
    );

describe('generating a source fits the new frame in the view', () => {
  it('zooms a big wrapper wholly inside a small viewport', () => {
    const editor = createEditor(board([]));
    const viewport = { h: 240, w: 320 };

    const outcome = editor.generateSource('A -> B', { viewport });

    expect(outcome.status).toBe('generated');
    const born = outcome.frameId ? frameOf(editor, outcome.frameId) : undefined;
    expect(born).toBeDefined();
    if (born === undefined) {
      return;
    }
    const wrapper = { h: born.h, w: born.w, x: born.x, y: born.y };
    const { camera } = editor.getView();
    expect(camera.zoom).toBeLessThan(1);
    expect(camera).toEqual(fitCamera(wrapper, viewport));
    const topLeft = toScreen(camera, { x: wrapper.x, y: wrapper.y });
    const bottomRight = toScreen(camera, {
      x: wrapper.x + wrapper.w,
      y: wrapper.y + wrapper.h,
    });
    expect(topLeft.x).toBeGreaterThanOrEqual(0);
    expect(topLeft.y).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(viewport.w);
    expect(bottomRight.y).toBeLessThanOrEqual(viewport.h);
  });

  it('leaves the camera alone when no viewport is supplied', () => {
    const editor = createEditor(board([]));

    editor.generateSource('A -> B');

    expect(editor.getView().camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('leaves the camera alone on a zero viewport', () => {
    const editor = createEditor(board([]));

    editor.generateSource('A -> B', { viewport: { h: 0, w: 0 } });

    expect(editor.getView().camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });
});
