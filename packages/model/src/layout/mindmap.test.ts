import { type MindMapDiagram, parse } from '@kiyora/dsl';
import { describe, expect, it } from 'vitest';
import type { Bounds } from '../paint/figures';
import {
  layoutMindmap,
  type MindMapLayout,
  type MindMapLayoutOptions,
  type MindMapPlacement,
} from './mindmap';

const FRAME: Bounds = { h: 600, w: 800, x: 100, y: 100 };

/** A deterministic measurer: every character is half the run's size wide. */
const fake = (run: { size: number; text: string }): number =>
  run.text.length * run.size * 0.5;

const mindmapOf = (source: string): MindMapDiagram => {
  const { diagram } = parse(source);
  if (diagram.kind !== 'mindmap') {
    throw new Error('the fixture is not a mindmap');
  }

  return diagram;
};

const layoutOf = (
  source: string,
  options?: MindMapLayoutOptions
): MindMapLayout => layoutMindmap(mindmapOf(source), FRAME, options);

const byPath = (layout: MindMapLayout): Map<string, MindMapPlacement> =>
  new Map(layout.nodes.map((node) => [node.path, node]));

/** The side of the root `path` grew on, by where its centre falls. */
const sideOf = (layout: MindMapLayout, path: string): string => {
  const root = byPath(layout).get('');
  const node = byPath(layout).get(path);
  if (root === undefined || node === undefined) {
    return 'missing';
  }

  return node.x + node.w / 2 < root.x + root.w / 2 ? 'left' : 'right';
};

/** Whether two placed boxes share any area. */
const overlaps = (one: MindMapPlacement, two: MindMapPlacement): boolean =>
  one.x < two.x + two.w &&
  two.x < one.x + one.w &&
  one.y < two.y + two.h &&
  two.y < one.y + one.h;

describe('laying out a mindmap', () => {
  it('grows a lone branch to the right of the root at the frame inset', () => {
    const layout = layoutOf('mindmap\nroot Main\n- Alpha');

    expect(byPath(layout).get('')?.x).toBe(124);
    expect(sideOf(layout, '0')).toBe('right');
  });

  it('splits two equal branches right then left', () => {
    const layout = layoutOf('mindmap\nroot Main\n- Alpha\n- Beta');

    expect(sideOf(layout, '0')).toBe('right');
    expect(sideOf(layout, '1')).toBe('left');
  });

  it('balances unequal subtrees by node count, the lighter side taking the next branch', () => {
    const layout = layoutOf(
      [
        'mindmap',
        'root Main',
        '- Aaa',
        '  - a1',
        '  - a2',
        '  - a3',
        '- Bbb',
        '- Ccc',
        '  - c1',
      ].join('\n')
    );

    // Counts are 4, 1 and 2: Aaa fills the right, then both the rest fit left.
    expect(sideOf(layout, '0')).toBe('right');
    expect(sideOf(layout, '1')).toBe('left');
    expect(sideOf(layout, '2')).toBe('left');
    expect(sideOf(layout, '2/0')).toBe('left');
  });

  it('alternates five equal branches right, left, right, left, right', () => {
    const layout = layoutOf(
      ['mindmap', 'root Main', '- B0', '- B1', '- B2', '- B3', '- B4'].join(
        '\n'
      )
    );

    expect(
      ['0', '1', '2', '3', '4'].map((path) => sideOf(layout, path))
    ).toEqual(['right', 'left', 'right', 'left', 'right']);
  });

  it('centres the root on the combined leaf span of both sides', () => {
    const layout = layoutOf(
      'mindmap\nroot Plan\n- Alpha\n  - A1\n  - A2\n- Beta'
    );
    const leaves = ['0/0', '0/1', '1'].flatMap((path) => {
      const node = byPath(layout).get(path);

      return node === undefined ? [] : [node];
    });
    const top = Math.min(...leaves.map((leaf) => leaf.y));
    const bottom = Math.max(...leaves.map((leaf) => leaf.y + leaf.h));
    const root = byPath(layout).get('');

    expect(root?.y).toBe(top + (bottom - top) / 2 - (root?.h ?? 0) / 2);
  });

  it('places no two boxes over each other on either side', () => {
    const layout = layoutOf(
      [
        'mindmap',
        'root Main',
        '- Alpha',
        '  - A1',
        '    - a1x',
        '  - A2',
        '- Beta',
        '  - B1',
        '- Gamma',
        '  - G1',
        '  - G2',
        '  - G3',
      ].join('\n')
    );

    for (const [index, one] of layout.nodes.entries()) {
      for (const two of layout.nodes.slice(index + 1)) {
        expect(overlaps(one, two)).toBe(false);
      }
    }
  });

  it('takes the depth boxes exactly when no measurer is handed over', () => {
    const layout = layoutOf('mindmap\nroot Plan\n- Alpha\n  - A1\n- Beta');
    const boxes = byPath(layout);

    expect(boxes.get('')).toMatchObject({ h: 66, w: 150 });
    expect(boxes.get('0')).toMatchObject({ h: 50, w: 120 });
    expect(boxes.get('0/0')).toMatchObject({ h: 40, w: 96 });
    expect(boxes.get('1')).toMatchObject({ h: 50, w: 120 });
  });

  it('widens a measured label at its depth font, floored and capped, heights fixed by depth', () => {
    const layout = layoutOf(
      `mindmap\nroot Averylongrootlabel\n- Alpha\n  - ${'a'.repeat(30)}`,
      { measure: fake }
    );
    const boxes = byPath(layout);

    // Root: 18 chars at 24, half-size each, plus 40. Alpha measures under its
    // depth floor. The leaf measures past the cap. Heights never move.
    expect(boxes.get('')).toMatchObject({ h: 66, w: 256 });
    expect(boxes.get('0')).toMatchObject({ h: 50, w: 120 });
    expect(boxes.get('0/0')).toMatchObject({ h: 40, w: 260 });
  });
});
