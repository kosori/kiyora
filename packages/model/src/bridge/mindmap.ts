import {
  COLORS,
  type Color,
  type Fill,
  type MindMapBranch,
  type MindMapDiagram,
} from '@kiyora/dsl';
import type {
  ConnectorShape,
  FigureShape,
  FrameShape,
  Shape,
} from '../board/schema';
import type { Style } from '../board/shape-base';
import { nextId } from '../deck';
import { LAYOUT_INSET } from '../layout/layered';
import {
  layoutMindmap,
  type MindMapPlacement,
  mindMapChildPath,
  mindmapFontSize,
} from '../layout/mindmap';
import { DEFAULT_TEXT_STYLE } from '../text/style';
import type { Measurer } from '../text/wrap';
import { connectorBox } from './groups';
import { nodeStyle } from './vocabulary';

/** The colour and fill a branch inherits from its authored ancestors. */
type Inherited = { color?: Color; fill?: Fill };

/**
 * A clone of `branch` folded at depth six: nodes at depth six or shallower
 * stay, deeper nodes are dropped by emptying the children of a depth-six
 * branch. The input is never mutated.
 */
export const prunedBranch = (
  branch: MindMapBranch,
  depth: number
): MindMapBranch => ({
  ...branch,
  children:
    depth >= 6
      ? []
      : branch.children.map((child) => prunedBranch(child, depth + 1)),
});

/**
 * Maps a mindmap onto shapes inside its frame: a bold rounded rectangle for
 * the hub, a rounded rectangle per branch, and a straight connector anchored
 * to the sides the two shapes face each other on, all parented flat to the
 * frame. Paint order is the root and branches, then the connectors joining
 * them; the mapping dispatcher stamps the title last. The hub wears the
 * centre colour bold; a first-level branch wears its colour pastel; a deeper
 * branch wears outline unless it — or an authored ancestor above it — named a
 * colour or fill of its own, and then that authored fill wins. A branch
 * wears its own colour and fill when it authored them, else the nearest
 * authored ancestor's, else the palette colour of its top-level ancestor's
 * place among the root's children — a root that authored no colour lends the
 * hub its default blue but no branch inherits that default. Each connector
 * wears its top-level branch's colour as its stroke.
 */
export const mapMindmap = (
  diagram: MindMapDiagram,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[],
  insetTop: number = LAYOUT_INSET,
  measure?: Measurer
): Shape[] => {
  const pruned: MindMapDiagram = {
    ...diagram,
    root: prunedBranch(diagram.root, 0),
  };
  const layout = layoutMindmap(pruned, frame, {
    insetTop,
    ...(measure === undefined ? {} : { measure }),
  });
  const used = new Set(existing.map((shape) => shape.id));
  const placements = new Map(
    layout.nodes.map((placement) => [placement.path, placement])
  );
  const shapes: FigureShape[] = [];
  const connectors: ConnectorShape[] = [];

  /** Stamps one branch at `path`, then walks its children carrying its colour and fill down. */
  const stamp = (
    branch: MindMapBranch,
    path: string,
    inherited: Inherited,
    parentShapeId: string | undefined,
    parentPlacement: MindMapPlacement | undefined,
    topLevelIndex: number,
    topColor: Style['fill'] | undefined
  ): void => {
    const placement = placements.get(path);
    if (placement === undefined) {
      return;
    }
    const isRoot = parentShapeId === undefined;
    const { depth } = placement;
    const color =
      branch.color ?? inherited.color ?? COLORS[topLevelIndex % COLORS.length];
    const authored: Inherited = {
      color: branch.color ?? inherited.color,
      fill: branch.fill ?? inherited.fill,
    };
    const based = nodeStyle(style, {
      color,
      fill: authored.fill,
    });
    const fillStyle: Style['fillStyle'] = isRoot
      ? 'bold'
      : authored.fill === undefined
        ? depth === 1
          ? 'pastel'
          : branch.color === undefined
            ? 'outline'
            : 'pastel'
        : based.fillStyle;
    const effectiveStyle: Style = { ...based, fillStyle };
    const strokeColor: Style['fill'] = topColor ?? color ?? style.fill;
    const id = nextId('rectangle', used);
    shapes.push({
      h: placement.h,
      id,
      kind: 'rectangle',
      locked: false,
      opacity: 1,
      parentId: frame.id,
      rotation: 0,
      style: { ...effectiveStyle, corner: 'rounded' },
      text: branch.label,
      textStyle: { ...DEFAULT_TEXT_STYLE, size: mindmapFontSize(depth) },
      w: placement.w,
      x: placement.x,
      y: placement.y,
    });

    if (parentShapeId !== undefined && parentPlacement !== undefined) {
      const box = connectorBox(parentPlacement, placement, frame);
      const rightSide = placement.x >= parentPlacement.x;
      connectors.push({
        end: 'none',
        from: {
          anchor: { edge: rightSide ? 'right' : 'left', fraction: 0.5 },
          kind: 'bound',
          shapeId: parentShapeId,
        },
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        route: 'straight',
        start: 'none',
        style: { ...style, dash: 'solid', stroke: strokeColor },
        to: {
          anchor: { edge: rightSide ? 'left' : 'right', fraction: 0.5 },
          kind: 'bound',
          shapeId: id,
        },
        w: box.w,
        x: box.x,
        y: box.y,
      });
    }

    for (const [index, child] of branch.children.entries()) {
      stamp(
        child,
        mindMapChildPath(path, index),
        authored,
        id,
        placement,
        isRoot ? index : topLevelIndex,
        isRoot ? undefined : strokeColor
      );
    }
  };

  stamp(pruned.root, '', {}, undefined, undefined, 0, undefined);

  return [...shapes, ...connectors];
};
