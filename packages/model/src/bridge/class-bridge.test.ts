import {
  type Board,
  type ConnectorShape,
  type FrameShape,
  type GroupShape,
  type Measurer,
  mapSource,
  type Paint,
  paintBoard,
  parseBoard,
  SCHEMA_VERSION,
  type Shape,
  type TableShape,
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

/** The shapes a class source stamps inside the fixture frame. */
const mapped = (source: string): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes).shapes;

/** The shapes a class source stamps when a measurer sizes its tables. */
const mappedMeasured = (source: string): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes, { measure: fake }).shapes;

/** The entity tables a mapped source stamped, in stamp order. */
const tablesOf = (shapes: readonly Shape[]): TableShape[] =>
  shapes.filter((shape): shape is TableShape => shape.kind === 'data-table');

/** The connectors a mapped source stamped, in stamp order. */
const connectorsOf = (shapes: readonly Shape[]): ConnectorShape[] =>
  shapes.filter((shape): shape is ConnectorShape => shape.kind === 'connector');

/** Every run of text a paint tree draws, in paint order. */
const paintedWords = (paint: Paint): string[] => [
  ...(paint.text ?? []).flatMap((line) => line.runs.map((run) => run.text)),
  ...paint.children.flatMap(paintedWords),
];

const USERS = [
  'erd',
  'class Users [red] {',
  '  id int pk',
  '  +name string',
  '  #email string fk',
  '  --',
  '  +greet() string',
  '}',
  'class Posts {',
  '  id int pk',
  '  user_id int fk',
  '}',
].join('\n');

describe('mapping a class source onto a frame', () => {
  it('stamps each entity as a one-column table: header, fields, divider, methods', () => {
    const [users, posts] = tablesOf(mapped(USERS));

    expect(users).toMatchObject({
      columns: 1,
      headerRow: true,
      kind: 'data-table',
      parentId: 'frame-1',
      style: { fill: 'red', fillStyle: 'outline' },
      textStyle: { align: 'left', size: 16, valign: 'middle' },
    });
    expect(users?.rows).toEqual([
      ['Users'],
      ['id: int (pk)'],
      ['+name: string'],
      ['#email: string (fk)'],
      ['---'],
      ['+greet(): string'],
    ]);
    expect(posts?.rows).toEqual([
      ['Posts'],
      ['id: int (pk)'],
      ['user_id: int (fk)'],
    ]);
    // The authored colour rides over the frame style; the other keeps it.
    // Both wear an outline body, so only the header band carries the colour.
    expect(posts?.style.fill).toBe('blue');
    expect(posts?.style.fillStyle).toBe('outline');
  });

  it('sizes each table for its rows, so unequal entities take unequal room', () => {
    const [users, posts] = tablesOf(mapped(USERS));

    // Six rows at 32 a row clears the 100 minimum; three rows does not.
    expect(users).toMatchObject({ h: 192, w: 240 });
    expect(posts).toMatchObject({ h: 100, w: 240 });
  });

  it('widens a measured table past the minimum for a long field, never past the cap', () => {
    const source = [
      'erd',
      'class Wrapped {',
      '  aVeryLongFieldNameThatExceedsTheWidestTableWidthByFar string',
      '}',
      'class Short {',
      '  id int pk',
      '}',
    ].join('\n');
    const [wrapped, short] = tablesOf(mappedMeasured(source));

    expect(wrapped?.w).toBe(480);
    expect(short).toMatchObject({ w: 240 });
  });

  it('grows a measured table for a field that wraps, and keeps the legacy box unmeasured', () => {
    const source = [
      'erd',
      'class Wrapped {',
      '  aVeryLongFieldNameThatExceedsTheWidestTableWidthByFar string',
      '}',
      'class Short {',
      '  id int pk',
      '}',
    ].join('\n');
    const [wrapped, short] = tablesOf(mappedMeasured(source));
    const [legacyWrapped, legacyShort] = tablesOf(mapped(source));

    // Header 40 plus one wrapped body row of two lines: 2 * 21 + 16.
    expect(wrapped?.h).toBe(98);
    expect(short?.h).toBeGreaterThan(40);
    expect(wrapped?.h).toBeGreaterThan(short?.h ?? 0);
    expect(legacyWrapped).toMatchObject({ h: 100, w: 240 });
    expect(legacyShort).toMatchObject({ h: 100, w: 240 });
  });

  it('paints the header and every cell the table holds', () => {
    const shapes = mapped(USERS);
    const painted = paintedWords(
      paintBoard(board(shapes), { measure: fake, theme: 'light' })
    ).join(' ');

    expect(painted).toContain('Users');
    expect(painted).toContain('id: int (pk)');
    expect(painted).toContain('+name: string');
    expect(painted).toContain('---');
    expect(painted).toContain('+greet(): string');
    expect(painted).toContain('ERD');
  });

  it('draws crowfoot heads at both ends, solid despite the token dash', () => {
    const shapes = mapped(`${USERS}\nUsers }o--|| Posts : writes`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'crow-one',
      start: 'crow-many',
      style: { dash: 'solid' },
      text: 'writes',
    });
  });

  it('draws the remaining crowfoot cards at their own ends', () => {
    const shapes = mapped(`${USERS}\nUsers |o--o| Posts`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'crow-zero-or-one',
      start: 'crow-zero-or-one',
    });
    expect(connector?.text).toBeUndefined();
  });

  it('dashes a non-identifying relation, and draws it without heads', () => {
    const shapes = mapped(`${USERS}\nUsers .. Posts`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'none',
      start: 'none',
      style: { dash: 'dashed' },
    });
  });

  it('draws a cardinality relation with crowfoot heads at both ends and no centre text', () => {
    const shapes = mapped(`${USERS}\nUsers 1:N Posts`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'crow-one-or-many',
      start: 'crow-one',
      style: { dash: 'solid' },
    });
    expect(connector?.text).toBeUndefined();
  });

  it('keeps the written direction of the cards, centre text only from the label', () => {
    const shapes = mapped(`${USERS}\nUsers N:1 Posts: places`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'crow-one',
      start: 'crow-one-or-many',
      text: 'places',
    });
  });

  it('draws dotted crowfoot dashed with the same heads as its solid twin', () => {
    const shapes = mapped(`${USERS}\nUsers ||..o{ Posts`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'crow-many',
      start: 'crow-one',
      style: { dash: 'dashed' },
    });
  });

  it('reaches the dependency arrow the longest-first scan unshadows', () => {
    const shapes = mapped(`${USERS}\nUsers ..> Posts`);
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'arrow',
      start: 'none',
      style: { dash: 'dashed' },
    });
  });

  it('lays entities down when the source asks for direction: down', () => {
    const shapes = mapped(
      [
        'erd',
        'direction: down',
        'class Users {',
        '  id int pk',
        '}',
        'class Posts {',
        '  id int pk',
        '}',
        'Users 1:N Posts',
      ].join('\n')
    );
    const [users, posts] = tablesOf(shapes);

    expect(posts?.y).toBeGreaterThan(users?.y ?? 0);
  });

  it('draws UML kinds with their head at the end, a dependency dashed with an arrow', () => {
    const shapes = mapped(
      [
        'class',
        'class Parent {}',
        'class Child {}',
        'class Owner {}',
        'class Part {}',
        'class Used {}',
        'Child <|-- Parent',
        'Owner *-- Part',
        'Owner o-- Used',
        'Owner <.. Used',
        'Owner -- Part : owns',
      ].join('\n')
    );
    const connectors = connectorsOf(shapes);

    expect(connectors[0]).toMatchObject({
      end: 'uml-generalization',
      start: 'none',
      style: { dash: 'solid' },
    });
    expect(connectors[1]).toMatchObject({
      end: 'uml-composition',
      start: 'none',
      style: { dash: 'solid' },
    });
    expect(connectors[2]).toMatchObject({
      end: 'uml-aggregation',
      start: 'none',
      style: { dash: 'solid' },
    });
    expect(connectors[3]).toMatchObject({
      end: 'arrow',
      start: 'none',
      style: { dash: 'dashed' },
    });
    expect(connectors[4]).toMatchObject({
      end: 'none',
      start: 'none',
      style: { dash: 'solid' },
      text: 'owns',
    });
  });

  it('binds each connector to the tables its relation joins', () => {
    const shapes = mapped(`${USERS}\nUsers }o--|| Posts`);
    const [users, posts] = tablesOf(shapes);
    const [connector] = connectorsOf(shapes);

    expect(connector?.from).toEqual({ kind: 'bound', shapeId: users?.id });
    expect(connector?.to).toEqual({ kind: 'bound', shapeId: posts?.id });
    expect(connector?.parentId).toBe('frame-1');
  });

  it('stamps a source group around its entities', () => {
    const shapes = mapped(
      ['class', 'group Core {', 'class Users {', '  id int pk', '}', '}'].join(
        '\n'
      )
    );
    const group = shapes.find(
      (shape): shape is GroupShape => shape.kind === 'group'
    );
    const [users] = tablesOf(shapes);

    expect(group).toMatchObject({ parentId: 'frame-1', text: 'Core' });
    expect(users?.parentId).toBe(group?.id);
  });

  it('stamps the ERD title last, and an authored title in its place', () => {
    const erd = mapped(USERS);
    const titled = mapped(
      `erd\ntitle Library\n${USERS.split('\n').slice(1).join('\n')}`
    );

    expect(erd.at(-1)).toMatchObject({
      kind: 'text',
      opacity: 0.55,
      text: 'ERD',
      textStyle: { align: 'left', size: 12, valign: 'top' },
    });
    expect(titled.at(-1)).toMatchObject({
      kind: 'text',
      opacity: 0.55,
      text: 'Library',
      textStyle: { align: 'left', size: 12, valign: 'top' },
    });
    // The title strip pushes the tables down to clear it.
    expect(tablesOf(erd)[0]?.y).toBe(164);
  });
});
