import {
  type Board,
  HEADER_UNITS,
  type Measurer,
  type PaintContext,
  paintBoard,
  parseBoard,
  rowHeightsOf,
  SCHEMA_VERSION,
  type Shape,
  type TableShape,
  tableCellAt,
  tableCellBox,
  textOf,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const light: PaintContext = { theme: 'light' };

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

const table = (overrides: Partial<TableShape> = {}): TableShape => ({
  columns: 2,
  h: 120,
  headerRow: true,
  id: 'table-1',
  kind: 'data-table',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  rows: [
    ['Name', 'Role'],
    ['Ada', 'Engineer'],
  ],
  style,
  w: 240,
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
    title: 'Tables',
    updatedAt: 1_700_000_000_000,
  });

describe('painting a table', () => {
  it('gives the header row a taller share and marks it', () => {
    const paint = paintBoard(board([table()]), { ...light, measure: fake });
    const [node] = paint.children;

    expect(node?.paths).toContainEqual({
      d: 'M 0 0 L 240 0 L 240 66.667 L 0 66.667 Z',
      fill: 'rgba(25, 113, 194, 0.35)',
    });
    expect(node?.paths).toContainEqual({
      d: 'M 120 0 L 120 120',
      stroke: 'rgba(30, 30, 30, 0.25)',
      strokeWidth: 1,
    });
    expect(node?.paths).toContainEqual({
      d: 'M 0 66.667 L 240 66.667',
      stroke: 'rgba(30, 30, 30, 0.25)',
      strokeWidth: 1,
    });
  });

  it('bands an outline table at the band alpha over its empty body', () => {
    const shape = table({ style: { ...style, fillStyle: 'outline' } });
    const paint = paintBoard(board([shape]), { ...light, measure: fake });
    const [node] = paint.children;

    expect(node?.paths).toContainEqual({
      d: 'M 0 0 L 240 0 L 240 120 L 0 120 Z',
      fill: 'none',
      stroke: '#1e1e1e',
      strokeWidth: 2,
    });
    expect(node?.paths).toContainEqual({
      d: 'M 0 0 L 240 0 L 240 66.667 L 0 66.667 Z',
      fill: 'rgba(25, 113, 194, 0.35)',
    });
  });

  it('sets header words in ink on a tinted band and in paper on a saturated one', () => {
    const tinted = paintBoard(board([table()]), { ...light, measure: fake });
    const saturated = paintBoard(
      board([table({ style: { ...style, fillStyle: 'bold' } })]),
      { ...light, measure: fake }
    );

    expect(tinted.children[0]?.paths).toContainEqual({
      d: 'M 0 0 L 240 0 L 240 66.667 L 0 66.667 Z',
      fill: 'rgba(25, 113, 194, 0.35)',
    });
    expect(tinted.children[0]?.text?.[0]?.fill).toBe('#1e1e1e');
    expect(saturated.children[0]?.paths).toContainEqual({
      d: 'M 0 0 L 240 0 L 240 66.667 L 0 66.667 Z',
      fill: '#1971c2',
    });
    expect(saturated.children[0]?.text?.[0]?.fill).toBe('#ffffff');
    // A body cell keeps the ordinary ink under either band.
    expect(
      saturated.children[0]?.text?.find((line) =>
        line.runs.some((run) => run.text === 'Ada')
      )?.fill
    ).toBe('#1e1e1e');
  });

  it("wraps a cell's text exactly as a label in the same box", () => {
    const textStyle = { align: 'left', size: 16, valign: 'top' } as const;
    const words =
      'One two three four five six seven eight nine ten eleven twelve';
    const shape = table({
      columns: 1,
      h: 120,
      headerRow: false,
      rows: [[words]],
      textStyle,
      w: 200,
    });
    const painted = paintBoard(board([shape]), { ...light, measure: fake });
    const label: Shape = { ...shape, kind: 'text', text: words };

    expect(painted.children[0]?.text).toEqual(textOf(label, fake, '#1e1e1e'));
  });

  it('makes header cells bold so the first row reads as a heading', () => {
    const paint = paintBoard(board([table()]), { ...light, measure: fake });
    const header = paint.children[0]?.text?.[0];

    expect(header?.runs).toEqual([
      {
        bold: true,
        code: false,
        href: null,
        italic: false,
        text: 'Name',
      },
    ]);
  });

  it('paints a very long word hard-split across lines without throwing', () => {
    const word = 'Supercalifragilisticexpialidocious'.repeat(3);
    const painted = paintBoard(
      board([
        table({
          columns: 1,
          headerRow: false,
          rows: [[word]],
          w: 60,
        }),
      ]),
      { ...light, measure: fake }
    );
    const lines = painted.children[0]?.text ?? [];

    expect(lines[0]?.runs[0]?.text).toBe('Super');
    expect(lines.length).toBeGreaterThan(1);
    expect(
      lines.map((line) => line.runs.map((run) => run.text).join('')).join('')
    ).toBe(word);
  });

  it('paints only its authored box when the grid is empty', () => {
    const painted = paintBoard(board([table({ columns: 3, rows: [] })]), light);
    const [node] = painted.children;

    expect(node?.paths).toEqual([
      {
        d: 'M 0 0 L 240 0 L 240 120 L 0 120 Z',
        fill: 'rgba(25, 113, 194, 0.35)',
        stroke: '#1e1e1e',
        strokeWidth: 2,
      },
    ]);
    expect(node?.text).toBeUndefined();
  });

  it('scales every cell with the authored box, so a resize carries the grid', () => {
    const resized = table({ h: 225, w: 400 });

    expect(tableCellBox(resized, 1, 1)).toEqual({
      h: 100,
      w: 200,
      x: 200,
      y: 125,
    });
  });

  it('weights a header row at HEADER_UNITS shares against one per body row', () => {
    const headed = table({
      columns: 1,
      h: 425,
      rows: [['H'], ['a'], ['b'], ['c']],
    });
    const plain = table({
      columns: 1,
      h: 120,
      headerRow: false,
      rows: [['a'], ['b']],
    });

    expect(HEADER_UNITS).toBe(1.25);
    expect(rowHeightsOf(headed)).toEqual([125, 100, 100, 100]);
    expect(rowHeightsOf(plain)).toEqual([60, 60]);
  });

  it('places cells by cumulative heights, and a point lands back on its cell', () => {
    const headed = table({
      columns: 2,
      h: 425,
      rows: [
        ['H1', 'H2'],
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
      ],
    });

    expect(tableCellBox(headed, 0, 0)).toEqual({
      h: 125,
      w: 120,
      x: 0,
      y: 0,
    });
    expect(tableCellBox(headed, 2, 1)).toEqual({
      h: 100,
      w: 120,
      x: 120,
      y: 225,
    });
    // Inside the tall header, below where an even split would end it.
    expect(tableCellAt(headed, { x: 10, y: 110 })).toEqual({
      column: 0,
      row: 0,
    });
    expect(tableCellAt(headed, { x: 10, y: 130 })).toEqual({
      column: 0,
      row: 1,
    });
    for (let row = 0; row < headed.rows.length; row += 1) {
      for (let column = 0; column < headed.columns; column += 1) {
        const box = tableCellBox(headed, row, column);

        expect(
          tableCellAt(headed, { x: box.x + box.w / 2, y: box.y + box.h / 2 })
        ).toEqual({ column, row });
      }
    }
  });

  it('centres a header over the table while body words keep the table style', () => {
    const entity = table({
      columns: 1,
      rows: [['Name'], ['Ada']],
      textStyle: { align: 'left', size: 16, valign: 'middle' },
    });
    const paint = paintBoard(board([entity]), { ...light, measure: fake });
    const [header, body] = paint.children[0]?.text ?? [];

    expect(header).toMatchObject({ align: 'center', x: 120 });
    expect(body).toMatchObject({ align: 'left', x: 8 });
  });

  it('keeps a manual table body centred, as its default style asks', () => {
    const paint = paintBoard(board([table()]), { ...light, measure: fake });
    const body = paint.children[0]?.text?.find((line) =>
      line.runs.some((run) => run.text === 'Ada')
    );

    expect(body).toMatchObject({ align: 'center', x: 60 });
  });
});
