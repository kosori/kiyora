import type { Node } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import type { NodePlacement } from './layered';
import { orderRanks } from './ordering';
import {
  componentsOf,
  crossRankNeighbours,
  type Link,
  ranksByNode,
  ranksOf,
} from './ranks';
import {
  LAYOUT_NODE,
  type NodeSize,
  rankCrossOffsets,
  rankCrossSize,
  rankMainOffsets,
  rankMainSizes,
} from './sizing';

/** The gap between two lane bands, in board units: the label strip's clearance, so a lane's label never sits on the previous band's bottom border. */
export const LANE_GAP = 56;

/** What a lane-major placement needs from the caller, all already resolved. */
export type LanePlacementInput = {
  chains: readonly (readonly string[])[];
  frame: Bounds;
  gap: number;
  groupIndex: ReadonlyMap<string, number>;
  horizontal: boolean;
  inset: number;
  lanes: readonly string[];
  links: readonly Link[];
  nodes: readonly Pick<Node, 'id'>[];
  rankGap: number;
  reverse: boolean;
  sizes: readonly NodeSize[];
};

/** What a lane-major placement leaves: every node placed, and the widest lane's main-axis extent. */
export type LanePlacement = {
  placements: (NodePlacement | undefined)[];
  widestMain: number;
};

/** The band a node belongs to: its outermost lane's index, or the pseudo-lane past the last named lane. */
const laneIndexOf = (
  chain: readonly string[],
  laneOrder: ReadonlyMap<string, number>,
  pseudo: number
): number => {
  for (let at = chain.length - 1; at >= 0; at -= 1) {
    const index = laneOrder.get(chain[at] ?? '');
    if (index !== undefined) {
      return index;
    }
  }

  return pseudo;
};

/**
 * Places every node lane by lane: each lane ranks and orders only its own
 * intra-lane links, then stacks as a band along the cross axis in lane order,
 * every lane sharing the same leading main-axis inset so rank zero aligns
 * across lanes. A node in no named lane takes a pseudo-lane band last, past
 * every named lane. Alignment, spine and push-out are skipped in lanes mode:
 * per-lane alignment is deferred, while barycentre ordering still applies
 * within each lane.
 */
export const placeInLanes = (input: LanePlacementInput): LanePlacement => {
  const {
    chains,
    frame,
    gap,
    groupIndex,
    horizontal,
    inset,
    links,
    nodes,
    rankGap,
    reverse,
    sizes,
  } = input;
  const laneOrder = new Map(input.lanes.map((id, index) => [id, index]));
  const pseudo = input.lanes.length;
  const bands: number[][] = Array.from(
    { length: pseudo + 1 },
    () => [] as number[]
  );

  for (const [index, chain] of chains.entries()) {
    bands[laneIndexOf(chain, laneOrder, pseudo)]?.push(index);
  }

  const placements = new Array<NodePlacement | undefined>(nodes.length);
  const mainLeading = horizontal ? frame.x + inset : frame.y + inset;
  const mainTrailing = horizontal
    ? frame.x + frame.w - inset
    : frame.y + frame.h - inset;
  let crossCursor = horizontal ? frame.y + inset : frame.x + inset;
  let widestMain = 0;

  for (const members of bands) {
    if (members.length === 0) {
      continue;
    }

    const localIndex = new Map(members.map((global, local) => [global, local]));
    const localLinks = links.flatMap((link) => {
      const from = localIndex.get(link.from);
      const to = localIndex.get(link.to);

      return from === undefined || to === undefined ? [] : [{ from, to }];
    });
    const localCount = members.length;
    const localRanks = ranksOf(
      localCount,
      localLinks,
      componentsOf(localCount, localLinks)
    );
    const neighbours = crossRankNeighbours(localCount, localLinks, localRanks);
    const localChains = members.map((global) => chains[global] ?? []);
    const ordered = orderRanks(
      ranksByNode(localRanks),
      localChains,
      groupIndex,
      neighbours,
      localRanks,
      localCount
    );
    const localSizes = members.map((global) => sizes[global] ?? LAYOUT_NODE);
    const mainSizes = rankMainSizes(ordered, localSizes, horizontal);
    const mainOffsets = rankMainOffsets(mainSizes, rankGap);
    const crossSizes = ordered.map((rank) =>
      rankCrossSize(rank, localSizes, horizontal, gap)
    );
    const laneMain = (mainOffsets.at(-1) ?? 0) + (mainSizes.at(-1) ?? 0);
    widestMain = Math.max(widestMain, laneMain);
    const laneCross = Math.max(0, ...crossSizes);

    for (const [rank, rankNodes] of ordered.entries()) {
      const thickness = mainSizes[rank] ?? 0;
      const mainOffset = mainOffsets[rank] ?? 0;
      const rankMain = reverse
        ? mainTrailing - thickness - mainOffset
        : mainLeading + mainOffset;
      const crossOffsets = rankCrossOffsets(
        rankNodes,
        localSizes,
        horizontal,
        gap
      );

      for (const [position, local] of rankNodes.entries()) {
        const global = members[local];
        const item = global === undefined ? undefined : nodes[global];
        if (global === undefined || item === undefined) {
          continue;
        }
        const size = localSizes[local] ?? LAYOUT_NODE;
        const cross = crossCursor + (crossOffsets[position] ?? 0);
        placements[global] = {
          h: size.h,
          id: item.id,
          rank,
          w: size.w,
          x: horizontal ? rankMain : cross,
          y: horizontal ? cross : rankMain,
        };
      }
    }

    crossCursor += laneCross + LANE_GAP;
  }

  return { placements, widestMain };
};
