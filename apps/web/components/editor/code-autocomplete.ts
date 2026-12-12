import {
  ARROWS,
  COLORS,
  CORNERS,
  DIRECTIONS,
  FAMILIES,
  FILLS,
  HEADS,
  SHAPES,
} from '@kiyora/dsl';

/** One completion: what the list shows, and the text an accept inserts. */
export type SuggestionItem = {
  insert: string;
  kind?: string;
  label: string;
};

/** The suggestions at a caret, and where an accepted insert starts replacing. */
export type Suggestions = {
  items: SuggestionItem[];
  replaceFrom: number;
};

const WORD = /[A-Za-z0-9_-]*$/;
const ARROW_TOKEN = /[<>\-.]*$/;
const ATTR_KEYS = [
  'color',
  'shape',
  'fill',
  'corner',
  'labelColor',
  'icon',
  'link',
  'head',
  'flow',
  'width',
  'value',
  'score',
  'group',
] as const;
const FLAGS = ['animated', 'flow', 'hidden', 'invisible', 'shadow'] as const;
const DIRECTIVES: readonly SuggestionItem[] = [
  { insert: 'title ', kind: 'directive', label: 'title' },
  { insert: 'direction ', kind: 'directive', label: 'direction' },
  { insert: 'colorMode ', kind: 'directive', label: 'colorMode' },
  { insert: 'icons: ', kind: 'directive', label: 'icons:' },
  { insert: 'arrows: ', kind: 'directive', label: 'arrows:' },
];

/** Items whose label starts with `token`, ignoring case, in the order given. */
const prefixed = (
  items: readonly SuggestionItem[],
  token: string
): SuggestionItem[] => {
  const needle = token.toLowerCase();

  return items.filter((item) => item.label.toLowerCase().startsWith(needle));
};

/** Bare-word items for `words`, each labelled by itself. */
const words = (values: readonly string[], kind: string): SuggestionItem[] =>
  values.map((value) => ({ insert: value, kind, label: value }));

/** The trailing word characters before the caret on its line. */
const tokenOf = (lineBeforeCaret: string): string =>
  WORD.exec(lineBeforeCaret)?.[0] ?? '';

/** Whether the caret sits on the source's first non-empty line. */
const onFirstLine = (value: string, caret: number): boolean => {
  const before = value.slice(0, caret);
  const lines = before.split('\n');
  const first = lines.findIndex((line) => line.trim() !== '');

  return first === lines.length - 1;
};

/** The bracket still open at the caret on this line, quote-aware, or `null`. */
const openBracket = (
  lineBeforeCaret: string
): { index: number; segment: string; segmentStart: number } | null => {
  let quote: string | null = null;
  let depth = 0;
  let open = -1;
  let segmentStart = -1;

  for (let index = 0; index < lineBeforeCaret.length; index += 1) {
    const char = lineBeforeCaret[index] ?? '';
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '[') {
      if (depth === 0) {
        open = index;
        segmentStart = index + 1;
      }
      depth += 1;
      continue;
    }
    if (char === ']') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        open = -1;
      }
      continue;
    }
    if (depth === 1 && char === ',') {
      segmentStart = index + 1;
    }
  }
  if (depth === 0 || open < 0 || segmentStart < 0) {
    return null;
  }

  return {
    index: open,
    segment: lineBeforeCaret.slice(segmentStart),
    segmentStart,
  };
};

/** A top-level `key:` in an attribute segment, before the caret, or `null`. */
const segmentKey = (segment: string): string | null => {
  let quote: string | null = null;
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index] ?? '';
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ':') {
      return segment.slice(0, index).trim().toLowerCase();
    }
    if (char === '[') {
      return null;
    }
  }

  return null;
};

/** The values an attribute key takes, or `null` when the engine offers none. */
const valuesForKey = (key: string): readonly string[] | null => {
  switch (key) {
    case 'color':
    case 'labelcolor':
    case 'textcolor':
      return [...COLORS, 'grey', 'purple'];
    case 'shape':
      return SHAPES;
    case 'fill':
    case 'colormode':
      return FILLS;
    case 'corner':
    case 'corners':
      return CORNERS;
    case 'head':
      return HEADS;
    case 'flow':
      return ['true', 'false'];
    default:
      return null;
  }
};

/** Suggestions inside an unclosed attribute bracket on the caret's line. */
const attributeSuggestions = (
  lineBeforeCaret: string,
  lineStart: number
): Suggestions | 'handled' | null => {
  const bracket = openBracket(lineBeforeCaret);
  if (bracket === null) {
    return null;
  }
  const key = segmentKey(bracket.segment);
  if (key !== null) {
    const values = valuesForKey(key);
    if (values === null) {
      return 'handled';
    }
    const token = tokenOf(lineBeforeCaret);
    const items = prefixed(words(values, key), token);

    return items.length === 0
      ? null
      : {
          items,
          replaceFrom: lineStart + lineBeforeCaret.length - token.length,
        };
  }
  const token = tokenOf(lineBeforeCaret);
  const keyItems = prefixed(
    ATTR_KEYS.map((name) => ({
      insert: `${name}: `,
      kind: 'key',
      label: name,
    })),
    token
  );
  const first = bracket.segmentStart === bracket.index + 1;
  const positional = first
    ? prefixed(
        [
          ...words(COLORS, 'color'),
          ...words(SHAPES, 'shape'),
          ...words(FILLS, 'fill'),
          ...words(CORNERS, 'corner'),
          ...words(FLAGS, 'flag'),
        ],
        token
      )
    : [];
  const items = [...keyItems, ...positional];

  return items.length === 0
    ? null
    : { items, replaceFrom: lineStart + lineBeforeCaret.length - token.length };
};

/** Suggestions for a directive value on the caret's line, or `null`. */
const directiveSuggestions = (
  lineBeforeCaret: string,
  lineStart: number
): Suggestions | null => {
  const rules: readonly { pattern: RegExp; values: readonly string[] }[] = [
    { pattern: /^\s*direction\s+/i, values: DIRECTIONS },
    { pattern: /^\s*colorMode\b\s*:?\s*/i, values: FILLS },
    { pattern: /^\s*arrows\s*:\s*/i, values: ['straight', 'elbow', 'curved'] },
    { pattern: /^\s*icons\s*:\s*/i, values: ['badge', 'inside', 'hanging'] },
  ];
  for (const rule of rules) {
    if (rule.pattern.test(lineBeforeCaret)) {
      const token = tokenOf(lineBeforeCaret);
      const items = prefixed(words(rule.values, 'value'), token);

      return items.length === 0
        ? null
        : {
            items,
            replaceFrom: lineStart + lineBeforeCaret.length - token.length,
          };
    }
  }

  return null;
};

/** Suggestions for a family or directive header word, or `null`. */
const headerSuggestions = (
  lineBeforeCaret: string,
  lineStart: number
): Suggestions | null => {
  if (/\s/.test(lineBeforeCaret.trim())) {
    return null;
  }
  const token = tokenOf(lineBeforeCaret);
  const items = prefixed(
    [
      ...words([...Object.keys(FAMILIES), 'sequence'], 'family'),
      ...DIRECTIVES,
      ...words(['kanban', 'legend', 'group'], 'header'),
    ],
    token
  );

  return items.length === 0
    ? null
    : { items, replaceFrom: lineStart + lineBeforeCaret.length - token.length };
};

/** Suggestions for a connector token at the caret, or `null`. */
const connectorSuggestions = (
  lineBeforeCaret: string,
  lineStart: number
): Suggestions | null => {
  const token = ARROW_TOKEN.exec(lineBeforeCaret)?.[0] ?? '';
  if (token === '') {
    return null;
  }
  const items = words(ARROWS, 'arrow').filter((item) =>
    item.label.startsWith(token)
  );

  return items.length === 0
    ? null
    : { items, replaceFrom: lineStart + lineBeforeCaret.length - token.length };
};

/**
 * The completions at `caret` in `value`: attribute keys and values first,
 * then a directive value or header word, then a connector token, then the
 * node's own names. `null` when nothing completes there, so the editor stays
 * closed rather than offering an empty list. Pure: the caller owns the text.
 */
export const suggestionsFor = (
  value: string,
  caret: number,
  nodeNames: readonly string[]
): Suggestions | null => {
  const at = Math.max(0, Math.min(caret, value.length));
  const lineStart = value.lastIndexOf('\n', Math.max(0, at - 1)) + 1;
  const lineBeforeCaret = value.slice(lineStart, at);

  const attribute = attributeSuggestions(lineBeforeCaret, lineStart);
  if (attribute === 'handled') {
    return null;
  }
  if (attribute !== null) {
    return attribute;
  }
  const directive = directiveSuggestions(lineBeforeCaret, lineStart);
  if (directive !== null) {
    return directive;
  }
  if (onFirstLine(value, at)) {
    const header = headerSuggestions(lineBeforeCaret, lineStart);
    if (header !== null) {
      return header;
    }
  }
  const connector = connectorSuggestions(lineBeforeCaret, lineStart);
  if (connector !== null) {
    return connector;
  }
  const token = tokenOf(lineBeforeCaret);
  const beforeToken = lineBeforeCaret.slice(
    0,
    lineBeforeCaret.length - token.length
  );
  const atLineStart = beforeToken.trim() === '';
  const names = [...new Set(nodeNames)].filter((name) => name !== token);
  const items = prefixed(words(names, 'node'), token);
  if (atLineStart) {
    items.push(
      ...prefixed(
        [...words(['group', 'legend'], 'opener'), ...DIRECTIVES],
        token
      )
    );
  }

  return items.length === 0
    ? null
    : { items, replaceFrom: lineStart + lineBeforeCaret.length - token.length };
};
