import {
  type Anchor,
  anchorPoint,
  type Board,
  type ConnectorShape,
  connectorInk,
  connectorLabelPoint,
  connectorPath,
  connectorRouteMidpoint,
  type Measurer,
  paintBoard,
  parseBoard,
  ROUTES,
  resolveConnector,
  SCHEMA_VERSION,
  type Shape,
  TEXT_ASCENT,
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

const rectangle = (overrides: Partial<Shape> = {}): Shape =>
  ({
    h: 60,
    id: 'a',
    kind: 'rectangle',
    locked: false,
    opacity: 1,
    parentId: null,
    rotation: 0,
    style,
    w: 100,
    x: 0,
    y: 0,
    ...overrides,
  }) as Shape;

const connector = (overrides: Partial<ConnectorShape> = {}): ConnectorShape =>
  ({
    end: 'arrow',
    from: { kind: 'bound', shapeId: 'a' },
    h: 0,
    id: 'connector-1',
    kind: 'connector',
    locked: false,
    opacity: 1,
    parentId: null,
    rotation: 0,
    route: 'straight',
    start: 'none',
    style,
    to: { kind: 'bound', shapeId: 'b' },
    w: 0,
    x: 0,
    y: 0,
    ...overrides,
  }) as ConnectorShape;

const board = (shapes: Shape[]): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes,
    title: 'Board',
    updatedAt: 1_700_000_000_000,
  });

describe('choosing an attachment point', () => {
  it('names the point an edge and a fraction pick, turned with the shape', () => {
    const turned = rectangle({ h: 200, rotation: 90, w: 100, x: 0, y: 0 });

    expect(anchorPoint(rectangle(), { edge: 'right', fraction: 0.5 })).toEqual({
      x: 100,
      y: 30,
    });
    expect(anchorPoint(rectangle(), { edge: 'top', fraction: 0.25 })).toEqual({
      x: 25,
      y: 0,
    });
    expect(anchorPoint(turned, { edge: 'top', fraction: 0.5 })).toEqual({
      x: 150,
      y: 100,
    });
  });

  it('shifts the point by an anchor offset in the shape’s own space, before the turn', () => {
    const turned = rectangle({ h: 200, rotation: 90, w: 100, x: 0, y: 0 });
    const offset = { x: 0, y: 20 };

    expect(
      anchorPoint(rectangle(), { edge: 'top', fraction: 0.5, offset })
    ).toEqual({ x: 50, y: 20 });
    // Turned 90°, the same local +20 down the shape lands +20 across it.
    expect(anchorPoint(turned, { edge: 'top', fraction: 0.5, offset })).toEqual(
      { x: 130, y: 100 }
    );
  });

  it('is picked for the author: the end faces the other end', () => {
    const resolved = resolveConnector(
      connector(),
      board([
        rectangle({ id: 'a', x: 0, y: 0 }),
        rectangle({ id: 'b', x: 300, y: 0 }),
      ]).shapes
    );

    expect(resolved.from.anchor).toEqual({ edge: 'right', fraction: 0.5 });
    expect(resolved.from.point).toEqual({ x: 100, y: 30 });
    expect(resolved.to.anchor).toEqual({ edge: 'left', fraction: 0.5 });
    expect(resolved.to.point).toEqual({ x: 300, y: 30 });
  });

  it('honours an attachment point the author named', () => {
    const named: Anchor = { edge: 'bottom', fraction: 1 };
    const resolved = resolveConnector(
      connector({ from: { anchor: named, kind: 'bound', shapeId: 'a' } }),
      board([rectangle({ id: 'a' }), rectangle({ id: 'b', x: 300 })]).shapes
    );

    expect(resolved.from.anchor).toEqual(named);
    expect(resolved.from.point).toEqual({ x: 100, y: 60 });
    // No offset: the end keeps the edge normal it leaves by, pointing down.
    expect(resolved.from.direction).toEqual({ x: 0, y: 1 });

    const zeroed = resolveConnector(
      connector({
        from: {
          anchor: { edge: 'bottom', fraction: 1, offset: { x: 0, y: 0 } },
          kind: 'bound',
          shapeId: 'a',
        },
      }),
      board([rectangle({ id: 'a' }), rectangle({ id: 'b', x: 300 })]).shapes
    );
    expect(zeroed.from.direction).toEqual({ x: 0, y: 1 });
  });

  it('leaves toward the other end from an offset end, and from nowhere else', () => {
    const room = board([
      rectangle({ id: 'a', x: 0, y: 0 }),
      rectangle({ id: 'b', x: 300, y: 0 }),
    ]).shapes;
    const shifted = connector({
      from: {
        anchor: { edge: 'bottom', fraction: 0.5, offset: { x: 0, y: 40 } },
        kind: 'bound',
        shapeId: 'a',
      },
      to: {
        anchor: { edge: 'bottom', fraction: 0.5, offset: { x: 0, y: 40 } },
        kind: 'bound',
        shapeId: 'b',
      },
    });
    const resolved = resolveConnector(shifted, room);

    expect(resolved.from.point).toEqual({ x: 50, y: 100 });
    expect(resolved.to.point).toEqual({ x: 350, y: 100 });
    // Past the bottom edge, so toward each other — not the bottom normal.
    expect(resolved.from.direction).toEqual({ x: 1, y: 0 });
    expect(resolved.to.direction).toEqual({ x: -1, y: 0 });

    const [line, head] = connectorInk(
      { ...shifted, end: 'open-chevron' },
      room
    );
    expect(line?.d).toBe('M 50 100 L 350 100');
    // The chevron at the far end points right, along the line it caps.
    expect(head?.d).toBe('M 350 100 L 338 106 M 350 100 L 338 94');
  });

  it('stands a free end at its own coordinate', () => {
    const resolved = resolveConnector(
      connector({ to: { kind: 'free', x: 420, y: 90 } }),
      board([rectangle({ id: 'a' })]).shapes
    );

    expect(resolved.to.point).toEqual({ x: 420, y: 90 });
    expect(resolved.to.anchor).toBeUndefined();
  });
});

describe('routing a connector', () => {
  const { shapes } = board([
    rectangle({ id: 'a', x: 0, y: 0 }),
    rectangle({ id: 'b', x: 300, y: 0 }),
  ]);

  it('draws a straight line between the two ends', () => {
    const ends = resolveConnector(connector({ route: 'straight' }), shapes);

    expect(connectorPath('straight', ends)).toBe('M 100 30 L 300 30');
  });

  it('draws a curve bowed by the ends, distinct from a line', () => {
    const ends = resolveConnector(connector({ route: 'curved' }), shapes);
    const d = connectorPath('curved', ends);

    expect(d).toContain('C');
    expect(d).not.toContain('L');
  });

  it('draws an elbow of axis-aligned segments', () => {
    const below = board([
      rectangle({ id: 'a', x: 0, y: 0 }),
      rectangle({ id: 'b', x: 300, y: 150 }),
    ]).shapes;
    const ends = resolveConnector(connector({ route: 'elbow' }), below);

    expect(connectorPath('elbow', ends)).toBe(
      'M 100 60 L 200 60 L 200 150 L 300 150'
    );
  });

  it('draws a staircase stepping out from the first end, then down to the second', () => {
    const self = connector({
      from: { kind: 'free', x: 50, y: 50 },
      route: 'staircase',
      to: { kind: 'free', x: 50, y: 150 },
    });
    const ends = resolveConnector(self, shapes);

    expect(connectorPath('staircase', ends)).toBe(
      'M 50 50 L 98 50 L 98 150 L 50 150'
    );
  });

  it('offers exactly the routes the ticket names', () => {
    expect(ROUTES).toEqual(['straight', 'curved', 'elbow', 'staircase']);
  });
});

describe('re-routing when a bound shape moves', () => {
  it('recomputes the path from the board, so no repair pass is needed', () => {
    const { shapes } = board([
      rectangle({ id: 'a', x: 0, y: 0 }),
      rectangle({ id: 'b', x: 300, y: 0 }),
    ]);
    const before = connectorPath(
      'straight',
      resolveConnector(connector(), shapes)
    );

    const moved = shapes.map((shape) =>
      shape.id === 'b' ? { ...shape, x: 300, y: 200 } : shape
    );
    const after = connectorPath(
      'straight',
      resolveConnector(connector(), moved)
    );

    expect(before).toBe('M 100 30 L 300 30');
    expect(after).not.toBe(before);
  });
});

describe('falling back when a bound target cannot be found', () => {
  it('keeps the connector visible at its authored footprint', () => {
    const resolved = resolveConnector(
      connector({ h: 60, w: 300, x: 10, y: 20 }),
      board([]).shapes
    );

    expect(resolved.from.point).toEqual({ x: 10, y: 20 });
    expect(resolved.to.point).toEqual({ x: 310, y: 80 });
  });
});

describe('heads, chosen per end', () => {
  const { shapes } = board([
    rectangle({ id: 'a', x: 0, y: 0 }),
    rectangle({ id: 'b', x: 300, y: 0 }),
  ]);

  const heads = (ink: ReturnType<typeof connectorInk>) =>
    ink.filter((part) => part.head);

  it('draws a head only at the end that asks for one', () => {
    const ink = connectorInk(
      connector({ end: 'arrow', start: 'none' }),
      shapes
    );

    const [only] = heads(ink);
    expect(only?.d).toMatch(/^M .* L .* L .* Z$/);
    expect(heads(ink)[1]).toBeUndefined();
  });

  it('draws an independent head at each end', () => {
    const ink = connectorInk(
      connector({ end: 'arrow', start: 'circle' }),
      shapes
    );

    const [start, end] = heads(ink);
    expect(start?.d).toContain(' A ');
    expect(end?.d).toMatch(/^M .* L .* L .* Z$/);
  });

  it('draws an open chevron as two stroke-only lines at the tip', () => {
    const ink = connectorInk(
      connector({ end: 'open-chevron', start: 'none' }),
      shapes
    );

    const [only] = heads(ink);
    expect(only?.d).toBe('M 300 30 L 288 36 M 300 30 L 288 24');
    expect(only?.filled).toBeUndefined();
    expect(heads(ink)[1]).toBeUndefined();
  });

  it('draws crow-one as two bars straddling its centre, six units apart', () => {
    const ink = connectorInk(
      connector({ end: 'crow-one', start: 'none' }),
      shapes
    );

    const [only] = heads(ink);
    expect(only?.d).toBe('M 289.8 36 L 289.8 24 M 295.8 36 L 295.8 24');
    expect(only?.d.match(/M /g)).toHaveLength(2);
    expect(heads(ink)[1]).toBeUndefined();
  });

  it('draws no head at all when both ends are none', () => {
    const ink = connectorInk(connector({ end: 'none', start: 'none' }), shapes);

    expect(heads(ink)).toEqual([]);
  });
});

/** A deterministic measurer: every character is half the run's size wide. */
const fake: Measurer = (run) => run.text.length * run.size * 0.5;

describe('a connector label chip', () => {
  const labelled = board([
    rectangle({ id: 'a', x: 0, y: 0 }),
    rectangle({ id: 'b', x: 300, y: 0 }),
    connector({ text: 'flows' }),
  ]);
  const midpoint = connectorRouteMidpoint(
    connector({ text: 'flows' }),
    labelled.shapes
  );

  const centreOf = (d: string): { x: number; y: number } => {
    const values = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const xs = values.filter((_value, index) => index % 2 === 0);
    const ys = values.filter((_value, index) => index % 2 === 1);

    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
  };

  it('sits the measured label on the line, on a canvas chip drawn over it', () => {
    const paint = paintBoard(labelled, { measure: fake, theme: 'light' });
    const child = paint.children.find((node) => node.shapeId === 'connector-1');
    const [line] = child?.text ?? [];
    const chipIndex = (child?.paths ?? []).findIndex(
      (path) => path.fill === '#ffffff' && path.stroke === 'none'
    );
    const headIndex = (child?.paths ?? []).findIndex(
      (path, index) =>
        index > chipIndex &&
        path.fill === '#1e1e1e' &&
        path.stroke === '#1e1e1e'
    );

    expect(midpoint).toEqual({ x: 200, y: 30 });
    expect(child?.paths).toHaveLength(3);
    expect(chipIndex).toBe(1);
    expect(child?.paths[chipIndex]).toMatchObject({
      fill: '#ffffff',
      stroke: 'none',
    });
    expect(headIndex).toBeGreaterThan(chipIndex);
    expect(child?.paths[headIndex]).toMatchObject({
      fill: '#1e1e1e',
      stroke: '#1e1e1e',
    });

    const centre = centreOf(child?.paths[chipIndex]?.d ?? '');
    expect(centre.x).toBeCloseTo(midpoint.x, 5);
    expect(centre.y).toBeCloseTo(midpoint.y, 5);
    expect(line?.x).toBe(midpoint.x);
    expect(line?.y).toBeCloseTo(
      midpoint.y + (line?.size ?? 0) * TEXT_ASCENT * 0.5,
      5
    );
  });

  it('lifts the chip clear of the line when it would reach a head', () => {
    const short = board([
      rectangle({ id: 'a', x: 0, y: 0 }),
      rectangle({ id: 'b', x: 180, y: 0 }),
      connector({ text: 'flows onward' }),
    ]);
    const shortMidpoint = connectorRouteMidpoint(
      connector({ text: 'flows onward' }),
      short.shapes
    );
    const lifted = connectorLabelPoint(
      connector({ text: 'flows onward' }),
      short.shapes
    );
    const paint = paintBoard(short, { measure: fake, theme: 'light' });
    const child = paint.children.find((node) => node.shapeId === 'connector-1');
    const [line] = child?.text ?? [];
    const chipIndex = (child?.paths ?? []).findIndex(
      (path) => path.fill === '#ffffff' && path.stroke === 'none'
    );
    const centre = centreOf(child?.paths[chipIndex]?.d ?? '');

    expect(shortMidpoint).toEqual({ x: 140, y: 30 });
    expect(child?.paths).toHaveLength(3);
    expect(chipIndex).toBe(1);
    expect(centre.y).not.toBe(shortMidpoint.y);
    expect(centre.x).toBeCloseTo(lifted.x, 5);
    expect(centre.y).toBeCloseTo(lifted.y, 5);
    expect(line?.x).toBe(lifted.x);
    expect(line?.y).toBeCloseTo(
      lifted.y + (line?.size ?? 0) * TEXT_ASCENT * 0.5,
      5
    );
  });

  it('keeps the lifted label and draws no chip without a measurer', () => {
    const paint = paintBoard(labelled, { theme: 'light' });
    const child = paint.children.find((node) => node.shapeId === 'connector-1');
    const [line] = child?.text ?? [];

    expect(child?.paths).toHaveLength(2);
    expect(child?.paths.some((path) => path.fill === '#ffffff')).toBe(false);
    expect(line?.x).toBe(midpoint.x);
    expect(line?.y).toBeCloseTo(
      midpoint.y -
        (line?.size ?? 0) * 0.9 +
        (line?.size ?? 0) * TEXT_ASCENT * 0.5,
      5
    );
  });
});
