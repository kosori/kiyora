import type { Diagnostic } from '@kiyora/dsl';

import {
  blockLines,
  type ClassBlock,
  classMember,
  directionOutput,
  type MermaidClassState,
  nativeName,
  relationOf,
  tokensOf,
  trailingOf,
} from './mermaid-class-shared';
import { cleanLabel, droppedLine, droppedWarning } from './mermaid-shared';

/**
 * The `classDiagram` half of the Mermaid subset: class blocks become
 * native class blocks with name-first fields and methods behind the
 * `--` divider, namespaces become groups, quoted cardinalities become
 * crowfoot tokens, plain arrows the headless association, and styling
 * lines drop with a warning.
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

/**
 * A `class …` declaration line: `class X {…}`, `class X {}`, or bare
 * `class X`, each becoming a native block — `{}` inline when it closes
 * on the line (the bare form earns no native reading, so it takes the
 * empty block), an open block otherwise. A `<<…>>` annotation on the
 * line warns and strips. `null` when the line declares no class.
 */
const classHeader = (
  trimmed: string,
  state: MermaidClassState,
  line: number,
  diagnostics: Diagnostic[],
  trailing: string
): string[] | null => {
  if (!/^class\s+/.test(trimmed)) {
    return null;
  }
  const rest = trimmed.replace(/^class\s+/, '');
  const brace = rest.indexOf('{');
  let namePart = brace === -1 ? rest : rest.slice(0, brace);
  const inner = brace === -1 ? null : rest.slice(brace + 1);
  if (/<<.*?>>/.test(namePart)) {
    diagnostics.push(droppedWarning(line, trimmed));
    namePart = namePart.replace(/\s*<<.*?>>\s*/g, ' ');
  }
  const name = cleanLabel(tokensOf(namePart.trim())[0] ?? '');
  if (name === '') {
    return null;
  }
  state.declared.add(name.toLowerCase());
  if (inner === null) {
    return [`class ${nativeName(name)} {}${trailing}`];
  }
  const content = inner.replace(/\}\s*$/, '').trim();
  const isInline = inner.includes('}') || content !== '';
  if (isInline && content === '') {
    return [`class ${nativeName(name)} {}${trailing}`];
  }
  // An open block buffers until its `}`; a same-line body is one member.
  const block: ClassBlock = {
    fields: [],
    inMethods: false,
    methods: [],
    name,
    trailing,
  };
  if (content !== '') {
    classMember(block, content, line, null, diagnostics);
  }
  if (isInline) {
    return blockLines(block);
  }
  state.block = block;

  return [];
};

/**
 * One `classDiagram` line converted into `outputs`: an open class block
 * buffers fields and methods until its close, a namespace becomes a
 * group, a relation buffers to the end, and a dropped line warns with a
 * comment left behind outside a block.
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

  const open = state.block;
  if (open !== null) {
    if (trimmed === '}') {
      state.block = null;
      const lines = blockLines(open);
      lines[lines.length - 1] = `${lines.at(-1) ?? ''}${trailing}`;
      outputs.push(...lines);
    } else {
      classMember(open, trimmed, line, comment, diagnostics);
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

  const header = classHeader(trimmed, state, line, diagnostics, trailing);
  if (header !== null) {
    outputs.push(...header);

    return;
  }
  const relation = relationOf(trimmed, state, trailing);
  if (relation !== null) {
    state.relations.push(relation);

    return;
  }
  const bare = /^("(?:[^"\\]|\\.)*"|\S+)$/.exec(trimmed);
  if (bare !== null && !/^class\b/.test(trimmed)) {
    const name = cleanLabel(bare[1] ?? '');
    state.declared.add(name.toLowerCase());
    outputs.push(`class ${nativeName(name)} {}`);

    return;
  }
  drop();
};
