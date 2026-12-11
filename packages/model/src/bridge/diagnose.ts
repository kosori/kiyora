import {
  type Diagnostic,
  FAMILIES,
  type GraphDiagram,
  type MindMapBranch,
  type MindMapDiagram,
  parse,
  type Span,
  STANDALONE_FAMILIES,
  UNSUPPORTED_GRAPH_FAMILIES,
} from '@kiyora/dsl';

import { convertMermaid } from './mermaid';

/**
 * Mermaid diagram headers the bridge still refuses, matched
 * case-sensitively as whole lines. The headers the converter covers —
 * `sequenceDiagram` and `graph`/`flowchart` with a direction — never
 * reach this list; everything else Mermaid keeps its refusal.
 */
export const MERMAID_HEADERS = [
  'classDiagram',
  'erDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'gitGraph',
  'pie',
  'journey',
  'quadrantChart',
  'requirementDiagram',
  'xychart-beta',
] as const;

/** The first line the parser's preamble would act on: blank, comment, title and colormode lines skipped. */
type SignificantLine = { line: number; text: string };

/** Strip a trailing `//` comment the naive way; the parser strips it quote-aware, so this may drift on `//` inside quotes. */
const stripNaiveComment = (raw: string): string => {
  const cut = raw.indexOf('//');

  return cut === -1 ? raw : raw.slice(0, cut);
};

/** The first significant line of `source`, mirroring the parser preamble, or `null` for an empty source. */
const firstSignificantLine = (source: string): SignificantLine | null => {
  const lines = source.split('\n');

  for (let index = 0; index < lines.length; index += 1) {
    const text = stripNaiveComment(lines[index] ?? '').trim();
    if (!text || /^(title\b|colormode\b)/i.test(text)) {
      continue;
    }

    return { line: index + 1, text };
  }

  return null;
};

/** The span of a whole line, shaped as the parser's `spanAt(line, 1, length)` shapes it. */
const lineSpan = (line: number, length: number) => ({
  end: { column: Math.max(1, length), line },
  start: { column: 1, line },
});

/** The refusal a significant line earns before any parsing: an unsupported family, or a Mermaid header. */
const refusalFor = (significant: SignificantLine): Diagnostic | null => {
  const { text } = significant;
  const lower = text.toLowerCase();
  const refused = [...STANDALONE_FAMILIES, ...UNSUPPORTED_GRAPH_FAMILIES];

  if ((refused as readonly string[]).includes(lower)) {
    return {
      code: 'unsupported-family',
      message: `unsupported family "${text}"`,
      severity: 'error',
      span: lineSpan(significant.line, text.length),
    };
  }

  if ((MERMAID_HEADERS as readonly string[]).includes(text)) {
    return {
      code: 'unsupported-family',
      message: `Mermaid ${text} diagrams aren't supported yet`,
      severity: 'error',
      span: lineSpan(significant.line, text.length),
    };
  }

  return null;
};

/** The edit distance between two words, by dynamic programming. */
const levenshtein = (a: string, b: string): number => {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost
      );
    }
    previous = current;
  }

  return previous.at(-1) ?? 0;
};

/** The family word nearest `lower` within two edits, or `null` when none is near. */
const nearestFamily = (lower: string): string | null => {
  const candidates = [
    ...Object.keys(FAMILIES),
    ...STANDALONE_FAMILIES,
    ...UNSUPPORTED_GRAPH_FAMILIES,
    'sequence',
  ];
  let nearest: string | null = null;
  let best = 3;

  for (const candidate of candidates) {
    const distance = levenshtein(lower, candidate);
    if (distance < best) {
      best = distance;
      nearest = candidate;
    }
  }

  return nearest;
};

/** The near-family warning for a lone first word that almost names a family, or `null`. */
const nearFamilyWarning = (significant: SignificantLine): Diagnostic | null => {
  const { text } = significant;
  const lower = text.toLowerCase();

  if (
    !/^[A-Za-z][A-Za-z-]*$/.test(text) ||
    text.length < 5 ||
    Object.hasOwn(FAMILIES, lower) ||
    lower === 'sequence'
  ) {
    return null;
  }
  const nearest = nearestFamily(lower);

  return nearest === null
    ? null
    : {
        code: 'unsupported-family',
        message: `unknown family "${text}" — did you mean ${nearest}? It is drawn as a node.`,
        severity: 'warning',
        span: lineSpan(significant.line, text.length),
      };
};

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
  'activate',
  'deactivate',
  'note',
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
 * branch where depth seven begins. The levels still stamp, unfolded.
 */
const mindmapDepthWarnings = (diagram: MindMapDiagram): Diagnostic[] => {
  const warnings: Diagnostic[] = [];
  const walk = (branch: MindMapBranch, depth: number): void => {
    if (depth === 7) {
      warnings.push({
        code: 'attribute-ignored',
        message: "mindmap levels beyond 6 aren't folded",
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
 * line at the span of the whole line: an activation, a note, a fragment
 * bracket or a lifecycle verb the parser reads past. Everything else on the
 * line — the core participants and messages — still stamps.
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

  diagramField('icons', diagram.icons !== undefined);
  diagramField('legend', diagram.legend !== undefined);
  diagramField('kanban', diagram.kanban === true);
  diagramField('swimlanes', diagram.swimlanes === true);
  // TODO(orgchart slice): drop the orgchart-variant warning when its layout lands.
  if (diagram.variant === 'orgchart') {
    warnings.push(
      undrawnWarning('orgchart variant', diagramFieldSpan(source, 'orgchart'))
    );
  }
  for (const node of diagram.nodes) {
    for (const field of NODE_UNDRAWN) {
      if (node[field] !== undefined) {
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
