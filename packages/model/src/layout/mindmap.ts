import type { MindMapBranch, MindMapDiagram } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import { LAYOUT_INSET } from './layered';

/** The width of one mindmap node, in board units. */
export const MINDMAP_NODE_W = 160;

/** The height of one mindmap node, in board units. */
export const MINDMAP_NODE_H = 40;

/** The vertical pitch of one leaf slot, in board units. */
export const MINDMAP_ROW_H = 56;

/** The horizontal gap between two depth columns, in board units. */
export const MINDMAP_COL_GAP = 56;

/** One mindmap node's box, keyed by its tree path and depth below the root. */
export type MindMapPlacement = Bounds & { depth: number; path: string };

/** What a mindmap layout produces: every branch placed, and where the content ends. */
export type MindMapLayout = {
  contentBottom: number;
  contentRight: number;
  nodes: MindMapPlacement[];
};

/** The path of the child at `index` below the branch at `parent`. */
export const mindMapChildPath = (parent: string, index: number): string =>
  parent === '' ? `${index}` : `${parent}/${index}`;

/**
 * Lays a mindmap tree out as a tidy tree growing right: leaves take one row
 * slot each in reading order, every parent centres on the midpoint of its
 * first and last leaf slot, and depth sets the column. The root's path is
 * the empty string and a child's path joins its index onto its parent's, so
 * two branches with the same label still place — and stamp — apart.
 *
 * `insetTop` is the y gap the frame keeps above the first slot — the mapping
 * passes the frame inset plus the title strip's height when the source stamps
 * a title, so the tree clears it.
 *
 * Pure and deterministic: the same diagram and frame produce the same boxes,
 * with placements in reading order and no measurement, clock or randomness.
 */
export const layoutMindmap = (
  diagram: MindMapDiagram,
  frame: Bounds,
  insetTop: number = LAYOUT_INSET
): MindMapLayout => {
  const nodes: MindMapPlacement[] = [];
  let leaf = 0;

  const centreOfSlot = (slot: number): number =>
    frame.y + insetTop + slot * MINDMAP_ROW_H + MINDMAP_NODE_H / 2;

  /** Places `branch` and its subtree, returning the span of leaf slots it took. */
  const place = (
    branch: MindMapBranch,
    path: string,
    depth: number
  ): { first: number; last: number } => {
    const slot = nodes.length;
    nodes.push({
      depth,
      h: MINDMAP_NODE_H,
      path,
      w: MINDMAP_NODE_W,
      x: 0,
      y: 0,
    });
    const x =
      frame.x + LAYOUT_INSET + depth * (MINDMAP_NODE_W + MINDMAP_COL_GAP);

    if (branch.children.length === 0) {
      const own = leaf;
      leaf += 1;
      nodes[slot] = {
        depth,
        h: MINDMAP_NODE_H,
        path,
        w: MINDMAP_NODE_W,
        x,
        y: frame.y + insetTop + own * MINDMAP_ROW_H,
      };

      return { first: own, last: own };
    }

    const ranges = branch.children.map((child, index) =>
      place(child, mindMapChildPath(path, index), depth + 1)
    );
    const first = ranges[0]?.first ?? leaf;
    const last = ranges.at(-1)?.last ?? first;
    const centre = (centreOfSlot(first) + centreOfSlot(last)) / 2;
    nodes[slot] = {
      depth,
      h: MINDMAP_NODE_H,
      path,
      w: MINDMAP_NODE_W,
      x,
      y: centre - MINDMAP_NODE_H / 2,
    };

    return { first, last };
  };

  place(diagram.root, '', 0);

  return {
    contentBottom: Math.max(
      ...nodes.map((node) => node.y + node.h),
      frame.y + insetTop
    ),
    contentRight: Math.max(
      ...nodes.map((node) => node.x + node.w),
      frame.x + LAYOUT_INSET
    ),
    nodes,
  };
};
