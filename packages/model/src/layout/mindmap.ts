import type { MindMapBranch, MindMapDiagram } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import { parseRuns } from '../text/markdown';
import type { Measurer } from '../text/wrap';
import { LAYOUT_INSET } from './layered';

/**
 * The label sizes a mindmap paints by depth below the root, root first. These
 * are Kiyora's own steps down the tree, not a borrowed product's measurements.
 */
export const MINDMAP_DEPTH_FONT = [24, 20, 16] as const;

/** The width of one mindmap node at each depth when no measurer sizes it. */
export const MINDMAP_DEPTH_W = [150, 120, 96] as const;

/** The height of one mindmap node at each depth, measured or not. */
export const MINDMAP_DEPTH_H = [66, 50, 40] as const;

/** The gap a leaf slot keeps below the tallest leaf, in board units. */
export const MINDMAP_ROW_GAP = 16;

/**
 * The edge-to-edge gap between a parent and its child along the tree, in board
 * units. It is scaled to these node sizes rather than copied from a larger
 * mindmap's spacing.
 */
export const MINDMAP_COL_GAP = 64;

/** The widest box a measured mindmap label may give its node, in board units. */
export const MINDMAP_MAX_W = 260;

/** How far past its measured width a mindmap label may widen its node. */
const MINDMAP_LABEL_WIDENING = 40;

/** One mindmap node's box, keyed by its tree path and depth below the root. */
export type MindMapPlacement = Bounds & { depth: number; path: string };

/** What a mindmap layout produces: every branch placed, and where the content ends. */
export type MindMapLayout = {
  contentBottom: number;
  contentRight: number;
  nodes: MindMapPlacement[];
};

/** What a mindmap layout call may override: the title strip's clearance and a text measurer. */
export type MindMapLayoutOptions = {
  insetTop?: number;
  measure?: Measurer;
};

/** The path of the child at `index` below the branch at `parent`. */
export const mindMapChildPath = (parent: string, index: number): string =>
  parent === '' ? `${index}` : `${parent}/${index}`;

/** The per-depth constant at `depth`, the deepest step once the tree runs past it. */
const atDepth = (sizes: readonly number[], depth: number): number =>
  sizes[Math.min(depth, sizes.length - 1)] ?? 0;

/** The font size a mindmap node at `depth` paints its label at. */
export const mindmapFontSize = (depth: number): number =>
  atDepth(MINDMAP_DEPTH_FONT, depth);

/** The widest line of `label`, each hard-broken line measured run by run at `size`. */
const widestLine = (label: string, size: number, measure: Measurer): number =>
  Math.max(
    0,
    ...label.split('\n').map((line) =>
      parseRuns(line).reduce(
        (total, run) =>
          total +
          measure({
            bold: run.bold,
            code: run.code,
            italic: run.italic,
            size,
            text: run.text,
          }),
        0
      )
    )
  );

/** The box one node at `depth` takes: measured width between its depth floor and the cap, else the depth box. */
const sizeOf = (
  label: string,
  depth: number,
  measure?: Measurer
): { h: number; w: number } => {
  const h = atDepth(MINDMAP_DEPTH_H, depth);
  const minW = atDepth(MINDMAP_DEPTH_W, depth);
  if (measure === undefined) {
    return { h, w: minW };
  }
  const w = Math.min(
    MINDMAP_MAX_W,
    Math.max(
      minW,
      widestLine(label, mindmapFontSize(depth), measure) +
        MINDMAP_LABEL_WIDENING
    )
  );

  return { h, w };
};

/** The node count of one subtree, the branch itself included. */
const countOf = (branch: MindMapBranch): number =>
  1 + branch.children.reduce((total, child) => total + countOf(child), 0);

/**
 * Lays a mindmap tree out two-sided around its root. Each top-level branch
 * joins the lighter side by subtree node count, ties to the right, and grows
 * outward from there: right branches step right by depth, left branches step
 * left. On each side leaves take one row slot each in reading order — the
 * slot pitch is the tallest leaf plus the row gap — and every parent centres
 * on the midpoint of its first and last leaf. The root sits clear of the
 * widest left path and centres on the combined leaf span of both sides. A
 * node's size falls back to its depth box unless a measurer widens it to fit
 * its label at that depth's font size.
 *
 * The root's path is the empty string and a child's path joins its index onto
 * its parent's, so two branches with the same label still place — and stamp —
 * apart.
 *
 * `insetTop` is the y gap the frame keeps above the first slot — the mapping
 * passes the frame inset plus the title strip's height when the source stamps
 * a title, so the tree clears it.
 *
 * Pure and deterministic given its options: the same diagram, frame and
 * measurer produce the same boxes, with placements in reading order and no
 * clock or randomness.
 */
export const layoutMindmap = (
  diagram: MindMapDiagram,
  frame: Bounds,
  options: MindMapLayoutOptions = {}
): MindMapLayout => {
  const { measure } = options;
  const insetTop = options.insetTop ?? LAYOUT_INSET;

  const sizes = new Map<string, { h: number; w: number }>();
  let maxLeafH = 0;
  /** Records one branch's box, then walks its children carrying depth and path down. */
  const collect = (
    branch: MindMapBranch,
    path: string,
    depth: number
  ): void => {
    const size = sizeOf(branch.label, depth, measure);
    sizes.set(path, size);
    if (branch.children.length === 0) {
      maxLeafH = Math.max(maxLeafH, size.h);
    }
    for (const [index, child] of branch.children.entries()) {
      collect(child, mindMapChildPath(path, index), depth + 1);
    }
  };
  collect(diagram.root, '', 0);

  const sizeAt = (path: string): { h: number; w: number } =>
    sizes.get(path) ?? { h: 0, w: 0 };
  const slotPitch = maxLeafH + MINDMAP_ROW_GAP;
  const topY = frame.y + insetTop;

  const totals = { left: 0, right: 0 };
  const sides: ('left' | 'right')[] = diagram.root.children.map((child) => {
    const side = totals.left < totals.right ? 'left' : 'right';
    totals[side] += countOf(child);

    return side;
  });

  /** How far one branch's subtree reaches from the branch's near edge, gaps included. */
  const extentOf = (branch: MindMapBranch, path: string): number => {
    const size = sizeAt(path);
    if (branch.children.length === 0) {
      return size.w;
    }

    return (
      size.w +
      MINDMAP_COL_GAP +
      Math.max(
        ...branch.children.map((child, index) =>
          extentOf(child, mindMapChildPath(path, index))
        )
      )
    );
  };

  let leftExtent = 0;
  for (const [index, child] of diagram.root.children.entries()) {
    if (sides[index] === 'left') {
      leftExtent = Math.max(
        leftExtent,
        MINDMAP_COL_GAP + extentOf(child, `${index}`)
      );
    }
  }
  const rootX = frame.x + LAYOUT_INSET + leftExtent;

  const nodes: MindMapPlacement[] = [];
  const leafSlot = { left: 0, right: 0 };
  let leafTop = Number.POSITIVE_INFINITY;
  let leafBottom = Number.NEGATIVE_INFINITY;

  /** Places `branch` and its subtree, returning the centres of its first and last leaves. */
  const place = (
    branch: MindMapBranch,
    path: string,
    depth: number,
    side: 'left' | 'right',
    x: number
  ): { first: number; last: number } => {
    const size = sizeAt(path);
    const slot = nodes.length;
    nodes.push({ depth, h: size.h, path, w: size.w, x, y: 0 });

    if (branch.children.length === 0) {
      const own = leafSlot[side];
      leafSlot[side] += 1;
      const y = topY + own * slotPitch;
      nodes[slot] = { depth, h: size.h, path, w: size.w, x, y };
      leafTop = Math.min(leafTop, y);
      leafBottom = Math.max(leafBottom, y + size.h);
      const centre = y + size.h / 2;

      return { first: centre, last: centre };
    }

    const ranges = branch.children.map((child, index) => {
      const childPath = mindMapChildPath(path, index);
      const childSide = depth === 0 ? (sides[index] ?? 'right') : side;
      const childSize = sizeAt(childPath);
      const childX =
        childSide === 'right'
          ? x + size.w + MINDMAP_COL_GAP
          : x - MINDMAP_COL_GAP - childSize.w;

      return place(child, childPath, depth + 1, childSide, childX);
    });
    const first = ranges[0]?.first ?? topY;
    const last = ranges.at(-1)?.last ?? first;
    const centre =
      depth === 0 ? (leafTop + leafBottom) / 2 : (first + last) / 2;
    nodes[slot] = {
      depth,
      h: size.h,
      path,
      w: size.w,
      x,
      y: centre - size.h / 2,
    };

    return { first, last };
  };

  place(diagram.root, '', 0, 'right', rootX);

  return {
    contentBottom: Math.max(...nodes.map((node) => node.y + node.h), topY),
    contentRight: Math.max(
      ...nodes.map((node) => node.x + node.w),
      frame.x + LAYOUT_INSET
    ),
    nodes,
  };
};
