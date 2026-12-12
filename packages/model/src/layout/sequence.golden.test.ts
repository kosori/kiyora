import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, type SequenceDiagram } from '@kiyora/dsl';
import { describe, expect, it } from 'vitest';
import type { Bounds } from '../paint/figures';
import { LAYOUT_INSET } from './layered';
import { layoutSequence, type SequenceLayout } from './sequence';

const FRAME: Bounds = { h: 600, w: 800, x: 100, y: 100 };

const SCENE = 'sequence\nAlice -> Bob: hello\nBob -> Alice: reply';

const sequenceOf = (source: string): SequenceDiagram => {
  const { diagram } = parse(source);
  if (diagram.kind !== 'sequence') {
    throw new Error('the fixture is not a sequence diagram');
  }

  return diagram;
};

const golden = (name: string): SequenceLayout =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`./goldens/${name}`, import.meta.url)),
      'utf8'
    )
  ) as SequenceLayout;

describe('the sequence layout', () => {
  it('matches the committed golden', () => {
    expect(layoutSequence(sequenceOf(SCENE), FRAME, LAYOUT_INSET)).toEqual(
      golden('sequence.json')
    );
  });

  it('produces the same boxes when the same source is laid out twice', () => {
    expect(layoutSequence(sequenceOf(SCENE), FRAME, LAYOUT_INSET)).toEqual(
      layoutSequence(sequenceOf(SCENE), FRAME, LAYOUT_INSET)
    );
  });

  it('drops the lifeline tail to the participant row when there are no messages', () => {
    const layout = layoutSequence(
      sequenceOf('sequence\nactor Alice'),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.contentBottom).toBe(168);
    expect(layout.tailY).toBe(216);
    expect(layout.messages).toEqual([]);
  });
});
