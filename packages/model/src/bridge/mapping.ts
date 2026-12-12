import { type Diagnostic, parse } from '@kiyora/dsl';
import type {
  ConnectorShape,
  FrameShape,
  Shape,
  TextShape,
} from '../board/schema';
import type { Style } from '../board/shape-base';

import { nextId } from '../deck';
import { LAYOUT_INSET, layoutGraph } from '../layout/layered';
import type { Bounds } from '../paint/figures';
import { NOTE_STYLE } from '../paint/sticky';
import { DEFAULT_TEXT_STYLE } from '../text/style';
import type { Measurer } from '../text/wrap';
import { mapClass } from './class';
import { diagnoseSource, hasRefusal } from './diagnose';
import { connectorBox, GROUP_INSET, stampGroups } from './groups';
import { convertMermaid } from './mermaid';
import { mapMindmap } from './mindmap';
import { mapSequence } from './sequence';
import {
  edgeHeads,
  edgeStyle,
  figureOf,
  nodeBadge,
  nodeStyle,
  routeOf,
  titleTextOf,
} from './vocabulary';

/** The gap a generated figure keeps from its frame's edges, in board units. */
export const SOURCE_INSET = LAYOUT_INSET;

/** How far a stamped title pushes the layout down, clearing its strip at the frame's head. */
const TITLE_SHIFT = 40;

/** The height of the title stamp inside its frame's head strip. */
const TITLE_HEIGHT = 24;

/** What a Source produced: the shapes to stamp, and what the parser noticed. */
export type SourceMapping = {
  diagnostics: readonly Diagnostic[];
  shapes: readonly Shape[];
};

/**
 * What a mapping call may hand over beyond the source itself: a text measurer
 * that widens graph nodes to fit their labels, shrink-to-fits sequence
 * participants to theirs, and sizes mindmap nodes by depth to theirs. Absent,
 * graph nodes, participants and mindmap branches alike take their default
 * boxes exactly as they always have; the other families size their own shapes
 * and ignore it.
 */
export type SourceMappingOptions = {
  measure?: Measurer;
};

/** The text shape a source stamps at its frame's head, parented to the frame itself. */
const titleShapeOf = (
  title: string,
  frame: FrameShape,
  style: Style,
  used: Set<string>
): TextShape => ({
  h: TITLE_HEIGHT,
  id: nextId('text', used),
  kind: 'text',
  locked: false,
  opacity: 0.55,
  parentId: frame.id,
  rotation: 0,
  style,
  text: title,
  textStyle: { align: 'left', size: 12, valign: 'top' },
  w: frame.w - LAYOUT_INSET * 2,
  x: frame.x + LAYOUT_INSET,
  y: frame.y + 12,
});

/**
 * A family's shapes with its title stamped last, so the title never takes an
 * id or a place the others held first. A family that stamped nothing, or has
 * no title to stamp, keeps exactly the shapes it made.
 */
const stampTitleLast = (
  shapes: readonly Shape[],
  title: string,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[]
): Shape[] => {
  if (shapes.length === 0 || title === '') {
    return [...shapes];
  }
  const used = new Set([
    ...existing.map((shape) => shape.id),
    ...shapes.map((shape) => shape.id),
  ]);

  return [...shapes, titleShapeOf(title, frame, style, used)];
};

/**
 * Maps diagram source onto the shapes a frame holds: figures at the boxes the
 * layered layout gives them, a Group around each source group carrying its
 * label, a Connector bound to the shapes each edge joins, and — last, so it
 * never takes an id or a place the others held first — the title stamped in
 * the strip at the frame's head, with the layout shifted down to clear it.
 * The AST is read and thrown away — only the shapes it produced and its
 * diagnostics leave here.
 *
 * A label is carried as its source text, never pre-wrapped: the paint walker
 * measures it with the same injected measurer a drawn label uses. Given one
 * through `options`, graph nodes widen and sequence participants
 * shrink-to-fit their labels as they are laid out; every other family keeps
 * its own sizes.
 *
 * Never throws: an empty or unreadable source maps to no shapes, and the frame
 * simply holds none of its own.
 */
export const mapSource = (
  source: string,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[],
  options?: SourceMappingOptions
): SourceMapping => {
  const converted = convertMermaid(source);
  const effective = converted?.text ?? source;
  const { diagram } = parse(effective);
  const diagnostics = diagnoseSource(source);

  if (hasRefusal(diagnostics)) {
    return { diagnostics, shapes: [] };
  }

  if (diagram.kind === 'sequence') {
    const title = titleTextOf(effective, diagram);
    const insetTop = LAYOUT_INSET + (title === '' ? 0 : TITLE_SHIFT);
    const shapes = mapSequence(
      diagram,
      frame,
      style,
      existing,
      insetTop,
      options?.measure
    );

    return {
      diagnostics,
      shapes: stampTitleLast(shapes, title, frame, style, existing),
    };
  }

  if (diagram.kind === 'class') {
    const title = titleTextOf(effective, diagram);
    const shapes = mapClass(
      diagram,
      frame,
      style,
      existing,
      title === '' ? 0 : TITLE_SHIFT,
      options?.measure
    );

    return {
      diagnostics,
      shapes: stampTitleLast(shapes, title, frame, style, existing),
    };
  }

  if (diagram.kind === 'mindmap') {
    const title = titleTextOf(effective, diagram);
    const insetTop = LAYOUT_INSET + (title === '' ? 0 : TITLE_SHIFT);
    const shapes = mapMindmap(
      diagram,
      frame,
      style,
      existing,
      insetTop,
      options?.measure
    );

    return {
      diagnostics,
      shapes: stampTitleLast(shapes, title, frame, style, existing),
    };
  }

  if (diagram.kind !== 'graph') {
    return { diagnostics, shapes: [] };
  }

  const title = titleTextOf(effective, diagram);
  const used = new Set(existing.map((shape) => shape.id));

  if (diagram.nodes.length === 0) {
    return diagram.title.trim() === '' || title === ''
      ? { diagnostics, shapes: [] }
      : { diagnostics, shapes: [titleShapeOf(title, frame, style, used)] };
  }

  const lanes =
    diagram.swimlanes === true && diagram.direction === 'right'
      ? diagram.groups
          .filter((group) => group.parent === undefined)
          .map((group) => group.id)
      : [];
  const layout = layoutGraph(diagram, frame, {
    inset: diagram.groups.length > 0 ? GROUP_INSET : LAYOUT_INSET,
    ...(lanes.length > 0 ? { lanes } : {}),
    ...(options?.measure === undefined ? {} : { measure: options.measure }),
    ...(diagram.fontSize === undefined ? {} : { fontSize: diagram.fontSize }),
    ...(diagram.spine === undefined ? {} : { spine: [diagram.spine] }),
  });
  const shift = title === '' ? 0 : TITLE_SHIFT;
  const placedGroups = layout.groups.map((placement) => ({
    ...placement,
    y: placement.y + shift,
  }));
  const placedNodes = layout.nodes.map((placement) => ({
    ...placement,
    y: placement.y + shift,
  }));
  const boxes = new Map<string, Bounds>(
    [...placedGroups, ...placedNodes].map((placement) => [
      placement.id,
      placement,
    ])
  );

  const { groups, ids: groupIds } = stampGroups(
    diagram.groups,
    boxes,
    frame,
    style,
    used
  );

  const nodeEntries = diagram.nodes.map((node, index) => {
    const figure = figureOf(node.shape);
    const id = nextId(
      figure.kind === 'sticky' ? 'sticky' : figure.figure,
      used
    );

    return { figure, id, node, placement: placedNodes[index] };
  });
  const nodeIds = new Map(
    nodeEntries.map((entry) => [entry.node.id, entry.id])
  );

  const nodes: Shape[] = nodeEntries.flatMap(
    ({ figure, id, node, placement }) => {
      if (placement === undefined) {
        return [];
      }
      const base = figure.kind === 'sticky' ? NOTE_STYLE : style;
      const common = {
        h: placement.h,
        id,
        locked: false,
        opacity: 1,
        parentId:
          node.group === undefined
            ? frame.id
            : (groupIds.get(node.group) ?? frame.id),
        rotation: 0,
        style: nodeStyle(base, node),
        text: node.label,
        ...(diagram.fontSize === undefined
          ? {}
          : {
              textStyle: {
                ...DEFAULT_TEXT_STYLE,
                size: diagram.fontSize,
              },
            }),
        w: placement.w,
        x: placement.x,
        y: placement.y,
      };

      const badge = nodeBadge(diagram, node);

      return [
        figure.kind === 'sticky'
          ? { ...common, fit: 'auto' as const, kind: 'sticky' as const }
          : {
              ...common,
              ...(badge === undefined ? {} : { badge }),
              kind: figure.figure,
            },
      ];
    }
  );

  const connectors: ConnectorShape[] = diagram.edges.flatMap((edge) => {
    const fromId = nodeIds.get(edge.from) ?? groupIds.get(edge.from);
    const toId = nodeIds.get(edge.to) ?? groupIds.get(edge.to);
    if (fromId === undefined || toId === undefined) {
      return [];
    }
    // Org charts carry no arrowheads by convention: an edge wears none at
    // either end unless it names a head or asks to be bidirectional, in
    // which case the heads it asked for win.
    const heads =
      diagram.variant === 'orgchart' &&
      edge.head === undefined &&
      edge.bidirectional !== true
        ? { end: 'none' as const, start: 'none' as const }
        : edgeHeads(edge);
    const box = connectorBox(boxes.get(edge.from), boxes.get(edge.to), frame);

    return [
      {
        end: heads.end,
        from: { kind: 'bound', shapeId: fromId },
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: edge.invisible === true ? 0 : 1,
        parentId: frame.id,
        rotation: 0,
        route: routeOf(diagram),
        start: heads.start,
        style: edgeStyle(style, edge),
        ...(edge.label === undefined ? {} : { text: edge.label }),
        to: { kind: 'bound', shapeId: toId },
        w: box.w,
        x: box.x,
        y: box.y,
      },
    ];
  });

  return {
    diagnostics,
    shapes: [
      ...groups,
      ...nodes,
      ...connectors,
      ...(title === '' ? [] : [titleShapeOf(title, frame, style, used)]),
    ],
  };
};
