import { ARROWS, DIRECTIONS, FAMILIES } from '@kiyora/dsl';

/** What one run of source text is, for colouring. */
export type SourceTokenKind =
  | 'attr-key'
  | 'attr-value'
  | 'comment'
  | 'connector'
  | 'keyword'
  | 'number'
  | 'plain'
  | 'string';

/** One coloured run of a source line. */
export type SourceToken = {
  kind: SourceTokenKind;
  text: string;
};

// The parser's bare flags have no exported list, so the highlighter keeps
// this unavoidable mini-list of the flag words an attribute block carries.
const FLAGS = ['animated', 'flow', 'hidden', 'invisible', 'shadow'] as const;

/** The directive words a line may open with, beside the family headers. */
const DIRECTIVES = new Set([
  'arrows',
  'colormode',
  'direction',
  'group',
  'icons',
  'kanban',
  'legend',
  'title',
]);

const DIRECTION_VALUES = new Set<string>(DIRECTIONS);
const FLAG_VALUES = new Set<string>(FLAGS);

/** The numeric run an attribute value may carry. */
const NUMERIC = /^-?\d+(?:\.\d+)?$/;

/**
 * Adds one run to a line's tokens, merging it into the previous run when both
 * wear the same colour, so a line of plain words stays one span.
 */
const push = (
  tokens: SourceToken[],
  text: string,
  kind: SourceTokenKind
): void => {
  if (text === '') {
    return;
  }
  const last = tokens.at(-1);
  if (last?.kind === kind) {
    last.text += text;
    return;
  }
  tokens.push({ kind, text });
};

/** Whether a trimmed attribute value is quoted. */
const isQuoted = (value: string): boolean =>
  value.length >= 2 && value.startsWith('"') && value.endsWith('"');

/** The colour of one inside-bracket value: quoted, numeric, or a plain token. */
const valueKind = (value: string): SourceTokenKind => {
  if (isQuoted(value)) {
    return 'string';
  }
  if (NUMERIC.test(value)) {
    return 'number';
  }
  if (FLAG_VALUES.has(value.toLowerCase())) {
    return 'attr-value';
  }

  return 'attr-value';
};

/**
 * Colours one attribute segment — the text between two commas inside a
 * bracket block. A `key:` head is an attr-key and its value follows
 * `valueKind`; a bare positional token is a value of its own, flags included.
 * The segment's own leading and trailing spaces stay plain, so the run
 * boundaries match the source exactly.
 */
const pushAttribute = (tokens: SourceToken[], segment: string): void => {
  const lead = /^\s*/.exec(segment)?.[0] ?? '';
  const rest = segment.slice(lead.length);
  const trail = /\s*$/.exec(rest)?.[0] ?? '';
  const core = rest.slice(0, rest.length - trail.length);
  push(tokens, lead, 'plain');
  if (core === '') {
    push(tokens, trail, 'plain');
    return;
  }

  let inQuote = false;
  let colon = -1;
  for (let index = 0; index < core.length; index += 1) {
    const ch = core[index];
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote && ch === ':') {
      colon = index;
      break;
    }
  }

  if (colon === -1) {
    push(tokens, core, valueKind(core));
    push(tokens, trail, 'plain');
    return;
  }

  const keyLead = /^\s*/.exec(core.slice(0, colon))?.[0] ?? '';
  const key = core.slice(0, colon).trim();
  const after = core.slice(colon + 1);
  const valueLead = /^\s*/.exec(after)?.[0] ?? '';
  const value = after.trim();
  push(tokens, `${keyLead}${key}`, 'attr-key');
  push(tokens, ':', 'plain');
  push(tokens, valueLead, 'plain');
  if (value !== '') {
    push(tokens, value, valueKind(value));
  }
  push(tokens, trail, 'plain');
};

/**
 * Colours the inside of one bracket block, commas and all: the brackets stay
 * plain, and each comma-separated segment goes through `pushAttribute`.
 * Commas inside quotes do not split.
 */
const pushBracket = (tokens: SourceToken[], inner: string): void => {
  let inQuote = false;
  let start = 0;
  for (let index = 0; index < inner.length; index += 1) {
    const ch = inner[index];
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote && ch === ',') {
      pushAttribute(tokens, inner.slice(start, index));
      push(tokens, ',', 'plain');
      start = index + 1;
    }
  }
  pushAttribute(tokens, inner.slice(start));
};

/**
 * The connector starting at `index` in `text`, longest first — `ARROWS` is
 * already ordered that way. The bare `>` needs a space before it and a space
 * or the line's end after it, the same padding the scanner gives it, so
 * `A>B` is not an edge.
 */
const connectorAt = (text: string, index: number): string | null => {
  for (const arrow of ARROWS) {
    if (!text.startsWith(arrow, index)) {
      continue;
    }
    if (arrow === '>') {
      const before = index > 0 ? text[index - 1] : '';
      const after = text[index + 1] ?? '';
      if (before !== ' ' || (after !== ' ' && after !== '')) {
        continue;
      }
    }

    return arrow;
  }

  return null;
};

/**
 * Colours one source line (already split from any comment). Words are read
 * for the line's directive: a family header or a directive word opening the
 * line is a keyword, and a direction's value is one too. Connectors, quoted
 * strings and bracket blocks are recognised quote-aware, mirroring the
 * scanner; everything else is plain.
 */
const highlightCode = (line: string): SourceToken[] => {
  const tokens: SourceToken[] = [];
  const firstWord = /^(\s*)([A-Za-z][A-Za-z-]*)/.exec(line);
  const head = firstWord?.[2]?.toLowerCase() ?? '';
  const isKeywordHead = Object.hasOwn(FAMILIES, head) || DIRECTIVES.has(head);
  let index = 0;
  let wordSeen = false;
  let plainStart = 0;

  /** Flushes the plain run ending at `end` into the tokens. */
  const flushPlain = (end: number): void => {
    if (end > plainStart) {
      push(tokens, line.slice(plainStart, end), 'plain');
    }
  };

  while (index < line.length) {
    const ch = line[index] ?? '';

    if (ch === '"') {
      const close = line.indexOf('"', index + 1);
      const end = close === -1 ? line.length : close + 1;
      flushPlain(index);
      push(tokens, line.slice(index, end), 'string');
      index = end;
      plainStart = index;
      wordSeen = true;
      continue;
    }

    if (ch === '[') {
      let depth = 0;
      let inQuote = false;
      let end = index;
      while (end < line.length) {
        const inner = line[end] ?? '';
        if (inner === '"') {
          inQuote = !inQuote;
        } else if (!inQuote && inner === '[') {
          depth += 1;
        } else if (!inQuote && inner === ']') {
          depth -= 1;
          if (depth === 0) {
            end += 1;
            break;
          }
        }
        end += 1;
      }
      flushPlain(index);
      push(tokens, '[', 'plain');
      const closed = depth === 0 && end > index + 1;
      pushBracket(tokens, line.slice(index + 1, closed ? end - 1 : end));
      if (closed) {
        push(tokens, ']', 'plain');
      }
      index = end;
      plainStart = index;
      wordSeen = true;
      continue;
    }

    const arrow = connectorAt(line, index);
    if (arrow !== null) {
      flushPlain(index);
      push(tokens, arrow, 'connector');
      index += arrow.length;
      plainStart = index;
      wordSeen = true;
      continue;
    }

    if (/[A-Za-z]/.test(ch)) {
      let end = index + 1;
      while (end < line.length && /[A-Za-z0-9_-]/.test(line[end] ?? '')) {
        end += 1;
      }
      const word = line.slice(index, end);
      const keyword =
        !wordSeen && isKeywordHead && (firstWord?.[2] ?? '') === word;
      const directionValue =
        head === 'direction' &&
        wordSeen &&
        DIRECTION_VALUES.has(word.toLowerCase());
      flushPlain(index);
      push(tokens, word, keyword || directionValue ? 'keyword' : 'plain');
      index = end;
      plainStart = index;
      wordSeen = true;
      continue;
    }

    index += 1;
  }
  flushPlain(line.length);

  return tokens;
};

/**
 * Splits one source line at its comment: a `//` outside quotes and brackets
 * colours the rest of the line as a comment, and the code before it goes
 * through `highlightCode`.
 */
const highlightLine = (line: string): SourceToken[] => {
  let inQuote = false;
  let depth = 0;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index] ?? '';
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote && ch === '[') {
      depth += 1;
    } else if (!inQuote && ch === ']') {
      depth = Math.max(0, depth - 1);
    } else if (
      !inQuote &&
      depth === 0 &&
      ch === '/' &&
      line[index + 1] === '/'
    ) {
      const tokens = highlightCode(line.slice(0, index));
      push(tokens, line.slice(index), 'comment');

      return tokens;
    }
  }

  return highlightCode(line);
};

/**
 * The syntax colours of a whole source, line by line: comments, keywords,
 * connectors, attribute keys and values, numbers and strings, each mirrored
 * from the parser's own quote- and bracket-aware scanning so a coloured
 * token is coloured where the parser would read it as one.
 */
export const highlightSource = (text: string): SourceToken[][] =>
  text.split('\n').map((line) => highlightLine(line));
