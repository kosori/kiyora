import {
  type Board,
  type ConnectorShape,
  type FrameShape,
  type Measurer,
  mapSource,
  type Paint,
  paintBoard,
  parseBoard,
  resolveConnector,
  SCHEMA_VERSION,
  type Shape,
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

/** The shapes a sequence source stamps inside the fixture frame. */
const mapped = (source: string): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes).shapes;

/** The shapes a sequence source stamps under the fake measurer. */
const mappedMeasured = (source: string): readonly Shape[] =>
  mapSource(source, frame(), style, board().shapes, { measure: fake }).shapes;

/** The connector a sequence source stamps at `index` among its connectors. */
const connectorAt = (
  shapes: readonly Shape[],
  index: number
): ConnectorShape => {
  const connectors = shapes.filter(
    (shape): shape is ConnectorShape => shape.kind === 'connector'
  );
  const connector = connectors[index];
  if (connector === undefined) {
    throw new Error(`the source produced no connector ${index}`);
  }

  return connector;
};

/** The participant a sequence source stamps under `text`. */
const participantByText = (shapes: readonly Shape[], text: string): Shape => {
  const participant = shapes.find((shape) => shape.text === text);
  if (participant === undefined) {
    throw new Error(`the source produced no participant ${text}`);
  }

  return participant;
};

/** The first and last points a path `d` names, as board coordinates. */
const pathEnds = (d: string): { x: number; y: number }[] => {
  const values = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const points = values
    .filter((_value, index) => index % 2 === 0)
    .map((x, index) => ({
      x,
      y: values[index * 2 + 1] ?? 0,
    }));

  return [points[0] ?? { x: 0, y: 0 }, points.at(-1) ?? { x: 0, y: 0 }];
};

/** The paint node for `id`, wherever it nests — frame members sit under their frame. */
const findPaint = (paint: Paint, id: string): Paint | undefined => {
  if (paint.shapeId === id) {
    return paint;
  }
  for (const child of paint.children) {
    const found = findPaint(child, id);
    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
};

/** Every run of text a paint tree draws, in paint order. */
const paintedWords = (paint: Paint): string[] => [
  ...(paint.text ?? []).flatMap((line) => line.runs.map((run) => run.text)),
  ...paint.children.flatMap(paintedWords),
];

describe('mapping a sequence source onto a frame', () => {
  it('stamps participants in actor order, in palette order, wearing rounded pastel rectangles', () => {
    const shapes = mapped('sequence\nactor Alice\nactor Bob\nactor Carol');

    expect(shapes.slice(0, 3).map((shape) => shape.text)).toEqual([
      'Alice',
      'Bob',
      'Carol',
    ]);
    expect(shapes.slice(0, 3).map((shape) => shape.style.fill)).toEqual([
      'blue',
      'green',
      'red',
    ]);
    for (const shape of shapes.slice(0, 3)) {
      expect(shape).toMatchObject({
        kind: 'rectangle',
        parentId: 'frame-1',
        style: { corner: 'rounded', fillStyle: 'pastel' },
      });
    }
    // The title strip pushes the participant row down to clear it.
    expect(shapes[0]?.y).toBe(164);
  });

  it('gives Alice and Bob the first two palette colours and carries both message labels', () => {
    const shapes = mapped(
      'sequence\nAlice -> Bob: Hello Bob\nBob -> Alice: Hi Alice'
    );
    const participants = shapes.filter((shape) => shape.kind === 'rectangle');
    const messages = shapes.filter(
      (shape) => shape.kind === 'connector' && shape.text !== undefined
    );

    expect(participants.map((shape) => shape.text)).toEqual(['Alice', 'Bob']);
    expect(participants.map((shape) => shape.style.fill)).toEqual([
      'blue',
      'green',
    ]);
    expect(messages.map((shape) => shape.text)).toEqual([
      'Hello Bob',
      'Hi Alice',
    ]);
  });

  it('hangs a dashed straight lifeline from each participant bottom centre to a bound offset tail', () => {
    const shapes = mapped('sequence\nAlice -> Bob: hello');
    const alice = participantByText(shapes, 'Alice');
    const lifeline = connectorAt(shapes, 0);
    const resolved = resolveConnector(lifeline, [frame(), ...shapes]);

    expect(lifeline.from).toEqual({
      anchor: { edge: 'bottom', fraction: 0.5 },
      kind: 'bound',
      shapeId: alice.id,
    });
    expect(lifeline.to).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 80 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });
    expect(lifeline).toMatchObject({
      end: 'none',
      route: 'straight',
      start: 'none',
      style: { dash: 'dashed' },
    });
    expect(resolved.from.point).toEqual({ x: 204, y: 208 });
    expect(resolved.from.shape?.id).toBe(alice.id);
    expect(resolved.to.point).toEqual({ x: 204, y: 288 });
    expect(resolved.to.shape?.id).toBe(alice.id);
  });

  it('draws each message bound to its participants, offset down to its own row', () => {
    const shapes = mapped('sequence\nAlice -> Bob: one\nBob -> Alice: two');
    const alice = participantByText(shapes, 'Alice');
    const bob = participantByText(shapes, 'Bob');
    const first = connectorAt(shapes, 2);
    const second = connectorAt(shapes, 3);

    expect(first.from).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 32 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });
    expect(first.to).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 32 },
      },
      kind: 'bound',
      shapeId: bob.id,
    });
    expect(first).toMatchObject({
      end: 'open-chevron',
      route: 'straight',
      start: 'none',
      style: { dash: 'solid' },
      text: 'one',
    });
    expect(second.from).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 96 },
      },
      kind: 'bound',
      shapeId: bob.id,
    });
    expect(second.to).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 96 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });
    expect(second.text).toBe('two');
  });

  it('dashes a dashed message and arrows both ends of a bidirectional one', () => {
    const shapes = mapped(
      'sequence\nAlice --> Bob: later\nAlice <-> Bob: both'
    );

    expect(connectorAt(shapes, 2)).toMatchObject({
      end: 'open-chevron',
      start: 'none',
      style: { dash: 'dashed' },
      text: 'later',
    });
    expect(connectorAt(shapes, 3)).toMatchObject({
      end: 'open-chevron',
      start: 'open-chevron',
      style: { dash: 'solid' },
      text: 'both',
    });
  });

  it('draws a reverse message from the lifeline it actually leaves', () => {
    const shapes = mapped('sequence\nAlice <- Bob: ping');
    const alice = participantByText(shapes, 'Alice');
    const bob = participantByText(shapes, 'Bob');

    expect(connectorAt(shapes, 2)).toMatchObject({
      end: 'open-chevron',
      start: 'none',
      text: 'ping',
    });
    expect(connectorAt(shapes, 2).from).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 32 },
      },
      kind: 'bound',
      shapeId: bob.id,
    });
    expect(connectorAt(shapes, 2).to).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 32 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });
  });

  it('repaints the lifeline tail and message ends at a participant’s new centre when it moves', () => {
    const shapes = mapped('sequence\nAlice -> Bob: hello');
    const alice = participantByText(shapes, 'Alice');
    const lifeline = connectorAt(shapes, 0);
    const message = connectorAt(shapes, 2);
    const lineOf = (paint: Paint, id: string): string =>
      findPaint(paint, id)?.paths[0]?.d ?? '';

    const before = paintBoard(board(shapes), { measure: fake, theme: 'light' });
    const moved = shapes.map((shape) =>
      shape.id === alice.id ? { ...shape, x: shape.x + 200 } : shape
    );
    const after = paintBoard(board(moved), { measure: fake, theme: 'light' });

    expect(pathEnds(lineOf(before, lifeline.id))).toEqual([
      { x: 204, y: 208 },
      { x: 204, y: 288 },
    ]);
    expect(pathEnds(lineOf(after, lifeline.id))).toEqual([
      { x: 404, y: 208 },
      { x: 404, y: 288 },
    ]);
    expect(pathEnds(lineOf(before, message.id))).toEqual([
      { x: 204, y: 240 },
      { x: 484, y: 240 },
    ]);
    expect(pathEnds(lineOf(after, message.id))).toEqual([
      { x: 404, y: 240 },
      { x: 484, y: 240 },
    ]);
  });

  it('paints the default sequence title, and an authored one in its place', () => {
    const authored = mapped('sequence\ntitle Checkout\nAlice -> Bob: pay');
    const plain = mapped('sequence\nAlice -> Bob: pay');
    const paintedAuthored = paintBoard(board(authored), {
      measure: fake,
      theme: 'light',
    });
    const paintedPlain = paintBoard(board(plain), {
      measure: fake,
      theme: 'light',
    });

    expect(authored.at(-1)).toMatchObject({
      kind: 'text',
      opacity: 0.55,
      parentId: 'frame-1',
      text: 'Checkout',
      textStyle: { align: 'left', size: 12, valign: 'top' },
    });
    expect(paintedWords(paintedAuthored)).toEqual(
      expect.arrayContaining(['Alice', 'Bob', 'pay', 'Checkout'])
    );
    expect(paintedWords(paintedPlain)).toEqual(
      expect.arrayContaining(['Alice', 'Bob', 'pay', 'Sequence diagram'])
    );
  });

  it('sizes participants to their measured labels, clamped, else the default', () => {
    // The fake measurer counts each character at half of 16, so a short
    // label measures under the 80 floor and a long one over the 240 cap.
    const measured = mappedMeasured(`sequence\nAl -> ${'B'.repeat(40)}: hello`);
    const participants = measured.filter((shape) => shape.kind === 'rectangle');

    expect(participants.map((shape) => shape.w)).toEqual([80, 240]);
    expect(participants.map((shape) => shape.h)).toEqual([44, 44]);
    expect(participants[1]?.x).toBe((participants[0]?.x ?? 0) + 80 + 120);

    const plain = mapped('sequence\nAl -> Bob: hello');
    const unmeasured = plain.filter((shape) => shape.kind === 'rectangle');

    expect(unmeasured.map((shape) => shape.w)).toEqual([160, 160]);
    expect(unmeasured.map((shape) => shape.h)).toEqual([44, 44]);
  });

  it('stamps an activation as a sharp pastel bar in its actor colour, with no text', () => {
    const shapes = mapped(
      'sequence\nAlice -> Bob: hello\nactivate Bob\nBob -> Alice: reply\ndeactivate Bob\nAlice -> Bob: done'
    );
    const bars = shapes.filter(
      (shape) => shape.kind === 'rectangle' && shape.w === 12
    );

    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({
      h: 32,
      kind: 'rectangle',
      parentId: 'frame-1',
      style: { corner: 'sharp', fill: 'green', fillStyle: 'pastel' },
      w: 12,
      x: 478,
      y: 304,
    });
    expect(bars[0]).not.toHaveProperty('text');
    // Paint order: participants, lifelines, then the bar.
    expect(shapes.map((shape) => shape.kind)).toEqual([
      'rectangle',
      'rectangle',
      'connector',
      'connector',
      'rectangle',
      'connector',
      'connector',
      'connector',
      'text',
    ]);
  });

  it('stamps a note as an auto-fit sticky in the note style, on its own row', () => {
    const shapes = mapped(
      'sequence\nAlice -> Bob: hello\nnote right of Bob: check this\nBob -> Alice: reply'
    );
    const note = shapes.find((shape) => shape.kind === 'sticky');

    expect(note).toMatchObject({
      fit: 'auto',
      h: 56,
      kind: 'sticky',
      parentId: 'frame-1',
      style: { corner: 'sharp', fill: 'yellow', fillStyle: 'bold' },
      text: 'check this',
      w: 160,
      x: 496,
      y: 304,
    });
    const painted = paintBoard(board(shapes), {
      measure: fake,
      theme: 'light',
    });
    expect(paintedWords(painted)).toContain('check this');
  });

  it('clamps a note over the first participants inside the frame', () => {
    const shapes = mappedMeasured(
      'sequence\nAl -> Bo: hello\nnote over Al, Bo: both'
    );
    const note = shapes.find((shape) => shape.kind === 'sticky');

    // Unclamped, this 360-wide pair note would stamp at x 84, left of 100 + 8.
    expect(note).toMatchObject({ text: 'both', w: 360, x: 108 });
  });

  it('draws a self-message as a staircase loop back to the same lifeline', () => {
    const shapes = mapped(
      'sequence\nAlice -> Alice: self call\nAlice -> Bob: hello'
    );
    const self = connectorAt(shapes, 2);
    const alice = participantByText(shapes, 'Alice');

    expect(self).toMatchObject({
      end: 'open-chevron',
      route: 'staircase',
      start: 'none',
      style: { dash: 'solid' },
      text: 'self call',
    });
    expect(self.from).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 32 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });
    expect(self.to).toEqual({
      anchor: {
        edge: 'bottom',
        fraction: 0.5,
        offset: { x: 0, y: 60 },
      },
      kind: 'bound',
      shapeId: alice.id,
    });

    const painted = paintBoard(board(shapes), {
      measure: fake,
      theme: 'light',
    });
    expect(findPaint(painted, self.id)?.paths[0]?.d).toBe(
      'M 204 240 L 252 240 L 252 268 L 204 268'
    );
  });

  it('dashes a dashed self-message', () => {
    const shapes = mapped('sequence\nAlice --> Alice: later');

    expect(connectorAt(shapes, 1)).toMatchObject({
      route: 'staircase',
      style: { dash: 'dashed' },
      text: 'later',
    });
  });

  it('stamps a block as an outline rectangle with its words at its head', () => {
    const shapes = mapped(
      'sequence\nloop Daily {\nAlice -> Bob: hello\n}\nalt Ok {\nBob -> Alice: reply\n} else Low {\nAlice -> Bob: done\n}'
    );
    const rects = shapes.filter(
      (shape) =>
        shape.kind === 'rectangle' && shape.style.fillStyle === 'outline'
    );
    const labels = shapes.filter(
      (shape) =>
        shape.kind === 'text' &&
        ['loop [Daily]', 'alt [Ok]', 'else [Low]'].includes(shape.text ?? '')
    );

    expect(rects).toHaveLength(3);
    for (const rect of rects) {
      expect(rect).toMatchObject({
        parentId: 'frame-1',
        style: {
          corner: 'sharp',
          fillStyle: 'outline',
          stroke: 'ink',
          strokeWidth: 1.5,
        },
      });
      expect(rect).not.toHaveProperty('text');
    }
    expect(labels.map((shape) => shape.text)).toEqual([
      'loop [Daily]',
      'alt [Ok]',
      'else [Low]',
    ]);
    expect(labels[0]).toMatchObject({
      h: 18,
      parentId: 'frame-1',
      textStyle: { align: 'left', size: 13, valign: 'top' },
      w: 384,
      x: 152,
      y: 246,
    });
    // Paint order: participants, block rect/label pairs, lifelines, messages, title.
    expect(shapes.map((shape) => shape.kind)).toEqual([
      'rectangle',
      'rectangle',
      'rectangle',
      'text',
      'rectangle',
      'text',
      'rectangle',
      'text',
      'connector',
      'connector',
      'connector',
      'connector',
      'connector',
      'text',
    ]);
    const painted = paintBoard(board(shapes), {
      measure: fake,
      theme: 'light',
    });
    expect(paintedWords(painted)).toEqual(
      expect.arrayContaining(['loop [Daily]', 'alt [Ok]', 'else [Low]'])
    );
    expect(
      paintedWords(
        paintBoard(board(mapped('sequence\nopt {\nAlice -> Bob: hi\n}')), {
          measure: fake,
          theme: 'light',
        })
      )
    ).toContain('opt');
  });

  it('stamps nothing for a sequence header with no participants', () => {
    expect(mapped('sequence')).toEqual([]);
    expect(mapped('sequence\ntitle Solo')).toEqual([]);
  });
});
