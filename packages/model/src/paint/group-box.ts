import type { Shape } from '../board/schema';
import type { Bounds } from './figures';

/** The gap a labelled group's container keeps from what it holds, on its sides and foot. */
export const GROUP_PAD = 16;

/** The height of the strip at a labelled group's head where its label sits. */
export const GROUP_LABEL_STRIP = 24;

/** The alpha a labelled group's container paints its own colour at. */
export const GROUP_ALPHA = 0.1;

/** How far a labelled group's container reaches above what it holds: label strip plus pad. */
export const GROUP_TOP_PAD = GROUP_LABEL_STRIP + GROUP_PAD;

/** Whether a shape is a group carrying a label a container can paint. */
export const isLabelledGroup = (shape: Shape): boolean =>
  shape.kind === 'group' && Boolean(shape.text?.trim());

/** A raw box grown into the container a labelled group paints around it. */
export const paddedBounds = (raw: Bounds): Bounds => ({
  h: raw.h + GROUP_TOP_PAD + GROUP_PAD,
  w: raw.w + GROUP_PAD * 2,
  x: raw.x - GROUP_PAD,
  y: raw.y - GROUP_TOP_PAD,
});
