import type { Diagnostic } from '@kiyora/dsl';

/**
 * Shared helpers for the Mermaid subset converter: the dropped-line
 * diagnostic, comment splitting, and label cleaning every family converter
 * speaks. A dropped line always leaves a comment behind, so the converted
 * source keeps the reader's place and the warning names the original line.
 */

/** What a conversion produced: native source, its warnings, and the family it named. */
export type MermaidConversion = {
  diagnostics: Diagnostic[];
  familyLabel: string;
  text: string;
};

/** The span of a whole line, shaped as the parser shapes it. */
export const conversionSpan = (line: number, length: number) => ({
  end: { column: Math.max(1, length), line },
  start: { column: 1, line },
});

/** The warning a dropped Mermaid line earns, naming the line it dropped. */
export const droppedWarning = (line: number, original: string): Diagnostic => ({
  code: 'attribute-ignored',
  message: `unsupported statement in Mermaid conversion: ${original}`,
  severity: 'warning',
  span: conversionSpan(line, original.length),
});

/** The comment line a dropped Mermaid line leaves in the converted source. */
export const droppedLine = (original: string): string =>
  `// mermaid-unsupported: ${original}`;

/** A code part and the `%%` comment part trailing it, when one trails. */
export type CommentSplit = { code: string; comment: string | null };

/**
 * Split a Mermaid line at its first `%%` comment marker outside quotes; the
 * comment text after `%%` rides along so a converted line can keep it.
 */
export const splitMermaidComment = (raw: string): CommentSplit => {
  let quoted = false;
  for (let index = 0; index + 1 < raw.length; index += 1) {
    const character = raw[index] ?? '';
    if (character === '"') {
      quoted = !quoted;
    }
    if (!quoted && character === '%' && raw[index + 1] === '%') {
      return { code: raw.slice(0, index), comment: raw.slice(index + 2) };
    }
  }

  return { code: raw, comment: null };
};

/** A label with its quotes off and any `<br>` lifted to a space. */
export const cleanLabel = (raw: string): string => {
  const trimmed = raw.trim();
  const unquoted =
    trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
      ? trimmed.slice(1, -1).replaceAll('\\"', '"')
      : trimmed;

  return unquoted
    .replaceAll(/<br\s*\/?>/gi, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
};

/** Whether a trimmed line opens a `%%{...}%%` directive the subset drops. */
export const isDirectiveComment = (trimmed: string): boolean =>
  trimmed.startsWith('%%{');

/** An edge operator found while scanning, with any label it carried. */
export type FoundOp = {
  end: number;
  label?: string;
  start: number;
  token: string;
};

/** Full edge spellings and the native token each becomes; `OPEN` draws headless. */
const FULL_OPS: readonly (readonly [string, string])[] = [
  ['<-.->', '<-.->'],
  // Mermaid's `<-->` is a solid bidirectional link, but the native
  // `<-->` token is dashed; `<->` is the solid spelling, so both the
  // dashed-looking and thick Mermaid forms land on it.
  ['<-->', '<->'],
  ['<==>', '<->'],
  ['-.->', '-.->'],
  ['<--', '<--'],
  ['==>', '->'],
  ['-->', '->'],
  ['---', 'OPEN'],
  ['===', 'OPEN'],
  ['--x', 'DROP'],
  ['--o', 'DROP'],
  ['<->', '<->'],
  ['->', '->'],
];

/** Label-carrying spellings: a prefix, the closings that end its label. */
const PREFIX_OPS: readonly (readonly [string, readonly string[]])[] = [
  ['--', ['-->', '---']],
  ['-.', ['.->', '-.->']],
  ['==', ['==>', '===']],
];

/** The native token a closing spelling becomes, by the closing itself. */
const CLOSING_TOKENS: Record<string, string> = {
  '---': 'OPEN',
  '-->': '->',
  '-.->': '-.->',
  '.->': '-.->',
  '===': 'OPEN',
  '==>': '->',
};

/** Whether an edge spelling at `index` is a full operator. */
const fullOpAt = (
  text: string,
  index: number
): { length: number; token: string } | null => {
  for (const [spelling, token] of FULL_OPS) {
    if (text.startsWith(spelling, index)) {
      return { length: spelling.length, token };
    }
  }

  return null;
};

/** A label-carrying operator at `index`: `-- text -->`, `== text ==>`, and kin. */
const prefixOpAt = (
  text: string,
  index: number
): { end: number; label: string; token: string } | null => {
  for (const [prefix, closings] of PREFIX_OPS) {
    if (!text.startsWith(prefix, index)) {
      continue;
    }
    const from = index + prefix.length;
    let best: { at: number; token: string } | null = null;
    for (const closing of closings) {
      const at = text.indexOf(closing, from);
      if (at !== -1 && (best === null || at < best.at)) {
        best = { at, token: CLOSING_TOKENS[closing] ?? '->' };
      }
    }
    if (best === null) {
      continue;
    }
    const label = cleanLabel(text.slice(from, best.at));
    if (label === '') {
      continue;
    }
    const closingLength =
      closings.find((closing) => text.startsWith(closing, best.at))?.length ??
      0;

    return { end: best.at + closingLength, label, token: best.token };
  }

  return null;
};

/** The next edge operator at or after `from`, outside quotes and `[…]` labels. */
export const nextOp = (text: string, from: number): FoundOp | null => {
  let quoted = false;
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (quoted) {
      if (character === '"') {
        quoted = false;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === '[') {
      depth += 1;
      continue;
    }
    if (character === ']') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) {
      continue;
    }
    const full = fullOpAt(text, index);
    if (full !== null) {
      let end = index + full.length;
      let label: string | undefined;
      let probe = end;
      while (text[probe] === ' ') {
        probe += 1;
      }
      if (text[probe] === '|') {
        const pipe = text.indexOf('|', probe + 1);
        if (pipe !== -1) {
          label = cleanLabel(text.slice(probe + 1, pipe));
          end = pipe + 1;
        }
      }

      return label === undefined
        ? { end, start: index, token: full.token }
        : { end, label, start: index, token: full.token };
    }
    const prefixed = prefixOpAt(text, index);
    if (prefixed !== null) {
      return {
        end: prefixed.end,
        label: prefixed.label,
        start: index,
        token: prefixed.token,
      };
    }
  }

  return null;
};
