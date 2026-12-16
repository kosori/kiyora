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
const mapped = (source: string, measure?: Measurer): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes, {
    ...(measure === undefined ? {} : { measure }),
  }).shapes;

/** The figure a mapped source stamped carrying `text`, in stamp order. */
const figureOf = (
  shapes: readonly Shape[],
  text: string
): FigureShape | undefined =>
  shapes.find(
    (shape): shape is FigureShape =>
      shape.kind === 'rectangle' && shape.text === text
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

/** The paint node for one shape id, wherever the walker nested it. */
const paintedNode = (paint: Paint, shapeId: string): Paint | undefined =>
  paint.shapeId === shapeId
    ? paint
    : paint.children.flatMap((child) => {
        const found = paintedNode(child, shapeId);

        return found === undefined ? [] : [found];
      })[0];

describe('mapping a mindmap source onto a frame', () => {
  it('stamps the root as a bold rounded hub and branches as rounded rectangles', () => {
    const shapes = mapped(PLAN);
    const root = figureOf(shapes, 'Main');
    const alpha = figureOf(shapes, 'Alpha');

    expect(root).toMatchObject({
      h: 66,
      kind: 'rectangle',
      parentId: 'frame-1',
      style: { corner: 'rounded', fill: 'blue', fillStyle: 'bold' },
      w: 150,
    });
    expect(alpha).toMatchObject({
      h: 50,
      kind: 'rectangle',
      parentId: 'frame-1',
      style: { corner: 'rounded', fill: 'red', fillStyle: 'pastel' },
      w: 120,
    });
    expect(figureOf(shapes, 'Leaf')).toMatchObject({
      h: 40,
      style: { fill: 'red', fillStyle: 'outline' },
      w: 96,
    });
  });

  it('paints the hub label in the paper colour its bold fill contrasts', () => {
    const shapes = mapped(PLAN);
    const root = figureOf(shapes, 'Main');
    const painted = paintBoard(board(shapes), {
      measure: fake,
      theme: 'light',
    });
    const hub = root === undefined ? undefined : paintedNode(painted, root.id);

    expect(hub?.text?.[0]?.fill).toBe('#ffffff');
  });

  it('stamps each depth at its own label size', () => {
    const shapes = mapped(PLAN);

    expect(figureOf(shapes, 'Main')?.textStyle).toMatchObject({ size: 24 });
    expect(figureOf(shapes, 'Alpha')?.textStyle).toMatchObject({ size: 20 });
    expect(figureOf(shapes, 'Leaf')?.textStyle).toMatchObject({ size: 16 });
  });

  it('lets a deeper branch keep an authored fill instead of the outline default', () => {
    const shapes = mapped(
      [
        'mindmap',
        'root Main',
        '- Alpha',
        '  - Leaf [red]',
        '  - Bold [bold]',
      ].join('\n')
    );

    expect(figureOf(shapes, 'Leaf')?.style).toMatchObject({
      fill: 'red',
      fillStyle: 'pastel',
    });
    expect(figureOf(shapes, 'Bold')?.style.fillStyle).toBe('bold');
  });

  it('sizes branches by their measured labels when a measurer is handed over', () => {
    const shapes = mapped(
      `mindmap\nroot Averylongrootlabel\n- Alpha\n  - ${'a'.repeat(30)}`,
      fake
    );

    expect(figureOf(shapes, 'Averylongrootlabel')).toMatchObject({
      h: 66,
      w: 256,
    });
    expect(figureOf(shapes, 'Alpha')).toMatchObject({ h: 50, w: 120 });
    expect(figureOf(shapes, 'a'.repeat(30))).toMatchObject({ h: 40, w: 260 });
  });

  it('inherits the nearest authored ancestor colour down the tree', () => {
    const shapes = mapped(PLAN);

    // Leaf authored nothing: Alpha's red is its nearest ancestor colour, and
    // with no colour or fill of its own it wears the outline leaf default.
    expect(figureOf(shapes, 'Leaf')?.style).toMatchObject({
      fill: 'red',
      fillStyle: 'outline',
    });
    // Beta authored nothing: the root's blue reaches it pastel, and Leaf2
    // through it outline.
    expect(figureOf(shapes, 'Beta')?.style).toMatchObject({
      fill: 'blue',
      fillStyle: 'pastel',
    });
    expect(figureOf(shapes, 'Leaf2')?.style).toMatchObject({
      fill: 'blue',
      fillStyle: 'outline',
    });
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

  it('joins each branch to its parent with a headless straight side-anchored connector in its top colour', () => {
    const shapes = mapped(PLAN);
    const connectors = shapes.filter(
      (shape): shape is ConnectorShape => shape.kind === 'connector'
    );
    const between = (fromText: string, toText: string) =>
      connectors.find(
        (connector) =>
          connector.from.kind === 'bound' &&
          connector.from.shapeId === figureOf(shapes, fromText)?.id &&
          connector.to.kind === 'bound' &&
          connector.to.shapeId === figureOf(shapes, toText)?.id
      );
    const rootToAlpha = between('Main', 'Alpha');
    const alphaToLeaf = between('Alpha', 'Leaf');
    const rootToBeta = between('Main', 'Beta');
    const betaToLeaf2 = between('Beta', 'Leaf2');

    expect(connectors).toHaveLength(4);
    for (const connector of connectors) {
      expect(connector).toMatchObject({
        end: 'none',
        parentId: 'frame-1',
        route: 'straight',
        start: 'none',
        style: { dash: 'solid' },
      });
      expect(connector.text).toBeUndefined();
    }
    // Alpha took the right side, Beta the left; both hops anchor on the
    // sides facing each other and wear their top branch's colour.
    expect(rootToAlpha?.from).toMatchObject({
      anchor: { edge: 'right', fraction: 0.5 },
    });
    expect(rootToAlpha?.to).toMatchObject({
      anchor: { edge: 'left', fraction: 0.5 },
    });
    expect(rootToAlpha?.style.stroke).toBe('red');
    expect(alphaToLeaf?.from).toMatchObject({
      anchor: { edge: 'right', fraction: 0.5 },
    });
    expect(alphaToLeaf?.style.stroke).toBe('red');
    expect(rootToBeta?.from).toMatchObject({
      anchor: { edge: 'left', fraction: 0.5 },
    });
    expect(rootToBeta?.to).toMatchObject({
      anchor: { edge: 'right', fraction: 0.5 },
    });
    expect(rootToBeta?.style.stroke).toBe('blue');
    expect(betaToLeaf2?.from).toMatchObject({
      anchor: { edge: 'left', fraction: 0.5 },
    });
    expect(betaToLeaf2?.style.stroke).toBe('blue');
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

  it('stamps the authored title, the root label when untitled, and an authored title that merely repeats the root', () => {
    const titled = mapped(
      ['mindmap', 'title Overview', 'root Plan', '- Alpha'].join('\n')
    );
    const untitled = mapped(['mindmap', 'root Plan', '- Alpha'].join('\n'));
    const repeated = mapped(
      ['mindmap', 'title Main', 'root Main', '- Alpha'].join('\n')
    );

    expect(titled.at(-1)).toMatchObject({ kind: 'text', text: 'Overview' });
    expect(untitled.at(-1)).toMatchObject({ kind: 'text', text: 'Plan' });
    expect(repeated.at(-1)).toMatchObject({ kind: 'text', text: 'Main' });
  });

  it('folds a depth-eight chain at depth six, dropping deeper nodes entirely', () => {
    const chain = (toDepth: number) => {
      const lines = ['mindmap', 'root Level0'];
      for (let depth = 1; depth <= toDepth; depth += 1) {
        lines.push(`${' '.repeat((depth - 1) * 2)}- Level${depth}`);
      }

      return lines.join('\n');
    };
    const shapes = mapped(chain(8));
    const rectangles = shapes.filter(
      (shape): shape is FigureShape => shape.kind === 'rectangle'
    );
    const connectors = shapes.filter(
      (shape): shape is ConnectorShape => shape.kind === 'connector'
    );
    const ids = new Set(rectangles.map((shape) => shape.id));
    const painted = paintedWords(
      paintBoard(board(shapes), { measure: fake, theme: 'light' })
    );

    expect(rectangles.map((shape) => shape.text)).toEqual([
      'Level0',
      'Level1',
      'Level2',
      'Level3',
      'Level4',
      'Level5',
      'Level6',
    ]);
    expect(connectors).toHaveLength(6);
    for (const connector of connectors) {
      expect(
        connector.from.kind === 'bound' && ids.has(connector.from.shapeId)
      ).toBe(true);
      expect(
        connector.to.kind === 'bound' && ids.has(connector.to.shapeId)
      ).toBe(true);
    }
    expect(painted).toContain('Level6');
    expect(painted).not.toContain('Level7');
    expect(painted).not.toContain('Level8');
    // A chain ending at depth six stamps unchanged.
    const shallow = mapped(chain(6));

    expect(shallow.filter((shape) => shape.kind === 'rectangle')).toHaveLength(
      7
    );
    expect(shallow.filter((shape) => shape.kind === 'connector')).toHaveLength(
      6
    );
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
