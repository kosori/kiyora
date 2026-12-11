import {
  type Color,
  type Diagram,
  type Edge,
  type Fill,
  type GraphDiagram,
  type Group,
  type Node,
  parse,
  type Relation,
  resolveColor,
  resolveCorner,
  resolveFill,
  resolveHead,
  resolveShape,
  type Corner as SourceCorner,
} from '@kiyora/dsl';
import type { FigureKind, Head, Route } from '../board/schema';
import type { Style } from '../board/shape-base';

/**
 * The bridge's vocabulary: the parser's words to the board's shapes and style.
 * Every token resolves through the grammar's own helpers, so a figure the shape
 * picker offers and a figure the source names cannot disagree.
 */

/** What a source figure token becomes: a plain figure, or the note kind. */
export type SourceFigure =
  | { figure: FigureKind; kind: 'figure' }
  | { kind: 'sticky' };

/**
 * The board shape a source figure token names. The board's figure kinds are the
 * grammar's shape list less `sticky`, which is a shape kind of its own, so the
 * mapping is the vocabulary rather than a second list beside it.
 */
export const figureOf = (token: string | undefined): SourceFigure => {
  const shape =
    token === undefined ? 'rectangle' : (resolveShape(token) ?? 'rectangle');

  return shape === 'sticky'
    ? { kind: 'sticky' }
    : { figure: shape, kind: 'figure' };
};

/** A palette colour resolved from a source token, or the fallback. */
const colourOf = (
  token: Color | undefined,
  fallback: Style['fill']
): Style['fill'] => resolveColor(token ?? '') ?? fallback;

/** A fill style resolved from a source token, or the fallback. */
const fillOf = (
  token: Fill | undefined,
  fallback: Style['fillStyle']
): Style['fillStyle'] => resolveFill(token ?? '') ?? fallback;

/** A corner resolved from a source token, or the fallback. */
const cornerOf = (
  token: SourceCorner | undefined,
  fallback: Style['corner']
): Style['corner'] => resolveCorner(token ?? '') ?? fallback;

/** The style a source node wears: its own tokens over the frame's style. */
export const nodeStyle = (
  base: Style,
  node: Pick<Node, 'color' | 'corner' | 'fill'>
): Style => ({
  ...base,
  corner: cornerOf(node.corner, base.corner),
  fill: colourOf(node.color, base.fill),
  fillStyle: fillOf(node.fill, base.fillStyle),
});

/** The style a source group wears: its colour token over the frame's style. */
export const groupStyle = (
  base: Style,
  group: Pick<Group, 'color'>
): Style => ({
  ...base,
  fill: colourOf(group.color, base.fill),
});

/** The style a source edge wears: its colour and dash over the frame's style. */
export const edgeStyle = (
  base: Style,
  edge: Pick<Edge, 'color' | 'dashed'>
): Style => ({
  ...base,
  dash: edge.dashed === true ? 'dashed' : base.dash,
  stroke:
    edge.color === undefined
      ? base.stroke
      : (resolveColor(edge.color) ?? base.stroke),
});

/** The two heads a source edge wears, one per end. */
export const edgeHeads = (
  edge: Pick<Edge, 'back' | 'bidirectional' | 'head'>
): { end: Head; start: Head } => {
  const named = edge.head === undefined ? null : resolveHead(edge.head);
  if (named !== null) {
    return edge.back === true
      ? { end: 'none', start: named }
      : { end: named, start: 'none' };
  }
  if (edge.bidirectional === true) {
    return { end: 'arrow', start: 'arrow' };
  }

  return edge.back === true
    ? { end: 'none', start: 'arrow' }
    : { end: 'arrow', start: 'none' };
};

/**
 * The crowfoot head a cardinality word names. The parser hands the bridge its
 * own words — `one`, `many`, `one-or-many`, `zero-or-one` — and the source
 * vocabulary's spellings ride along: `1`, `*`, `0..*`, `0..1`, `1..*`.
 */
const CROW_HEADS: Record<string, Head> = {
  '..*': 'crow-many',
  '*': 'crow-many',
  '0..*': 'crow-many',
  '0..1': 'crow-zero-or-one',
  '1': 'crow-one',
  '1..*': 'crow-one-or-many',
  m: 'crow-many',
  many: 'crow-many',
  n: 'crow-many',
  one: 'crow-one',
  'one-or-many': 'crow-one-or-many',
  'zero-or-one': 'crow-zero-or-one',
};

/** The crowfoot head a cardinality word names, or `undefined` when none does. */
const crowHeadOf = (cardinality: string | undefined): Head | undefined => {
  if (cardinality === undefined) {
    return undefined;
  }

  return (
    CROW_HEADS[cardinality.toLowerCase()] ??
    resolveHead(cardinality) ??
    undefined
  );
};

/** The UML head a relation kind wears at its end, when it wears one. */
const UML_HEADS: Record<string, Head> = {
  aggregation: 'uml-aggregation',
  composition: 'uml-composition',
  generalization: 'uml-generalization',
};

/**
 * The two heads a class relation wears, one per end. Crowfoot cards win
 * outright — a card the vocabulary cannot name is `none`, never a fallthrough
 * to the kind. Without cards, a generalization, composition or aggregation
 * wears its UML head at the end, a dependency or realization an arrow there,
 * and a bare cardinality its crowfoot at the end; a plain association wears
 * none at either end.
 */
export const relationHeads = (
  relation: Pick<Relation, 'cardinality' | 'fromCard' | 'kind' | 'toCard'>
): { end: Head; start: Head } => {
  if (relation.fromCard !== undefined || relation.toCard !== undefined) {
    return {
      end: crowHeadOf(relation.toCard) ?? 'none',
      start: crowHeadOf(relation.fromCard) ?? 'none',
    };
  }

  const kind = relation.kind?.toLowerCase();
  const umlHead = kind === undefined ? undefined : UML_HEADS[kind];

  if (umlHead !== undefined) {
    return { end: umlHead, start: 'none' };
  }
  if (kind === 'dependency' || kind === 'realization') {
    return { end: 'arrow', start: 'none' };
  }

  return {
    end: crowHeadOf(relation.cardinality) ?? 'none',
    start: 'none',
  };
};

/**
 * Whether a class relation draws dashed: a non-identifying relation, and a
 * dependency or realization, draw dashed; everything else draws solid. The
 * parser's own `dashed` flag is never read — it marks every crowfoot token
 * dashed for carrying `--`, crowfoot included.
 */
export const relationDashed = (
  relation: Pick<Relation, 'identifying' | 'kind'>
): boolean => {
  const kind = relation.kind?.toLowerCase();

  return (
    relation.identifying === false ||
    kind === 'dependency' ||
    kind === 'realization'
  );
};

/** The route a diagram without an `arrows:` directive draws its connectors. */
export const SOURCE_ROUTE: Route = 'straight';

/**
 * The route a diagram asks for, or the default when it asks for none: an
 * explicit `arrows:` directive wins, an org chart otherwise elbows like a
 * reporting line, and anything else draws straight.
 */
export const routeOf = (
  diagram: Pick<GraphDiagram, 'arrows' | 'variant'>
): Route =>
  diagram.arrows ?? (diagram.variant === 'orgchart' ? 'elbow' : SOURCE_ROUTE);

/** The stamp a header word earns, lowercased; an unrecognised word is none of them. */
const HEADER_TITLES: Record<string, string> = {
  architecture: 'Architecture',
  bpmn: 'BPMN diagram',
  class: 'Class diagram',
  erd: 'ERD',
  flow: 'Flowchart',
  flowchart: 'Flowchart',
  fsm: 'State machine',
  graph: 'Architecture',
  mindmap: 'Mindmap',
  org: 'Org chart',
  orgchart: 'Org chart',
  sequence: 'Sequence diagram',
  state: 'State machine',
  statemachine: 'State machine',
  uml: 'Class diagram',
};

/** Strip a trailing `//` comment the naive way, as the diagnose scan does. */
const stripNaiveComment = (raw: string): string => {
  const cut = raw.indexOf('//');

  return cut === -1 ? raw : raw.slice(0, cut);
};

/** The first significant line of `source`: blanks, comments, title and colormode lines skipped. */
const firstHeaderLine = (source: string): string | null => {
  for (const raw of source.split('\n')) {
    const text = stripNaiveComment(raw).trim();
    if (!text || /^(title\b|colormode\b)/i.test(text)) {
      continue;
    }

    return text;
  }

  return null;
};

/**
 * The title a source stamps inside its frame: the authored title trimmed when
 * it has one, else the stamp its header word names, else `Architecture` for a
 * source with no header word. An empty source stamps nothing, so clearing a
 * frame stays clearing it, and a mindmap whose title merely repeats its root
 * stamps nothing it would only say twice.
 */
export const titleTextOf = (source: string, diagram?: Diagram): string => {
  const parsed = diagram ?? parse(source).diagram;
  if (parsed.kind === 'mindmap' && parsed.title === parsed.root.label) {
    return '';
  }
  const authored = parsed.title.trim();
  if (authored) {
    return authored;
  }
  if (!source.trim()) {
    return '';
  }
  const header = firstHeaderLine(source);
  if (header === null) {
    return '';
  }
  const word = header.toLowerCase().split(/\s+/)[0] ?? '';

  return HEADER_TITLES[word] ?? 'Architecture';
};
