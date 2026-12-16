import {
  type Board,
  type Measurer,
  type PaintContext,
  paintBoard,
  paintShape,
  parseBoard,
  SCHEMA_VERSION,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const light: PaintContext = { theme: 'light' };

/** A deterministic measurer: every character is half the run's size wide. */
const measure: Measurer = (run) => run.text.length * run.size * 0.5;

const drawn = (board: Board): (string | undefined)[] =>
  paintBoard(board, light).children.map((child) => child.paths[0]?.d);

const shape = (overrides: Record<string, unknown> = {}) => ({
  h: 60,
  id: 'shape-1',
  kind: 'rectangle',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style: {
    corner: 'sharp',
    dash: 'solid',
    fill: 'green',
    fillStyle: 'bold',
    stroke: 'green',
    strokeWidth: 2,
  },
  w: 100,
  x: 0,
  y: 0,
  ...overrides,
});

const board = (shapes: unknown[]): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes,
    title: 'Untitled',
    updatedAt: 1_700_000_000_000,
  });

describe('painting a board', () => {
  it('paints the shapes in the order they are stored, and repaints them in a new order', () => {
    const first = shape({ id: 'first', x: 0 });
    const second = shape({ id: 'second', x: 200 });
    const firstBox = 'M 0 0 L 100 0 L 100 60 L 0 60 Z';
    const secondBox = 'M 200 0 L 300 0 L 300 60 L 200 60 Z';

    expect(drawn(board([first, second]))).toEqual([firstBox, secondBox]);
    expect(drawn(board([second, first]))).toEqual([secondBox, firstBox]);
  });

  it('paints an empty board to nothing', () => {
    expect(paintBoard(board([]), light)).toEqual({ children: [], paths: [] });
  });

  it('draws a shape with no fill style without filling it', () => {
    const paint = paintBoard(
      board([
        shape({
          style: {
            corner: 'sharp',
            dash: 'solid',
            fill: 'red',
            fillStyle: 'outline',
            stroke: 'red',
            strokeWidth: 1,
          },
        }),
      ]),
      light
    );

    expect(paint.children[0]?.paths[0]?.fill).toBe('none');
    expect(paint.children[0]?.paths[0]?.stroke).toBe('#e03131');
  });

  it('folds the shape opacity into the fill and the stroke', () => {
    const paint = paintBoard(board([shape({ opacity: 0.5 })]), light);

    expect(paint.children[0]?.paths[0]).toEqual({
      d: 'M 0 0 L 100 0 L 100 60 L 0 60 Z',
      fill: 'rgba(47, 158, 68, 0.5)',
      stroke: 'rgba(47, 158, 68, 0.5)',
      strokeWidth: 2,
    });
  });

  it('paints on the canvas the context names, not the one the board remembers', () => {
    const onLight = paintBoard(board([shape()]), { theme: 'light' });
    const onDark = paintBoard(board([shape()]), { theme: 'dark' });

    expect(onLight.children[0]?.paths[0]?.fill).toBe('#2f9e44');
    expect(onDark.children[0]?.paths[0]?.fill).toBe('#8ce99a');
  });

  it('paints a bold figure label in whichever ink contrasts its fill', () => {
    const labelFillOf = (fill: string): string | undefined =>
      paintBoard(
        board([
          shape({
            style: {
              corner: 'sharp',
              dash: 'solid',
              fill,
              fillStyle: 'bold',
              stroke: fill,
              strokeWidth: 2,
            },
            text: 'Words',
          }),
        ]),
        { measure, theme: 'light' }
      ).children[0]?.text?.[0]?.fill;

    expect(labelFillOf('blue')).toBe('#ffffff');
    expect(labelFillOf('yellow')).toBe('#1e1e1e');
  });

  it('breaks a dashed or dotted stroke into its pattern, and leaves a solid one unbroken', () => {
    const dashed = paintBoard(
      board([shape({ style: { ...shape().style, dash: 'dashed' } })]),
      light
    );
    const dotted = paintBoard(
      board([shape({ style: { ...shape().style, dash: 'dotted' } })]),
      light
    );
    const solid = paintBoard(board([shape()]), light);

    expect(dashed.children[0]?.paths[0]?.dash).toEqual([8, 6]);
    expect(dotted.children[0]?.paths[0]?.dash).toEqual([2, 6]);
    expect(solid.children[0]?.paths[0]?.dash).toBeUndefined();
  });

  it('rounds a rectangle\u2019s corners when its style asks, and squares them otherwise', () => {
    const rounded = paintBoard(
      board([shape({ style: { ...shape().style, corner: 'rounded' } })]),
      light
    ).children[0]?.paths[0]?.d;

    expect(rounded).not.toBe('M 0 0 L 100 0 L 100 60 L 0 60 Z');
    expect(rounded).toContain('C');
    expect(rounded?.startsWith('M 12 0')).toBe(true);
  });
});

describe('naming the shape a paint came from', () => {
  it('names each painted node after its shape, in paint order', () => {
    const paint = paintBoard(
      board([shape({ id: 'first', x: 0 }), shape({ id: 'second', x: 200 })]),
      light
    );

    expect(paint.children.map((child) => child.shapeId)).toEqual([
      'first',
      'second',
    ]);
  });

  it('names the same shape after the paint order changes, so a renderer follows identity', () => {
    const paint = paintBoard(
      board([shape({ id: 'second', x: 200 }), shape({ id: 'first', x: 0 })]),
      light
    );

    expect(paint.children.map((child) => child.shapeId)).toEqual([
      'second',
      'first',
    ]);
  });

  it('names a painted node without losing any of its paint', () => {
    const paint = paintBoard(board([shape({ id: 'lone' })]), light);

    expect(paint.children[0]?.shapeId).toBe('lone');
    expect(paint.children[0]?.paths[0]?.d).toBe(
      'M 0 0 L 100 0 L 100 60 L 0 60 Z'
    );
  });

  it('leaves the board node unnamed, because it came from no shape', () => {
    expect(paintBoard(board([shape()]), light).shapeId).toBeUndefined();
  });
});

describe('painting a group', () => {
  const group = (overrides: Record<string, unknown> = {}) =>
    shape({ kind: 'group', ...overrides });

  it('paints no ink of its own, because a group has no box a person drew', () => {
    const paint = paintBoard(board([group({ id: 'group-1' })]), light);

    expect(paint.children[0]?.paths).toEqual([]);
  });

  it('holds its members inside its node, so they paint through the nesting', () => {
    const paint = paintBoard(
      board([
        group({ id: 'group-1' }),
        shape({ id: 'member-1', parentId: 'group-1', x: 20, y: 30 }),
      ]),
      light
    );

    expect(paint.children.map((child) => child.shapeId)).toEqual(['group-1']);
    expect(paint.children[0]?.children.map((child) => child.shapeId)).toEqual([
      'member-1',
    ]);
    expect(paint.children[0]?.children[0]?.paths[0]?.d).toBe(
      'M 20 30 L 120 30 L 120 90 L 20 90 Z'
    );
  });

  it('nests a group inside a group without painting anything on the way', () => {
    const paint = paintBoard(
      board([
        group({ id: 'outer' }),
        group({ id: 'inner', parentId: 'outer' }),
        shape({ id: 'member-1', parentId: 'inner' }),
      ]),
      light
    );

    const inner = paint.children[0]?.children[0];

    expect(inner?.paths).toEqual([]);
    expect(inner?.children.map((child) => child.shapeId)).toEqual(['member-1']);
  });

  it('paints a labelled group container at group alpha, its label once in the strip', () => {
    const paint = paintBoard(
      board([
        group({ id: 'group-1', text: 'Web' }),
        shape({ id: 'member-1', parentId: 'group-1', x: 20, y: 30 }),
      ]),
      { measure, theme: 'light' }
    );
    const [container] = paint.children;
    const words = (container?.text ?? []).flatMap((line) =>
      line.runs.map((run) => run.text)
    );

    // The padded box starts at y -10; the container rect begins below the
    // 24-high label strip at y 14, while the label itself stays put above it.
    expect(container?.paths[0]).toEqual({
      d: 'M 4 14 L 136 14 L 136 106 L 4 106 Z',
      fill: 'rgba(47, 158, 68, 0.1)',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
    expect(words).toEqual(['Web']);
    expect(container?.text?.[0]).toMatchObject({
      align: 'left',
      fill: '#868e96',
      size: 14,
      x: 4,
    });
    expect(container?.text?.[0]?.y).toBeCloseTo(-1);
    expect(container?.children[0]?.paths[0]?.d).toBe(
      'M 20 30 L 120 30 L 120 90 L 20 90 Z'
    );
  });

  it('paints nothing for a labelled group that holds nothing', () => {
    const paint = paintBoard(board([group({ id: 'group-1', text: 'Empty' })]), {
      measure,
      theme: 'light',
    });

    expect(paint.children[0]?.paths).toEqual([]);
    expect(paint.children[0]?.text).toBeUndefined();
  });

  it('fails loudly for a labelled container with no measurer', () => {
    const shapes = [
      group({ id: 'group-1', text: 'Web' }),
      shape({ id: 'member-1', parentId: 'group-1', x: 20, y: 30 }),
    ];

    expect(() => paintBoard(board(shapes), light)).toThrow(
      'painting text needs a measurer on the context'
    );
  });

  it('does not centre a labelled group label when painted on its own', () => {
    const [labelled] = board([group({ id: 'group-1', text: 'Web' })]).shapes;

    if (labelled === undefined) {
      throw new Error('the fixture painted no group');
    }
    const paint = paintShape(labelled, { measure, theme: 'light' });

    expect(paint.paths).toEqual([]);
    expect(paint.text).toBeUndefined();
  });
});

describe('painting an icon', () => {
  const icon = (overrides: Record<string, unknown> = {}) =>
    shape({ kind: 'icon', name: 'star', ...overrides });

  const icons = { star: 'M4 4 L20 20' };

  it('paints the dataset path, fitted into the box and named by the shape', () => {
    const paint = paintBoard(board([icon()]), { icons, theme: 'light' });
    const path = paint.children[0]?.paths[0];

    expect(paint.children[0]?.shapeId).toBe('shape-1');
    expect(path?.d).toBe('M4 4 L20 20');
    expect(path?.fill).toBe('none');
    expect(path?.stroke).toBe('#2f9e44');
    expect(path?.transform).toBe('rotate(0 50 30) translate(20 0) scale(2.5)');
    expect(path?.strokeWidth).toBe(0.8);
  });

  it('turns the icon with its shape', () => {
    const paint = paintBoard(board([icon({ rotation: 90 })]), {
      icons,
      theme: 'light',
    });

    expect(paint.children[0]?.paths[0]?.transform).toContain(
      'rotate(90 50 30)'
    );
  });

  it('paints the authored box when the name is not in the dataset', () => {
    const paint = paintBoard(board([icon({ name: 'not-an-icon' })]), {
      icons,
      theme: 'light',
    });
    const path = paint.children[0]?.paths[0];

    expect(path?.d).toBe('M 0 0 L 100 0 L 100 60 L 0 60 Z');
    expect(path?.transform).toBeUndefined();
  });

  it('paints the authored box when no dataset has arrived yet', () => {
    const paint = paintBoard(board([icon()]), light);

    expect(paint.children[0]?.paths[0]?.d).toBe(
      'M 0 0 L 100 0 L 100 60 L 0 60 Z'
    );
  });
});

describe('painting a figure badge', () => {
  const badged = (overrides: Record<string, unknown> = {}) =>
    shape({ badge: { name: 'star', position: 'hanging' }, ...overrides });

  const icons = { star: 'M4 4 L20 20' };

  it('paints the chip and its glyph over the figure, on top', () => {
    const paint = paintBoard(board([badged()]), { icons, theme: 'light' });
    const paths = paint.children[0]?.paths ?? [];

    expect(paths).toHaveLength(3);
    expect(paths[1]).toMatchObject({
      fill: '#ffffff',
      stroke: '#1e1e1e',
      strokeWidth: 1.5,
    });
    expect(paths[1]?.d).toContain('A 6 6');
    expect(paths[2]).toMatchObject({
      d: 'M4 4 L20 20',
      fill: 'none',
      transform: 'translate(-2 -2) scale(0.667)',
    });
  });

  it('paints the chip in the dark canvas colour on a dark theme', () => {
    const paint = paintBoard(board([badged()]), { icons, theme: 'dark' });

    expect(paint.children[0]?.paths[1]?.fill).toBe('#1e1e1e');
  });

  it('turns the badge with its figure', () => {
    const paint = paintBoard(board([badged({ rotation: 90 })]), {
      icons,
      theme: 'light',
    });
    const paths = paint.children[0]?.paths ?? [];

    expect(paths[1]?.transform).toBe('rotate(90 50 30)');
    expect(paths[2]?.transform).toContain('rotate(90 50 30)');
  });

  it('paints no badge when no dataset has arrived yet', () => {
    const paint = paintBoard(board([badged()]), light);

    expect(paint.children[0]?.paths).toHaveLength(1);
  });

  it('paints no badge for a name the dataset does not know', () => {
    const paint = paintBoard(
      board([badged({ badge: { name: 'not-an-icon', position: 'hanging' } })]),
      { icons, theme: 'light' }
    );

    expect(paint.children[0]?.paths).toHaveLength(1);
  });
});
