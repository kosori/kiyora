import type { Node } from '@kiyora/dsl';

/** One node's box size: its width and height in board units. */
export type NodeSize = { h: number; w: number };

/** A per-node size lookup, keyed by node id; `undefined` keeps the default size. */
export type NodeSizeOf = (nodeId: string) => NodeSize | undefined;

/** The size of node `index` in a resolved list, or the zero box when absent. */
const sizeAt = (sizes: readonly NodeSize[], index: number): NodeSize =>
  sizes[index] ?? { h: 0, w: 0 };

/**
 * Every node's size: what `sizeOf` names for it, else the fallback. Resolving
 * once here keeps the placement arithmetic below free of option plumbing, and
 * an absent `sizeOf` resolves every node to the fallback — the uniform sizes
 * the layered layout has always drawn.
 */
export const resolvedSizes = (
  nodes: readonly Pick<Node, 'id'>[],
  sizeOf: NodeSizeOf | undefined,
  fallback: NodeSize
): NodeSize[] =>
  nodes.map((node) => {
    const size = sizeOf?.(node.id);

    return size === undefined ? fallback : { h: size.h, w: size.w };
  });

/** A node's extent along the diagram's flow direction. */
export const mainSizeOf = (size: NodeSize, horizontal: boolean): number =>
  horizontal ? size.w : size.h;

/** A node's extent across its rank. */
export const crossSizeOf = (size: NodeSize, horizontal: boolean): number =>
  horizontal ? size.h : size.w;

/**
 * The thickness of each rank along the flow direction: the largest main size
 * among its nodes, so a tall table gives its whole rank room. Uniform sizes
 * give every rank the one default thickness.
 */
export const rankMainSizes = (
  byRank: readonly (readonly number[])[],
  sizes: readonly NodeSize[],
  horizontal: boolean
): number[] =>
  byRank.map((rank) =>
    Math.max(
      0,
      ...rank.map((index) => mainSizeOf(sizeAt(sizes, index), horizontal))
    )
  );

/**
 * Where each rank starts along the flow direction, measured from the first
 * rank's leading edge: every earlier rank's thickness plus the rank gap. The
 * last rank's offset plus its thickness is the content's main extent.
 */
export const rankMainOffsets = (
  mainSizes: readonly number[],
  gap: number
): number[] => {
  const offsets: number[] = [];
  let offset = 0;

  for (const thickness of mainSizes) {
    offsets.push(offset);
    offset += thickness + gap;
  }

  return offsets;
};

/**
 * One rank's cross extent: its nodes' cross sizes plus the gap between each
 * neighbouring pair. An empty rank takes no room.
 */
export const rankCrossSize = (
  rank: readonly number[],
  sizes: readonly NodeSize[],
  horizontal: boolean,
  gap: number
): number =>
  rank.length === 0
    ? 0
    : rank.reduce(
        (total, index) => total + crossSizeOf(sizeAt(sizes, index), horizontal),
        0
      ) +
      (rank.length - 1) * gap;

/**
 * Each node's cross offset within its rank, from the rank's leading cross
 * edge: every earlier node's cross size plus the gap between neighbours.
 * The first node sits at zero.
 */
export const rankCrossOffsets = (
  rank: readonly number[],
  sizes: readonly NodeSize[],
  horizontal: boolean,
  gap: number
): number[] => {
  const offsets: number[] = [];
  let offset = 0;

  for (const index of rank) {
    offsets.push(offset);
    offset += crossSizeOf(sizeAt(sizes, index), horizontal) + gap;
  }

  return offsets;
};
