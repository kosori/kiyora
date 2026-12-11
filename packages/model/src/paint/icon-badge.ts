import type { Badge, FigureShape } from '../board/schema';
import { formatNumber } from '../format';
import { ICON_VIEWBOX } from '../icons/icon-set';
import type { PaintContext, PaintPath } from './paint';
import { CANVAS_ENTRY, FOREGROUND, paintColour } from './palette';

/**
 * The badge's own sizes, in board units: a square chip hung over its figure's
 * top-left corner by a small overlap, its glyph fitted into the chip's inner
 * square. These are Kiyora's constants, chosen here rather than measured from
 * any other product's rendering.
 */
const BADGE_SIZE = 24;
const BADGE_INNER = 16;
const BADGE_OVERLAP = 6;

/** The badge's stroke, in board units, for both the chip and its glyph. */
const BADGE_STROKE_WIDTH = 1.5;

/** A rounded square at `x`, `y`, tracing the chip with round corners. */
const chipPath = (x: number, y: number): string => {
  const radius = BADGE_SIZE / 4;
  const far = BADGE_SIZE - radius;
  const near = radius;

  return [
    `M ${formatNumber(x + near)} ${formatNumber(y)}`,
    `L ${formatNumber(x + far)} ${formatNumber(y)}`,
    `A ${radius} ${radius} 0 0 1 ${formatNumber(x + BADGE_SIZE)} ${formatNumber(y + near)}`,
    `L ${formatNumber(x + BADGE_SIZE)} ${formatNumber(y + far)}`,
    `A ${radius} ${radius} 0 0 1 ${formatNumber(x + far)} ${formatNumber(y + BADGE_SIZE)}`,
    `L ${formatNumber(x + near)} ${formatNumber(y + BADGE_SIZE)}`,
    `A ${radius} ${radius} 0 0 1 ${formatNumber(x)} ${formatNumber(y + far)}`,
    `L ${formatNumber(x)} ${formatNumber(y + near)}`,
    `A ${radius} ${radius} 0 0 1 ${formatNumber(x + near)} ${formatNumber(y)} Z`,
  ].join(' ');
};

/**
 * The paint for one figure's badge: a canvas-coloured chip in the foreground
 * stroke, hung over the figure's top-left corner, with the badge's icon fitted
 * into the chip's inner square. The chip is authored in the figure's unrotated
 * box and both paths turn with the figure, like `paintFigure` turns its own.
 * A name the supplied dataset does not know paints nothing — no placeholder —
 * because a badge is decoration on a figure that already reads without it.
 */
export const paintIconBadge = (
  badge: Badge,
  shape: FigureShape,
  context: PaintContext
): PaintPath[] => {
  const glyph = context.icons?.[badge.name];
  if (glyph === undefined) {
    return [];
  }
  const stroke = paintColour(FOREGROUND, context.theme, shape.opacity);
  const chipX = shape.x - BADGE_OVERLAP;
  const chipY = shape.y - BADGE_OVERLAP;
  const inner = (BADGE_SIZE - BADGE_INNER) / 2;
  const scale = BADGE_INNER / ICON_VIEWBOX;
  const turn =
    shape.rotation === 0
      ? ''
      : `rotate(${formatNumber(shape.rotation)} ${formatNumber(shape.x + shape.w / 2)} ${formatNumber(shape.y + shape.h / 2)}) `;

  return [
    {
      d: chipPath(chipX, chipY),
      fill: CANVAS_ENTRY[context.theme],
      stroke,
      strokeWidth: BADGE_STROKE_WIDTH,
      ...(turn === '' ? {} : { transform: turn.trimEnd() }),
    },
    {
      d: glyph,
      fill: 'none',
      stroke,
      strokeWidth: BADGE_STROKE_WIDTH / scale,
      transform: `${turn}translate(${formatNumber(chipX + inner)} ${formatNumber(chipY + inner)}) scale(${formatNumber(scale)})`,
    },
  ];
};
