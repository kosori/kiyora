import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, type SequenceDiagram } from '@kiyora/dsl';
import { describe, expect, it } from 'vitest';
import type { Bounds } from '../paint/figures';
import type { Measurer } from '../text/wrap';
import { LAYOUT_INSET } from './layered';
import { layoutSequence, type SequenceLayout } from './sequence';

const FRAME: Bounds = { h: 600, w: 800, x: 100, y: 100 };

/** A deterministic measurer: every character is half the run's size wide. */
const fake: Measurer = (run) => run.text.length * run.size * 0.5;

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

  it('spans an activation bar over the rows involving its actor, floored', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nAlice -> Bob: hello\nactivate Bob\nBob -> Alice: reply\ndeactivate Bob\nAlice -> Bob: done'
      ),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.activations).toEqual([
      { actorId: 'bob', h: 32, w: 12, x: 478, y: 264 },
    ]);
  });

  it('steps nested activations of one actor right by depth', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nactivate Bob\nactivate Bob\nAlice -> Bob: hello\ndeactivate Bob\ndeactivate Bob'
      ),
      FRAME,
      LAYOUT_INSET
    );

    // Bob is declared by the first activate, so he leads the row.
    expect(layout.activations).toEqual([
      { actorId: 'bob', h: 32, w: 12, x: 198, y: 200 },
      { actorId: 'bob', h: 32, w: 12, x: 202, y: 200 },
    ]);
  });

  it('runs an unmatched activate to the tail, and ignores an unmatched deactivate', () => {
    const open = layoutSequence(
      sequenceOf('sequence\nAlice -> Bob: hello\nactivate Bob'),
      FRAME,
      LAYOUT_INSET
    );
    const stray = layoutSequence(
      sequenceOf('sequence\ndeactivate Bob\nAlice -> Bob: hello'),
      FRAME,
      LAYOUT_INSET
    );

    expect(open.activations).toEqual([
      { actorId: 'bob', h: 48, w: 12, x: 478, y: 200 },
    ]);
    expect(stray.activations).toEqual([]);
  });

  it('starts a bar at its activation boundary when no later row involves its actor', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nAlice -> Bob: hello\nactivate Bob\nAlice -> Carol: ping\ndeactivate Bob\nAlice -> Carol: pong'
      ),
      FRAME,
      LAYOUT_INSET
    );

    // The bar opens at the boundary after `hello` and closes at the boundary
    // before `pong`, not at the participant row or the last Bob row.
    expect(layout.activations).toEqual([
      { actorId: 'bob', h: 64, w: 12, x: 478, y: 264 },
    ]);
  });

  it('floats a bar for an actor no row involves, at its activation boundary', () => {
    const matched = layoutSequence(
      sequenceOf(
        'sequence\nAlice -> Bob: hello\nactivate Carol\ndeactivate Carol'
      ),
      FRAME,
      LAYOUT_INSET
    );
    const unmatched = layoutSequence(
      sequenceOf('sequence\nAlice -> Bob: hello\nactivate Carol'),
      FRAME,
      LAYOUT_INSET
    );

    // Carol is auto-declared by her activate; both bars sit, floored, on the
    // boundary after the only message row.
    expect(matched.activations).toEqual([
      { actorId: 'carol', h: 32, w: 12, x: 758, y: 200 },
    ]);
    expect(unmatched.activations).toEqual(matched.activations);
  });

  it('places notes left, right, over one and over a pair, each on its own row', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nAlice -> Bob: hello\nnote left of Alice: ping\nnote right of Bob: pong\nnote over Alice, Bob: both\nnote over Bob: solo\nBob -> Alice: reply'
      ),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.notes.map(({ h, w, x, y }) => ({ h, w, x, y }))).toEqual([
      { h: 56, w: 160, x: 108, y: 264 },
      { h: 56, w: 160, x: 496, y: 328 },
      { h: 56, w: 440, x: 124, y: 392 },
      { h: 56, w: 160, x: 404, y: 456 },
    ]);
    expect(layout.notes.map((placement) => placement.note.text)).toEqual([
      'ping',
      'pong',
      'both',
      'solo',
    ]);
    expect(layout.messages.map((message) => message.y)).toEqual([200, 520]);
  });

  it('clamps a note over the first participants inside both frame edges', () => {
    // Short labels shrink the participants to their 80 floor, so the pair
    // note (w 360) would centre left of the frame without the clamp.
    const layout = layoutSequence(
      sequenceOf('sequence\nAl -> Bo: hello\nnote over Al, Bo: both'),
      FRAME,
      LAYOUT_INSET,
      fake
    );
    const narrow = layoutSequence(
      sequenceOf('sequence\nAlice -> Bob: hello\nnote over Bob: solo'),
      { ...FRAME, w: 300 },
      LAYOUT_INSET
    );

    expect(layout.notes.map(({ h, w, x, y }) => ({ h, w, x, y }))).toEqual([
      { h: 56, w: 360, x: 108, y: 264 },
    ]);
    expect(narrow.notes.map(({ h, w, x, y }) => ({ h, w, x, y }))).toEqual([
      { h: 56, w: 160, x: 232, y: 264 },
    ]);
  });

  it('gives a self-message a row like any other', () => {
    const layout = layoutSequence(
      sequenceOf('sequence\nAlice -> Alice: self\nAlice -> Bob: hello'),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.messages).toEqual([
      { from: 'alice', index: 0, to: 'alice', x1: 204, x2: 204, y: 200 },
      { from: 'alice', index: 1, to: 'bob', x1: 204, x2: 484, y: 264 },
    ]);
    expect(layout.contentBottom).toBe(264);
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

  it('boxes a simple block a pad past its rows, over only the participants it involves', () => {
    const layout = layoutSequence(
      sequenceOf('sequence\nloop Daily {\nAlice -> Bob: ping\n}'),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.blocks.map(({ h, w, x, y }) => ({ h, w, x, y }))).toEqual([
      { h: 64, w: 400, x: 144, y: 200 },
    ]);
    expect(layout.blocks[0]?.block).toMatchObject({
      kind: 'loop',
      label: 'Daily',
    });
    expect(layout.messages.map((message) => message.y)).toEqual([236]);
    expect(layout.contentBottom).toBe(264);
    expect(layout.tailY).toBe(312);

    const solo = layoutSequence(
      sequenceOf('sequence\nactor Alice\nloop Solo {\nBob -> Bob: self\n}'),
      FRAME,
      LAYOUT_INSET
    );

    expect(solo.blocks.map(({ h, w, x, y }) => ({ h, w, x, y }))).toEqual([
      { h: 64, w: 120, x: 424, y: 200 },
    ]);
  });

  it('puts a whole separator boundary of pads between branch rows', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nalt Ok {\nAlice -> Bob: a\n} else Low {\nBob -> Alice: b\n}'
      ),
      FRAME,
      LAYOUT_INSET
    );

    // 64 of row pitch plus the first branch's bottom pad (28) and the
    // second's top pad (36): the frame-to-frame gap is 64, label clearance
    // cashing in over the tighter rhythm.
    expect(layout.messages.map((message) => message.y)).toEqual([236, 364]);
    expect(layout.blocks.map(({ h, y }) => ({ h, y }))).toEqual([
      { h: 64, y: 200 },
      { h: 64, y: 328 },
    ]);
  });

  it('insets a nested block a pad inside its outer block at the same rows', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nloop Outer {\nopt Inner {\nAlice -> Bob: deep\n}\n}'
      ),
      FRAME,
      LAYOUT_INSET
    );

    expect(
      layout.blocks.map(({ block, h, w, x, y }) => ({
        depth: block.depth,
        h,
        w,
        x,
        y,
      }))
    ).toEqual([
      { depth: 0, h: 128, w: 400, x: 144, y: 200 },
      { depth: 1, h: 64, w: 372, x: 158, y: 236 },
    ]);
    expect(layout.messages.map((message) => message.y)).toEqual([272]);
    expect(layout.contentBottom).toBe(328);
  });

  it('gives an empty branch a strip on its virtual boundary row, widening nothing else', () => {
    const layout = layoutSequence(
      sequenceOf('sequence\nloop Empty {\n}\nAlice -> Bob: ping'),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.blocks.map(({ h, y }) => ({ h, y }))).toEqual([
      { h: 64, y: 228 },
    ]);
    expect(layout.messages.map((message) => message.y)).toEqual([264]);
  });

  it('extends the content and tail past a block left open at the end', () => {
    const layout = layoutSequence(
      sequenceOf('sequence\nloop Daily {\nAlice -> Bob: ping'),
      FRAME,
      LAYOUT_INSET
    );

    expect(layout.blocks[0]?.block.endRow).toBe(1);
    expect(layout.blocks.map(({ h, y }) => ({ h, y }))).toEqual([
      { h: 64, y: 200 },
    ]);
    expect(layout.contentBottom).toBe(264);
    expect(layout.tailY).toBe(312);
  });

  it('shifts an activation inside a block down by the block top pad', () => {
    const layout = layoutSequence(
      sequenceOf(
        'sequence\nloop Daily {\nAlice -> Bob: hello\nactivate Bob\nBob -> Alice: reply\ndeactivate Bob\n}'
      ),
      FRAME,
      LAYOUT_INSET
    );

    // The same bar without the block sits at y 264; the top pad moves it to 300.
    expect(layout.activations).toEqual([
      { actorId: 'bob', h: 32, w: 12, x: 478, y: 300 },
    ]);
  });
});
