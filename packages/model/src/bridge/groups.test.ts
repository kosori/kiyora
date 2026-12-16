import {
  type Board,
  type FrameShape,
  mapSource,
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

const frame = (): FrameShape => {
  const [parsed] = parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes: [
      {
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
      },
    ],
    title: 'Source',
    updatedAt: 1_700_000_000_000,
  }).shapes;

  if (parsed?.kind !== 'frame') {
    throw new Error('the fixture is not a frame');
  }

  return parsed;
};

const board = (): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes: [frame()],
    title: 'Source',
    updatedAt: 1_700_000_000_000,
  });

/** The shape carrying `text`, or a thrown failure naming it. */
const named = (shapes: readonly Shape[], text: string): Shape => {
  const shape = shapes.find((one) => one.text === text);
  if (shape === undefined) {
    throw new Error(`the source produced no shape named ${text}`);
  }

  return shape;
};

/** The lane group carrying `text`, or a thrown failure naming it. */
const laneNamed = (shapes: readonly Shape[], text: string): Shape => {
  const lane = shapes.find(
    (shape) => shape.kind === 'group' && shape.text === text
  );
  if (lane === undefined) {
    throw new Error(`the source produced no lane named ${text}`);
  }

  return lane;
};

/** The fills groups wear, in the order the source stamps them. */
const groupFills = (source: string): (string | undefined)[] =>
  mapSource(source, frame(), style, board().shapes)
    .shapes.filter((shape: Shape) => shape.kind === 'group')
    .map((shape: Shape) => shape.style.fill);

describe('colouring stamped groups', () => {
  it('cycles uncoloured top-level groups through the authored colours', () => {
    const source = [
      'architecture',
      'group Clients {',
      '  Browser',
      '}',
      'group Edge {',
      '  CDN',
      '}',
      'group Backend {',
      '  API',
      '}',
    ].join('\n');

    expect(groupFills(source)).toEqual(['blue', 'yellow', 'green']);
  });

  it('keeps an explicit group colour and still spends its cycle slot', () => {
    const source = [
      'group First [red] {',
      '  A',
      '}',
      'group Second {',
      '  B',
      '}',
      'group Third {',
      '  C',
      '}',
    ].join('\n');

    expect(groupFills(source)).toEqual(['red', 'yellow', 'green']);
  });

  it('restarts the cycle inside each parent', () => {
    const source = [
      'group Outer {',
      '  A',
      '  group Inner1 {',
      '    B',
      '  }',
      '  group Inner2 {',
      '    C',
      '  }',
      '}',
      'group Sibling {',
      '  D',
      '}',
    ].join('\n');
    const fills = new Map(
      mapSource(source, frame(), style, board().shapes)
        .shapes.filter((shape) => shape.kind === 'group')
        .map((shape) => [shape.text, shape.style.fill])
    );

    expect(fills.get('Outer')).toBe('blue');
    expect(fills.get('Inner1')).toBe('blue');
    expect(fills.get('Inner2')).toBe('yellow');
    expect(fills.get('Sibling')).toBe('yellow');
  });
});

describe('bpmn lanes', () => {
  it('lays lanes as equal-width bands, members parented to their lane', () => {
    const { shapes } = mapSource(
      'bpmn\ngroup Customer {\n  Place\n  Pick\n}\ngroup Warehouse {\n  Ship\n}\nPlace -> Pick\nPick -> Ship\nLoose -> Place',
      frame(),
      style,
      board().shapes
    );
    const customer = laneNamed(shapes, 'Customer');
    const warehouse = laneNamed(shapes, 'Warehouse');
    const cross = shapes.find(
      (shape) =>
        shape.kind === 'connector' &&
        shape.from.kind === 'bound' &&
        shape.from.shapeId === named(shapes, 'Pick').id &&
        shape.to.kind === 'bound' &&
        shape.to.shapeId === named(shapes, 'Ship').id
    );

    expect(named(shapes, 'Place').parentId).toBe(customer.id);
    expect(named(shapes, 'Pick').parentId).toBe(customer.id);
    expect(named(shapes, 'Ship').parentId).toBe(warehouse.id);
    expect(named(shapes, 'Loose').parentId).toBe('frame-1');
    expect(cross).toBeDefined();
    // Bands stack disjointly in source order, the pseudo-lane last.
    expect(customer.y + customer.h).toBeLessThanOrEqual(warehouse.y);
    expect(warehouse.y + warehouse.h).toBeLessThanOrEqual(
      named(shapes, 'Loose').y
    );
    // Rank zero shares its x across every band, lane or pseudo.
    expect(named(shapes, 'Ship').x).toBe(named(shapes, 'Place').x);
    expect(named(shapes, 'Loose').x).toBe(named(shapes, 'Place').x);
    expect(named(shapes, 'Pick').x).toBeGreaterThan(named(shapes, 'Place').x);
    // Every lane band stretches to the widest lane's width.
    expect(warehouse.w).toBe(customer.w);
    expect(warehouse.w).toBeGreaterThan(named(shapes, 'Ship').w);
  });
});
