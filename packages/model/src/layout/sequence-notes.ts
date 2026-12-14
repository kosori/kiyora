import type { SeqNote } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';

/** The width of a note placed beside or over one participant, in board units. */
export const NOTE_W = 160;

/** The authored height of a note, in board units. */
export const NOTE_H = 56;

/** The gap a side note keeps from its participant's lifeline, in board units. */
const NOTE_SIDE_GAP = 12;

/** How far a note keeps from the frame's edge, in board units. */
const NOTE_FRAME_INSET = 8;

/** One note's box, carrying the note it was placed for. */
export type NotePlacement = Bounds & { note: SeqNote };

/**
 * The x a note box of width `w` keeps inside `frame`: never left of the frame
 * inset, and pulled back from the right edge when the box fits the frame's
 * span. A box wider than that span keeps the left inset and overflows right,
 * there being nowhere inside for it to go.
 */
const clampedNoteX = (x: number, w: number, frame: Bounds): number => {
  const left = Math.max(frame.x + NOTE_FRAME_INSET, x);
  if (w <= frame.w - NOTE_FRAME_INSET * 2) {
    return Math.min(left, frame.x + frame.w - NOTE_FRAME_INSET - w);
  }

  return left;
};

/**
 * The box a note takes beside or over its participants: `left` and `right`
 * sit a gap from the first actor's lifeline, `over` one centres on that
 * actor, and `over` a pair spans from the first actor to the second. The x
 * is clamped inside the frame either way; the width never changes.
 */
export const noteBoxFor = (
  note: SeqNote,
  firstCx: number,
  centreOf: ReadonlyMap<string, number>,
  frame: Bounds
): { w: number; x: number } => {
  const secondCx =
    note.actors.length > 1 ? centreOf.get(note.actors[1] ?? '') : undefined;
  let box: { w: number; x: number };
  if (note.placement === 'left') {
    box = { w: NOTE_W, x: firstCx - NOTE_W - NOTE_SIDE_GAP };
  } else if (note.placement === 'right') {
    box = { w: NOTE_W, x: firstCx + NOTE_SIDE_GAP };
  } else if (secondCx === undefined) {
    box = { w: NOTE_W, x: firstCx - NOTE_W / 2 };
  } else {
    const w = Math.abs(secondCx - firstCx) + NOTE_W;
    box = { w, x: (firstCx + secondCx) / 2 - w / 2 };
  }

  return { w: box.w, x: clampedNoteX(box.x, box.w, frame) };
};
