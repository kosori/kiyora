import type { Neighbours } from './ranks';

/** How many barycentre sweeps run each way: a fixed count, so the layout stays a closed-form, repeatable function of the source. */
const BARYCENTRE_SWEEPS = 2;

/** A node's group-chain key: its ancestor groups' source indices, outermost first. */
export type ChainKey = readonly number[];

/**
 * The group-chain key of a node from its chain (innermost first, as
 * `groupChainOf` records it): the source index of each ancestor group,
 * reversed to outermost first. An ungrouped node takes the empty tuple, which
 * sorts before every grouped key — ungrouped nodes lead their rank.
 */
export const chainKeyOf = (
  chain: readonly string[],
  groupIndex: ReadonlyMap<string, number>,
  groupCount: number
): ChainKey =>
  [...chain].reverse().map((id) => groupIndex.get(id) ?? groupCount);

/** Lexicographic order on chain keys: element by element, a shared prefix's shorter tuple first. */
const compareChainKey = (a: ChainKey, b: ChainKey): number => {
  const shared = Math.min(a.length, b.length);
  for (let at = 0; at < shared; at += 1) {
    const diff = (a[at] ?? 0) - (b[at] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return a.length - b.length;
};

/** The mean of `values`, or `fallback` when there are none. */
const meanOf = (values: readonly number[], fallback: number): number =>
  values.length === 0
    ? fallback
    : values.reduce((total, value) => total + value, 0) / values.length;

/**
 * Orders every rank: group-contiguous first, then two down-sweeps and two
 * up-sweeps of constrained barycentres, a fixed count so the result is a pure
 * function of the source. Within a rank the sort key is always
 * (group-chain key, barycentre, source index), so members of one group stay
 * together through every sweep and ties keep source order.
 *
 * A node's barycentre is the mean position — index within its rank — of its
 * neighbours in the adjacent rank: predecessors on a down-sweep, successors
 * on an up-sweep. A neighbour must sit in that adjacent rank; a link that
 * skips a rank does not count, and same-rank links were already dropped by
 * `crossRankNeighbours`. With no neighbour on the swept side, the node's own
 * current position is its key, so it holds its place.
 */
export const orderRanks = (
  byRank: readonly (readonly number[])[],
  chains: readonly (readonly string[])[],
  groupIndex: ReadonlyMap<string, number>,
  neighbours: Neighbours,
  ranks: readonly number[],
  count: number
): number[][] => {
  const keys = chains.map((chain) =>
    chainKeyOf(chain, groupIndex, groupIndex.size)
  );
  const ordered = byRank.map((rank) => [...rank]);
  const position = new Array<number>(count).fill(0);

  /** Records where each node of `rank` now sits within its rank. */
  const recordPositions = (rank: readonly number[]): void => {
    for (const [at, node] of rank.entries()) {
      position[node] = at;
    }
  };

  for (const rank of ordered) {
    recordPositions(rank);
  }

  /** Sorts one rank by (group-chain key, `keyOf` barycentre, source index). */
  const sortRank = (rank: number[], keyOf: (node: number) => number): void => {
    rank.sort((a, b) => {
      const byGroup = compareChainKey(keys[a] ?? [], keys[b] ?? []);
      if (byGroup !== 0) {
        return byGroup;
      }
      const byBarycentre = keyOf(a) - keyOf(b);
      if (byBarycentre !== 0) {
        return byBarycentre;
      }
      return a - b;
    });
    recordPositions(rank);
  };

  for (const rank of ordered) {
    sortRank(rank, (node) => node);
  }

  for (let sweep = 0; sweep < BARYCENTRE_SWEEPS; sweep += 1) {
    for (const [rank, nodesOfRank] of ordered.entries()) {
      sortRank(nodesOfRank, (node) =>
        meanOf(
          (neighbours.p[node] ?? [])
            .filter((one) => (ranks[one] ?? 0) === rank - 1)
            .map((one) => position[one] ?? 0),
          position[node] ?? 0
        )
      );
    }
  }

  for (let sweep = 0; sweep < BARYCENTRE_SWEEPS; sweep += 1) {
    for (let rank = ordered.length - 1; rank >= 0; rank -= 1) {
      const nodesOfRank = ordered[rank] ?? [];
      sortRank(nodesOfRank, (node) =>
        meanOf(
          (neighbours.s[node] ?? [])
            .filter((one) => (ranks[one] ?? 0) === rank + 1)
            .map((one) => position[one] ?? 0),
          position[node] ?? 0
        )
      );
    }
  }

  return ordered;
};
