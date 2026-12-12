import type { Diagnostic } from '@kiyora/dsl';

import {
  blockLines,
  type ClassBlock,
  directionOutput,
  erdField,
  type MermaidClassState,
  nativeName,
  relationOf,
  trailingOf,
} from './mermaid-class-shared';
import { cleanLabel, droppedLine, droppedWarning } from './mermaid-shared';

/**
 * The `erDiagram` half of the Mermaid subset: entity blocks become native
 * class blocks with name-first fields, crowfoot and coarse relations
 * pass through buffered to the end of the diagram, and everything else
 * drops with a warning.
 */

/**
 * One `erDiagram` line converted into `outputs`: an open entity block
 * buffers its fields until its close, a relation buffers to the end, a
 * bare entity name declares an empty block, and a dropped line warns
 * with a comment left behind.
 */
export const convertErdLine = (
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
    } else if (/^<<.*>>$/.test(trimmed)) {
      diagnostics.push(droppedWarning(line, trimmed));
      open.fields.push(droppedLine(trimmed));
    } else {
      const field = erdField(trimmed, line, diagnostics);
      if (field !== '') {
        open.fields.push(field + trailing);
      }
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

  const named = /^("(?:[^"\\]|\\.)*"|\S+?)\s*\{(.*)$/.exec(trimmed);
  if (named !== null) {
    const name = cleanLabel(named[1] ?? '');
    const inner = named[2] ?? '';
    state.declared.add(name.toLowerCase());
    const content = inner.replace(/\}\s*$/, '').trim();
    const isInline = inner.includes('}') || content !== '';
    if (isInline && content === '') {
      outputs.push(`class ${nativeName(name)} {}${trailing}`);
    } else {
      // An open block buffers until its `}`; a same-line body is one field.
      const block: ClassBlock = {
        fields: [],
        inMethods: false,
        methods: [],
        name,
        trailing,
      };
      if (content !== '') {
        const field = erdField(content, line, diagnostics);
        if (field !== '') {
          block.fields.push(field);
        }
      }
      if (isInline) {
        outputs.push(...blockLines(block));
      } else {
        state.block = block;
      }
    }

    return;
  }

  const relation = relationOf(trimmed, state, trailing);
  if (relation !== null) {
    state.relations.push(relation);

    return;
  }
  const bare = /^("(?:[^"\\]|\\.)*"|\S+)$/.exec(trimmed);
  if (bare !== null) {
    const name = cleanLabel(bare[1] ?? '');
    state.declared.add(name.toLowerCase());
    outputs.push(`class ${nativeName(name)} {}`);

    return;
  }
  drop();
};
