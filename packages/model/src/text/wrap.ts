import { type Run, sameRunStyle } from './markdown';

/**
 * Text measurement needs a DOM and `model` must not have one, so it is injected.
 * The app hands over a canvas-backed measurer; a test hands over a deterministic
 * fake. Both the canvas and the export wrap through the same one, so the file
 * matches what was on screen.
 */
export type Measurer = (run: MeasureRun) => number;

/** One measured span: the text, and everything that changes how wide it is. */
export type MeasureRun = {
  bold: boolean;
  code: boolean;
  italic: boolean;
  size: number;
  text: string;
};

/** One line a label wraps into, with the width it measured. */
export type TextLine = {
  runs: Run[];
  width: number;
};

type Token = {
  hard: boolean;
  run: Run;
  text: string;
};

const tokenize = (runs: readonly Run[]): Token[] => {
  const tokens: Token[] = [];

  for (const source of runs) {
    let buffer = '';
    let space = false;
    const flush = () => {
      if (buffer !== '') {
        tokens.push({ hard: false, run: source, text: buffer });
        buffer = '';
      }
    };

    for (const char of source.text) {
      if (char === '\n') {
        flush();
        tokens.push({ hard: true, run: source, text: '' });
        space = false;
        continue;
      }
      const next = /\s/.test(char);
      if (buffer !== '' && next !== space) {
        flush();
      }
      space = next;
      buffer += char;
    }
    flush();
  }

  return tokens;
};

const widthOf = (token: Token, size: number, measure: Measurer): number =>
  measure({
    bold: token.run.bold,
    code: token.run.code,
    italic: token.run.italic,
    size,
    text: token.text,
  });

/**
 * The character chunks a word too wide for `maxWidth` breaks into: each chunk
 * measures no wider than the box, except a single character wider than the
 * box, which stands alone rather than looping forever.
 */
const splitLongWord = (
  token: Token,
  maxWidth: number,
  size: number,
  measure: Measurer
): string[] => {
  const chunks: string[] = [];
  let chunk = '';
  for (const char of token.text) {
    if (
      chunk !== '' &&
      widthOf({ ...token, text: chunk + char }, size, measure) > maxWidth
    ) {
      chunks.push(chunk);
      chunk = char;
    } else {
      chunk += char;
    }
  }
  if (chunk !== '') {
    chunks.push(chunk);
  }

  return chunks;
};

/**
 * The lines a label wraps into inside `maxWidth`, measured by `measure` at
 * `size`. Words break at whitespace, a word too wide for the box is hard-split
 * into character chunks that fit — its last chunk starts the next line, so
 * following words may join it — and a hard newline always breaks. Empty text
 * has no lines.
 */
export const wrapRuns = (
  runs: readonly Run[],
  maxWidth: number,
  size: number,
  measure: Measurer
): TextLine[] => {
  const lines: TextLine[] = [];
  let lineRuns: Run[] = [];
  let lineWidth = 0;
  let pending: Token | null = null;

  const append = (token: Token): void => {
    const last = lineRuns.at(-1);
    if (last !== undefined && sameRunStyle(last, token.run)) {
      last.text += token.text;
    } else {
      lineRuns.push({ ...token.run, href: token.run.href, text: token.text });
    }
  };

  const breakLine = (): void => {
    if (lineRuns.length > 0) {
      lines.push({ runs: lineRuns, width: lineWidth });
    }
    lineRuns = [];
    lineWidth = 0;
    pending = null;
  };

  for (const token of tokenize(runs)) {
    if (token.hard) {
      breakLine();
      continue;
    }
    const width = widthOf(token, size, measure);
    const space = pending === null ? 0 : widthOf(pending, size, measure);

    if (token.text.trim() !== '' && width > maxWidth) {
      if (lineRuns.length > 0) {
        breakLine();
      }
      pending = null;
      const chunks = splitLongWord(token, maxWidth, size, measure);
      for (const [index, chunk] of chunks.entries()) {
        const chunkToken: Token = { ...token, text: chunk };
        append(chunkToken);
        lineWidth = widthOf(chunkToken, size, measure);
        if (index < chunks.length - 1) {
          breakLine();
        }
      }
      continue;
    }

    if (lineRuns.length > 0 && lineWidth + space + width > maxWidth) {
      breakLine();
    }
    if (pending !== null && lineRuns.length > 0) {
      append(pending);
      lineWidth += space;
    }
    pending = token.text.trim() === '' ? token : null;
    if (pending === null) {
      append(token);
      lineWidth += width;
    }
  }
  breakLine();

  return lines;
};
