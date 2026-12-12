import type { Group } from '@kiyora/dsl';
import type { GroupShape } from '../board/schema';
import type { Style } from '../board/shape-base';
import { nextId } from '../deck';
import type { Bounds } from '../paint/figures';
import { GROUP_CYCLE, groupStyle } from './vocabulary';

/** The gap a grouped diagram keeps, so a labelled group's padded container stays inside the frame. */
export const GROUP_INSET = 48;

/** The box a connector falls back to when an end cannot be placed. */
export const fallbackBox = (frame: Bounds): Bounds => ({
  h: 0,
  w: 0,
  x: frame.x,
  y: frame.y,
});

/** The footprint of a connector between the boxes of the shapes it joins. */
export const connectorBox = (
  from: Bounds | undefined,
  to: Bounds | undefined,
  frame: Bounds
): Bounds => {
  if (from === undefined || to === undefined) {
    return fallbackBox(frame);
  }
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);

  return {
    h: Math.max(from.y + from.h, to.y + to.h) - y,
    w: Math.max(from.x + from.w, to.x + to.w) - x,
    x,
    y,
  };
};

/** What stamped groups leave behind: the shapes, and where each source group landed. */
export type StampedGroups = {
  groups: GroupShape[];
  ids: Map<string, string>;
};

/**
 * Stamps one Group per source group at the box the layout derived for it,
 * carrying its label as text and its colour over the frame's style. A group's
 * parent is the stamped id of its source parent, else the frame, and a group
 * the layout placed nowhere falls back to the frame's corner. `used` takes
 * each minted id, so the caller's later shapes never reclaim one.
 */
export const stampGroups = (
  sourceGroups: readonly Group[],
  boxes: ReadonlyMap<string, Bounds>,
  frame: Bounds & { id: string },
  style: Style,
  used: Set<string>
): StampedGroups => {
  const entries = sourceGroups.map((group) => ({
    group,
    id: nextId('group', used),
  }));
  const ids = new Map(entries.map((entry) => [entry.group.id, entry.id]));

  const siblingCounts = new Map<string, number>();
  const groups: GroupShape[] = entries.map(({ group, id }) => {
    const box = boxes.get(group.id) ?? fallbackBox(frame);
    const parentKey = group.parent ?? frame.id;
    const siblingIndex = siblingCounts.get(parentKey) ?? 0;
    siblingCounts.set(parentKey, siblingIndex + 1);
    const colour =
      group.color ?? GROUP_CYCLE[siblingIndex % GROUP_CYCLE.length];

    return {
      h: box.h,
      id,
      kind: 'group',
      locked: false,
      opacity: 1,
      parentId:
        group.parent === undefined
          ? frame.id
          : (ids.get(group.parent) ?? frame.id),
      rotation: 0,
      style: groupStyle(style, group, colour),
      ...(group.label ? { text: group.label } : {}),
      w: box.w,
      x: box.x,
      y: box.y,
    };
  });

  return { groups, ids };
};
