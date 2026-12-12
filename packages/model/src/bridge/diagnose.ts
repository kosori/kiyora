import {
  type Diagnostic,
  type GraphDiagram,
  type MindMapBranch,
  type MindMapDiagram,
  parse,
  type Span,
} from '@kiyora/dsl';

import { convertMermaid } from './mermaid';
import {
  firstSignificantLine,
  lineSpan,
  nearFamilyWarning,
  refusalFor,
  stripNaiveComment,
} from './refusals';
import { nodeBadge, stampedBadgeNames } from './vocabulary';

/** Whether two diagnostics are the same problem at the same place. */
const sameDiagnostic = (a: Diagnostic, b: Diagnostic): boolean =>
  a.code === b.code &&
  a.message === b.message &&
  a.span.start.line === b.span.start.line &&
  a.span.start.column === b.span.start.column &&
  a.span.end.line === b.span.end.line &&
  a.span.end.column === b.span.end.column;

/** The span of the first line naming `keyword`, or the source's first line when none does. */
const diagramFieldSpan = (source: string, keyword: string): Span => {
  const lines = source.split('\n');
  const index = lines.findIndex((line) =>
    line.toLowerCase().includes(keyword.toLowerCase())
  );

  return index === -1
    ? lineSpan(1, 1)
    : lineSpan(index + 1, (lines[index] ?? '').trim().length);
};

/** One warning that a field was read by the parser and is not drawn yet. */
const undrawnWarning = (field: string, span: Span): Diagnostic => ({
  code: 'attribute-ignored',
  message: `${field} isn't drawn yet`,
  severity: 'warning',
  span,
});

/** The node fields the bridge reads and does not draw. */
const NODE_UNDRAWN = [
  'icon',
  'labelColor',
  'link',
  'shadow',
  'score',
  'value',
  'width',
] as const;

/** The group fields the bridge reads and does not draw. */
const GROUP_UNDRAWN = ['icon', 'frame'] as const;

/** The edge fields the bridge reads and does not draw. */
const EDGE_UNDRAWN = [
  'flow',
  'icon',
  'link',
  'score',
  'value',
  'width',
] as const;

/** The sequence lines the parser passes over and the bridge does not draw yet. */
const SEQUENCE_UNDRAWN = [
  'autonumber',
  'box',
  'rect',
  'loop',
  'alt',
  'opt',
  'par',
  'break',
  'end',
  'else',
  'and',
  'create',
  'destroy',
] as const;

/**
 * One warning per mindmap subtree running deeper than six levels, at the
 * branch where depth seven begins. Those levels are not drawn: the warning
 * stays as a deliberate honesty divergence (invariant 7) from Koboyo's
 * silent truncation.
 */
const mindmapDepthWarnings = (diagram: MindMapDiagram): Diagnostic[] => {
  const warnings: Diagnostic[] = [];
  const walk = (branch: MindMapBranch, depth: number): void => {
    if (depth === 7) {
      warnings.push({
        code: 'attribute-ignored',
        message: "mindmap levels beyond 6 aren't drawn",
        severity: 'warning',
        span: branch.span,
      });
    }
    for (const child of branch.children) {
      walk(child, depth + 1);
    }
  };

  walk(diagram.root, 0);

  return warnings;
};

/**
 * A warning for every sequence line the bridge does not draw yet, one per
 * line at the span of the whole line: a fragment bracket or a lifecycle verb
 * the parser reads past. Everything else on the line — the core participants
 * and messages — still stamps.
 */
const sequenceUndrawnWarnings = (source: string): Diagnostic[] => {
  const warnings: Diagnostic[] = [];
  const lines = source.split('\n');

  for (let index = 0; index < lines.length; index += 1) {
    const text = stripNaiveComment(lines[index] ?? '').trim();
    const word = /^([A-Za-z]+)\b/.exec(text)?.[1]?.toLowerCase();
    if (
      word !== undefined &&
      (SEQUENCE_UNDRAWN as readonly string[]).includes(word)
    ) {
      warnings.push(undrawnWarning(word, lineSpan(index + 1, text.length)));
    }
  }

  return warnings;
};

/**
 * A warning for every field of a graph the parser carried and the bridge does
 * not draw, one per field at the span of the element that bears it — the
 * diagram's own fields at the line that names them. Drawn fields earn
 * nothing: the title, a group's label, and everything the mapping stamps.
 */
const undrawnWarnings = (
  source: string,
  diagram: GraphDiagram
): Diagnostic[] => {
  const warnings: Diagnostic[] = [];
  const diagramField = (field: string, present: boolean): void => {
    if (present) {
      warnings.push(undrawnWarning(field, diagramFieldSpan(source, field)));
    }
  };

  diagramField(
    'icons',
    diagram.icons !== undefined && stampedBadgeNames(diagram).length === 0
  );
  diagramField('legend', diagram.legend !== undefined);
  diagramField('kanban', diagram.kanban === true);
  diagramField(
    'swimlanes',
    diagram.swimlanes === true && diagram.groups.length === 0
  );
  for (const node of diagram.nodes) {
    if (node.icon !== undefined && nodeBadge(diagram, node) === undefined) {
      warnings.push(undrawnWarning('icon', node.span));
    }
    for (const field of NODE_UNDRAWN) {
      if (field !== 'icon' && node[field] !== undefined) {
        warnings.push(undrawnWarning(field, node.span));
      }
    }
  }
  for (const group of diagram.groups) {
    for (const field of GROUP_UNDRAWN) {
      if (group[field] !== undefined) {
        warnings.push(undrawnWarning(field, group.span));
      }
    }
  }
  for (const edge of diagram.edges) {
    if (
      diagram.variant === 'orgchart' &&
      (edge.head !== undefined || edge.bidirectional === true)
    ) {
      warnings.push({
        code: 'attribute-ignored',
        message: "head isn't drawn in org charts",
        severity: 'warning',
        span: edge.span,
      });
    }
    for (const field of EDGE_UNDRAWN) {
      if (edge[field] !== undefined) {
        warnings.push(undrawnWarning(field, edge.span));
      }
    }
  }

  return warnings;
};

/**
 * Every diagnostic a source earns, from one place: a refusal scan over the
 * first significant line, the parser's own diagnostics, a near-family
 * warning, and an `attribute-ignored` warning for every parsed field the
 * bridge does not draw yet. A refusal short-circuits: it is the only
 * diagnostic. The rest are sorted by span and deduped, so the panel and the
 * bridge never disagree about what a source says. A mindmap deeper than six
 * levels earns one warning per deep subtree, but still stamps.
 */
/** Diagnostics sorted by span and deduped, so the panel and the bridge never disagree. */
const sortDiagnostics = (diagnostics: Diagnostic[]): Diagnostic[] => {
  const sorted = diagnostics.sort(
    (a, b) =>
      a.span.start.line - b.span.start.line ||
      a.span.start.column - b.span.start.column
  );

  return sorted.filter(
    (diagnostic, index) =>
      sorted.findIndex((other) => sameDiagnostic(other, diagnostic)) === index
  );
};

export const diagnoseSource = (source: string): Diagnostic[] => {
  const converted = convertMermaid(source);

  if (converted !== null) {
    return sortDiagnostics([
      ...converted.diagnostics,
      ...parse(converted.text).diagnostics,
    ]);
  }

  const significant = firstSignificantLine(source);
  const refusal = significant === null ? null : refusalFor(significant);

  if (refusal !== null) {
    return [refusal];
  }

  const result = parse(source);
  const merged = [...result.diagnostics];
  const warning = significant === null ? null : nearFamilyWarning(significant);

  if (warning !== null) {
    merged.push(warning);
  }

  if (result.diagram.kind === 'graph') {
    merged.push(...undrawnWarnings(source, result.diagram));
  }

  if (result.diagram.kind === 'sequence') {
    merged.push(...sequenceUndrawnWarnings(source));
  }

  if (result.diagram.kind === 'mindmap') {
    merged.push(...mindmapDepthWarnings(result.diagram));
  }

  return sortDiagnostics(merged);
};

/** Whether any diagnostic refuses the source outright, so the bridge stamps nothing. */
export const hasRefusal = (diagnostics: readonly Diagnostic[]): boolean =>
  diagnostics.some(
    (diagnostic) =>
      diagnostic.code === 'unsupported-family' &&
      diagnostic.severity === 'error'
  );
