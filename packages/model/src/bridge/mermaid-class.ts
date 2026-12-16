import type { Diagnostic } from '@kiyora/dsl';

import {
  blockLines,
  type ClassBlock,
  classMember,
  directionOutput,
  type MermaidClassState,
  relationOf,
  tokensOf,
  trailingOf,
} from './mermaid-class-shared';
import {
  cleanLabel,
  droppedLine,
  droppedWarning,
  splitMermaidComment,
} from './mermaid-shared';

/**
 * The `classDiagram` half of the Mermaid subset: class blocks become
 * native class blocks with name-first fields and methods behind the
 * `--` divider, namespaces become groups, quoted cardinalities become
 * crowfoot tokens, plain arrows the headless association, and styling
 * lines drop with a warning. Members may be declared in block form or
 * in the colon form (`Animal : +int age`); a pre-scan merges both forms
 * per class into {@link MermaidClassState.classes} so each class prints
 * once, at its first line, carrying every field and method either form
 * gave it.
 */

/** Styling and link lines dropped whole, by their leading word. */
const CLASS_DROPPED = new Set([
  'classDef',
  'click',
  'cssClass',
  'link',
  'links',
  'linkStyle',
  'style',
]);

/** What a `class …` declaration line names, before any state is touched. */
type ParsedHeader = {
  annotation: boolean;
  content: string;
  inline: boolean;
  inner: string | null;
  name: string;
};

/**
 * Parse a `class X {…}`, `class X {}`, `class X <<…>>` or bare `class X`
 * line into its class name (annotation stripped, `annotation` set so the
 * caller can warn), its same-line body content, and whether that body
 * closes on the line. `null` when the line declares no class.
 */
const parseClassHeader = (trimmed: string): ParsedHeader | null => {
  if (!/^class\s+/.test(trimmed)) {
    return null;
  }
  const rest = trimmed.replace(/^class\s+/, '');
  const brace = rest.indexOf('{');
  let namePart = brace === -1 ? rest : rest.slice(0, brace);
  const inner = brace === -1 ? null : rest.slice(brace + 1);
  const annotation = /<<.*?>>/.test(namePart);
  if (annotation) {
    namePart = namePart.replace(/\s*<<.*?>>\s*/g, ' ');
  }
  const name = cleanLabel(tokensOf(namePart.trim())[0] ?? '');
  if (name === '') {
    return null;
  }
  const content = inner === null ? '' : inner.replace(/\}\s*$/, '').trim();
  const inline = inner !== null && (inner.includes('}') || content !== '');

  return { annotation, content, inline, inner, name };
};

/** What a colon-form member line names: the class and the member after its colon. */
type ParsedColon = { member: string; name: string };

/**
 * Parse a colon-form line, `Name : member`, into its class name and the
 * member it adds (a field like `+int age` or a method like `+run() void`).
 * `null` when the line is no colon-form member: relations carry an arrow
 * before their colon, so they never match.
 */
const parseColonMember = (trimmed: string): ParsedColon | null => {
  const found = /^("(?:[^"\\]|\\.)*"|[^\s:]+)\s*:\s*(\S.*)$/.exec(trimmed);
  if (found === null) {
    return null;
  }
  const name = cleanLabel(found[1] ?? '');
  const member = (found[2] ?? '').trim();

  return name === '' || member === '' ? null : { member, name };
};

/**
 * The registry entry for `name`, created on first sight with the trailing
 * comment `trailing` rides on its printed header when the creating line
 * was a declaration.
 */
const entryFor = (
  state: MermaidClassState,
  name: string,
  trailing = ''
): ClassBlock => {
  const key = name.toLowerCase();
  const existing = state.classes.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const entry: ClassBlock = {
    fields: [],
    inMethods: false,
    methods: [],
    name,
    trailing,
  };
  state.classes.set(key, entry);

  return entry;
};

/**
 * Print a registry entry's merged block unless a line already printed
 * it, declaring the name either way. Returns whether it printed.
 */
const emitEntry = (
  state: MermaidClassState,
  entry: ClassBlock,
  outputs: string[]
): boolean => {
  const key = entry.name.toLowerCase();
  state.declared.add(key);
  if (state.emitted.has(key)) {
    return false;
  }
  state.emitted.add(key);
  outputs.push(...blockLines(entry));

  return true;
};

/**
 * Pre-scan every line after the header, merging block-form members (the
 * classMember swap, divider and dropped-annotation rules) and colon-form
 * members into the registry in first-appearance order. Diagnostics are
 * discarded here; the single pass re-earns the annotation warnings at
 * their own lines. Relations and dropped lines declare nothing.
 */
export const prescanClassMembers = (
  state: MermaidClassState,
  lines: readonly string[],
  headerLine: number
): void => {
  let open: ClassBlock | null = null;
  const scratch: Diagnostic[] = [];
  for (let index = headerLine + 1; index < lines.length; index += 1) {
    const { code, comment } = splitMermaidComment(lines[index] ?? '');
    const trimmed = code.trim();
    if (trimmed === '') {
      continue;
    }
    if (open !== null) {
      if (trimmed === '}') {
        open = null;
      } else {
        classMember(open, trimmed, index + 1, comment, scratch);
      }
      continue;
    }
    if (/^title\b/i.test(trimmed)) {
      continue;
    }
    if (directionOutput(trimmed, '') !== undefined) {
      continue;
    }
    if (/^<<.*>>$/.test(trimmed)) {
      continue;
    }
    const word = /^([A-Za-z]+)\b/.exec(trimmed)?.[1] ?? '';
    if (CLASS_DROPPED.has(word)) {
      continue;
    }
    if (/^namespace\s+/.test(trimmed) || trimmed === '}') {
      continue;
    }
    const header = parseClassHeader(trimmed);
    if (header !== null) {
      const entry = entryFor(state, header.name, trailingOf(comment));
      if (header.content !== '') {
        classMember(entry, header.content, index + 1, null, scratch);
      }
      if (header.inner !== null && !header.inline) {
        open = entry;
      }
      continue;
    }
    const colon = parseColonMember(trimmed);
    if (colon !== null) {
      const entry = entryFor(state, colon.name);
      classMember(entry, colon.member, index + 1, comment, scratch);
      continue;
    }
    const bare = /^("(?:[^"\\]|\\.)*"|\S+)$/.exec(trimmed);
    if (bare !== null && !/^class\b/.test(trimmed)) {
      entryFor(state, cleanLabel(bare[1] ?? ''));
    }
  }
};

/**
 * One `classDiagram` line converted into `outputs`: a class's merged
 * block prints at its first declaration or colon line and later lines
 * for it print nothing, a namespace becomes a group, a relation buffers
 * to the end, and a dropped line warns with a comment left behind
 * outside a block.
 */
export const convertClassLine = (
  code: string,
  line: number,
  comment: string | null,
  state: MermaidClassState,
  diagnostics: Diagnostic[],
  outputs: string[]
): void => {
  const trimmed = code.trim();
  const trailing = trailingOf(comment);
  const drop = (): void => {
    diagnostics.push(droppedWarning(line, trimmed));
    outputs.push(droppedLine(trimmed));
  };

  if (state.block !== null) {
    // The block printed at its opening line from the pre-scan; interior
    // lines only owe their annotation warnings and the closing comment.
    if (trimmed === '}') {
      state.block = null;
      if (comment !== null) {
        outputs.push(`//${comment}`);
      }
    } else if (/^<<.*>>$/.test(trimmed)) {
      diagnostics.push(droppedWarning(line, trimmed));
    }

    return;
  }

  if (/^title\b/i.test(trimmed)) {
    outputs.push(trimmed + trailing);

    return;
  }
  const direction = directionOutput(trimmed, trailing);
  if (direction !== undefined) {
    if (direction === null) {
      drop();
    } else {
      outputs.push(direction);
    }

    return;
  }
  if (/^<<.*>>$/.test(trimmed)) {
    drop();

    return;
  }
  const word = /^([A-Za-z]+)\b/.exec(trimmed)?.[1] ?? '';
  if (CLASS_DROPPED.has(word)) {
    drop();

    return;
  }
  const opened = /^namespace\s+(.+?)\s*\{\s*$/.exec(trimmed);
  if (opened !== null) {
    state.groups += 1;
    outputs.push(`group ${cleanLabel(opened[1] ?? '')} {${trailing}`);

    return;
  }
  if (trimmed === '}') {
    if (state.groups === 0) {
      drop();
    } else {
      state.groups -= 1;
      outputs.push(`}${trailing}`);
    }

    return;
  }

  const header = parseClassHeader(trimmed);
  if (header !== null) {
    if (header.annotation) {
      diagnostics.push(droppedWarning(line, trimmed));
    }
    const entry = entryFor(state, header.name, trailing);
    emitEntry(state, entry, outputs);
    if (header.inner !== null && !header.inline) {
      state.block = entry;
    }

    return;
  }
  const colon = parseColonMember(trimmed);
  if (colon !== null) {
    if (/^<<.*>>$/.test(colon.member)) {
      diagnostics.push(droppedWarning(line, trimmed));
    }
    emitEntry(state, entryFor(state, colon.name), outputs);

    return;
  }
  const relation = relationOf(trimmed, state, trailing);
  if (relation !== null) {
    state.relations.push(relation);

    return;
  }
  const bare = /^("(?:[^"\\]|\\.)*"|\S+)$/.exec(trimmed);
  if (bare !== null && !/^class\b/.test(trimmed)) {
    emitEntry(state, entryFor(state, cleanLabel(bare[1] ?? '')), outputs);

    return;
  }
  drop();
};
