import type { Group } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';
import { paddedBounds } from '../paint/group-box';
import type { NodePlacement } from './layered';
import type { Neighbours } from './ranks';
import { unionOf } from './ranks';

/** Where a box starts across its rank: its cross coordinate. */
const crossStartOf = (box: Bounds, horizontal: boolean): number =>
  horizontal ? box.y : box.x;

/** Moves a placement across its rank to start at `start`. */
const setCrossStartOf = (
  placement: NodePlacement,
  horizontal: boolean,
  start: number
): void => {
  if (horizontal) {
    placement.y = start;
  } else {
    placement.x = start;
  }
};

/** How far a box reaches across its rank. */
const crossSizeOf = (box: Bounds, horizontal: boolean): number =>
  horizontal ? box.h : box.w;

/** The centre of a placement across its rank, in current positions. */
const centreOf = (placement: NodePlacement, horizontal: boolean): number =>
  crossStartOf(placement, horizontal) + crossSizeOf(placement, horizontal) / 2;

/** The middle of `values` in ascending order: the centre value, or the mean of the two middle values. */
const medianOf = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/**
 * Aligns every rank to the rank before it, in rank order, node cross positions
 * only: the rank block's own origin, set when the rank was centred on the
 * widest, does not move, but a node may leave that centre — a single-node rank
 * straightens onto its predecessor's centre, which is the point.
 *
 * A node's desired centre is the median centre of its predecessors in the
 * previous rank at their current, already-aligned positions; a node with no
 * predecessor there desires its own current centre and so holds its place.
 * Desired centres are then packed along the rank in rank order with a cursor:
 * each node starts at its desired centre, pushed in the positive cross
 * direction only as far as the previous node's end plus the gap requires, so
 * order and non-overlap hold and the first claimant of a centre takes it
 * exactly.
 *
 * When several nodes desire the same centre — one predecessor set — only one
 * may claim it. Claim priority goes to a node with no successor in a later
 * rank: its only link is to its predecessor, so straightening it costs nothing
 * downstream, while a node that continues the chain packs past the claimed
 * centre and carries its successor's row with it in the next rank. Within one
 * class the earlier node in rank order claims first, and the rest pack behind
 * it in claim order. The diamond's two middle nodes both continue to the same
 * successor, so the earlier claims and the golden centres stand; the arch's
 * Queue, a leaf, claims the API centre and Cache packs past it, with Database
 * following Cache.
 */
export const alignPlacements = (
  placements: readonly (NodePlacement | undefined)[],
  byRank: readonly (readonly number[])[],
  neighbours: Neighbours,
  ranks: readonly number[],
  horizontal: boolean,
  gap: number
): void => {
  for (const [rank, rankNodes] of byRank.entries()) {
    const desired = new Map<number, number>();

    for (const node of rankNodes) {
      const placement = placements[node];
      if (placement === undefined) {
        continue;
      }
      const centres = (neighbours.p[node] ?? [])
        .filter((one) => (ranks[one] ?? 0) === rank - 1)
        .flatMap((one) => {
          const predecessor = placements[one];
          return predecessor === undefined
            ? []
            : [centreOf(predecessor, horizontal)];
        });

      desired.set(
        node,
        centres.length === 0
          ? centreOf(placement, horizontal)
          : medianOf(centres)
      );
    }

    const claimants = new Map<number, number[]>();
    for (const node of rankNodes) {
      const centre = desired.get(node);
      if (centre === undefined) {
        continue;
      }
      if (!claimants.has(centre)) {
        claimants.set(centre, []);
      }
      claimants.get(centre)?.push(node);
    }

    const processing: number[] = [];
    const seen = new Set<number>();
    for (const node of rankNodes) {
      const centre = desired.get(node);
      if (centre === undefined || seen.has(centre)) {
        continue;
      }
      seen.add(centre);
      const group = claimants.get(centre) ?? [];
      const ordered = [...group].sort((a, b) => {
        const claimOf = (one: number): number =>
          (neighbours.s[one] ?? []).length === 0 ? 0 : 1;
        const byClaim = claimOf(a) - claimOf(b);
        return byClaim === 0
          ? rankNodes.indexOf(a) - rankNodes.indexOf(b)
          : byClaim;
      });
      processing.push(...ordered);
    }

    let cursor: number | undefined;
    for (const node of processing) {
      const placement = placements[node];
      const centre = desired.get(node);
      if (placement === undefined || centre === undefined) {
        continue;
      }
      const size = crossSizeOf(placement, horizontal);
      const wanted = centre - size / 2;
      const start = cursor === undefined ? wanted : Math.max(wanted, cursor);
      setCrossStartOf(placement, horizontal, start);
      cursor = start + size + gap;
    }
  }
};

/**
 * Aligns each `spine:` chain onto one cross-axis row, after the predecessor
 * alignment has had its say: the target centre is the first spine node's
 * current centre, and every later spine node present shifts across its rank
 * toward it, clamped so it never crosses the rank-mates that started beside
 * it — the node before it in the rank (previous centre, plus both half sizes
 * and the gap) bounds the shift from below, the node after it from above.
 * A node whose clamped range is empty keeps its current centre, and a node
 * in a rank of its own takes the target exactly. Heuristic, deliberately:
 * when a rank-mate legitimately owns the spine row, the spine node stops one
 * pitch short of it rather than overlapping it, and the chain reads as
 * near-aligned, not aligned, until that mate moves.
 *
 * `groups` are node ids in chain order; `indexOf` resolves an id to the
 * placement index (the first node carrying it, as placement does).
 */
export const alignSpine = (
  placements: readonly (NodePlacement | undefined)[],
  byRank: readonly (readonly number[])[],
  groups: readonly (readonly string[])[],
  indexOf: ReadonlyMap<string, number>,
  horizontal: boolean,
  gap: number
): void => {
  for (const group of groups) {
    const indices = group.flatMap((id) => {
      const index = indexOf.get(id);
      return index === undefined ? [] : [index];
    });
    const [first, ...rest] = indices;
    if (first === undefined) {
      continue;
    }
    const anchor = placements[first];
    if (anchor === undefined) {
      continue;
    }
    const target = centreOf(anchor, horizontal);

    for (const index of rest) {
      const placement = placements[index];
      if (placement === undefined) {
        continue;
      }
      const rank = byRank.find((one) => one.includes(index));
      if (rank === undefined) {
        continue;
      }
      // The rank-mates beside this node, in current cross order.
      const mates = [...rank]
        .filter((one) => one !== index && placements[one] !== undefined)
        .sort(
          (a, b) =>
            centreOf(placements[a] as NodePlacement, horizontal) -
            centreOf(placements[b] as NodePlacement, horizontal)
        );
      const centre = centreOf(placement, horizontal);
      let before: number | undefined;
      let after: number | undefined;
      for (const one of mates) {
        if (centreOf(placements[one] as NodePlacement, horizontal) <= centre) {
          before = one;
        } else {
          after = one;
          break;
        }
      }
      const size = crossSizeOf(placement, horizontal);
      const low =
        before === undefined
          ? Number.NEGATIVE_INFINITY
          : centreOf(placements[before] as NodePlacement, horizontal) +
            crossSizeOf(placements[before] as NodePlacement, horizontal) / 2 +
            gap +
            size / 2;
      const high =
        after === undefined
          ? Number.POSITIVE_INFINITY
          : centreOf(placements[after] as NodePlacement, horizontal) -
            crossSizeOf(placements[after] as NodePlacement, horizontal) / 2 -
            gap -
            size / 2;
      if (low > high) {
        continue;
      }
      const wanted = Math.min(high, Math.max(low, target));
      setCrossStartOf(placement, horizontal, wanted - size / 2);
    }
  }
};

/** Whether two boxes overlap with positive area on both axes. */
const intersects = (a: Bounds, b: Bounds): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How far a group sits inside its parents: no parent, none. A parent cycle stops the count. */
const depthOf = (group: Group, groups: Map<string, Group>): number => {
  let depth = 0;
  let { parent } = group;
  const seen = new Set<string>([group.id]);

  while (parent !== undefined && !seen.has(parent)) {
    seen.add(parent);
    depth += 1;
    parent = groups.get(parent)?.parent;
  }

  return depth;
};

/**
 * Pushes outsiders out of every group's padded box, in one bounded pass:
 * groups outermost first (depth ascending, source order within a depth), each
 * box — the union of its members' placements at the start of the pass, grown
 * by the paint container's padding (`paddedBounds` from `paint/group-box`, so
 * the box pushed out of is the box a labelled group paints) — fixed before any
 * shift. A node whose group chain does not include the group and whose box
 * intersects that padded box shifts once, in the positive cross direction, by
 * the cross overlap plus the gap. There is no re-check inside the group: one
 * shift per group encounter, in depth order, with the boxes of later groups
 * still those precomputed at the pass's start. An outsider pushed past the
 * frame's far inset stands; the frame grows to fit it downstream.
 */
export const pushOutOutsiders = (
  placements: readonly (NodePlacement | undefined)[],
  groups: readonly Group[],
  chains: readonly (readonly string[])[],
  members: Map<string, number[]>,
  horizontal: boolean,
  gap: number
): void => {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const ordered = groups
    .map((group, index) => ({
      depth: depthOf(group, groupsById),
      group,
      index,
    }))
    .sort((a, b) => a.depth - b.depth || a.index - b.index);

  const padded = new Map<string, Bounds>();
  for (const { group } of ordered) {
    const box = unionOf(
      (members.get(group.id) ?? []).flatMap((index) => {
        const placement = placements[index];
        return placement === undefined ? [] : [placement];
      })
    );
    if (box !== null) {
      padded.set(group.id, paddedBounds(box));
    }
  }

  for (const { group } of ordered) {
    const box = padded.get(group.id);
    if (box === undefined) {
      continue;
    }
    for (const [index, chain] of chains.entries()) {
      if (chain.includes(group.id)) {
        continue;
      }
      const placement = placements[index];
      if (placement === undefined || !intersects(placement, box)) {
        continue;
      }
      const start = crossStartOf(placement, horizontal);
      const size = crossSizeOf(placement, horizontal);
      const boxStart = crossStartOf(box, horizontal);
      const boxSize = crossSizeOf(box, horizontal);
      const overlap =
        Math.min(start + size, boxStart + boxSize) - Math.max(start, boxStart);
      setCrossStartOf(placement, horizontal, start + overlap + gap);
    }
  }
};
