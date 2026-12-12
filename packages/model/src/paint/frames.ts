import type { FrameShape } from '../board/schema';
import { paintBox, styledPath } from './box';
import { rectanglePath } from './figures';
import {
  FRAME_CHROME,
  type FrameChromePath,
  type FrameChromeRole,
} from './frame-geometry';
import type { Paint, PaintContext, PaintPath } from './paint';
import { FOREGROUND, paintColour } from './palette';
import { roundedRect } from './shape-path';

/** The corner radius a rounded plain frame paints, in board units. */
const FRAME_RADIUS = 12;

/**
 * How the foreground inks each piece of device chrome: a bar is a tinted band,
 * a detail is a stroke, and a dot is a small solid. The body is absent because
 * it wears the frame's own fill and stroke, which keeps the shape a person
 * styled. Alpha scales with the shape's opacity, like every other paint.
 */
const CHROME_INK: Record<
  Exclude<FrameChromeRole, 'body'>,
  { fill?: number; stroke?: number; strokeWidth: number }
> = {
  bar: { fill: 0.08, stroke: 0.2, strokeWidth: 1 },
  dot: { fill: 0.45, strokeWidth: 0 },
  line: { stroke: 0.35, strokeWidth: 2 },
};

/** One piece of chrome, in the role's ink rather than the frame's fill. */
const chromePath = (
  chrome: FrameChromePath,
  shape: FrameShape,
  context: PaintContext
): PaintPath => {
  if (chrome.role === 'body') {
    return styledPath(chrome.d, shape, context);
  }
  const ink = CHROME_INK[chrome.role];

  return {
    d: chrome.d,
    ...(ink.fill === undefined
      ? {}
      : {
          fill: paintColour(
            FOREGROUND,
            context.theme,
            ink.fill * shape.opacity
          ),
        }),
    ...(ink.stroke === undefined
      ? {}
      : {
          stroke: paintColour(
            FOREGROUND,
            context.theme,
            ink.stroke * shape.opacity
          ),
        }),
    ...(ink.strokeWidth === 0 ? {} : { strokeWidth: ink.strokeWidth }),
  };
};

/**
 * Paints one frame: the box its author drew, or — for a device variant — that
 * box with the variant's chrome inside it, and, when it clips, the authored box
 * as the region its members are held inside. The chrome is painted before the
 * members, and never shrinks the clip, so a member keeps every inch its author
 * gave it and is drawn over the chrome rather than under it or outside it. A
 * plain frame whose corner asks for rounded corners paints them at the frame
 * radius; every other plain frame keeps the sharp box it has always drawn.
 */
export const paintFrame = (shape: FrameShape, context: PaintContext): Paint => {
  const chrome =
    shape.w > 0 && shape.h > 0 ? FRAME_CHROME[shape.variant](shape) : [];
  const plain =
    shape.variant === 'plain' &&
    shape.style.corner === 'rounded' &&
    shape.w > 0 &&
    shape.h > 0
      ? [styledPath(roundedRect(shape, FRAME_RADIUS), shape, context)]
      : paintBox(shape, context);

  return {
    children: [],
    clip: shape.clip ? rectanglePath(shape) : undefined,
    paths:
      chrome.length === 0
        ? plain
        : chrome.map((piece) => chromePath(piece, shape, context)),
  };
};
