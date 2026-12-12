import type { Message, SeqBlock, SeqNote, SequenceDiagram } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import type { Measurer } from '../text/wrap';
import { LAYOUT_INSET } from './layered';
import { sizeOfLabel } from './sizing';

/** The width of one participant box when no measurer sizes it, in board units. */
export const PARTICIPANT_W = 160;

/** The height of one participant box, in board units. */
export const PARTICIPANT_H = 44;

/** The gap a participant keeps from its neighbour, in board units. */
const SEQ_GAP = 120;

/** The narrowest box a measured participant label may shrink to, in board units. */
const PARTICIPANT_MIN_W = 80;

/** The widest box a measured participant label may widen to, in board units. */
const PARTICIPANT_MAX_W = 240;

/** How far past its measured width a participant label may widen its box. */
const PARTICIPANT_WIDENING = 24;

/** The vertical pitch of one message row, label allowance included, in board units. */
export const ROW_H = 64;

/** How far a lifeline runs past the last message row, in board units. */
export const LIFELINE_TAIL = 48;

/** How far below the participant row the first message sits, in board units. */
const FIRST_ROW_OFFSET = 32;

/** The width of one activation bar, in board units. */
export const ACTIVATION_W = 12;

/** How far each nested activation of one actor steps right, in board units. */
const ACTIVATION_DEPTH_STEP = 4;

/** The width of a note placed beside or over one participant, in board units. */
export const NOTE_W = 160;

/** The authored height of a note, in board units. */
export const NOTE_H = 56;

/** The gap a side note keeps from its participant's lifeline, in board units. */
const NOTE_SIDE_GAP = 12;

/** How far a block's top edge sits above its first row, clearing its label from the first message line, in board units. */
export const BLOCK_PAD_TOP = 36;
/** How far a block's bottom edge sits below its last row, in board units. The frame-to-frame gap is 64 (28 + 36): accepted, label clearance wins. */
export const BLOCK_PAD_BOTTOM = 28;
/** How far a block reaches past the outermost participant it involves, and how far depth insets it, in board units. */
const BLOCK_SIDE_PAD = 60;
const BLOCK_DEPTH_INSET = 14;

/** One participant's box, and the x its lifeline hangs from. */
export type ParticipantPlacement = Bounds & { cx: number; id: string };

/** One activation bar: the actor it rides and its box. */
export type ActivationPlacement = Bounds & { actorId: string };

/** One note's box, carrying the note it was placed for. */
export type NotePlacement = Bounds & { note: SeqNote };

/** One block branch's box, carrying the flat record it was placed for. */
export type BlockPlacement = Bounds & { block: SeqBlock };

/** One message's row: its source index, and the x of each end's lifeline at the row's y. */
export type MessagePlacement = {
  from: string;
  index: number;
  to: string;
  x1: number;
  x2: number;
  y: number;
};

/** What a sequence layout produces: participants, message rows, and where the content ends. */
export type SequenceLayout = {
  activations: ActivationPlacement[];
  blocks: BlockPlacement[];
  contentBottom: number;
  messages: MessagePlacement[];
  notes: NotePlacement[];
  participants: ParticipantPlacement[];
  tailY: number;
};

/** One row a diagram takes: a message or a note, in source order. */
type RowItem =
  | {
      kind: 'message';
      message: Message;
      messageIndex: number;
      pos: number;
      y: number;
    }
  | { kind: 'note'; note: SeqNote; pos: number; y: number };

/** Whether a row involves `actorId` — as a message end or a noted participant. */
const rowInvolves = (row: RowItem, actorId: string): boolean =>
  row.kind === 'message'
    ? row.message.from === actorId || row.message.to === actorId
    : row.note.actors.includes(actorId);

/** One open activation bar, waiting on its deactivate. */
type OpenBar = {
  actorId: string;
  cx: number;
  depth: number;
  endY?: number;
  y0: number;
};

/**
 * Lays a sequence diagram out: participants in a row across the top of the
 * frame, their lifelines hanging down, and one message row per message below
 * them. `insetTop` is the y gap the frame keeps above the participant row —
 * the mapping passes the frame inset plus the title strip's height when the
 * source stamps a title, so the row clears it.
 *
 * Notes take rows of their own between the messages, in the order their parse
 * index interleaves them; a self-message takes a row like any other. An
 * activation bar spans the rows involving its actor between its activate and
 * its matching deactivate, stepping right as same-actor activations nest.
 *
 * Pure and deterministic: the same diagram and frame produce the same boxes,
 * with participants and messages in source order and no clock or randomness.
 * Given a measurer, each participant box shrink-to-fits its label between the
 * sequence family's own bounds; without one, every participant takes the
 * default width. A message or note naming an unknown actor takes no row.
 */
export const layoutSequence = (
  diagram: SequenceDiagram,
  frame: Bounds,
  insetTop: number,
  measure?: Measurer
): SequenceLayout => {
  const participantY = frame.y + insetTop;
  const participantBottom = participantY + PARTICIPANT_H;

  const participants: ParticipantPlacement[] = [];
  let cursor = frame.x + LAYOUT_INSET;

  for (const actor of diagram.actors) {
    const w =
      measure === undefined
        ? PARTICIPANT_W
        : sizeOfLabel(actor.label, measure, {
            maxW: PARTICIPANT_MAX_W,
            minW: PARTICIPANT_MIN_W,
            widening: PARTICIPANT_WIDENING,
          }).w;
    participants.push({
      cx: cursor + w / 2,
      h: PARTICIPANT_H,
      id: actor.id,
      w,
      x: cursor,
      y: participantY,
    });
    cursor += w + SEQ_GAP;
  }

  const centreOf = new Map(
    participants.map((participant) => [participant.id, participant.cx])
  );

  const validMessages = diagram.messages.flatMap((message, messageIndex) =>
    centreOf.has(message.from) && centreOf.has(message.to)
      ? [{ message, messageIndex }]
      : []
  );
  const sortedNotes = [...(diagram.notes ?? [])]
    .filter(
      (note) =>
        note.actors.length > 0 &&
        note.actors[0] !== undefined &&
        centreOf.has(note.actors[0])
    )
    .sort((a, b) => a.index - b.index || a.span.start.line - b.span.start.line);

  const rows: RowItem[] = [];
  let messageCursor = 0;
  let noteCursor = 0;
  const totalRows = validMessages.length + sortedNotes.length;
  const blocks = diagram.blocks ?? [];
  // Block pads shift rows as a y-offset function, never as extra rows: the
  // boundary at k gathers the top pads of blocks starting at k and the bottom
  // pads of blocks ending at k, and every row at or after k carries them.
  const padAt = new Array<number>(totalRows + 1).fill(0);
  for (const block of blocks) {
    for (const [at, pad] of [
      [block.startRow, BLOCK_PAD_TOP],
      [block.endRow, BLOCK_PAD_BOTTOM],
    ] as const) {
      if (at >= 0 && at <= totalRows) {
        padAt[at] = (padAt[at] ?? 0) + pad;
      }
    }
  }
  const cumExtra: number[] = [];
  let running = 0;
  for (const pad of padAt) {
    running += pad;
    cumExtra.push(running);
  }
  const extraAt = (pos: number): number =>
    cumExtra[Math.min(Math.max(pos, 0), totalRows)] ?? 0;
  const rowYOf = (pos: number): number =>
    participantBottom + FIRST_ROW_OFFSET + pos * ROW_H + extraAt(pos);

  for (let pos = 0; pos < totalRows; pos += 1) {
    const nextNote = sortedNotes[noteCursor];
    const nextMessage = validMessages[messageCursor];
    if (nextNote !== undefined && nextNote.index <= pos) {
      rows.push({ kind: 'note', note: nextNote, pos, y: rowYOf(pos) });
      noteCursor += 1;
    } else if (nextMessage !== undefined) {
      rows.push({
        kind: 'message',
        message: nextMessage.message,
        messageIndex: nextMessage.messageIndex,
        pos,
        y: rowYOf(pos),
      });
      messageCursor += 1;
    } else if (nextNote !== undefined) {
      rows.push({ kind: 'note', note: nextNote, pos, y: rowYOf(pos) });
      noteCursor += 1;
    }
  }

  const messages: MessagePlacement[] = rows.flatMap((row) =>
    row.kind === 'message'
      ? [
          {
            from: row.message.from,
            index: row.messageIndex,
            to: row.message.to,
            x1: centreOf.get(row.message.from) ?? 0,
            x2: centreOf.get(row.message.to) ?? 0,
            y: row.y,
          },
        ]
      : []
  );

  const notes: NotePlacement[] = rows.flatMap((row) => {
    if (row.kind !== 'note') {
      return [];
    }
    const { note } = row;
    const firstCx = centreOf.get(note.actors[0] ?? '');
    if (firstCx === undefined) {
      return [];
    }
    const placements: Record<SeqNote['placement'], { w: number; x: number }> = {
      left: {
        w: NOTE_W,
        x: Math.max(frame.x + 8, firstCx - NOTE_W - NOTE_SIDE_GAP),
      },
      over: (() => {
        const secondCx =
          note.actors.length > 1
            ? centreOf.get(note.actors[1] ?? '')
            : undefined;
        if (secondCx === undefined) {
          return { w: NOTE_W, x: firstCx - NOTE_W / 2 };
        }
        const w = Math.abs(secondCx - firstCx) + NOTE_W;

        return { w, x: (firstCx + secondCx) / 2 - w / 2 };
      })(),
      right: { w: NOTE_W, x: firstCx + NOTE_SIDE_GAP },
    };

    return [
      {
        h: NOTE_H,
        note,
        w: placements[note.placement].w,
        x: placements[note.placement].x,
        y: row.y,
      },
    ];
  });

  // Only the final boundary's pads extend past the last row, which already
  // carries every earlier pad.
  const contentBottom =
    (rows.at(-1)?.y ?? participantBottom) + (padAt[totalRows] ?? 0);
  const tailY = contentBottom + LIFELINE_TAIL;

  const bars: OpenBar[] = [];
  const stacks = new Map<string, OpenBar[]>();
  for (const activation of diagram.activations ?? []) {
    const cx = centreOf.get(activation.actor);
    if (cx === undefined) {
      continue;
    }
    if (activation.kind === 'activate') {
      const stack = stacks.get(activation.actor) ?? [];
      const startRow = rows.find(
        (row) =>
          row.pos >= activation.index && rowInvolves(row, activation.actor)
      );
      const bar: OpenBar = {
        actorId: activation.actor,
        cx,
        depth: stack.length,
        y0: startRow?.y ?? participantBottom + 8,
      };
      bars.push(bar);
      stacks.set(activation.actor, [...stack, bar]);
    } else {
      const stack = stacks.get(activation.actor) ?? [];
      const bar = stack.at(-1);
      if (bar === undefined) {
        continue;
      }
      stacks.set(activation.actor, stack.slice(0, -1));
      const endRow = [...rows]
        .reverse()
        .find(
          (row) =>
            row.pos < activation.index && rowInvolves(row, activation.actor)
        );
      bar.endY = endRow?.y ?? bar.y0;
    }
  }

  const activations: ActivationPlacement[] = bars.map((bar) => ({
    actorId: bar.actorId,
    h: Math.max((bar.endY ?? tailY) - bar.y0, ROW_H / 2),
    w: ACTIVATION_W,
    x: bar.cx - ACTIVATION_W / 2 + bar.depth * ACTIVATION_DEPTH_STEP,
    y: bar.y0,
  }));

  // An empty branch anchors both edges on its virtual boundary row: a strip
  // one pad either side of it, widened by strictly-inside pads at its edges.
  const strictlyInside = (other: SeqBlock, block: SeqBlock): boolean =>
    other.depth > block.depth &&
    other.startRow >= block.startRow &&
    other.endRow <= block.endRow;
  const blockPlacements: BlockPlacement[] = blocks.flatMap((block) => {
    const involved = participants.filter((participant) =>
      rows.some(
        (row) =>
          row.pos >= block.startRow &&
          row.pos < block.endRow &&
          rowInvolves(row, participant.id)
      )
    );
    const pool = involved.length > 0 ? involved : participants;
    const minCx = pool[0]?.cx;
    const maxCx = pool.at(-1)?.cx;
    if (minCx === undefined || maxCx === undefined) {
      return [];
    }
    let x = minCx - BLOCK_SIDE_PAD + block.depth * BLOCK_DEPTH_INSET;
    const right = maxCx + BLOCK_SIDE_PAD - block.depth * BLOCK_DEPTH_INSET;
    if (x < frame.x + 8) {
      x = frame.x + 8;
    }
    const w = Math.max(right - x, 24);
    const innerTop =
      blocks.filter(
        (other) =>
          strictlyInside(other, block) && other.startRow === block.startRow
      ).length * BLOCK_PAD_TOP;
    const innerBottom =
      blocks.filter(
        (other) => strictlyInside(other, block) && other.endRow === block.endRow
      ).length * BLOCK_PAD_BOTTOM;
    const y = rowYOf(block.startRow) - BLOCK_PAD_TOP - innerTop;
    const bottom =
      block.endRow <= block.startRow
        ? rowYOf(block.endRow) + BLOCK_PAD_BOTTOM + innerBottom
        : (rows[block.endRow - 1]?.y ?? rowYOf(block.endRow - 1)) +
          BLOCK_PAD_BOTTOM +
          innerBottom;

    return [{ block, h: bottom - y, w, x, y }];
  });

  return {
    activations,
    blocks: blockPlacements,
    contentBottom,
    messages,
    notes,
    participants,
    tailY,
  };
};
