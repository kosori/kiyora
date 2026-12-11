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
} from '../layout/mindmap';
import { connectorBox } from './groups';
import { nodeStyle } from './vocabulary';

/** The colour and fill a branch inherits from its authored ancestors. */
type Inherited = { color?: Color; fill?: Fill };

/**
 * Maps a mindmap onto shapes inside its frame: an ellipse for the root, a
 * rounded rectangle per branch, and an elbow connector from each branch to
 * its parent, all parented flat to the frame. Paint order is the root and
 * branches, then the connectors joining them; the mapping dispatcher stamps
 * the title last. A branch wears its own colour and fill when it authored
 * them, else the nearest authored ancestor's, else the palette colour of its
 * top-level ancestor's place among the root's children.
 */
export const mapMindmap = (
  diagram: MindMapDiagram,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[],
  insetTop: number = LAYOUT_INSET
): Shape[] => {
  const layout = layoutMindmap(diagram, frame, insetTop);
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
    topLevelIndex: number
  ): void => {
    const placement = placements.get(path);
    if (placement === undefined) {
      return;
    }
    const isRoot = parentShapeId === undefined;
    const color =
      branch.color ?? inherited.color ?? COLORS[topLevelIndex % COLORS.length];
    const authored: Inherited = {
      color: branch.color ?? inherited.color,
      fill: branch.fill ?? inherited.fill,
    };
    const effectiveStyle = nodeStyle(style, {
      color,
      fill: authored.fill,
    });
    const id = nextId(isRoot ? 'ellipse' : 'rectangle', used);
    shapes.push({
      h: placement.h,
      id,
      kind: isRoot ? 'ellipse' : 'rectangle',
      locked: false,
      opacity: 1,
      parentId: frame.id,
      rotation: 0,
      style: isRoot ? effectiveStyle : { ...effectiveStyle, corner: 'rounded' },
      text: branch.label,
      w: placement.w,
      x: placement.x,
      y: placement.y,
    });

    if (parentShapeId !== undefined && parentPlacement !== undefined) {
      const box = connectorBox(parentPlacement, placement, frame);
      connectors.push({
        end: 'none',
        from: { kind: 'bound', shapeId: parentShapeId },
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        route: 'elbow',
        start: 'none',
        style,
        to: { kind: 'bound', shapeId: id },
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
        isRoot ? index : topLevelIndex
      );
    }
  };

  stamp(diagram.root, '', {}, undefined, undefined, 0);

  return [...shapes, ...connectors];
};
