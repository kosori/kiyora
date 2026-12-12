import type { GraphDiagram, Group, Node } from '@kiyora/dsl';
import type { Bounds } from '../paint/figures';

/** A directed link between two node indices, after group ends were expanded. */
export type Link = {
  from: number;
  to: number;
};

/** Cross-rank neighbours of every node, deduplicated: predecessors and successors. */
export type Neighbours = {
  p: number[][];
  s: number[][];
};

/** The groups that hold `node`, innermost first, cut when a parent cycle repeats. */
export const groupChainOf = (
  node: Node,
  groups: Map<string, Group>
): string[] => {
  const chain: string[] = [];
  const seen = new Set<string>();
  let id = node.group;

  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    chain.push(id);
    id = groups.get(id)?.parent;
  }

  return chain;
};

/** The node indices each group holds, directly or through a nested group. */
export const membersOf = (
  chains: readonly string[][],
  groups: readonly Group[]
): Map<string, number[]> => {
  const members = new Map<string, number[]>();

  for (const group of groups) {
    if (!members.has(group.id)) {
      members.set(group.id, []);
    }
  }

  for (const [index, chain] of chains.entries()) {
    for (const group of chain) {
      members.get(group)?.push(index);
    }
  }

  return members;
};

/** The links a diagram draws, with a group end expanded to each node it holds. */
export const linksOf = (
  diagram: GraphDiagram,
  members: Map<string, number[]>,
  nodeIndex: Map<string, number>
): Link[] => {
  const links: Link[] = [];

  const endsOf = (id: string): number[] => {
    const index = nodeIndex.get(id);
    if (index !== undefined) {
      return [index];
    }

    return [...(members.get(id) ?? [])];
  };

  for (const edge of diagram.edges) {
    for (const from of endsOf(edge.from)) {
      for (const to of endsOf(edge.to)) {
        if (from !== to) {
          links.push({ from, to });
        }
      }
    }
  }

  return links;
};

/**
 * Cross-rank neighbours of every node, deduplicated. A link inside one rank —
 * a cycle collapsed onto it — is skipped: it carries no ordering or alignment
 * signal between ranks, and counting it would pull a node toward itself.
 */
export const crossRankNeighbours = (
  count: number,
  links: readonly Link[],
  ranks: readonly number[]
): Neighbours => {
  const p: Set<number>[] = Array.from(
    { length: count },
    () => new Set<number>()
  );
  const s: Set<number>[] = Array.from(
    { length: count },
    () => new Set<number>()
  );

  for (const link of links) {
    if (ranks[link.from] === ranks[link.to]) {
      continue;
    }
    p[link.to]?.add(link.from);
    s[link.from]?.add(link.to);
  }

  return {
    p: p.map((one) => [...one]),
    s: s.map((one) => [...one]),
  };
};

/** Each node's strongly connected component, numbered in discovery order. */
export const componentsOf = (
  count: number,
  links: readonly Link[]
): number[] => {
  const adjacency: number[][] = Array.from({ length: count }, () => []);
  for (const link of links) {
    adjacency[link.from]?.push(link.to);
  }

  const index = new Array<number>(count).fill(-1);
  const low = new Array<number>(count).fill(0);
  const component = new Array<number>(count).fill(-1);
  const onStack = new Array<boolean>(count).fill(false);
  const stack: number[] = [];
  let next = 0;
  let found = 0;

  const visit = (node: number): void => {
    index[node] = next;
    low[node] = next;
    next += 1;
    stack.push(node);
    onStack[node] = true;

    for (const target of adjacency[node] ?? []) {
      if (index[target] === -1) {
        visit(target);
        low[node] = Math.min(low[node] ?? 0, low[target] ?? 0);
      } else if (onStack[target]) {
        low[node] = Math.min(low[node] ?? 0, index[target] ?? 0);
      }
    }

    if (low[node] !== index[node]) {
      return;
    }

    let member = stack.pop();
    while (member !== undefined) {
      onStack[member] = false;
      component[member] = found;
      if (member === node) {
        break;
      }
      member = stack.pop();
    }
    found += 1;
  };

  for (let node = 0; node < count; node += 1) {
    if (index[node] === -1) {
      visit(node);
    }
  }

  return component;
};

/**
 * The rank of every node: its longest path from a root, measured on the graph
 * with each cycle collapsed to one node. A cycle therefore takes one rank
 * instead of hanging the walk or stacking its members on top of each other.
 */
export const ranksOf = (
  count: number,
  links: readonly Link[],
  component: readonly number[]
): number[] => {
  if (count === 0) {
    return [];
  }

  const components = Math.max(...component) + 1;
  const adjacency: number[][] = Array.from({ length: components }, () => []);
  const remaining = new Array<number>(components).fill(0);

  for (const link of links) {
    const from = component[link.from];
    const to = component[link.to];
    if (from === undefined || to === undefined || from === to) {
      continue;
    }

    adjacency[from]?.push(to);
    remaining[to] = (remaining[to] ?? 0) + 1;
  }

  const queue: number[] = [];
  for (let one = 0; one < components; one += 1) {
    if (remaining[one] === 0) {
      queue.push(one);
    }
  }

  const ranks = new Array<number>(components).fill(0);
  let head = 0;
  while (head < queue.length) {
    const current = queue[head] ?? 0;
    head += 1;

    for (const target of adjacency[current] ?? []) {
      ranks[target] = Math.max(ranks[target] ?? 0, (ranks[current] ?? 0) + 1);
      remaining[target] = (remaining[target] ?? 1) - 1;
      if (remaining[target] === 0) {
        queue.push(target);
      }
    }
  }

  return component.map((one) => ranks[one] ?? 0);
};

/** The nodes of each rank, in source order. */
export const ranksByNode = (ranks: readonly number[]): number[][] => {
  const byRank: number[][] = [];

  for (const [index, rank] of ranks.entries()) {
    if (byRank[rank] === undefined) {
      byRank[rank] = [];
    }
    byRank[rank]?.push(index);
  }

  return byRank;
};

/** The box that holds every one of `boxes`, or `null` when there are none. */
export const unionOf = (boxes: readonly Bounds[]): Bounds | null => {
  if (boxes.length === 0) {
    return null;
  }

  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));

  return { h: bottom - y, w: right - x, x, y };
};
