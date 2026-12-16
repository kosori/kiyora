import {
  type ConnectorShape,
  convertMermaid,
  diagnoseSource,
  type FrameShape,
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

const style = {
  corner: 'sharp',
  dash: 'solid',
  fill: 'blue',
  fillStyle: 'pastel',
  stroke: 'ink',
  strokeWidth: 2,
} as const;

/** A deterministic measurer: every character is half the run's size wide. */
const fake: Measurer = (run) => run.text.length * run.size * 0.5;

/** A plain frame to stamp into, parsed so the fixture cannot drift from the schema. */
const frameOf = (): FrameShape => {
  const [frame] = parseBoard({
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

  if (frame?.kind !== 'frame') {
    throw new Error('the fixture is not a frame');
  }

  return frame;
};

/** The board a mapping stamps into, frame first. */
const boardOf = (shapes: readonly Shape[]) =>
  parseBoard({
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: 1_700_000_000_000,
    deck: [],
    id: 'board-1',
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'light' },
    shapes: [frameOf(), ...shapes],
    title: 'Source',
    updatedAt: 1_700_000_000_000,
  });

/** Every run of text a paint tree draws, in paint order. */
const paintedWords = (paint: Paint): string[] => [
  ...(paint.text ?? []).flatMap((line) => line.runs.map((run) => run.text)),
  ...paint.children.flatMap(paintedWords),
];

/** The words a Mermaid source paints through the whole bridge. */
const paintedOf = (source: string): string[] => {
  const { shapes } = mapSource(source, frameOf(), style, boardOf([]).shapes);

  return paintedWords(
    paintBoard(boardOf(shapes), { measure: fake, theme: 'light' })
  );
};

/** The converted text a source earns, or the failure when it earns none. */
const convertedText = (source: string): string =>
  convertMermaid(source)?.text ?? 'not converted';

/** The data-tables a mapped source stamped, in stamp order. */
const tablesOf = (shapes: readonly Shape[]): TableShape[] =>
  shapes.filter((shape): shape is TableShape => shape.kind === 'data-table');

/** The connectors a mapped source stamped, in stamp order. */
const connectorsOf = (shapes: readonly Shape[]): ConnectorShape[] =>
  shapes.filter((shape): shape is ConnectorShape => shape.kind === 'connector');

describe('converting Mermaid classDiagrams', () => {
  it('converts the colon-form sample, synthesizing relation-only classes', () => {
    const source = [
      'classDiagram',
      'Animal : +int age',
      'Animal : +String name',
      'Animal --> Duck',
      'BankAccount "1" --> "*" AccountHolder : holds',
    ].join('\n');
    const converted = convertMermaid(source);

    expect(converted?.text).toBe(
      [
        'class',
        'class Animal {',
        '+age int',
        '+name String',
        '}',
        'class Duck {}',
        'class BankAccount {}',
        'class AccountHolder {}',
        'Animal -- Duck',
        'BankAccount ||--o{ AccountHolder : holds',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);

    const { shapes } = mapSource(source, frameOf(), style, boardOf([]).shapes);
    const [animal] = tablesOf(shapes);

    expect(animal?.rows).toEqual([
      ['Animal'],
      ['+age: int'],
      ['+name: String'],
    ]);
    expect(connectorsOf(shapes)[1]).toMatchObject({
      end: 'crow-many',
      start: 'crow-one',
      text: 'holds',
    });
    expect(paintedOf(source)).toEqual(
      expect.arrayContaining(['+age: int', 'AccountHolder', 'holds'])
    );
  });

  it('merges colon members into a block declared between them, once', () => {
    const source = [
      'classDiagram',
      'Animal : +int age',
      'class Animal {',
      '  +bool alive',
      '}',
      'Animal : +run() void',
      'Animal : +String name',
    ].join('\n');

    expect(convertedText(source)).toBe(
      [
        'class',
        'class Animal {',
        '+age int',
        '+alive bool',
        '+name String',
        '--',
        '+run() void',
        '}',
      ].join('\n')
    );
    const [animal] = tablesOf(
      mapSource(source, frameOf(), style, boardOf([]).shapes).shapes
    );
    expect(animal?.rows).toEqual(expect.arrayContaining([['+run(): void']]));
  });

  it('reads a quoted cardinality written against its class name', () => {
    const source = 'classDiagram\nBankAccount"1" --> "*" AccountHolder : holds';
    const converted = convertMermaid(source);

    expect(converted?.text).toBe(
      [
        'class',
        'class BankAccount {}',
        'class AccountHolder {}',
        'BankAccount ||--o{ AccountHolder : holds',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);
  });

  it('converts the canonical classDiagram, methods behind the divider', () => {
    const source = [
      'classDiagram',
      'direction LR',
      'namespace Shop {',
      'class Order {',
      '  <<Interface>>',
      '  +String id',
      '  -int total',
      '  +total() money',
      '  +pay() void',
      '}',
      'class Customer {',
      '  +String name',
      '}',
      '}',
      'class Shipment {',
      '}',
      'Order "1" --> "*" Shipment : contains',
      'Customer --> Order : places',
      'Order <|-- BigOrder',
    ].join('\n');
    const converted = convertMermaid(source);

    expect(converted?.familyLabel).toBe('Class diagram');
    expect(converted?.text).toBe(
      [
        'class',
        'direction right',
        'group Shop {',
        'class Order {',
        '// mermaid-unsupported: <<Interface>>',
        '+id String',
        '-total int',
        '--',
        '+total() money',
        '+pay() void',
        '}',
        'class Customer {',
        '+name String',
        '}',
        '}',
        'class Shipment {}',
        'class BigOrder {}',
        'Order ||--o{ Shipment : contains',
        'Customer -- Order : places',
        'Order <|-- BigOrder',
      ].join('\n')
    );
    expect(converted?.diagnostics.map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: <<Interface>>',
    ]);
    expect(converted?.diagnostics[0]?.span.start.line).toBe(5);

    const { shapes } = mapSource(source, frameOf(), style, boardOf([]).shapes);
    const [order] = tablesOf(shapes);
    const connectors = connectorsOf(shapes);

    expect(order?.rows).toEqual([
      ['Order'],
      ['+id: String'],
      ['-total: int'],
      ['---'],
      ['+total(): money'],
      ['+pay(): void'],
    ]);
    // Quoted cards become the crowfoot token for the pair, a plain arrow
    // the headless association, and the UML form passes through.
    expect(connectors[0]).toMatchObject({
      end: 'crow-many',
      start: 'crow-one',
      text: 'contains',
    });
    expect(connectors[1]).toMatchObject({
      end: 'none',
      start: 'none',
      text: 'places',
    });
    expect(connectors[2]).toMatchObject({ end: 'uml-generalization' });
    expect(paintedOf(source)).toEqual(
      expect.arrayContaining(['Class diagram', 'Shop', '+total(): money'])
    );
  });

  it('turns bare and inline declarations into empty blocks, dotted cards included', () => {
    const source =
      'classDiagram\nclass A\nclass B {}\nclass C <<Interface>>\nA "0..1" ..> "1..*" B : dotted';
    const converted = convertMermaid(source);

    expect(converted?.text).toBe(
      'class\nclass A {}\nclass B {}\nclass C {}\nA |o..|{ B : dotted'
    );
    expect(converted?.diagnostics.map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: class C <<Interface>>',
    ]);
    expect(diagnoseSource(source).map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: class C <<Interface>>',
    ]);
  });

  it('declares relation-only endpoints as empty blocks so their tables appear', () => {
    const source =
      'erDiagram\nCUSTOMER ||--o{ ORDER : places\nCUSTOMER {\n  string name\n}';

    expect(convertedText(source)).toBe(
      [
        'erd',
        'class CUSTOMER {',
        'name string',
        '}',
        'class ORDER {}',
        'CUSTOMER ||--o{ ORDER : places',
      ].join('\n')
    );
    expect(paintedOf(source)).toEqual(
      expect.arrayContaining(['CUSTOMER', 'ORDER', 'places', 'ERD'])
    );
  });

  it('drops class styling lines with a warning each', () => {
    const converted = convertMermaid(
      'classDiagram\nclass A {}\nclassDef hot fill:#f00\nstyle A fill:#00f'
    );

    expect(converted?.text).toContain(
      '// mermaid-unsupported: classDef hot fill:#f00'
    );
    expect(converted?.text).toContain(
      '// mermaid-unsupported: style A fill:#00f'
    );
    expect(converted?.diagnostics).toHaveLength(2);
  });
});
