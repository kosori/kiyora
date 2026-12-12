import { FRAMES } from '@kiyora/dsl';
import {
  type Board,
  BoardRejection,
  boardIssues,
  CHART_KINDS,
  CHART_LABELS,
  CHART_PALETTE,
  MAX_CHART_VALUES,
  parseBoard,
  SCHEMA_VERSION,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const shape = (overrides: Record<string, unknown> = {}) => ({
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

/** A frame: the same base as any shape, plus a variant and whether it clips. */
const frameShape = (overrides: Record<string, unknown> = {}) => ({
  ...shape(),
  clip: true,
  kind: 'frame',
  variant: 'plain',
  ...overrides,
});

/** A group: the same base as any shape, and no ink of its own. */
const groupShape = (overrides: Record<string, unknown> = {}) => ({
  ...shape(),
  kind: 'group',
  ...overrides,
});

/** A chart: the base plus the kind, the numbers, their categories and its colours. */
const chartShape = (overrides: Record<string, unknown> = {}) => ({
  ...shape(),
  kind: 'chart',
  labels: ['Mon', 'Tue'],
  palette: ['blue', 'orange'],
  series: [4, 8],
  variant: 'column',
  ...overrides,
});

const board = (overrides: Record<string, unknown> = {}) => ({
  camera: { x: 0, y: 0, zoom: 1 },
  createdAt: 1_700_000_000_000,
  deck: [],
  id: 'board-1',
  schemaVersion: SCHEMA_VERSION,
  settings: { theme: 'light' },
  shapes: [shape()],
  title: 'Untitled',
  updatedAt: 1_700_000_000_000,
  ...overrides,
});

describe('the board', () => {
  it('reads a board as the authored state it carries', () => {
    const parsed: Board = parseBoard(board());

    expect(parsed.shapes[0]?.style).toEqual({
      corner: 'sharp',
      dash: 'solid',
      fill: 'blue',
      fillStyle: 'pastel',
      stroke: 'ink',
      strokeWidth: 2,
    });
    expect(parsed.deck).toEqual([]);
    expect(parsed.camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('keeps a shape authored with text, and one authored without', () => {
    const parsed = parseBoard(
      board({
        shapes: [
          shape({ id: 'with-text', text: 'Ship it' }),
          shape({ id: 'bare' }),
        ],
      })
    );

    expect(parsed.shapes.map((one) => one.text)).toEqual([
      'Ship it',
      undefined,
    ]);
  });

  it('keeps the corners and the dash a shape was authored with', () => {
    const parsed = parseBoard(
      board({
        shapes: [
          shape({
            id: 'round-dashed',
            style: {
              corner: 'rounded',
              dash: 'dashed',
              fill: 'blue',
              fillStyle: 'pastel',
              stroke: 'ink',
              strokeWidth: 2,
            },
          }),
        ],
      })
    );

    expect(parsed.shapes[0]?.style).toMatchObject({
      corner: 'rounded',
      dash: 'dashed',
    });
  });

  it('rejects a corner the grammar does not name, rather than guessing one', () => {
    const issues = boardIssues(
      board({
        shapes: [shape({ style: { ...shape().style, corner: 'bevel' } })],
      })
    );

    expect(issues.map((issue) => issue.path)).toEqual([
      'shapes.0.style.corner',
    ]);
  });

  it('rejects a dash outside the stroke patterns on offer', () => {
    const issues = boardIssues(
      board({ shapes: [shape({ style: { ...shape().style, dash: 'wavy' } })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.style.dash']);
  });

  it('keeps a deck entry: the frame it presents, its notes, and whether it is skipped', () => {
    const parsed = parseBoard(
      board({
        deck: [{ frameId: 'frame-1', notes: 'Welcome', skipped: true }],
      })
    );

    expect(parsed.deck).toEqual([
      { frameId: 'frame-1', notes: 'Welcome', skipped: true },
    ]);
  });

  it('stores nothing derived: an ordering number and a computed box are dropped', () => {
    const parsed = parseBoard(
      board({
        shapes: [{ ...shape(), bounds: { h: 80, w: 120, x: 0, y: 0 }, z: 4 }],
      })
    );

    expect(parsed.shapes[0]).toEqual(shape());
  });
});

describe('a frame', () => {
  it('is a shape that keeps the box it was authored with, its variant and whether it clips', () => {
    const authored = frameShape({ h: 400, w: 600, x: 40, y: 60 });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('accepts every variant the grammar names, so the model keeps no second list', () => {
    const issues = boardIssues(
      board({
        shapes: FRAMES.map((variant, index) =>
          frameShape({ id: `frame-${index}`, variant })
        ),
      })
    );

    expect(issues).toEqual([]);
  });

  it('rejects a variant the grammar does not name', () => {
    const issues = boardIssues(
      board({ shapes: [frameShape({ variant: 'paper' })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.variant']);
  });

  it('carries the source it was generated from, when it has one', () => {
    const source = {
      generatedIds: ['node-1', 'node-2'],
      stale: false,
      text: 'graph TD\n  node-1 --> node-2',
    };
    const [parsed] = parseBoard(
      board({ shapes: [frameShape({ source })] })
    ).shapes;

    expect(parsed).toMatchObject({ kind: 'frame', source });
  });

  it('has no source until one is attached, so a frame from before the panel reads', () => {
    const [parsed] = parseBoard(board({ shapes: [frameShape()] })).shapes;

    expect(parsed).not.toHaveProperty('source');
  });

  it('rejects a source that cannot say whether it is stale', () => {
    const issues = boardIssues(
      board({
        shapes: [frameShape({ source: { generatedIds: [], text: '' } })],
      })
    );

    expect(issues.map((issue) => issue.path)).toEqual([
      'shapes.0.source.stale',
    ]);
  });
});

describe('a group', () => {
  it('is a shape kind the document can hold, with the box it was authored with', () => {
    const authored = groupShape({ h: 200, w: 300, x: 16, y: 24 });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('holds members by naming it, and nests inside another group the same way', () => {
    const outer = groupShape({ id: 'outer' });
    const inner = groupShape({ id: 'inner', parentId: 'outer' });
    const member = shape({ id: 'member', parentId: 'inner' });

    const parsed = parseBoard(board({ shapes: [outer, inner, member] }));

    expect(parsed.shapes.map((one) => one.parentId)).toEqual([
      null,
      'outer',
      'inner',
    ]);
  });
});

describe('an icon', () => {
  it('is a shape kind that carries only its name, not the paths', () => {
    const authored = shape({ kind: 'icon', name: 'star' });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('rejects an icon with no name, rather than painting a blank box', () => {
    const issues = boardIssues(
      board({ shapes: [shape({ kind: 'icon', name: '' })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.name']);
  });
});

describe('a badge on a figure', () => {
  it('hangs a named icon over the figure it rides on', () => {
    const authored = shape({ badge: { name: 'star', position: 'hanging' } });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('has no badge until one is stamped, so an old figure reads bare', () => {
    const [parsed] = parseBoard(board({ shapes: [shape()] })).shapes;

    expect(parsed).not.toHaveProperty('badge');
  });

  it('rejects a position this slice does not draw yet', () => {
    const issues = boardIssues(
      board({
        shapes: [shape({ badge: { name: 'star', position: 'inside' } })],
      })
    );

    expect(issues.map((issue) => issue.path)).toEqual([
      'shapes.0.badge.position',
    ]);
  });

  it('rejects a badge with no icon name', () => {
    const issues = boardIssues(
      board({
        shapes: [shape({ badge: { name: '', position: 'hanging' } })],
      })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.badge.name']);
  });
});

describe('a connector end', () => {
  const boundEnd = (anchor: Record<string, unknown>) => ({
    anchor,
    kind: 'bound',
    shapeId: 'shape-1',
  });
  const connectorShape = (overrides: Record<string, unknown> = {}) =>
    shape({
      end: 'arrow',
      from: boundEnd({
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 80 },
      }),
      kind: 'connector',
      route: 'staircase',
      start: 'none',
      to: { kind: 'free', x: 300, y: 240 },
      ...overrides,
    });

  it('keeps the offset an anchor carries past its edge, as authored state', () => {
    const authored = connectorShape();
    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('has no offset until one is stamped, so an old anchor reads bare', () => {
    const bare = connectorShape({
      from: boundEnd({ edge: 'bottom', fraction: 0.5 }),
    });
    const [parsed] = parseBoard(board({ shapes: [bare] })).shapes;
    const anchor =
      parsed?.kind === 'connector' && parsed.from.kind === 'bound'
        ? parsed.from.anchor
        : undefined;
    expect(anchor).toEqual({ edge: 'bottom', fraction: 0.5 });
  });

  it('accepts the staircase route, and rejects one it does not name', () => {
    expect(boardIssues(board({ shapes: [connectorShape()] }))).toEqual([]);
    expect(
      boardIssues(board({ shapes: [connectorShape({ route: 'zigzag' })] })).map(
        (issue) => issue.path
      )
    ).toEqual(['shapes.0.route']);
    const broken = connectorShape({
      from: boundEnd({ edge: 'bottom', fraction: 0.5, offset: { x: 0 } }),
    });
    expect(boardIssues(board({ shapes: [broken] })).map((i) => i.path)).toEqual(
      ['shapes.0.from.anchor.offset.y']
    );
  });
});

describe('a table', () => {
  const tableShape = (overrides: Record<string, unknown> = {}) =>
    shape({
      columns: 2,
      headerRow: true,
      kind: 'data-table',
      rows: [
        ['Name', 'Role'],
        ['Ada', 'Engineer'],
      ],
      ...overrides,
    });

  it('round-trips its rows, columns and header flag as authored state', () => {
    const authored = tableShape();

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('keeps a table with no rows, so a degenerate grid still opens', () => {
    const authored = tableShape({ columns: 3, rows: [] });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('keeps a table of one cell', () => {
    const authored = tableShape({ columns: 1, rows: [['Only']] });

    expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
      authored
    );
  });

  it('rejects a column count that is not a whole number of columns', () => {
    const issues = boardIssues(
      board({ shapes: [tableShape({ columns: 1.5 })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.columns']);
  });
});

describe('a sticky', () => {
  const note = (overrides: Record<string, unknown> = {}) =>
    shape({ h: 160, kind: 'sticky', w: 160, ...overrides });

  it('is auto when a note saved before the fit flag is read, so an old board still fits', () => {
    const parsed = parseBoard(board({ shapes: [note()] }));

    expect(parsed.shapes[0]).toMatchObject({ fit: 'auto', kind: 'sticky' });
  });

  it('keeps the fixed height its author chose', () => {
    const parsed = parseBoard(board({ shapes: [note({ fit: 'fixed' })] }));

    expect(parsed.shapes[0]).toMatchObject({ fit: 'fixed' });
  });

  it('rejects a fit the model does not name', () => {
    const issues = boardIssues(board({ shapes: [note({ fit: 'stretch' })] }));

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.fit']);
  });
});

describe('rejecting a board', () => {
  it('accepts a board with no issues', () => {
    expect(boardIssues(board())).toEqual([]);
  });

  it('names the field that failed', () => {
    const issues = boardIssues(
      board({ shapes: [shape({ opacity: 1.5 }), shape({ id: 'shape-2' })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.opacity']);
    expect(issues[0]?.message).toMatch(/1/);
  });

  it('names the kind when the vocabulary does not know it', () => {
    const issues = boardIssues(
      board({ shapes: [shape({ kind: 'squiggle' })] })
    );

    expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.kind']);
  });

  it('accepts every figure the grammar names, not just a rectangle', () => {
    const authored = [
      shape({ kind: 'hexagon' }),
      shape({ id: 'b', kind: 'cloud' }),
      shape({ id: 'c', kind: 'stadium' }),
    ];

    expect(boardIssues(board({ shapes: authored }))).toEqual([]);
    expect(parseBoard(board({ shapes: authored })).shapes).toEqual(authored);
  });

  it('names every missing part of a board', () => {
    const issues = boardIssues({ id: 'board-1' });

    expect(issues.map((issue) => issue.path).sort()).toEqual([
      'camera',
      'createdAt',
      'deck',
      'schemaVersion',
      'settings',
      'shapes',
      'title',
      'updatedAt',
    ]);
  });

  it('names the board itself when the input is not an object', () => {
    expect(boardIssues('not a board').map((issue) => issue.path)).toEqual([
      'board',
    ]);
  });

  it('rejects a shape stamped with a version this code does not know', () => {
    const issues = boardIssues(board({ schemaVersion: SCHEMA_VERSION + 1 }));

    expect(issues.map((issue) => issue.path)).toEqual(['schemaVersion']);
  });

  it('keeps an image payload once and the shape that names it', () => {
    const parsed = parseBoard(
      board({
        files: {
          hash: {
            bytes: 68,
            dataURL:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            mime: 'image/png',
          },
        },
        shapes: [shape({ fileId: 'hash', kind: 'image' })],
      })
    );

    expect(parsed.files.hash?.mime).toBe('image/png');
    expect(parsed.shapes[0]?.kind).toBe('image');
    expect(
      parsed.shapes[0]?.kind === 'image' ? parsed.shapes[0].fileId : null
    ).toBe('hash');
  });

  describe('a chart', () => {
    it('keeps the series, its categories, its colours and its kind', () => {
      const authored = chartShape({ series: [4, -2, 6, 0] });

      expect(parseBoard(board({ shapes: [authored] })).shapes[0]).toEqual(
        authored
      );
    });

    it('accepts every kind the chart vocabulary names', () => {
      const issues = boardIssues(
        board({
          shapes: CHART_KINDS.map((variant, index) =>
            chartShape({ id: `chart-${index}`, variant })
          ),
        })
      );

      expect(issues).toEqual([]);
    });

    it('rejects a kind it does not name', () => {
      const issues = boardIssues(
        board({ shapes: [chartShape({ variant: 'radar' })] })
      );

      expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.variant']);
    });

    it('needs at least one value, because a chart of nothing is not a chart', () => {
      const issues = boardIssues(
        board({ shapes: [chartShape({ series: [] })] })
      );

      expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.series']);
    });

    it('caps the series at the most values a box can paint', () => {
      const issues = boardIssues(
        board({
          shapes: [
            chartShape({
              series: Array.from({ length: MAX_CHART_VALUES + 1 }, () => 1),
            }),
          ],
        })
      );

      expect(issues.map((issue) => issue.path)).toEqual(['shapes.0.series']);
    });

    it('defaults the categories and the colours, so a hand-written chart is a kind and a series', () => {
      const [parsed] = parseBoard(
        board({
          shapes: [{ ...chartShape(), labels: undefined, palette: undefined }],
        })
      ).shapes;

      expect(parsed?.kind === 'chart' ? parsed.labels : null).toEqual([
        ...CHART_LABELS,
      ]);
      expect(parsed?.kind === 'chart' ? parsed.palette : null).toEqual([
        ...CHART_PALETTE,
      ]);
    });
  });

  it('throws a rejection whose message names what failed', () => {
    const invalid = board({
      shapes: [shape({ style: { fillStyle: 'plaid' } })],
    });

    expect(() => parseBoard(invalid)).toThrow(BoardRejection);
    expect(() => parseBoard(invalid)).toThrow(/shapes\.0\.style\.fillStyle/);
  });
});
