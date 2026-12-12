import type { Node } from '@kiyora/dsl';
import { TEXT_LINE_HEIGHT, TEXT_PADDING } from '../text/layout';
import { parseRuns } from '../text/markdown';
import { DEFAULT_TEXT_STYLE } from '../text/style';
import { type Measurer, wrapRuns } from '../text/wrap';

/** One node's box size: its width and height in board units. */
export type NodeSize = { h: number; w: number };

/** A per-node size lookup, keyed by node id; `undefined` keeps the default size. */
export type NodeSizeOf = (nodeId: string) => NodeSize | undefined;

/** The box one laid-out node takes: a figure of the default size. */
export const LAYOUT_NODE = { h: 100, w: 160 } as const;

/** How far past its measured width a label may widen its node, in board units. */
const LABEL_WIDENING = 32;

/** The widest box a measured label may give its node, in board units. */
const LABEL_MAX_W = 360;

/** The widest line of `label`, each hard-broken line measured run by run at `size`. */
const widestLineOf = (label: string, size: number, measure: Measurer): number =>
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

/**
 * The box a node's label earns: with no measurer, the default box exactly, so
 * an unmeasured layout is the layout it has always been. With one, the node
 * widens only — its width follows the widest measured line plus the widening,
 * clamped between the default width and the cap, and its height follows the
 * lines the same wrap the paint walker uses needs at that width, never below
 * the default height. Pure given the measurer: the label is read, not stored.
 * `options` may narrow that claim for a family with its own clamp — sequence
 * participants, say, shrink to fit between their own bounds — or name the
 * label size a `font-size:` directive asks for, without touching the graph
 * default.
 */
export const sizeOfLabel = (
  label: string,
  measure?: Measurer,
  options?: { maxW?: number; minW?: number; size?: number; widening?: number }
): NodeSize => {
  if (measure === undefined) {
    return { h: LAYOUT_NODE.h, w: LAYOUT_NODE.w };
  }
  const size = options?.size ?? DEFAULT_TEXT_STYLE.size;
  const minW = options?.minW ?? LAYOUT_NODE.w;
  const maxW = options?.maxW ?? LABEL_MAX_W;
  const widening = options?.widening ?? LABEL_WIDENING;
  const w = Math.min(
    maxW,
    Math.max(minW, widestLineOf(label, size, measure) + widening)
  );
  const lines = wrapRuns(
    parseRuns(label),
    w - TEXT_PADDING * 2,
    size,
    measure
  ).length;
  const h = Math.max(
    LAYOUT_NODE.h,
    Math.round(lines * size * TEXT_LINE_HEIGHT + TEXT_PADDING * 2)
  );

  return { h, w };
};

/**
 * A per-node size lookup that sizes each node by its label under `measure`:
 * the first node carrying an id lends it a label, as placement does. A
 * `fontSize` labels are measured at that size instead of the default.
 */
export const labelSizeOf = (
  nodes: readonly Pick<Node, 'id' | 'label'>[],
  measure: Measurer,
  fontSize?: number
): NodeSizeOf => {
  const labels = new Map<string, string>();
  for (const node of nodes) {
    if (!labels.has(node.id)) {
      labels.set(node.id, node.label);
    }
  }

  return (id) =>
    sizeOfLabel(
      labels.get(id) ?? '',
      measure,
      fontSize === undefined ? undefined : { size: fontSize }
    );
};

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
