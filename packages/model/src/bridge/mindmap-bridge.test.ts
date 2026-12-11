import {
  type Board,
  type ConnectorShape,
  type FigureShape,
  type FrameShape,
  type Measurer,
  mapSource,
  type Paint,
  paintBoard,
  parseBoard,
  SCHEMA_VERSION,
  type Shape,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

/** A deterministic measurer: every character is half the run's size wide. */
const fake: Measurer = (run) => run.text.length * run.size * 0.5;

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
        h: 600,
        id: 'frame-1',
        kind: 'frame',
        locked: false,
        opacity: 1,
        parentId: null,
        rotation: 0,
        style,
        variant: 'plain',
        w: 800,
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

const board = (shapes: readonly Shape[] = []): Board =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes: [frame(), ...shapes],
    title: 'Source',
    updatedAt: 1_700_000_000_000,
  });

/** The shapes a mindmap source stamps inside the fixture frame. */
const mapped = (source: string): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes).shapes;

/** The figure a mapped source stamped carrying `text`, in stamp order. */
const figureOf = (
  shapes: readonly Shape[],
  text: string
): FigureShape | undefined =>
  shapes.find(
    (shape): shape is FigureShape =>
      (shape.kind === 'rectangle' || shape.kind === 'ellipse') &&
      shape.text === text
  );

/** Every run of text a paint tree draws, in paint order. */
const paintedWords = (paint: Paint): string[] => [
  ...(paint.text ?? []).flatMap((line) => line.runs.map((run) => run.text)),
  ...paint.children.flatMap(paintedWords),
];

const PLAN = [
  'mindmap',
  'root Main [blue]',
  '- Alpha [red]',
  '  - Leaf',
  '- Beta',
  '  - Leaf2',
].join('\n');

describe('mapping a mindmap source onto a frame', () => {
  it('stamps the root as an ellipse and branches as rounded rectangles', () => {
    const shapes = mapped(PLAN);
    const root = figureOf(shapes, 'Main');
    const alpha = figureOf(shapes, 'Alpha');

    expect(root).toMatchObject({
      kind: 'ellipse',
      parentId: 'frame-1',
      style: { fill: 'blue' },
    });
    expect(alpha).toMatchObject({
      kind: 'rectangle',
      parentId: 'frame-1',
      style: { corner: 'rounded', fill: 'red' },
    });
  });

  it('inherits the nearest authored ancestor colour down the tree', () => {
    const shapes = mapped(PLAN);

    // Leaf authored nothing: Alpha's red is its nearest ancestor colour.
    expect(figureOf(shapes, 'Leaf')?.style.fill).toBe('red');
    // Beta authored nothing: the root's blue reaches it, and Leaf2 through it.
    expect(figureOf(shapes, 'Beta')?.style.fill).toBe('blue');
    expect(figureOf(shapes, 'Leaf2')?.style.fill).toBe('blue');
  });

  it('falls back to palette order by top-level branch when no ancestor authored a colour', () => {
    const shapes = mapped(
      ['mindmap', 'root Main', '- Alpha', '  - Leaf', '- Beta'].join('\n')
    );

    expect(figureOf(shapes, 'Main')?.style.fill).toBe('blue');
    expect(figureOf(shapes, 'Alpha')?.style.fill).toBe('blue');
    expect(figureOf(shapes, 'Leaf')?.style.fill).toBe('blue');
    expect(figureOf(shapes, 'Beta')?.style.fill).toBe('green');
  });

  it('joins each branch to its parent with a headless elbow connector', () => {
    const shapes = mapped(PLAN);
    const connectors = shapes.filter(
      (shape): shape is ConnectorShape => shape.kind === 'connector'
    );
    const alphaToLeaf = connectors.find(
      (connector) =>
        connector.from.kind === 'bound' &&
        connector.from.shapeId === figureOf(shapes, 'Alpha')?.id
    );

    expect(connectors).toHaveLength(4);
    for (const connector of connectors) {
      expect(connector).toMatchObject({
        end: 'none',
        parentId: 'frame-1',
        route: 'elbow',
        start: 'none',
      });
      expect(connector.text).toBeUndefined();
    }
    expect(alphaToLeaf?.to.kind).toBe('bound');
    if (alphaToLeaf?.to.kind === 'bound') {
      expect(alphaToLeaf.to.shapeId).toBe(figureOf(shapes, 'Leaf')?.id);
    }
  });

  it('stamps duplicate labels as distinct shapes, and paints both', () => {
    const shapes = mapped(
      ['mindmap', 'root Main', '- Same', '- Same'].join('\n')
    );
    const sames = shapes.filter(
      (shape): shape is FigureShape =>
        shape.kind === 'rectangle' && shape.text === 'Same'
    );
    const painted = paintedWords(
      paintBoard(board(shapes), { measure: fake, theme: 'light' })
    );

    expect(sames).toHaveLength(2);
    expect(new Set(sames.map((shape) => shape.id)).size).toBe(2);
    expect(painted.filter((word) => word === 'Same')).toHaveLength(2);
    expect(painted).toContain('Main');
  });

  it('stamps a mindmap title, and none when the title merely repeats the root', () => {
    const titled = mapped(
      ['mindmap', 'title Overview', 'root Plan', '- Alpha'].join('\n')
    );
    const untitled = mapped(
      ['mindmap', 'title Main', 'root Main', '- Alpha'].join('\n')
    );

    expect(titled.at(-1)).toMatchObject({ kind: 'text', text: 'Overview' });
    expect(
      untitled.some((shape) => shape.kind === 'text' && shape.text === 'Main')
    ).toBe(false);
  });

  it('paints the root and its branches', () => {
    const shapes = mapped(PLAN);
    const painted = paintedWords(
      paintBoard(board(shapes), { measure: fake, theme: 'light' })
    );

    expect(painted).toEqual(
      expect.arrayContaining(['Main', 'Alpha', 'Leaf', 'Beta', 'Leaf2'])
    );
  });
});
