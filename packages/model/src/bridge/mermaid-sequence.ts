import type { Diagnostic } from '@kiyora/dsl';

import { cleanLabel, droppedWarning } from './mermaid-shared';

/**
 * The sequence half of the Mermaid subset: participants as declarations,
 * the common arrows respaced into the native tokens, fragments rewritten
 * to the native brace spelling, `autonumber` baked into message labels,
 * and every construct the native sequence grammar does not draw dropped
 * with a warning.
 */

/** What a converted sequence still owes its messages: the autonumber switch. */
export type SequenceState = {
  autonumber: boolean;
  counter: number;
};

/** A fresh sequence conversion state. */
export const newSequenceState = (): SequenceState => ({
  autonumber: false,
  counter: 0,
});

/** Mermaid sequence arrows the native grammar reads, and the token each becomes. */
const SEQUENCE_ARROWS: Record<string, string> = {
  '-->': '-->',
  '-->>': '-->',
  '->': '->',
  '->>': '->',
  '<<-': '<-',
  '<<--': '<--',
};

/** Sequence lines the converter drops whole, by their leading word. */
const SEQUENCE_DROPPED = new Set([
  'box',
  'create',
  'destroy',
  'link',
  'links',
  'rect',
]);

/** Every arrow spelling recognised while scanning, longest first. */
const ARROW_PATTERN =
  /<<-->>|<<->>|-->>|->>|<<--|<<-|-->|--x|--o|->|-x|--\)|-\}|--\}|--\)/g;

/** Whether a matched arrow carries a message the native grammar draws. */
const isDrawnArrow = (token: string): boolean =>
  Object.hasOwn(SEQUENCE_ARROWS, token);

/**
 * One sequence line as native source, or `null` when the line is dropped.
 * Participants become `id = label` declarations; messages are respaced to
 * `from arrow to : label`, numbered once per line while `autonumber` holds;
 * activations and notes pass through as written; fragments become brace
 * blocks, their nesting left for the native parser to judge.
 */
export const convertSequenceLine = (
  code: string,
  line: number,
  diagnostics: Diagnostic[],
  state: SequenceState
): string | null => {
  const trimmed = code.trim();
  const drop = (): null => {
    diagnostics.push(droppedWarning(line, trimmed));

    return null;
  };

  const participant = /^(?:participant|actor)\s+(.+)$/i.exec(trimmed);
  if (participant !== null) {
    const rest = participant[1] ?? '';
    const alias = /^(.+?)\s+as\s+(.+)$/i.exec(rest);
    const id = cleanLabel(alias?.[1] ?? rest);
    const label = alias === null ? id : cleanLabel(alias[2] ?? '');

    return `${id} = ${label}`;
  }

  if (/^title\b/i.test(trimmed)) {
    return trimmed;
  }

  if (/^(?:activate|deactivate|note)\b/i.test(trimmed)) {
    return trimmed;
  }

  if (/^autonumber\b/i.test(trimmed)) {
    state.autonumber = true;

    return '';
  }

  const open = /^(loop|alt|opt|par|break)\b\s*(.*)$/i.exec(trimmed);
  if (open !== null) {
    const rest = cleanLabel(open[2] ?? '');

    return `${open[1] ?? ''}${rest ? ` ${rest}` : ''} {`;
  }

  const separator = /^(else|and)\b\s*(.*)$/i.exec(trimmed);
  if (separator !== null) {
    const sep = (separator[1] ?? '').toLowerCase();
    const rest = cleanLabel(separator[2] ?? '');

    return rest ? `} ${sep} ${rest} {` : `} ${sep} {`;
  }

  if (/^end$/i.test(trimmed)) {
    return '}';
  }

  const word = /^([A-Za-z]+)\b/.exec(trimmed)?.[1]?.toLowerCase() ?? '';
  if (SEQUENCE_DROPPED.has(word)) {
    return drop();
  }

  const hops: { arrow: string; from: string }[] = [];
  let head = trimmed;
  let label: string | undefined;
  const firstArrow = ARROW_PATTERN.exec(trimmed);
  ARROW_PATTERN.lastIndex = 0;
  if (firstArrow === null) {
    return drop();
  }
  const colon = trimmed.indexOf(':', firstArrow.index + firstArrow[0].length);
  if (colon !== -1) {
    head = trimmed.slice(0, colon);
    label = trimmed.slice(colon + 1).trim();
  }
  ARROW_PATTERN.lastIndex = 0;
  let cursor = 0;
  for (const match of head.matchAll(ARROW_PATTERN)) {
    const from = head.slice(cursor, match.index).trim();
    if (!(from && isDrawnArrow(match[0]))) {
      ARROW_PATTERN.lastIndex = 0;

      return drop();
    }
    hops.push({
      arrow: SEQUENCE_ARROWS[match[0]] ?? '',
      from: cleanLabel(from),
    });
    cursor = match.index + match[0].length;
  }
  ARROW_PATTERN.lastIndex = 0;
  const last = head.slice(cursor).trim();
  if (!last || hops.length === 0) {
    return drop();
  }
  const chain = [
    ...hops.map((hop) => `${hop.from} ${hop.arrow}`),
    cleanLabel(last),
  ].join(' ');

  let text = label ? cleanLabel(label) : '';
  if (state.autonumber) {
    state.counter += 1;
    text = `${state.counter}. ${text}`.trimEnd();
  }

  return text ? `${chain} : ${text}` : chain;
};
