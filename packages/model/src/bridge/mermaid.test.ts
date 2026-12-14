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

describe('converting Mermaid', () => {
  it('converts the canonical sequence example line for line', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nAlice->>Bob: Hello Bob, how are you?\nBob-->>Alice: Fine, thanks!'
    );

    expect(converted?.familyLabel).toBe('Sequence diagram');
    expect(converted?.text).toBe(
      'sequence\nAlice -> Bob : Hello Bob, how are you?\nBob --> Alice : Fine, thanks!'
    );
    expect(converted?.diagnostics).toEqual([]);
  });

  it('turns participants and actors into declarations, aliases included', () => {
    expect(
      convertedText(
        'sequenceDiagram\nparticipant A as Alice\nactor B\nA->>B: hi'
      )
    ).toBe('sequence\nA = Alice\nB = B\nA -> B : hi');
  });

  it('keeps the rest of a label after its first colon', () => {
    expect(convertedText('sequenceDiagram\nA->>B: meet at 10:30')).toBe(
      'sequence\nA -> B : meet at 10:30'
    );
  });

  it('turns sequence fragments into brace blocks and drops what it cannot draw', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nactivate Alice\nnote over Alice: hi\nloop Daily\nAlice-xBob: nope\nAlice->>Bob: hello\nend'
    );

    expect(converted?.text).toBe(
      [
        'sequence',
        'activate Alice',
        'note over Alice: hi',
        'loop Daily {',
        '// mermaid-unsupported: Alice-xBob: nope',
        'Alice -> Bob : hello',
        '}',
      ].join('\n')
    );
    expect(
      converted?.diagnostics.map((diagnostic) => diagnostic.message)
    ).toEqual([
      'unsupported statement in Mermaid conversion: Alice-xBob: nope',
    ]);
    expect(
      converted?.diagnostics.map((diagnostic) => diagnostic.span.start.line)
    ).toEqual([5]);
    // A stray end still emits its brace; the native parser judges the nesting.
    expect(convertedText('sequenceDiagram\nend')).toBe('sequence\n}');
  });

  it('keeps fragment conditions on their braces, else and and alike', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nalt Balance ok\nA->>B: approve\nelse Balance low\nB->>A: reject\nend\npar Both\nA->>B: left\nand\nB->>A: right\nend\nopt Maybe\nA->>B: cached\nend\nbreak Timeout\nA->>B: stop\nend\nloop\nA->>B: again\nend'
    );

    expect(converted?.text).toBe(
      [
        'sequence',
        'alt Balance ok {',
        'A -> B : approve',
        '} else Balance low {',
        'B -> A : reject',
        '}',
        'par Both {',
        'A -> B : left',
        '} and {',
        'B -> A : right',
        '}',
        'opt Maybe {',
        'A -> B : cached',
        '}',
        'break Timeout {',
        'A -> B : stop',
        '}',
        'loop {',
        'A -> B : again',
        '}',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);
  });

  it('bakes autonumber into message labels, once per line, notes and blocks aside', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nAlice->>Bob: hello\nautonumber\nAlice->>Bob\nAlice->>Bob->>Carol: chain\nnote over Alice: hi\nactivate Bob\nloop Again\nBob->>Alice: inside\nend\nBob->>Alice: after\ndeactivate Bob'
    );

    expect(converted?.text).toBe(
      [
        'sequence',
        'Alice -> Bob : hello',
        '',
        'Alice -> Bob : 1.',
        'Alice -> Bob -> Carol : 2. chain',
        'note over Alice: hi',
        'activate Bob',
        'loop Again {',
        'Bob -> Alice : 3. inside',
        '}',
        'Bob -> Alice : 4. after',
        'deactivate Bob',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);
  });

  it('still drops boxes, lifecycles and rects whole with a warning each', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nbox Group\ncreate participant C\ndestroy A\nrect rgb(1,2,3)\nAlice->>Bob: hi'
    );

    expect(converted?.text).toContain('// mermaid-unsupported: box Group');
    expect(converted?.text).toContain(
      '// mermaid-unsupported: create participant C'
    );
    expect(converted?.diagnostics.map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: box Group',
      'unsupported statement in Mermaid conversion: create participant C',
      'unsupported statement in Mermaid conversion: destroy A',
      'unsupported statement in Mermaid conversion: rect rgb(1,2,3)',
    ]);
  });

  it('passes activations and notes through as written, commas and all', () => {
    const converted = convertMermaid(
      'sequenceDiagram\nAlice->>Bob: hello\nactivate Bob\nnote right of Bob: hi\nnote over Alice,Bob: both\nBob->>Alice: reply\ndeactivate Bob'
    );

    expect(converted?.text).toBe(
      [
        'sequence',
        'Alice -> Bob : hello',
        'activate Bob',
        'note right of Bob: hi',
        'note over Alice,Bob: both',
        'Bob -> Alice : reply',
        'deactivate Bob',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);
    expect(
      paintedOf(
        'sequenceDiagram\nAlice->>Bob: hello\nnote over Alice,Bob: both'
      )
    ).toContain('both');
  });

  it('paints a converted sequence with its header stamp', () => {
    const words = paintedOf('sequenceDiagram\nAlice->>Bob: hello');

    expect(words).toEqual(
      expect.arrayContaining(['Alice', 'Bob', 'hello', 'Sequence diagram'])
    );
  });

  it('converts a flowchart with shapes, labels, a subgraph and its direction', () => {
    const converted = convertMermaid(
      'flowchart TD\nA[Start] --> B{Ok?}\nB -- yes --> C\nsubgraph G [Group One]\nD --> E\nend'
    );

    expect(converted?.familyLabel).toBe('Flowchart');
    expect(converted?.text).toBe(
      [
        'flowchart',
        'A -> B',
        'B -> C : yes',
        'group Group One {',
        'D -> E',
        '}',
        'direction down',
        'A = Start',
        'B = Ok?',
      ].join('\n')
    );
    expect(converted?.diagnostics).toEqual([]);
  });

  it('paints appended declarations over the bare ids the edges carried', () => {
    const words = paintedOf('flowchart TD\nA[one] --> B[two]');

    expect(words).toEqual(expect.arrayContaining(['one', 'two', 'Flowchart']));
    expect(words).not.toContain('A');
    expect(words).not.toContain('B');
  });

  it('draws an open link headless, and a crossed link as a plain hop with a warning', () => {
    const { shapes } = mapSource(
      'flowchart TD\nA --- B\nC --x D',
      frameOf(),
      style,
      boardOf([]).shapes
    );
    const connectors = connectorsOf(shapes);

    expect(connectors).toHaveLength(2);
    expect(connectors[0]?.end).toBe('none');
    expect(connectors[1]).toMatchObject({ end: 'arrow', start: 'none' });
    expect(shapes.some((shape) => shape.text === 'C')).toBe(true);
    const converted = convertMermaid('flowchart TD\nC --x D');
    expect(converted?.text).toContain('C -> D');
    expect(converted?.diagnostics.map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: C --x D',
    ]);
  });

  it('keeps bound hops either side of a crossed or circled hop, warning once a line', () => {
    const chained = convertMermaid('flowchart TD\nA --> B --x C');
    expect(chained?.text).toContain('A -> B -> C');
    expect(chained?.diagnostics.map((d) => d.message)).toEqual([
      'unsupported statement in Mermaid conversion: A --> B --x C',
    ]);
    const { shapes } = mapSource(
      'flowchart TD\nA --> B --x C',
      frameOf(),
      style,
      boardOf([]).shapes
    );
    expect(connectorsOf(shapes)).toHaveLength(2);

    for (const source of ['flowchart TD\nA--x B', 'flowchart TD\nA --o B']) {
      const single = convertMermaid(source);
      expect(single?.text).toContain('A -> B');
      expect(single?.diagnostics).toHaveLength(1);
    }
  });

  it('spells a Mermaid solid bidirectional link with the solid native token', () => {
    expect(convertedText('flowchart TD\nA <--> B')).toContain('A <-> B');
    expect(convertedText('flowchart TD\nA <==> B')).toContain('A <-> B');
    const { shapes } = mapSource(
      'flowchart TD\nA <--> B',
      frameOf(),
      style,
      boardOf([]).shapes
    );
    const [connector] = connectorsOf(shapes);

    expect(connector).toMatchObject({
      end: 'arrow',
      start: 'arrow',
      style: { dash: 'solid' },
    });
  });

  it('converts pipe labels and strips a class token with one warning', () => {
    const converted = convertMermaid('flowchart LR\nA-->|go|B:::fancy');

    expect(converted?.text).toContain('A -> B : go');
    expect(converted?.diagnostics).toHaveLength(1);
    expect(converted?.diagnostics[0]?.message).toBe(
      'unsupported statement in Mermaid conversion: A-->|go|B:::fancy'
    );
  });

  it('drops styling lines whole with a warning each', () => {
    const converted = convertMermaid(
      'flowchart TD\nA-->B\nclassDef main fill:#f9f\nstyle A fill:#000'
    );

    expect(converted?.text).toContain(
      '// mermaid-unsupported: classDef main fill:#f9f'
    );
    expect(converted?.text).toContain(
      '// mermaid-unsupported: style A fill:#000'
    );
    expect(converted?.diagnostics).toHaveLength(2);
  });

  it('turns percent comments into comments and drops init directives', () => {
    const converted = convertMermaid(
      '%%{init: {"theme": "dark"}}%%\nsequenceDiagram\n%% a note\nAlice->>Bob: hi'
    );

    expect(converted?.text).toBe(
      '// mermaid-unsupported: %%{init: {"theme": "dark"}}%%\nsequence\n// a note\nAlice -> Bob : hi'
    );
    expect(converted?.diagnostics).toHaveLength(1);
  });

  it('emits a frontmatter title first and drops the fence without a warning', () => {
    const source =
      '---\ntitle: My Flow\nconfig:\n  theme: dark\n---\nflowchart LR\nA-->B';
    const converted = convertMermaid(source);

    expect(converted?.text.split('\n')[0]).toBe('title My Flow');
    expect(converted?.text).toContain('direction right');
    expect(converted?.diagnostics).toEqual([]);
    expect(paintedOf(source)).toContain('My Flow');
  });

  it('converts the canonical erDiagram, relations buffered after the blocks', () => {
    const source = [
      'erDiagram',
      'CUSTOMER ||--o{ ORDER : places',
      'ORDER ||--|{ LINE_ITEM : contains',
      'CUSTOMER {',
      '  string name PK',
      '  string email UK',
      '}',
      'ORDER {',
      '  int id pk',
      '  int customer_id fk',
      '}',
      'LINE_ITEM {',
      '  int id pk',
      '}',
    ].join('\n');
    const converted = convertMermaid(source);

    expect(converted?.familyLabel).toBe('ERD');
    expect(converted?.text).toBe(
      [
        'erd',
        'class CUSTOMER {',
        'name string pk',
        'email string',
        '}',
        'class ORDER {',
        'id int pk',
        'customer_id int fk',
        '}',
        'class LINE_ITEM {',
        'id int pk',
        '}',
        'CUSTOMER ||--o{ ORDER : places',
        'ORDER ||--|{ LINE_ITEM : contains',
      ].join('\n')
    );
    expect(converted?.diagnostics).toHaveLength(1);
    expect(converted?.diagnostics[0]?.message).toBe(
      'unsupported statement in Mermaid conversion: string email UK'
    );
    expect(converted?.diagnostics[0]?.span.start.line).toBe(6);

    const { shapes } = mapSource(source, frameOf(), style, boardOf([]).shapes);
    const [customer] = tablesOf(shapes);
    const connectors = connectorsOf(shapes);

    expect(customer?.rows).toEqual([
      ['CUSTOMER'],
      ['name: string (pk)'],
      ['email: string'],
    ]);
    expect(connectors[0]).toMatchObject({
      end: 'crow-many',
      start: 'crow-one',
      text: 'places',
    });
    expect(connectors[1]).toMatchObject({
      end: 'crow-one-or-many',
      start: 'crow-one',
      text: 'contains',
    });
    expect(paintedOf(source)).toEqual(
      expect.arrayContaining(['ERD', 'places', 'contains'])
    );
  });

  it('no longer refuses classDiagram or erDiagram, and stamps their titles', () => {
    expect(diagnoseSource('classDiagram\nclass A')).toEqual([]);
    expect(diagnoseSource('erDiagram\nCUSTOMER {\n  string name\n}')).toEqual(
      []
    );
    expect(paintedOf('classDiagram\nclass A')).toContain('Class diagram');
    expect(paintedOf('erDiagram\nCUSTOMER {\n  string name\n}')).toContain(
      'ERD'
    );
  });

  it('leaves bare native headers and refused families unconverted', () => {
    expect(convertMermaid('flowchart\nA -> B')).toBeNull();
    expect(convertMermaid('graph\nA -> B')).toBeNull();
    expect(convertMermaid('stateDiagram\nstate A')).toBeNull();
    expect(convertMermaid('sequence\nA -> B')).toBeNull();
  });
});
