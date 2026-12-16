import type { GraphDiagram } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import type { Measurer } from '../text/wrap';
import { alignPlacements, alignSpine, pushOutOutsiders } from './alignment';
import { placeInLanes } from './lanes';
import { orderRanks } from './ordering';
import {
  componentsOf,
  crossRankNeighbours,
  groupChainOf,
  linksOf,
  membersOf,
  ranksByNode,
  ranksOf,
  unionOf,
} from './ranks';
import {
  LAYOUT_NODE,
  labelSizeOf,
  type NodeSizeOf,
  rankCrossOffsets,
  rankCrossSize,
  rankMainOffsets,
  rankMainSizes,
  resolvedSizes,
} from './sizing';

export type { NodeSize, NodeSizeOf } from './sizing';

/** The four directions a layered graph can flow in. */
export const LAYOUT_DIRECTIONS = ['right', 'down', 'left', 'up'] as const;

/** A direction a graph flows in. */
export type LayoutDirection = (typeof LAYOUT_DIRECTIONS)[number];

/** The direction a graph flows in when its Source names none. */
export const DEFAULT_LAYOUT_DIRECTION: LayoutDirection = 'down';

/** The gap a laid-out node keeps from the frame's leading edges, in board units. */
export const LAYOUT_INSET = 24;

/** The gap between two nodes on one rank, in board units. */
export const LAYOUT_GAP = 40;

/** The gap between two ranks, in board units. */
export const LAYOUT_RANK_GAP = 80;

/** One node's box, and the rank the graph put it on. */
export type NodePlacement = Bounds & { id: string; rank: number };

/** A group's derived box: everything its member nodes occupy. */
export type GroupPlacement = Bounds & { id: string };

/** What the layout produces: every node placed, and every non-empty group boxed. */
export type Layout = {
  groups: GroupPlacement[];
  nodes: NodePlacement[];
};

/**
 * What a layout call may override: the diagram's direction, the frame's inset,
 * a per-node size, a text measurer, the label size a `font-size:` directive
 * asks for, and any `spine:` chains to align. A node `sizeOf` leaves
 * undefined takes the default box, so a call that names no size lays out
 * exactly as one that never could; a measurer sizes each node by its label
 * instead, widen-only, and an explicit `sizeOf` still wins over it. Absent a
 * `fontSize`, labels measure at the default size exactly as before.
 */
export type LayoutOptions = {
  direction?: LayoutDirection;
  fontSize?: number;
  inset?: number;
  /** Top-level group ids, in source order, laid out lane by lane; absent or empty keeps the global layout. */
  lanes?: readonly string[];
  measure?: Measurer;
  sizeOf?: NodeSizeOf;
  /** `spine:` chains, each a group of node ids in chain order. */
  spine?: string[][];
};

/**
 * Lays a graph out in layers: it ranks every node by its distance along the
 * diagram's direction, orders each rank group-contiguously and by constrained
 * barycentres, places each rank across that direction keeping the frame's
 * leading inset and centring every rank block on the widest, then aligns each
 * node across its rank to the median centre of its predecessors in the rank
 * before, aligns any `spine:` chains onto their first node's centre (clamped
 * between their rank-mates, in `alignment.ts`), and pushes any outsider out
 * of a group's padded box. A cycle is one
 * rank, a disconnected node joins the first rank, and an edge that names a
 * group is an edge from every member.
 *
 * With `lanes`, the layout instead partitions nodes by their outermost group
 * among those ids (ungrouped nodes last, in a pseudo-lane), ranks and orders
 * each lane on its intra-lane links only, and stacks the lanes as bands
 * sharing one leading inset, every lane group boxed to the widest lane's
 * width. Alignment, spine and push-out are skipped in lanes mode — per-lane
 * alignment is deferred — while absent or empty `lanes` keeps the global
 * layout above exactly.
 *
 * A node's size comes from `sizeOf` when the call names one, else from its
 * label's measured size when the call hands over a measurer, else the default
 * box: a rank is as thick as its largest node along the flow, and each node
 * takes its own cross size within its rank. With neither, every size is the
 * default, and the boxes are the ones this layout has always produced.
 *
 * Pure and deterministic given its options: the same diagram, frame and
 * measurer produce the same boxes, with nodes in source order and no clock or
 * randomness.
 */
export const layoutGraph = (
  diagram: GraphDiagram,
  frame: Bounds,
  options: LayoutOptions = {}
): Layout => {
  const { nodes } = diagram;
  if (nodes.length === 0) {
    return { groups: [], nodes: [] };
  }

  const direction =
    options.direction ?? diagram.direction ?? DEFAULT_LAYOUT_DIRECTION;
  const inset = options.inset ?? LAYOUT_INSET;
  const groupsById = new Map(diagram.groups.map((group) => [group.id, group]));
  const chains = nodes.map((node) => groupChainOf(node, groupsById));
  const members = membersOf(chains, diagram.groups);
  const nodeIndex = new Map<string, number>();
  for (const [index, node] of nodes.entries()) {
    if (!nodeIndex.has(node.id)) {
      nodeIndex.set(node.id, index);
    }
  }

  const links = linksOf(diagram, members, nodeIndex);
  const sizes = resolvedSizes(
    nodes,
    options.sizeOf ??
      (options.measure === undefined
        ? undefined
        : labelSizeOf(nodes, options.measure, options.fontSize)),
    LAYOUT_NODE
  );
  const groupIndex = new Map(
    diagram.groups.map((group, index) => [group.id, index])
  );
  const horizontal = direction === 'right' || direction === 'left';
  const laneIds = [...new Set(options.lanes ?? [])];
  const laneSet = new Set(laneIds);

  /** Every non-empty group's union box, a lane group stretched to `stretchMain` along the flow when it is positive. */
  const deriveGroups = (
    all: readonly (NodePlacement | undefined)[],
    stretchMain: number
  ): GroupPlacement[] => {
    const derived: GroupPlacement[] = [];
    for (const group of diagram.groups) {
      const union = unionOf(
        (members.get(group.id) ?? []).flatMap((index) => {
          const placement = all[index];
          return placement === undefined ? [] : [placement];
        })
      );
      if (union === null) {
        continue;
      }
      let box = union;
      if (stretchMain > 0 && laneSet.has(group.id)) {
        if (horizontal && direction === 'left') {
          box = { ...box, w: stretchMain, x: box.x + box.w - stretchMain };
        } else if (horizontal) {
          box = { ...box, w: stretchMain };
        } else if (direction === 'up') {
          box = { ...box, h: stretchMain, y: box.y + box.h - stretchMain };
        } else {
          box = { ...box, h: stretchMain };
        }
      }
      derived.push({ ...box, id: group.id });
    }

    return derived;
  };

  if (laneIds.length > 0) {
    const { placements: lanePlacements, widestMain } = placeInLanes({
      chains,
      frame,
      gap: LAYOUT_GAP,
      groupIndex,
      horizontal,
      inset,
      lanes: laneIds,
      links,
      nodes,
      rankGap: LAYOUT_RANK_GAP,
      reverse: direction === 'left' || direction === 'up',
      sizes,
    });
    const placed = lanePlacements.filter(
      (placement): placement is NodePlacement => placement !== undefined
    );

    return { groups: deriveGroups(lanePlacements, widestMain), nodes: placed };
  }

  const ranks = ranksOf(nodes.length, links, componentsOf(nodes.length, links));
  const neighbours = crossRankNeighbours(nodes.length, links, ranks);
  const byRank = orderRanks(
    ranksByNode(ranks),
    chains,
    groupIndex,
    neighbours,
    ranks,
    nodes.length
  );
  const mainSizes = rankMainSizes(byRank, sizes, horizontal);
  const mainOffsets = rankMainOffsets(mainSizes, LAYOUT_RANK_GAP);
  const crossSizes = byRank.map((rank) =>
    rankCrossSize(rank, sizes, horizontal, LAYOUT_GAP)
  );
  const widestRank = Math.max(...crossSizes);
  const content =
    mainSizes.reduce((total, thickness) => total + thickness, 0) +
    (byRank.length - 1) * LAYOUT_RANK_GAP;
  const crossOrigin = horizontal ? frame.y + inset : frame.x + inset;
  const leading = horizontal
    ? direction === 'right'
      ? frame.x + inset
      : frame.x + frame.w - inset - content
    : direction === 'down'
      ? frame.y + inset
      : frame.y + frame.h - inset - content;
  const trailing = horizontal
    ? frame.x + frame.w - inset
    : frame.y + frame.h - inset;

  const placements = new Array<NodePlacement | undefined>(nodes.length);
  for (const [rank, rankNodes] of byRank.entries()) {
    const thickness = mainSizes[rank] ?? 0;
    const mainOffset = mainOffsets[rank] ?? 0;
    const rankMain =
      direction === 'left' || direction === 'up'
        ? trailing - thickness - mainOffset
        : leading + mainOffset;
    const rankCross = crossOrigin + (widestRank - (crossSizes[rank] ?? 0)) / 2;
    const crossOffsets = rankCrossOffsets(
      rankNodes,
      sizes,
      horizontal,
      LAYOUT_GAP
    );

    for (const [position, index] of rankNodes.entries()) {
      const item = nodes[index];
      if (item === undefined) {
        continue;
      }

      const size = sizes[index] ?? LAYOUT_NODE;
      const offset = rankCross + (crossOffsets[position] ?? 0);
      placements[index] = {
        h: size.h,
        id: item.id,
        rank,
        w: size.w,
        x: horizontal ? rankMain : offset,
        y: horizontal ? offset : rankMain,
      };
    }
  }

  alignPlacements(
    placements,
    byRank,
    neighbours,
    ranks,
    horizontal,
    LAYOUT_GAP
  );
  if (options.spine !== undefined && options.spine.length > 0) {
    alignSpine(
      placements,
      byRank,
      options.spine,
      nodeIndex,
      horizontal,
      LAYOUT_GAP
    );
  }
  pushOutOutsiders(
    placements,
    diagram.groups,
    chains,
    members,
    horizontal,
    LAYOUT_GAP
  );

  const placed = placements.filter(
    (placement): placement is NodePlacement => placement !== undefined
  );

  return { groups: deriveGroups(placements, 0), nodes: placed };
};
