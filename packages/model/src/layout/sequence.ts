import type { SequenceDiagram } from '@kiyora/dsl';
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

/** One participant's box, and the x its lifeline hangs from. */
export type ParticipantPlacement = Bounds & { cx: number; id: string };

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
  contentBottom: number;
  messages: MessagePlacement[];
  participants: ParticipantPlacement[];
  tailY: number;
};

/**
 * Lays a sequence diagram out: participants in a row across the top of the
 * frame, their lifelines hanging down, and one message row per message below
 * them. `insetTop` is the y gap the frame keeps above the participant row —
 * the mapping passes the frame inset plus the title strip's height when the
 * source stamps a title, so the row clears it.
 *
 * Pure and deterministic: the same diagram and frame produce the same boxes,
 * with participants and messages in source order and no clock or randomness.
 * Given a measurer, each participant box shrink-to-fits its label between the
 * sequence family's own bounds; without one, every participant takes the
 * default width. A message naming an unknown actor, or itself, takes no row.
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
  const messages: MessagePlacement[] = [];

  for (const [index, message] of diagram.messages.entries()) {
    const x1 = centreOf.get(message.from);
    const x2 = centreOf.get(message.to);
    if (x1 === undefined || x2 === undefined || message.from === message.to) {
      continue;
    }
    messages.push({
      from: message.from,
      index,
      to: message.to,
      x1,
      x2,
      y: participantBottom + FIRST_ROW_OFFSET + messages.length * ROW_H,
    });
  }

  const contentBottom = messages.at(-1)?.y ?? participantBottom;

  return {
    contentBottom,
    messages,
    participants,
    tailY: contentBottom + LIFELINE_TAIL,
  };
};
