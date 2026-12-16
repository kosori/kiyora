import { SHAPES } from '@kiyora/dsl';
import {
  type FigureKind,
  type FigureShape,
  figureKindSchema,
  type GroupShape,
  type Paint,
  type PaintPath,
  paintShape,
  shapeBounds,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const rectangle = (overrides: Partial<FigureShape> = {}): FigureShape => ({
  h: 80,
  id: 'shape-1',
  kind: 'rectangle',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style: {
    corner: 'sharp',
    dash: 'solid',
    fill: 'blue',
    fillStyle: 'pastel',
    stroke: 'ink',
    strokeWidth: 2,
  },
  w: 120,
  x: 0,
  y: 0,
  ...overrides,
});

const corners = (d: string): [number, number][] =>
  [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((match) => [
    Number(match[1]),
    Number(match[2]),
  ]);

const distance = (from: [number, number], to: [number, number]): number =>
  Math.hypot(to[0] - from[0], to[1] - from[1]);

describe('painting a rectangle', () => {
  it('traces the box it was authored with, in the palette colours', () => {
    const paint = paintShape(rectangle(), { theme: 'light' });

    expect(paint.paths[0]).toEqual({
      d: 'M 0 0 L 120 0 L 120 80 L 0 80 Z',
      fill: 'rgba(25, 113, 194, 0.35)',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
  });

  it('keeps the shape where it was placed', () => {
    const paint = paintShape(rectangle({ x: 10, y: 20 }), { theme: 'light' });

    expect(paint.paths[0]?.d).toBe('M 10 20 L 130 20 L 130 100 L 10 100 Z');
  });

  it('turns a quarter turn about its own centre', () => {
    const paint = paintShape(
      rectangle({ h: 80, rotation: 90, w: 120, x: 0, y: 0 }),
      { theme: 'light' }
    );

    expect(paint.paths[0]?.d).toBe('M 100 -20 L 100 100 L 20 100 L 20 -20 Z');
  });

  it('moves the same four corners for any angle', () => {
    const turned = corners(
      paintShape(rectangle({ rotation: 37 }), { theme: 'light' }).paths[0]?.d ??
        ''
    );

    const sides = turned.map((corner, index) =>
      distance(corner, turned[(index + 1) % turned.length] ?? corner)
    );
    expect(sides[0]).toBeCloseTo(120, 2);
    expect(sides[1]).toBeCloseTo(80, 2);
    expect(sides[2]).toBeCloseTo(120, 2);
    expect(sides[3]).toBeCloseTo(80, 2);
  });
});

const KINDS = [...figureKindSchema.options];

const figure = (kind: FigureKind): FigureShape => ({
  h: 80,
  id: `figure-${kind}`,
  kind,
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style: {
    corner: 'sharp',
    dash: 'solid',
    fill: 'blue',
    fillStyle: 'bold',
    stroke: 'ink',
    strokeWidth: 2,
  },
  w: 120,
  x: 0,
  y: 0,
});

/** A group: the same authored base as any shape, with no geometry of its own. */
const group = (overrides: Partial<GroupShape> = {}): GroupShape => ({
  ...rectangle(),
  id: 'group-1',
  kind: 'group',
  ...overrides,
});

const inks = (paint: Paint): PaintPath[] => [
  ...paint.paths,
  ...paint.children.flatMap(inks),
];

const coordinates = (d: string): [number, number][] => {
  const values = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const points: [number, number][] = [];
  for (let index = 0; index + 1 < values.length; index += 2) {
    points.push([values[index] ?? 0, values[index + 1] ?? 0]);
  }
  return points;
};

const extentOf = (paint: Paint): { h: number; w: number } => {
  const points = inks(paint).flatMap((path) => coordinates(path.d));
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    h: Math.max(...ys) - Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
  };
};

describe('the figure vocabulary', () => {
  it('offers every grammar shape, less the ones a shape kind owns the semantics of', () => {
    const ownedByAKind = ['sticky'];
    const known = new Set<string>(KINDS);

    for (const shape of SHAPES) {
      expect(
        known.has(shape) || ownedByAKind.includes(shape),
        `the grammar names ${shape}, and nothing on the board draws it`
      ).toBe(true);
    }

    for (const kind of KINDS) {
      expect(SHAPES).toContain(kind);
    }
  });

  it.each(KINDS)(
    '%s paints a visible fill or stroke, sized to its box',
    (kind) => {
      const paint = paintShape(figure(kind), { theme: 'light' });
      const drawn = inks(paint);

      const visible = drawn.some(
        (path) =>
          (path.fill !== undefined && path.fill !== 'none') ||
          (path.stroke !== undefined && path.stroke !== 'none')
      );
      expect(visible).toBe(true);
      expect(drawn.some((path) => path.stroke === '#1e1e1e')).toBe(true);

      const extent = extentOf(paint);
      expect(extent.w).toBeGreaterThan(0);
      expect(extent.h).toBeGreaterThan(0);
      expect(Math.max(extent.w / 120, extent.h / 80)).toBeGreaterThan(0.5);
    }
  );

  it('draws the stadium as a rounded rect at half the shorter side', () => {
    const paint = paintShape(figure('stadium'), { theme: 'light' });

    expect(paint.paths).toHaveLength(1);
    expect(paint.paths[0]).toEqual({
      d: 'M 40 0 L 80 0 C 102.091 0 120 17.909 120 40 L 120 40 C 120 62.091 102.091 80 80 80 L 40 80 C 17.909 80 0 62.091 0 40 L 0 40 C 0 17.909 17.909 0 40 0',
      fill: '#1971c2',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
  });

  it('draws the queue as a horizontal cylinder with stroke-only rims', () => {
    const paint = paintShape(figure('queue'), { theme: 'light' });

    expect(paint.paths[0]).toEqual({
      d: 'M 19.2 0 L 100.8 0 C 111.404 0 120 17.909 120 40 C 120 62.091 111.404 80 100.8 80 L 19.2 80 C 8.596 80 0 62.091 0 40 C 0 17.909 8.596 0 19.2 0 Z',
      fill: '#1971c2',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
    expect(paint.paths[1]).toEqual({
      d: 'M 19.2 0 C 29.804 0 38.4 17.909 38.4 40 C 38.4 62.091 29.804 80 19.2 80',
      fill: 'none',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
    expect(paint.paths[2]).toEqual({
      d: 'M 100.8 0 C 90.196 0 81.6 17.909 81.6 40 C 81.6 62.091 90.196 80 100.8 80',
      fill: 'none',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
    expect(paint.paths).toHaveLength(3);
  });
});

describe("a group's bounds", () => {
  it('is the box of what it holds, not the box it was stored with', () => {
    const box = group({ h: 1, w: 1, x: 999, y: 999 });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-1',
      x: 20,
      y: 30,
    });

    expect(shapeBounds(box, [box, member])).toEqual({
      h: 80,
      w: 120,
      x: 20,
      y: 30,
    });
  });

  it('holds what a group nested inside it holds', () => {
    const outer = group({ h: 1, w: 1, x: 999, y: 999 });
    const inner = group({
      h: 1,
      id: 'group-2',
      parentId: 'group-1',
      w: 1,
      x: 999,
      y: 999,
    });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-2',
      x: 40,
      y: 50,
    });

    expect(shapeBounds(outer, [outer, inner, member])).toEqual({
      h: 80,
      w: 120,
      x: 40,
      y: 50,
    });
  });

  it('has no extent while it holds nothing, and never reads its stand-in box', () => {
    const empty = group({ h: 24, w: 32, x: 16, y: 8 });

    expect(shapeBounds(empty, [empty])).toEqual({ h: 0, w: 0, x: 0, y: 0 });
  });

  it('pads a labelled group for the container it paints', () => {
    const labelled = group({ text: 'Web' });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-1',
      x: 20,
      y: 30,
    });

    expect(shapeBounds(labelled, [labelled, member])).toEqual({
      h: 136,
      w: 152,
      x: 4,
      y: -10,
    });
  });

  it('pads a zero-box labelled group around its members, as a manual group paints', () => {
    const manual = group({ h: 0, text: 'Manual', w: 0, x: 0, y: 0 });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-1',
      x: 20,
      y: 30,
    });

    expect(shapeBounds(manual, [manual, member])).toEqual({
      h: 136,
      w: 152,
      x: 4,
      y: -10,
    });
  });

  it('pads a labelled group around its stamped wider box, as a stretched lane paints', () => {
    const lane = group({ h: 80, text: 'Lane', w: 200, x: 20, y: 30 });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-1',
      x: 20,
      y: 30,
    });

    expect(shapeBounds(lane, [lane, member])).toEqual({
      h: 136,
      w: 232,
      x: 4,
      y: -10,
    });
  });

  it('pads a labelled group around a stamped taller box, as a vertical lane paints', () => {
    const lane = group({ h: 160, text: 'Lane', w: 120, x: 20, y: 30 });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-1',
      x: 20,
      y: 30,
    });

    expect(shapeBounds(lane, [lane, member])).toEqual({
      h: 216,
      w: 152,
      x: 4,
      y: -10,
    });
  });

  it('keeps an unlabelled outer group raw around a labelled inner one', () => {
    const outer = group({ h: 1, w: 1, x: 999, y: 999 });
    const inner = group({
      h: 1,
      id: 'group-2',
      parentId: 'group-1',
      text: 'Inner',
      w: 1,
      x: 999,
      y: 999,
    });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-2',
      x: 40,
      y: 50,
    });

    expect(shapeBounds(outer, [outer, inner, member])).toEqual({
      h: 80,
      w: 120,
      x: 40,
      y: 50,
    });
    expect(shapeBounds(inner, [outer, inner, member])).toEqual({
      h: 136,
      w: 152,
      x: 24,
      y: 10,
    });
  });

  it('nests a labelled container inside another labelled container', () => {
    const outer = group({ text: 'Outer' });
    const inner = group({
      id: 'group-2',
      parentId: 'group-1',
      text: 'Inner',
    });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-2',
      x: 40,
      y: 50,
    });

    expect(shapeBounds(outer, [outer, inner, member])).toEqual({
      h: 192,
      w: 184,
      x: 8,
      y: -30,
    });
  });

  it('contributes a stretched labelled child at its stamped width to its labelled parent', () => {
    const outer = group({ text: 'Outer' });
    const inner = group({
      h: 80,
      id: 'group-2',
      parentId: 'group-1',
      text: 'Inner',
      w: 200,
      x: 40,
      y: 50,
    });
    const member = rectangle({
      id: 'member-1',
      parentId: 'group-2',
      x: 40,
      y: 50,
    });

    expect(shapeBounds(inner, [outer, inner, member])).toEqual({
      h: 136,
      w: 232,
      x: 24,
      y: 10,
    });
    expect(shapeBounds(outer, [outer, inner, member])).toEqual({
      h: 192,
      w: 264,
      x: 8,
      y: -30,
    });
  });

  it('has no extent while a labelled group holds nothing', () => {
    const empty = group({ text: 'Empty' });

    expect(shapeBounds(empty, [empty])).toEqual({ h: 0, w: 0, x: 0, y: 0 });
  });

  it('derives nothing from an empty group nested inside another, at any depth', () => {
    const outer = group({ h: 24, w: 32, x: 16, y: 8 });
    const inner = group({
      h: 24,
      id: 'group-2',
      parentId: 'group-1',
      w: 32,
      x: 16,
      y: 8,
    });

    expect(shapeBounds(outer, [outer, inner])).toEqual({
      h: 0,
      w: 0,
      x: 0,
      y: 0,
    });
    expect(shapeBounds(inner, [outer, inner])).toEqual({
      h: 0,
      w: 0,
      x: 0,
      y: 0,
    });
  });
});
