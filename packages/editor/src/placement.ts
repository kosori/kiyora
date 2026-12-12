import {
  CHART_LABELS,
  CHART_PALETTE,
  CHART_SERIES,
  type ChartShape,
  type ConnectorShape,
  DEFAULT_STICKY_SIZE,
  DEFAULT_TABLE_COLUMNS,
  DEFAULT_TABLE_ROWS,
  DEFAULT_TABLE_SIZE,
  DEFAULT_TEXT_STYLE,
  type Endpoint,
  emptyTableRows,
  type FigureShape,
  type FrameShape,
  frameStampStyle,
  type IconShape,
  type ImageFile,
  type ImageShape,
  NOTE_STYLE,
  nextId,
  type Shape,
  type StickyShape,
  type Style,
  type TableShape,
  type TextShape,
} from '@kiyora/model';
import type { Point } from './camera';
import { shapeAt } from './geometry/hit-test';
import type { Placeable } from './tools';

/** An axis-aligned box in board units. */
export type Box = {
  h: number;
  w: number;
  x: number;
  y: number;
};

/** One placement gesture: where the pointer went down, and where it came up. */
export type Placement = {
  from: Point;
  to: Point;
};

/**
 * One image a caller wants on the board: the raster the import produced, the
 * content-hashed id it is stored under, and the authored box it fills. The
 * raster is not a `Placeable` tool, because a click cannot conjure its bytes;
 * an importer has to hand them in.
 */
export type ImagePlacement = {
  box: Box;
  file: ImageFile;
  fileId: string;
};

/** The size a click places a shape, in board units. */
export const DEFAULT_SHAPE_SIZE = { h: 100, w: 160 } as const;

/** The size a click places a frame: a region worth holding shapes in. */
export const DEFAULT_FRAME_SIZE = { h: 360, w: 480 } as const;

/** The size a click places a chart: wide enough for its axis and its category row. */
export const DEFAULT_CHART_SIZE = { h: 220, w: 320 } as const;

/**
 * The box a placement asks for: the rectangle the gesture swept, or, when it
 * never moved, the fallback size centred on the point. Either way the point the
 * gesture ended on is a point of the shape the author meant.
 */
export const placementBox = (
  { from, to }: Placement,
  fallback: { h: number; w: number } = DEFAULT_SHAPE_SIZE
): Box => {
  const w = Math.abs(to.x - from.x);
  const h = Math.abs(to.y - from.y);

  if (w === 0 && h === 0) {
    return {
      h: fallback.h,
      w: fallback.w,
      x: from.x - fallback.w / 2,
      y: from.y - fallback.h / 2,
    };
  }

  return { h, w, x: Math.min(from.x, to.x), y: Math.min(from.y, to.y) };
};

/** The first id of `kind` that `existing` does not already hold. */
export const nextShapeId = (
  kind: Placeable,
  existing: readonly Shape[]
): string => nextId(kind, new Set(existing.map((shape) => shape.id)));

/**
 * The shape a placement asks for: `kind`, in the gesture's box, wearing `style`.
 * A frame is authored plain and clipping, with a box its own to keep — nothing
 * a later member does resizes it. A text shape starts empty and wears the
 * default text style, so it can be typed into the moment it lands. A sticky is
 * born in the note colour with centred text, its own kind's style rather than
 * the last used one, because the note colour is what makes a note.
 */
export const shapeFromPlacement = (
  kind: Placeable,
  placement: Placement,
  style: Style,
  existing: readonly Shape[],
  icon?: string
): Shape => {
  const base = {
    id: nextShapeId(kind, existing),
    locked: false,
    opacity: 1,
    parentId: null,
    rotation: 0,
    style,
  };

  if (kind === 'frame') {
    const frame: FrameShape = {
      ...base,
      ...placementBox(placement, DEFAULT_FRAME_SIZE),
      clip: true,
      kind,
      style: frameStampStyle(style),
      variant: 'plain',
    };

    return frame;
  }

  if (kind === 'text') {
    const text: TextShape = {
      ...base,
      ...placementBox(placement),
      kind: 'text',
      text: '',
      textStyle: DEFAULT_TEXT_STYLE,
    };

    return text;
  }

  if (kind === 'connector') {
    const { from, to } = placement;
    const still = from.x === to.x && from.y === to.y;
    const target = still ? { x: from.x + DEFAULT_SHAPE_SIZE.w, y: from.y } : to;
    const connector: ConnectorShape = {
      ...base,
      ...placementBox({ from, to: target }, DEFAULT_SHAPE_SIZE),
      end: 'arrow',
      from: endpointAt(from, existing),
      kind: 'connector',
      route: 'straight',
      start: 'none',
      to: endpointAt(target, existing),
    };

    return connector;
  }

  if (kind === 'sticky') {
    const sticky: StickyShape = {
      ...base,
      ...placementBox(placement, DEFAULT_STICKY_SIZE),
      fit: 'auto',
      kind: 'sticky',
      style: NOTE_STYLE,
      text: '',
      textStyle: DEFAULT_TEXT_STYLE,
    };

    return sticky;
  }

  if (kind === 'icon') {
    if (icon === undefined) {
      throw new Error('placing an icon needs the name it draws');
    }
    const shape: IconShape = {
      ...base,
      ...placementBox(placement),
      kind: 'icon',
      name: icon,
    };

    return shape;
  }

  if (kind === 'data-table') {
    const shape: TableShape = {
      ...base,
      ...placementBox(placement, DEFAULT_TABLE_SIZE),
      columns: DEFAULT_TABLE_COLUMNS,
      headerRow: true,
      kind: 'data-table',
      rows: emptyTableRows(DEFAULT_TABLE_ROWS, DEFAULT_TABLE_COLUMNS),
    };

    return shape;
  }

  if (kind === 'chart') {
    const shape: ChartShape = {
      ...base,
      ...placementBox(placement, DEFAULT_CHART_SIZE),
      kind: 'chart',
      labels: [...CHART_LABELS],
      palette: [...CHART_PALETTE],
      series: [...CHART_SERIES],
      variant: 'column',
    };

    return shape;
  }

  const figure: FigureShape = {
    ...base,
    ...placementBox(placement),
    kind,
  };

  return figure;
};

/**
 * The shape an image placement asks for: the raster's content-hashed id, drawn
 * in `box` and wearing the last used style so opacity and stroke width reach
 * the inspector like any other shape. The bytes stay in the board's files, so
 * the shape carries only the reference.
 */
export const imageShape = (
  fileId: string,
  box: Box,
  style: Style,
  existing: readonly Shape[]
): ImageShape => ({
  ...box,
  fileId,
  id: nextId('image', new Set(existing.map((shape) => shape.id))),
  kind: 'image',
  locked: false,
  opacity: 1,
  parentId: null,
  rotation: 0,
  style,
});

/**
 * The end a connector's drag landed on: bound to the shape under `point` with
 * no anchor named, so the walker picks the attachment point, or free at the
 * point when the drag ended on empty canvas — which is how a connector is drawn
 * before its target exists.
 */
const endpointAt = (point: Point, existing: readonly Shape[]): Endpoint => {
  const hit = shapeAt(existing, point);

  return hit === null
    ? { kind: 'free', x: point.x, y: point.y }
    : { kind: 'bound', shapeId: hit.id };
};
