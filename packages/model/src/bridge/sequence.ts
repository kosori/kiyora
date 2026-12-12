import { COLORS, type SequenceDiagram } from '@kiyora/dsl';
import type {
  ConnectorShape,
  Endpoint,
  FigureShape,
  FrameShape,
  Shape,
} from '../board/schema';
import type { Style } from '../board/shape-base';
import { nextId } from '../deck';
import { LAYOUT_INSET } from '../layout/layered';
import type { ParticipantPlacement } from '../layout/sequence';
import { layoutSequence } from '../layout/sequence';
import type { Measurer } from '../text/wrap';

/**
 * One message end bound to a participant: its bottom-centre anchor shifted
 * down to the message row by its offset, so the end follows the participant
 * when it is dragged and only the offset names where the row sits.
 */
const rowEnd = (
  participant: { id: string; placement: ParticipantPlacement },
  rowY: number
): Endpoint => ({
  anchor: {
    edge: 'bottom',
    fraction: 0.5,
    offset: {
      x: 0,
      y: rowY - (participant.placement.y + participant.placement.h),
    },
  },
  kind: 'bound',
  shapeId: participant.id,
});

/** The footprint of a connector between two points. */
const connectorBox = (
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { h: number; w: number; x: number; y: number } => ({
  h: Math.abs(y2 - y1),
  w: Math.abs(x2 - x1),
  x: Math.min(x1, x2),
  y: Math.min(y1, y2),
});

/**
 * Maps a sequence diagram onto shapes inside its frame: a rounded pastel
 * rectangle per participant in palette order, a dashed lifeline hanging from
 * each one's bottom centre to a bound tail below the last message, and a
 * straight bound-to-bound connector per message row. Every end past the
 * participant's bottom edge carries that gap as its anchor offset, so the
 * whole diagram follows its participants when one is dragged. Paint order is
 * participants, lifelines, then messages; the mapping dispatcher stamps the
 * title last. A message naming an unknown actor, or itself, stamps nothing.
 */
export const mapSequence = (
  diagram: SequenceDiagram,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[],
  insetTop: number = LAYOUT_INSET,
  measure?: Measurer
): Shape[] => {
  const layout = layoutSequence(diagram, frame, insetTop, measure);
  const used = new Set(existing.map((shape) => shape.id));

  const participantByActor = new Map<
    string,
    { id: string; placement: ParticipantPlacement }
  >();
  const participants: FigureShape[] = diagram.actors.flatMap((actor, index) => {
    const placement = layout.participants[index];
    if (placement === undefined) {
      return [];
    }
    const id = nextId('rectangle', used);
    participantByActor.set(actor.id, { id, placement });

    return [
      {
        h: placement.h,
        id,
        kind: 'rectangle',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        style: {
          ...style,
          corner: 'rounded',
          fill: COLORS[index % COLORS.length] ?? style.fill,
          fillStyle: 'pastel',
        },
        text: actor.label,
        w: placement.w,
        x: placement.x,
        y: placement.y,
      },
    ];
  });

  const lifelines: ConnectorShape[] = [...participantByActor.values()].map(
    ({ id: shapeId, placement }) => {
      const bottomY = placement.y + placement.h;
      const box = connectorBox(
        placement.cx,
        bottomY,
        placement.cx,
        layout.tailY
      );

      return {
        end: 'none',
        from: {
          anchor: { edge: 'bottom', fraction: 0.5 },
          kind: 'bound',
          shapeId,
        },
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        route: 'straight',
        start: 'none',
        style: { ...style, dash: 'dashed' },
        to: {
          anchor: {
            edge: 'bottom',
            fraction: 0.5,
            offset: { x: 0, y: layout.tailY - bottomY },
          },
          kind: 'bound',
          shapeId,
        },
        w: box.w,
        x: box.x,
        y: box.y,
      };
    }
  );

  const messages: ConnectorShape[] = layout.messages.flatMap((placement) => {
    const message = diagram.messages[placement.index];
    const fromParticipant = participantByActor.get(placement.from);
    const toParticipant = participantByActor.get(placement.to);
    if (
      message === undefined ||
      fromParticipant === undefined ||
      toParticipant === undefined
    ) {
      return [];
    }
    const box = connectorBox(
      placement.x1,
      placement.y,
      placement.x2,
      placement.y
    );

    return [
      {
        end: 'open-chevron',
        from: rowEnd(fromParticipant, placement.y),
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        route: 'straight',
        start: message.bidirectional === true ? 'open-chevron' : 'none',
        style: { ...style, dash: message.dashed === true ? 'dashed' : 'solid' },
        ...(message.label ? { text: message.label } : {}),
        to: rowEnd(toParticipant, placement.y),
        w: box.w,
        x: box.x,
        y: box.y,
      },
    ];
  });

  return [...participants, ...lifelines, ...messages];
};
