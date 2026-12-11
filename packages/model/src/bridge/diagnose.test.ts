import { readFileSync } from 'node:fs';
import {
  diagnoseSource,
  type FrameShape,
  mapSource,
  parseBoard,
  SCHEMA_VERSION,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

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

  it('refuses class and mindmap sources as not drawn yet, and stamps nothing', () => {
    expect(messagesOf('class\nUsers')).toContain(
      "Class diagrams aren't drawn yet"
    );
    expect(messagesOf('mindmap\n- Root')).toContain(
      "Mindmap diagrams aren't drawn yet"
    );
    expect(stamps('class\nUsers')).toBe(false);
    expect(stamps('mindmap\n- Root')).toBe(false);
  });

  it('draws a sequence source instead of refusing it', () => {
    expect(messagesOf('sequence\nA -> B')).not.toContain(
      "Sequence diagrams aren't drawn yet"
    );
    expect(diagnoseSource('sequence\nA -> B')).toEqual([]);
    expect(stamps('sequence\nA -> B')).toBe(true);
  });

  it('warns on sequence lines it does not draw yet, and the rest still stamps', () => {
    const source =
      'sequence\nactivate Alice\nnote over Alice: hi\nloop Daily\nAlice -> Bob: hello\nend';
    const diagnostics = diagnoseSource(source);

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "activate isn't drawn yet",
      "note isn't drawn yet",
      "loop isn't drawn yet",
      "end isn't drawn yet",
    ]);
    expect(
      diagnostics.every(
        (diagnostic) =>
          diagnostic.code === 'attribute-ignored' &&
          diagnostic.severity === 'warning'
      )
    ).toBe(true);
    expect(diagnostics.map((diagnostic) => diagnostic.span.start.line)).toEqual(
      [2, 3, 4, 6]
    );
    expect(stamps(source)).toBe(true);
  });

  it('spans the not-drawn error at the header line, titles above it skipped', () => {
    const [diagnostic] = diagnoseSource('title Flow\nclass\nUsers');

    expect(diagnostic?.message).toBe("Class diagrams aren't drawn yet");
    expect(diagnostic?.span.start.line).toBe(2);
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

  it('still refuses the Mermaid headers the converter does not cover', () => {
    const diagnostics = diagnoseSource('classDiagram\nclass Users');

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toBe(
      "Mermaid classDiagram diagrams aren't supported yet"
    );
    expect(stamps('classDiagram\nclass Users')).toBe(false);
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
    expect(messagesOf('orgchart\nA -> B')).toContain(
      "orgchart variant isn't drawn yet"
    );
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
