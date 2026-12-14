import { cleanLabel, type FoundOp, nextOp } from './mermaid-shared';

/**
 * The flowchart half of the Mermaid subset: node shapes become bare ids
 * whose labels are redeclared at the end of the diagram (the native
 * grammar's later declaration wins), edge spellings become native tokens,
 * and subgraphs become groups. Lines the subset does not draw return
 * `null` so the caller can drop them with a warning.
 */

/** What a converted flowchart still owes the end of the diagram. */
export type FlowchartState = {
  /** Bare ids from dropped edge lines, declared so their nodes still appear. */
  bare: Set<string>;
  /** Node labels collected from shapes, in first-seen order. */
  declarations: Map<string, string>;
  /** Open subgraphs, so a stray `end` drops instead of closing nothing. */
  groups: number;
};

/** A fresh flowchart conversion state. */
export const newFlowchartState = (): FlowchartState => ({
  bare: new Set(),
  declarations: new Map(),
  groups: 0,
});

/** One converted line, and whether a `:::class` token was stripped from it. */
export type FlowLineResult = { output: string | null; stripped: boolean };

/** A node reference as parsed off a Mermaid chunk: an id and its shape label. */
type NodeRef = { id: string; label?: string };

/** Shape brackets, longest opener first: the opener and its closer. */
const SHAPES: readonly (readonly [string, string])[] = [
  ['[[', ']]'],
  ['[(', ')]'],
  ['(((', ')))'],
  ['((', '))'],
  ['{{', '}}'],
  ['[/', '/]'],
  ['[/', '\\]'],
  ['[\\', '\\]'],
  ['[', ']'],
  ['(', ')'],
  ['{', '}'],
  ['>', ']'],
];

/** Flowchart lines dropped whole, by their leading word. */
const FLOW_DROPPED = new Set([
  'accDescr',
  'accTitle',
  'class',
  'classDef',
  'click',
  'direction',
  'linkStyle',
  'style',
]);

/** Split a chunk on top-level `&` and `,` fan separators. */
const splitRefs = (chunk: string): string[] => {
  const parts: string[] = [];
  let quoted = false;
  let depth = 0;
  let start = 0;
  for (let index = 0; index < chunk.length; index += 1) {
    const character = chunk[index] ?? '';
    if (quoted) {
      if (character === '"') {
        quoted = false;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
    } else if (character === '[' || character === '(' || character === '{') {
      depth += 1;
    } else if (character === ']' || character === ')' || character === '}') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && (character === '&' || character === ',')) {
      parts.push(chunk.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(chunk.slice(start));

  return parts;
};

/** A Mermaid id as the native grammar can carry it: simple, or slugified. */
const nativeId = (raw: string): string =>
  /^[\w-]+$/.test(raw)
    ? raw
    : raw
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, '-')
        .replaceAll(/^-+|-+$/g, '');

/** One reference: an id, its shape label when it wore a shape, parse failure. */
const parseRef = (
  text: string,
  stripped: { value: boolean }
): NodeRef | null => {
  let rest = text.trim();
  if (!rest) {
    return null;
  }
  const classSuffix = /:::\S+\s*$/.exec(rest);
  if (classSuffix !== null) {
    stripped.value = true;
    rest = rest.slice(0, classSuffix.index).trim();
  }
  const match = /^("(?:[^"\\]|\\.)*"|[\w-]+)\s*(.*)$/.exec(rest);
  if (match === null) {
    return null;
  }
  const id = nativeId(cleanLabel(match[1] ?? ''));
  if (!id) {
    return null;
  }
  const tail = (match[2] ?? '').trim();
  if (!tail) {
    return { id };
  }
  for (const [opener, closer] of SHAPES) {
    if (
      tail.startsWith(opener) &&
      tail.endsWith(closer) &&
      tail.length >= opener.length + closer.length
    ) {
      const label = cleanLabel(tail.slice(opener.length, -closer.length));

      return label ? { id, label } : { id };
    }
  }

  return null;
};

/** Every reference in one chunk, or `null` when a reference will not parse. */
const parseChunk = (
  chunk: string,
  stripped: { value: boolean }
): NodeRef[] | null => {
  const refs: NodeRef[] = [];
  for (const part of splitRefs(chunk)) {
    if (!part.trim()) {
      continue;
    }
    const ref = parseRef(part, stripped);
    if (ref === null) {
      return null;
    }
    refs.push(ref);
  }

  return refs.length === 0 ? null : refs;
};

/** Remember a reference's shape label for the declarations appended at the end. */
const collect = (state: FlowchartState, refs: readonly NodeRef[]): void => {
  for (const ref of refs) {
    if (ref.label !== undefined) {
      state.declarations.set(ref.id, ref.label);
    }
  }
};

/** The ids of one chunk as the native fan list spells them. */
const chunkText = (refs: readonly NodeRef[]): string =>
  refs.map((ref) => ref.id).join(', ');

/** The label inside a subgraph head: its bracket, its quotes, or its bare words. */
const subgraphLabel = (rest: string): string => {
  const bracket = /\[([^\]]*)\]\s*$/.exec(rest);
  const label = cleanLabel(bracket?.[1] ?? rest);

  return label === '' ? 'Group' : label;
};

/**
 * One flowchart line converted: edges respaced with bare ids, shapes
 * collected into the appended declarations, subgraphs as groups. `null`
 * drops the line; `stripped` marks a `:::class` the caller warns about.
 */
export const convertFlowLine = (
  code: string,
  state: FlowchartState
): FlowLineResult => {
  const trimmed = code.trim();
  const stripped = { value: false };
  const dropped: FlowLineResult = { output: null, stripped: stripped.value };

  if (/^subgraph\b/.test(trimmed)) {
    state.groups += 1;

    return {
      output: `group ${subgraphLabel(trimmed.replace(/^subgraph\s*/, ''))} {`,
      stripped: false,
    };
  }
  if (trimmed === 'end') {
    if (state.groups === 0) {
      return dropped;
    }
    state.groups -= 1;

    return { output: '}', stripped: false };
  }
  const word = /^([A-Za-z]+)\b/.exec(trimmed)?.[1] ?? '';
  if (FLOW_DROPPED.has(word)) {
    return dropped;
  }

  const chunks: NodeRef[][] = [];
  const ops: FoundOp[] = [];
  let cursor = 0;
  for (;;) {
    const hit = nextOp(code, cursor);
    const chunk = parseChunk(
      code.slice(cursor, hit?.start ?? code.length),
      stripped
    );
    if (chunk === null) {
      chunks.push([]);
    } else {
      collect(state, chunk);
      chunks.push(chunk);
    }
    if (hit === null) {
      break;
    }
    // A `--x`/`--o` hop converts to a plain hop and marks the line
    // stripped, so the caller warns once for the whole line while the
    // line's other hops still draw.
    if (hit.token === 'DROP') {
      stripped.value = true;
    }
    ops.push(hit);
    cursor = hit.end;
  }
  if (ops.length === 0) {
    const [only] = chunks;
    if (only === undefined || only.length === 0) {
      return { output: null, stripped: stripped.value };
    }
    const [single] = only;
    if (only.length === 1 && single?.label !== undefined) {
      return {
        output: `${single.id} = ${single.label}`,
        stripped: stripped.value,
      };
    }

    return { output: chunkText(only), stripped: stripped.value };
  }
  if (chunks.some((chunk) => chunk.length === 0)) {
    for (const chunk of chunks) {
      for (const ref of chunk) {
        state.bare.add(ref.id);
      }
    }

    return { output: null, stripped: stripped.value };
  }
  const labels = ops.flatMap((op) =>
    op.label === undefined ? [] : [op.label]
  );
  const [firstLabel] = labels;
  if (new Set(labels).size > 1) {
    stripped.value = true;
  }
  let output = chunkText(chunks[0] ?? []);
  let headless = false;
  for (const [index, op] of ops.entries()) {
    if (op.token === 'OPEN') {
      headless = true;
    }
    const token = op.token === 'OPEN' || op.token === 'DROP' ? '->' : op.token;
    output += ` ${token} ${chunkText(chunks[index + 1] ?? [])}`;
  }
  if (firstLabel !== undefined) {
    output += ` : ${firstLabel}`;
  }
  if (headless) {
    output += ' [head: none]';
  }

  return { output, stripped: stripped.value };
};
