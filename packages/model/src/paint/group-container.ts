import type { GroupShape, Shape } from '../board/schema';
import { TEXT_PADDING, textInBox } from '../text/layout';
import { boxPath } from './box';
import { shapeBounds } from './figures';
import { GROUP_ALPHA, GROUP_LABEL_STRIP } from './group-box';
import type { Paint, PaintContext } from './paint';
import { FOREGROUND, paintColour } from './palette';
import { roundedRect } from './shape-path';

/**
 * Paints one labelled group: the container its label earns, derived from what
 * it holds rather than read from its stored box — a rounded box when its
 * corner asks, filled with its own colour at the group alpha whatever its
 * fill style, stroked in the foreground ink, and its label in the strip at
 * its head. The container starts below that strip, so the label sits outside
 * and above the box it names; the padded bounds still hold both. An empty
 * group paints nothing. The members paint themselves through the nesting the
 * walker builds, over this container.
 */
export const paintGroupContainer = (
  group: GroupShape,
  shapes: readonly Shape[],
  context: PaintContext
): Paint => {
  const bounds = shapeBounds(group, shapes);
  if (bounds.w === 0 && bounds.h === 0) {
    return { children: [], paths: [] };
  }
  if (context.measure === undefined) {
    throw new Error('painting text needs a measurer on the context');
  }
  const pseudo: GroupShape = {
    ...group,
    h: bounds.h - GROUP_LABEL_STRIP,
    rotation: 0,
    w: bounds.w,
    x: bounds.x,
    y: bounds.y + GROUP_LABEL_STRIP,
  };
  const base = boxPath(pseudo, context);
  const d =
    group.style.corner === 'rounded'
      ? roundedRect(pseudo, Math.min(12, Math.min(pseudo.w, pseudo.h) / 2))
      : base.d;
  const ink = paintColour(FOREGROUND, context.theme, group.opacity);
  const labelInk = paintColour('gray', context.theme, group.opacity);
  const text = textInBox(
    {
      h: GROUP_LABEL_STRIP,
      w: bounds.w,
      x: bounds.x - TEXT_PADDING,
      y: bounds.y,
    },
    group.text ?? '',
    { align: 'left', size: 14, valign: 'bottom' },
    context.measure,
    labelInk
  );

  return {
    children: [],
    paths: [
      {
        ...base,
        d,
        fill: paintColour(
          group.style.fill,
          context.theme,
          GROUP_ALPHA * group.opacity
        ),
        stroke: ink,
        strokeWidth: group.style.strokeWidth,
      },
    ],
    ...(text.length === 0 ? {} : { text }),
  };
};
