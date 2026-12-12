import {
  type FrameShape,
  type Measurer,
  mapSource,
  parseBoard,
  SCHEMA_VERSION,
  type Shape,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

/** A deterministic measurer whose width scales with the run's size. */
const scaling: Measurer = (run) => run.text.length * run.size * 0.5;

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
        h: 800,
        id: 'frame-1',
        kind: 'frame',
        locked: false,
        opacity: 1,
        parentId: null,
        rotation: 0,
        style,
        variant: 'plain',
        w: 1600,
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

/** The shapes a source stamps into the fixture frame, measurer optional. */
const stamp = (source: string, measure?: Measurer): readonly Shape[] =>
  mapSource(source, frame(), style, [], { measure }).shapes;

const named = (shapes: readonly Shape[], text: string): Shape => {
  const shape = shapes.find((one) => one.text === text);
  if (shape === undefined) {
    throw new Error(`the source produced no shape named ${text}`);
  }

  return shape;
};

describe('the font-size directive at the bridge', () => {
  it('stamps the asked size on every figure, and nothing when none is asked', () => {
    const sized = stamp('font-size: 28\nA -> B');
    const plain = stamp('A -> B');

    expect(named(sized, 'A').textStyle).toEqual({
      align: 'center',
      size: 28,
      valign: 'middle',
    });
    expect(named(sized, 'B').textStyle?.size).toBe(28);
    expect(named(plain, 'A')).not.toHaveProperty('textStyle');
  });

  it('measures labels at the asked size, widening the box', () => {
    const label = 'Averylongnodename';
    const sized = named(stamp(`font-size: 28\n${label} -> B`, scaling), label);
    const plain = named(stamp(`${label} -> B`, scaling), label);

    // Seventeen characters: 238 at size 28, 136 at the default 16, each + 32.
    expect(sized.w).toBe(270);
    expect(plain.w).toBe(168);
  });

  it('aligns a spine chain through the mapping, connectors still only from the source edges', () => {
    const shapes = stamp(
      'direction right\nspine: A -> B -> C\nA\nP -> B\nB -> C\nC -> D'
    );
    const a = named(shapes, 'A');
    const b = named(shapes, 'B');
    const c = named(shapes, 'C');
    const d = named(shapes, 'D');

    expect(b.y).toBe(a.y);
    expect(c.y).toBe(a.y);
    expect(d.y).not.toBe(a.y);
    expect(shapes.filter((shape) => shape.kind === 'connector')).toHaveLength(
      3
    );
  });

  it('surfaces the fit warn-drop as a diagnostic and stamps no junk node for it', () => {
    const { diagnostics, shapes } = mapSource(
      'fit: wide\nA -> B',
      frame(),
      style,
      []
    );

    expect(diagnostics).toMatchObject([
      { message: "fit isn't drawn yet", severity: 'warning' },
    ]);
    expect(shapes.map((shape) => shape.text)).toEqual(
      expect.arrayContaining(['A', 'B'])
    );
    expect(shapes.some((shape) => shape.text?.includes('fit'))).toBe(false);
  });
});
