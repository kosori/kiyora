import type { Diagnostic } from '@kiyora/dsl';

import { convertClassLine, prescanClassMembers } from './mermaid-class';
import {
  flushMermaidClass,
  type MermaidClassState,
  newMermaidClassState,
} from './mermaid-class-shared';
import { convertErdLine } from './mermaid-er';
import {
  convertFlowLine,
  type FlowchartState,
  newFlowchartState,
} from './mermaid-flowchart';
import {
  convertSequenceLine,
  newSequenceState,
  type SequenceState,
} from './mermaid-sequence';
import {
  cleanLabel,
  droppedLine,
  droppedWarning,
  isDirectiveComment,
  type MermaidConversion,
  splitMermaidComment,
} from './mermaid-shared';

/**
 * The Mermaid converter: a subset of Mermaid `sequenceDiagram`, of
 * `graph`/`flowchart` with a direction, and of `erDiagram`/`classDiagram`,
 * rewritten line by line into native source. Every input line becomes
 * exactly one output line — a dropped line becomes a comment and earns a
 * warning — except flowchart node declarations and the direction directive,
 * appended at the end where the native grammar's later declaration wins,
 * and the class families, whose blocks and relations buffer to the end.
 * Anything else is not converted at all and keeps its refusal.
 */

export type { MermaidConversion } from './mermaid-shared';

/** Mermaid direction tokens on a flowchart header, and the direction each names. */
const DIRECTIONS: Record<string, string> = {
  bt: 'up',
  lr: 'right',
  rl: 'left',
  tb: 'down',
  td: 'down',
};

/** What detection found: the family, its header line, and its frontmatter title. */
type Detected = {
  direction?: string;
  family: 'class' | 'erd' | 'flowchart' | 'sequence';
  fenceClose: number;
  fenceOpen: number;
  headerLine: number;
  title?: string;
};

/**
 * Detect a convertible Mermaid header: the first significant line —
 * blanks, `%%` comments and `---` frontmatter skipped — naming
 * `sequenceDiagram`, `erDiagram` or `classDiagram`, or
 * `graph`/`flowchart` with a direction token.
 */
const detect = (lines: readonly string[]): Detected | null => {
  let fenceClose = -1;
  let fenceOpen = -1;
  let inFrontmatter = false;
  let title: string | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = (lines[index] ?? '').trim();
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
        fenceClose = index;
        continue;
      }
      const titled = /^title\s*:\s*(.+)$/.exec(trimmed);
      if (titled !== null) {
        title = cleanLabel(titled[1] ?? '');
      }
      continue;
    }
    if (!trimmed || trimmed.startsWith('%%')) {
      continue;
    }
    if (trimmed === '---' && fenceOpen === -1) {
      inFrontmatter = true;
      fenceOpen = index;
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const head = tokens[0] ?? '';
    const base = { fenceClose, fenceOpen, headerLine: index };
    if (head === 'sequenceDiagram') {
      return title === undefined
        ? { ...base, family: 'sequence' as const }
        : { ...base, family: 'sequence' as const, title };
    }
    if (head === 'erDiagram') {
      return title === undefined
        ? { ...base, family: 'erd' as const }
        : { ...base, family: 'erd' as const, title };
    }
    if (head === 'classDiagram') {
      return title === undefined
        ? { ...base, family: 'class' as const }
        : { ...base, family: 'class' as const, title };
    }
    const direction =
      (head === 'flowchart' || head === 'graph') && tokens[1] !== undefined
        ? DIRECTIONS[tokens[1].toLowerCase()]
        : undefined;
    if (direction !== undefined) {
      return title === undefined
        ? { ...base, direction, family: 'flowchart' as const }
        : { ...base, direction, family: 'flowchart' as const, title };
    }

    return null;
  }

  return null;
};

/**
 * Convert a Mermaid source the subset covers into native source, or return
 * `null` when the source is not one — native sources and headers the
 * subset refuses stay exactly as they are.
 */
export const convertMermaid = (source: string): MermaidConversion | null => {
  const lines = source.split('\n');
  const found = detect(lines);
  if (found === null) {
    return null;
  }
  const diagnostics: Diagnostic[] = [];
  const outputs: string[] = [];
  const flow: FlowchartState = newFlowchartState();
  const sequenceState: SequenceState | null =
    found.family === 'sequence' ? newSequenceState() : null;
  const classState: MermaidClassState | null =
    found.family === 'erd' || found.family === 'class'
      ? newMermaidClassState(found.family)
      : null;
  if (classState !== null && classState.kind === 'class') {
    // Merge block-form and colon-form members per class before the
    // single pass prints each class once at its first line.
    prescanClassMembers(classState, lines, found.headerLine);
  }
  let titleEmitted = false;

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? '';
    const line = index + 1;
    const trimmed = raw.trim();

    if (
      found.fenceOpen !== -1 &&
      index >= found.fenceOpen &&
      (found.fenceClose === -1 || index <= found.fenceClose)
    ) {
      if (
        !titleEmitted &&
        found.title !== undefined &&
        index === found.fenceOpen
      ) {
        outputs.push(`title ${found.title}`);
        titleEmitted = true;
      } else {
        outputs.push('');
      }
      continue;
    }
    if (trimmed === '') {
      outputs.push('');
      continue;
    }
    const { code, comment } = splitMermaidComment(raw);
    if (code.trim() === '') {
      if (isDirectiveComment(trimmed)) {
        diagnostics.push(droppedWarning(line, trimmed));
        outputs.push(droppedLine(trimmed));
      } else {
        outputs.push(`//${comment ?? ''}`);
      }
      continue;
    }
    if (index === found.headerLine) {
      outputs.push(found.family);
      continue;
    }
    const trailing = comment === null ? '' : ` //${comment}`;
    if (found.family === 'sequence') {
      const converted = convertSequenceLine(
        code,
        line,
        diagnostics,
        sequenceState ?? newSequenceState()
      );
      outputs.push(
        converted === null ? droppedLine(trimmed) : converted + trailing
      );
      continue;
    }
    if (classState !== null) {
      if (classState.kind === 'erd') {
        convertErdLine(code, line, comment, classState, diagnostics, outputs);
      } else {
        convertClassLine(code, line, comment, classState, diagnostics, outputs);
      }
      continue;
    }
    const converted = convertFlowLine(code, flow);
    if (converted.output === null) {
      diagnostics.push(droppedWarning(line, trimmed));
      outputs.push(droppedLine(trimmed));
    } else {
      if (converted.stripped) {
        diagnostics.push(droppedWarning(line, trimmed));
      }
      outputs.push(converted.output + trailing);
    }
  }

  if (classState !== null) {
    flushMermaidClass(classState, outputs);
  }
  if (found.family === 'flowchart') {
    if (found.direction !== undefined) {
      outputs.push(`direction ${found.direction}`);
    }
    for (const id of flow.bare) {
      if (!flow.declarations.has(id)) {
        outputs.push(`${id} = ${id}`);
      }
    }
    for (const [id, label] of flow.declarations) {
      outputs.push(`${id} = ${label}`);
    }
  }

  const familyLabel =
    found.family === 'sequence'
      ? 'Sequence diagram'
      : found.family === 'erd'
        ? 'ERD'
        : found.family === 'class'
          ? 'Class diagram'
          : 'Flowchart';

  return {
    diagnostics,
    familyLabel,
    text: outputs.join('\n'),
  };
};
