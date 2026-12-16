import { readFileSync } from 'node:fs';
import {
  diagnoseSource,
  type FrameShape,
  mapSource,
  parseBoard,
  SCHEMA_VERSION,
  type Shape,
} from '@kiyora/model';
import { ICONS } from '@kiyora/model/icons';
import { describe, expect, it } from 'vitest';
import { DATASET_ICON_NAMES, ICON_ALIASES } from './vocabulary';

const styleOf = {
  corner: 'sharp',
  dash: 'solid',
  fill: 'blue',
  fillStyle: 'pastel',
  stroke: 'ink',
  strokeWidth: 2,
} as const;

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
        style: styleOf,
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

/** The messages a source earns, in the order it earns them. */
const messagesOf = (source: string): string[] =>
  diagnoseSource(source).map((diagnostic) => diagnostic.message);

/** Whether a source stamps any shapes through the bridge. */
const stamps = (source: string): boolean =>
  mapSource(source, frameOf(), styleOf, []).shapes.length > 0;

describe('diagnosing a source', () => {
  it('leaves a plain node name clean, however mouldable', () => {
    expect(diagnoseSource('Cache')).toEqual([]);
    expect(messagesOf('Cache')).not.toContain(
      expect.stringContaining('did you mean')
    );
  });

  it('warns on a first word that almost names a family, and says it was drawn as a node', () => {
    const [diagnostic] = diagnoseSource('sequenc\nA -> B');

    expect(diagnostic?.code).toBe('unsupported-family');
    expect(diagnostic?.severity).toBe('warning');
    expect(diagnostic?.message).toBe(
      'unknown family "sequenc" — did you mean sequence? It is drawn as a node.'
    );
    expect(diagnostic?.span.start).toEqual({ column: 1, line: 1 });
    // A warning is not a refusal: the node it became still stamps.
    expect(stamps('sequenc\nA -> B')).toBe(true);
  });

  it('draws class and mindmap sources instead of refusing them', () => {
    const classSource = 'class\nclass Users {\n  id int pk\n}';
    const mindmapSource = 'mindmap\n- Root';

    expect(messagesOf(classSource)).not.toContain(
      "Class diagrams aren't drawn yet"
    );
    expect(messagesOf(mindmapSource)).not.toContain(
      "Mindmap diagrams aren't drawn yet"
    );
    expect(diagnoseSource(classSource)).toEqual([]);
    expect(diagnoseSource(mindmapSource)).toEqual([]);
    expect(stamps(classSource)).toBe(true);
    expect(stamps(mindmapSource)).toBe(true);
    // The ERD header routes to the same class bridge.
    expect(stamps('erd\nclass Users {\n  id int pk\n}')).toBe(true);
  });

  it('warns once per mindmap subtree past six levels, and the rest still stamps', () => {
    const source = [
      'mindmap',
      'root Main',
      '- A',
      '  - B',
      '    - C',
      '      - D',
      '        - E',
      '          - F',
      '            - G',
    ].join('\n');
    const diagnostics = diagnoseSource(source);

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "mindmap levels beyond 6 aren't drawn",
    ]);
    expect(diagnostics[0]?.code).toBe('attribute-ignored');
    expect(diagnostics[0]?.severity).toBe('warning');
    expect(diagnostics[0]?.span.start.line).toBe(9);
    expect(stamps(source)).toBe(true);
  });

  it('draws a sequence source instead of refusing it', () => {
    expect(messagesOf('sequence\nA -> B')).not.toContain(
      "Sequence diagrams aren't drawn yet"
    );
    expect(diagnoseSource('sequence\nA -> B')).toEqual([]);
    expect(stamps('sequence\nA -> B')).toBe(true);
  });

  it('warns on a braceless block opener and a bare end from the parser, and the rest still stamps', () => {
    const source =
      'sequence\nactivate Alice\nnote over Alice: hi\nloop Daily\nAlice -> Bob: hello\nend';
    const diagnostics = diagnoseSource(source);

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      '"loop Daily" opens no block',
      '"end" without a block',
    ]);
    expect(
      diagnostics.every(
        (diagnostic) =>
          diagnostic.code === 'unmatched-block' &&
          diagnostic.severity === 'warning'
      )
    ).toBe(true);
    expect(diagnostics.map((diagnostic) => diagnostic.span.start.line)).toEqual(
      [4, 6]
    );
    expect(stamps(source)).toBe(true);
  });

  it('leaves matched activations and notes clean, and still warns on boxes', () => {
    const drawn =
      'sequence\nAlice -> Bob: hello\nactivate Bob\nnote right of Bob: hi\nBob -> Alice: reply\ndeactivate Bob\nBob -> Bob: self';

    expect(diagnoseSource(drawn)).toEqual([]);
    expect(messagesOf('sequence\nbox Group\nAlice -> Bob')).toContain(
      "box isn't drawn yet"
    );
    expect(messagesOf('sequence\nautonumber\nAlice -> Bob')).toContain(
      "autonumber isn't drawn yet"
    );
  });

  it('leaves a class source under an authored title clean', () => {
    const source = 'title Flow\nclass\nclass Users {\n  id int pk\n}';

    expect(diagnoseSource(source)).toEqual([]);
    expect(stamps(source)).toBe(true);
  });

  it('refuses a standalone or unsupported family with one diagnostic only', () => {
    for (const family of ['chart', 'gantt', 'wireframe']) {
      const diagnostics = diagnoseSource(`${family}\nBox`);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.code).toBe('unsupported-family');
      expect(diagnostics[0]?.severity).toBe('error');
      expect(diagnostics[0]?.message).toBe(`unsupported family "${family}"`);
      expect(diagnostics[0]?.span.start.line).toBe(1);
      expect(stamps(`${family}\nBox`)).toBe(false);
    }
  });

  it('refuses unsupported headers by first token, bare or with trailing args, with one diagnostic', () => {
    const mermaid = [
      'stateDiagram',
      'stateDiagram-v2',
      'gitGraph',
      'pie',
      'journey',
      'quadrantChart',
      'requirementDiagram',
      'xychart-beta',
      'sankey-beta',
      'packet-beta',
      'packet',
      'block-beta',
      'architecture-beta',
      'swimlane-beta',
      'treeView-beta',
      'venn-beta',
      'zenuml',
      'C4Context',
    ];
    const native = [
      'gantt',
      'gitgraph',
      'sankey',
      'infographic',
      'wireframe',
      'timeline',
      'venn',
      'matrix',
      'cycle',
      'funnel',
      'pyramid',
    ];
    const cases = [
      ...mermaid.flatMap((header) => [
        {
          first: header,
          message: `Mermaid ${header} diagrams aren't supported yet`,
        },
        {
          first: `${header} extra`,
          message: `Mermaid ${header} diagrams aren't supported yet`,
        },
      ]),
      ...native.flatMap((word) => [
        { first: word, message: `unsupported family "${word}"` },
        { first: `${word} extra`, message: `unsupported family "${word}"` },
      ]),
      { first: 'chart', message: 'unsupported family "chart"' },
      { first: 'chart bar', message: 'unsupported family "chart"' },
      { first: 'chart pie', message: 'unsupported family "chart"' },
    ];

    for (const { first, message } of cases) {
      const diagnostics = diagnoseSource(`${first}\nBox`);
      const [token0 = ''] = first.split(/\s+/);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.code).toBe('unsupported-family');
      expect(diagnostics[0]?.severity).toBe('error');
      expect(diagnostics[0]?.message).toBe(message);
      expect(diagnostics[0]?.span.start).toEqual({ column: 1, line: 1 });
      expect(diagnostics[0]?.span.end.column).toBe(token0.length);
      expect(stamps(`${first}\nBox`)).toBe(false);
    }
  });

  it('draws a capitalised Timeline and refusal words in declarations as a graph', () => {
    for (const source of [
      'Timeline\nA -> B',
      'chart = Revenue\nchart -> db',
      'pie-chart = X\npie-chart -> db',
      'venn -> db',
      'timeline = X\ntimeline -> db',
    ]) {
      expect(
        diagnoseSource(source).filter(
          (diagnostic) =>
            diagnostic.code === 'unsupported-family' &&
            diagnostic.severity === 'error'
        )
      ).toEqual([]);
      expect(stamps(source)).toBe(true);
    }
    expect(diagnoseSource('Timeline\nA -> B')).toEqual([]);
  });

  it('converts a Mermaid sequence instead of refusing it', () => {
    expect(diagnoseSource('sequenceDiagram\nA->>B')).toEqual([]);
    expect(stamps('sequenceDiagram\nA->>B')).toBe(true);
  });

  it('converts graph and flowchart with a Mermaid direction, never bare ones', () => {
    expect(diagnoseSource('graph TD\nA-->B')).toEqual([]);
    expect(diagnoseSource('flowchart LR\nA-->B')).toEqual([]);
    expect(stamps('graph TD\nA-->B')).toBe(true);
    expect(stamps('flowchart LR\nA-->B')).toBe(true);
    // Bare, both words are native Kiyora headers.
    expect(diagnoseSource('flowchart\nA -> B')).toEqual([]);
    expect(diagnoseSource('graph\nA -> B')).toEqual([]);
    expect(stamps('flowchart\nA -> B')).toBe(true);
  });

  it('converts a Mermaid classDiagram and erDiagram instead of refusing them', () => {
    expect(diagnoseSource('classDiagram\nclass Users')).toEqual([]);
    expect(diagnoseSource('erDiagram\nCUSTOMER {\n  string name\n}')).toEqual(
      []
    );
    expect(stamps('classDiagram\nclass Users')).toBe(true);
    expect(stamps('erDiagram\nCUSTOMER {\n  string name\n}')).toBe(true);
  });

  it('still refuses the Mermaid headers the converter does not cover', () => {
    const diagnostics = diagnoseSource('stateDiagram\nstate Users');

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toBe(
      "Mermaid stateDiagram diagrams aren't supported yet"
    );
    expect(stamps('stateDiagram\nstate Users')).toBe(false);
  });

  it('sorts diagnostics by span, parser and synthesized together', () => {
    const diagnostics = diagnoseSource('sequenc\n->');

    expect(diagnostics.map((diagnostic) => diagnostic.span.start.line)).toEqual(
      [1, 2]
    );
    expect(diagnostics[0]?.severity).toBe('warning');
    expect(diagnostics[1]?.severity).toBe('error');
    expect(diagnostics[1]?.message).toBe('edge needs both ends');
  });

  it('warns once per undrawn node field, and the node still stamps', () => {
    const source = 'Box [icon: star, labelColor: red, width: 5]';
    const diagnostics = diagnoseSource(source);

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "icon isn't drawn yet",
      "labelColor isn't drawn yet",
      "width isn't drawn yet",
    ]);
    expect(
      diagnostics.every(
        (diagnostic) =>
          diagnostic.code === 'attribute-ignored' &&
          diagnostic.severity === 'warning'
      )
    ).toBe(true);
    expect(stamps(source)).toBe(true);
  });

  it('warns only for icons on the showcase fixture', () => {
    const showcase = readFileSync(
      new URL('../../../dsl/test/fixtures/showcase.kira', import.meta.url),
      'utf8'
    );
    const diagnostics = diagnoseSource(showcase);

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "icons isn't drawn yet",
    ]);
    expect(diagnostics[0]?.span.start.line).toBe(4);
  });

  it('warns for undrawn diagram, group and edge fields', () => {
    const source =
      'kanban\nicons: badge\ngroup Web [icon: star] {\n  A\n}\nA -> B [flow, width: 3]';

    expect(messagesOf(source)).toEqual(
      expect.arrayContaining([
        "kanban isn't drawn yet",
        "icons isn't drawn yet",
        "icon isn't drawn yet",
        "flow isn't drawn yet",
        "width isn't drawn yet",
      ])
    );
  });

  it('leaves a clean org chart alone, and warns only on an edge that overrides its heads', () => {
    expect(diagnoseSource('orgchart\nBoss -> Worker')).toEqual([]);

    const namedHead = diagnoseSource('orgchart\nBoss -> Worker [head: arrow]');
    const pair = diagnoseSource('orgchart\nBoss <-> Worker');

    for (const diagnostics of [namedHead, pair]) {
      expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
        "head isn't drawn in org charts",
      ]);
      expect(diagnostics[0]?.code).toBe('attribute-ignored');
      expect(diagnostics[0]?.severity).toBe('warning');
      expect(diagnostics[0]?.span.start.line).toBe(2);
    }
    expect(stamps('orgchart\nBoss -> Worker [head: arrow]')).toBe(true);
  });

  it('warns about undrawn bpmn swimlanes only without a lane group', () => {
    const bare = 'bpmn\nA -> B';
    const grouped = 'bpmn\ngroup Lane {\n  A\n}\nA -> B';

    expect(messagesOf(bare)).toContain("swimlanes isn't drawn yet");
    expect(stamps(bare)).toBe(true);
    expect(messagesOf(grouped)).not.toContain("swimlanes isn't drawn yet");
    expect(stamps(grouped)).toBe(true);
  });

  it('leaves a clean graph with no undrawn warnings', () => {
    expect(diagnoseSource('title Flow\nA --> B [red]')).toEqual([]);
  });

  it('keeps parser warnings on a graph that still stamps', () => {
    expect(messagesOf('Box [wobble]')).toEqual([
      expect.stringContaining('unknown attribute "wobble"'),
    ]);
    expect(stamps('Box [wobble]')).toBe(true);
  });
});

describe('badge stamping and its warnings', () => {
  /** The shape a source stamps carrying `text`, from the bridge alone. */
  const stampedNamed = (source: string, text: string): Shape => {
    const shape = mapSource(source, frameOf(), styleOf, []).shapes.find(
      (one) => one.text === text
    );
    if (shape === undefined) {
      throw new Error(`the source stamped no shape named ${text}`);
    }

    return shape;
  };

  it('stamps a hanging badge for a resolved icon word, and warns nothing', () => {
    const source = 'icons: badge\nA [icon: api]\nA -> B';

    expect(stampedNamed(source, 'A')).toMatchObject({
      badge: { name: 'code', position: 'hanging' },
    });
    expect(diagnoseSource(source)).toEqual([]);
  });

  it('reads the hanging spelling as a badge, like the badge spelling', () => {
    const source = 'icons: hanging\nA [icon: star]';

    expect(stampedNamed(source, 'A')).toMatchObject({
      badge: { name: 'star', position: 'hanging' },
    });
    expect(diagnoseSource(source)).toEqual([]);
  });

  it('warns for an inside icon, which stamps no badge yet', () => {
    const source = 'icons: inside\nA [icon: api]';

    expect(stampedNamed(source, 'A')).not.toHaveProperty('badge');
    expect(messagesOf(source)).toEqual([
      "icons isn't drawn yet",
      "icon isn't drawn yet",
    ]);
  });

  it('warns for an icon word the dataset cannot draw, badge mode or not', () => {
    const source = 'icons: badge\nA [icon: queue]';

    expect(stampedNamed(source, 'A')).not.toHaveProperty('badge');
    expect(messagesOf(source)).toEqual([
      "icons isn't drawn yet",
      "icon isn't drawn yet",
    ]);
  });

  it('warns only on the directive when no node names an icon', () => {
    const source = 'icons: badge\nA [cloud]\nA -> B';

    expect(stampedNamed(source, 'A')).not.toHaveProperty('badge');
    expect(messagesOf(source)).toEqual(["icons isn't drawn yet"]);
  });

  it('stamps no badge on a sticky, and warns for its icon', () => {
    const source = 'icons: badge\nNote [sticky, icon: api]';

    expect(stampedNamed(source, 'Note')).toMatchObject({ kind: 'sticky' });
    expect(stampedNamed(source, 'Note')).not.toHaveProperty('badge');
    expect(messagesOf(source)).toContain("icon isn't drawn yet");
  });

  it('names a head the grammar now offers, open-chevron included', () => {
    const source = 'A -> B [head: open-chevron]';
    const connector = mapSource(source, frameOf(), styleOf, []).shapes.find(
      (shape) => shape.kind === 'connector'
    );

    expect(connector).toMatchObject({ end: 'open-chevron', start: 'none' });
    expect(diagnoseSource(source)).toEqual([]);
  });

  it('keeps its icon names and alias targets inside the shipped dataset', () => {
    expect([...DATASET_ICON_NAMES].sort()).toEqual(Object.keys(ICONS).sort());
    for (const target of Object.values(ICON_ALIASES)) {
      expect(ICONS).toHaveProperty(target);
    }
  });
});
