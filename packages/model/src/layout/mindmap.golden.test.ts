import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type MindMapDiagram, parse } from '@kiyora/dsl';
import { describe, expect, it } from 'vitest';
import type { Bounds } from '../paint/figures';
import { LAYOUT_INSET } from './layered';
import { layoutMindmap, type MindMapLayout } from './mindmap';

const FRAME: Bounds = { h: 600, w: 800, x: 100, y: 100 };

const SCENE = 'mindmap\nroot Plan\n- Alpha\n  - A1\n  - A2\n- Beta';

const mindmapOf = (source: string): MindMapDiagram => {
  const { diagram } = parse(source);
  if (diagram.kind !== 'mindmap') {
    throw new Error('the fixture is not a mindmap');
  }

  return diagram;
};

const golden = (name: string): MindMapLayout =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`./goldens/${name}`, import.meta.url)),
      'utf8'
    )
  ) as MindMapLayout;

describe('the mindmap layout', () => {
  it('matches the committed golden', () => {
    expect(
      layoutMindmap(mindmapOf(SCENE), FRAME, { insetTop: LAYOUT_INSET })
    ).toEqual(golden('mindmap.json'));
  });

  it('produces the same boxes when the same source is laid out twice', () => {
    expect(
      layoutMindmap(mindmapOf(SCENE), FRAME, { insetTop: LAYOUT_INSET })
    ).toEqual(
      layoutMindmap(mindmapOf(SCENE), FRAME, { insetTop: LAYOUT_INSET })
    );
  });

  it('centres a lone root on the one slot it takes', () => {
    const layout = layoutMindmap(mindmapOf('mindmap\nroot Solo'), FRAME, {
      insetTop: LAYOUT_INSET,
    });

    expect(layout.nodes).toEqual([
      { depth: 0, h: 66, path: '', w: 150, x: 124, y: 124 },
    ]);
    expect(layout.contentBottom).toBe(190);
  });

  it('places duplicate labels apart by path, never by label', () => {
    const layout = layoutMindmap(
      mindmapOf('mindmap\nroot Main\n- Same\n- Same'),
      FRAME,
      { insetTop: LAYOUT_INSET }
    );

    expect(layout.nodes.map((node) => node.path)).toEqual(['', '0', '1']);
    expect(layout.nodes[1]?.x).not.toBe(layout.nodes[2]?.x);
  });
});
