import type {
  ClassDiagram,
  Entity,
  EntityField,
  GraphDiagram,
} from '@kiyora/dsl';
import type { ConnectorShape, FrameShape, Shape } from '../board/schema';
import type { Style } from '../board/shape-base';
import type { TableShape } from '../board/table';
import { nextId } from '../deck';
import { LAYOUT_INSET, layoutGraph } from '../layout/layered';
import type { NodeSize } from '../layout/sizing';
import { LAYOUT_NODE } from '../layout/sizing';
import type { Bounds } from '../paint/figures';
import { TEXT_PADDING } from '../text/layout';
import { parseRuns } from '../text/markdown';
import { DEFAULT_TEXT_STYLE } from '../text/style';
import { type Measurer, wrapRuns } from '../text/wrap';
import { connectorBox, GROUP_INSET, stampGroups } from './groups';
import {
  nodeStyle,
  relationDashed,
  relationHeads,
  SOURCE_ROUTE,
} from './vocabulary';

/** The narrowest box an entity table takes, in board units. */
const TABLE_MIN_W = 240;

/** The widest box a measured entity table takes, in board units. */
const TABLE_MAX_W = 480;

/** The height one table row takes, in board units, when no measurer sizes it. */
const TABLE_ROW_H = 32;

/** The height a measured entity table's header row takes, in board units. */
const HEADER_H = 40;

/** The least height a measured body row takes, in board units. */
const FIELD_MIN_H = 32;

/** The height one wrapped line of a measured field takes: its 16 size at 1.3, rounded. */
const FIELD_LINE_H = 21;

/** The text size an entity table's cells are measured and stamped at. */
const ENTITY_TEXT_SIZE = 16;

/** The visibility symbol a field's visibility wears, when it wears one. */
const VISIBILITY_SYMBOL: Record<string, string> = {
  package: '~',
  private: '-',
  protected: '#',
  public: '+',
};

/** One field as a table cell: its visibility, name, type and parenthesised key, in source order. */
const fieldText = (field: EntityField): string =>
  `${VISIBILITY_SYMBOL[field.visibility ?? ''] ?? ''}${field.name}${
    field.type === undefined ? '' : `: ${field.type}`
  }${field.key === undefined ? '' : ` (${field.key})`}`;

/** An entity's table rows: its label as header, its fields, then — when it has methods — a divider and the methods. */
const tableRowsOf = (entity: Entity): string[][] => {
  const fields = (entity.fields ?? []).map((field) => [fieldText(field)]);
  const methods = entity.methods ?? [];

  return [
    [entity.label],
    ...fields,
    ...(methods.length === 0
      ? []
      : [['---'], ...methods.map((method) => [fieldText(method)])]),
  ];
};

/** The measured width of one cell's text at the entity size, run by run. */
const cellWidthOf = (text: string, measure: Measurer): number =>
  parseRuns(text).reduce(
    (sum, run) =>
      sum +
      measure({
        bold: run.bold,
        code: run.code,
        italic: run.italic,
        size: ENTITY_TEXT_SIZE,
        text: run.text,
      }),
    0
  );

/**
 * The box an entity table takes. Unmeasured, it keeps its legacy box: at least
 * the table minimum width, tall enough for every row at the row height.
 * Measured, its width follows the widest row plus its padding, clamped
 * between the table bounds, and its height is the header's fixed height plus,
 * per body row, the least row height or its wrapped lines at the field line
 * height plus the cell padding — `max(32, lines * 21 + 16)`.
 */
const tableSizeOf = (entity: Entity, measure?: Measurer): NodeSize => {
  const rows = tableRowsOf(entity);
  if (measure === undefined) {
    return {
      h: Math.max(LAYOUT_NODE.h, rows.length * TABLE_ROW_H),
      w: Math.max(TABLE_MIN_W, LAYOUT_NODE.w + 80),
    };
  }
  const widest = Math.max(
    0,
    ...rows.flat().map((text) => cellWidthOf(text, measure))
  );
  const w = Math.min(
    TABLE_MAX_W,
    Math.max(TABLE_MIN_W, widest + TEXT_PADDING * 2)
  );
  const bodyH = rows.slice(1).reduce((sum, row) => {
    const lines = Math.max(
      1,
      ...row.map(
        (text) =>
          wrapRuns(
            parseRuns(text),
            w - TEXT_PADDING * 2,
            ENTITY_TEXT_SIZE,
            measure
          ).length
      )
    );

    return sum + Math.max(FIELD_MIN_H, lines * FIELD_LINE_H + TEXT_PADDING * 2);
  }, 0);

  return { h: HEADER_H + bodyH, w };
};

/**
 * Maps a class diagram onto shapes inside its frame: one data-table per
 * entity, worn outline so only its header band carries its colour — its label
 * as the header row, a row per field, a divider and a row
 * per method — a Group around each source group, and a connector per relation
 * bound to the tables it joins, with crowfoot or UML heads and a dash derived
 * from the relation's kind and identifying flag. Paint order is groups, then
 * tables, then connectors; the mapping dispatcher stamps the title last.
 * `titleShift` pushes every placement down to clear the title strip.
 *
 * The layout sees a synthetic graph of the entities and relations — the
 * parser already dropped relations naming undeclared entities — with each
 * table's own size, so a tall entity takes taller room than a short one.
 * Given a `measure`, each table sizes itself by its rows' measured widths and
 * wrapped lines; without one it keeps its legacy box exactly.
 */
export const mapClass = (
  diagram: ClassDiagram,
  frame: FrameShape,
  style: Style,
  existing: readonly Shape[],
  titleShift = 0,
  measure?: Measurer
): Shape[] => {
  const used = new Set(existing.map((shape) => shape.id));
  const entitiesById = new Map(
    diagram.entities.map((entity) => [entity.id, entity])
  );
  const synthetic: GraphDiagram = {
    direction: diagram.direction ?? 'right',
    edges: diagram.relations.map((relation) => ({
      from: relation.from,
      span: relation.span,
      to: relation.to,
    })),
    groups: diagram.groups,
    kind: 'graph',
    nodes: diagram.entities.map((entity) => ({
      ...(entity.group === undefined ? {} : { group: entity.group }),
      id: entity.id,
      label: entity.label,
      span: entity.span,
    })),
    title: diagram.title,
  };
  const layout = layoutGraph(synthetic, frame, {
    direction: diagram.direction ?? 'right',
    inset: diagram.groups.length > 0 ? GROUP_INSET : LAYOUT_INSET,
    sizeOf: (id) => {
      const entity = entitiesById.get(id);

      return entity === undefined ? undefined : tableSizeOf(entity, measure);
    },
  });
  const shifted = <T extends { y: number }>(placement: T): T => ({
    ...placement,
    y: placement.y + titleShift,
  });
  const placedGroups = layout.groups.map(shifted);
  const placedNodes = layout.nodes.map(shifted);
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

  const entityShapeIds = new Map<string, string>();
  const tables: TableShape[] = diagram.entities.flatMap((entity) => {
    const placement = boxes.get(entity.id);
    if (placement === undefined) {
      return [];
    }
    const id = nextId('data-table', used);
    entityShapeIds.set(entity.id, id);

    return [
      {
        columns: 1,
        h: placement.h,
        headerRow: true,
        id,
        kind: 'data-table',
        locked: false,
        opacity: 1,
        parentId:
          entity.group === undefined
            ? frame.id
            : (groupIds.get(entity.group) ?? frame.id),
        rotation: 0,
        rows: tableRowsOf(entity),
        style: { ...nodeStyle(style, entity), fillStyle: 'outline' },
        textStyle: {
          ...DEFAULT_TEXT_STYLE,
          align: 'left',
          size: ENTITY_TEXT_SIZE,
          valign: 'middle',
        },
        w: placement.w,
        x: placement.x,
        y: placement.y,
      },
    ];
  });

  const connectors: ConnectorShape[] = diagram.relations.flatMap((relation) => {
    const fromId = entityShapeIds.get(relation.from);
    const toId = entityShapeIds.get(relation.to);
    if (fromId === undefined || toId === undefined) {
      return [];
    }
    const heads = relationHeads(relation);
    const box = connectorBox(
      boxes.get(relation.from),
      boxes.get(relation.to),
      frame
    );
    const text = relation.label ?? '';

    return [
      {
        end: heads.end,
        from: { kind: 'bound', shapeId: fromId },
        h: box.h,
        id: nextId('connector', used),
        kind: 'connector',
        locked: false,
        opacity: 1,
        parentId: frame.id,
        rotation: 0,
        route: SOURCE_ROUTE,
        start: heads.start,
        style: {
          ...style,
          dash: relationDashed(relation) ? 'dashed' : 'solid',
        },
        ...(text === '' ? {} : { text }),
        to: { kind: 'bound', shapeId: toId },
        w: box.w,
        x: box.x,
        y: box.y,
      },
    ];
  });

  return [...groups, ...tables, ...connectors];
};
