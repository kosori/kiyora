import { CLASS_ARROWS, CROWS, type Diagnostic } from '@kiyora/dsl';

import { cleanLabel, droppedLine, droppedWarning } from './mermaid-shared';

/**
 * Shared core of the `erDiagram` and `classDiagram` halves of the Mermaid
 * subset: the conversion state both buffer blocks and relations into,
 * name-first field conversion (Mermaid writes type first), the relation
 * spellings both read, and the flush that declares relation-only
 * endpoints and emits the buffered relations last. The per-family line
 * converters live beside it.
 */

/** Which Mermaid header opened the diagram: `erd` for `erDiagram`, `class` otherwise. */
export type MermaidClassKind = 'class' | 'erd';

/** One buffered declaration block: converted fields, then methods behind the divider. */
export type ClassBlock = {
  fields: string[];
  inMethods: boolean;
  methods: string[];
  name: string;
  trailing: string;
};

/** One buffered relation: its cleaned endpoints and its converted line. */
export type BufferedRelation = { from: string; line: string; to: string };

/**
 * What a class conversion still owes the diagram: the block being filled,
 * the names it has declared, the open namespace count, and the relations
 * buffered to the end. `classes` is the pre-scanned registry a class
 * diagram merges its block-form and colon-form members into (keyed by
 * the lowered class name, first-appearance order), and `emitted` the
 * names whose merged block a line has already printed.
 */
export type MermaidClassState = {
  block: ClassBlock | null;
  classes: Map<string, ClassBlock>;
  declared: Set<string>;
  emitted: Set<string>;
  groups: number;
  kind: MermaidClassKind;
  relations: BufferedRelation[];
};

/** A fresh class conversion state for the header `kind` named. */
export const newMermaidClassState = (
  kind: MermaidClassKind
): MermaidClassState => ({
  block: null,
  classes: new Map(),
  declared: new Set(),
  emitted: new Set(),
  groups: 0,
  kind,
  relations: [],
});

/** Mermaid direction tokens, and the native direction each names. */
const DIRECTIONS: Record<string, string> = {
  bt: 'up',
  lr: 'right',
  rl: 'left',
  tb: 'down',
  td: 'down',
};

/**
 * The native direction line a `direction` line becomes: `undefined` when
 * the line names no direction, `null` when it names one the map has no
 * native word for, else the converted line with its trailing comment.
 */
export const directionOutput = (
  trimmed: string,
  trailing: string
): string | null | undefined => {
  const found = /^direction\s+(\S+)/i.exec(trimmed);
  if (found === null) {
    return undefined;
  }
  const native = DIRECTIONS[(found[1] ?? '').toLowerCase()];

  return native === undefined ? null : `direction ${native}${trailing}`;
};

/**
 * The crowfoot card word a quoted Mermaid cardinality names. `*` and
 * `0..*` are the many glyph (`}o`/`o{`), never the one-or-many `}|` one.
 */
const CARD_WORDS: Record<string, string> = {
  '*': 'many',
  '0..*': 'many',
  '0..1': 'zero-or-one',
  1: 'one',
  '1..*': 'one-or-many',
};

/**
 * The crowfoot token for a (fromCard, toCard, dotted) triple, built by
 * reversing `CROWS` so every card pair the vocabulary can draw — solid
 * and dotted alike — is reachable from a quoted cardinality pair.
 */
const CROW_BY_CARDS = new Map<string, string>();
for (const [token, crow] of Object.entries(CROWS)) {
  if (crow.from !== undefined && crow.to !== undefined) {
    CROW_BY_CARDS.set(
      `${crow.from}|${crow.to}|${crow.identifying === false}`,
      token
    );
  }
}

/** Relation tokens the class grammar reads as written, and the ER subset of them. */
const CLASS_TOKENS = new Set<string>(CLASS_ARROWS);
const ER_TOKENS = new Set<string>([...Object.keys(CROWS), '--']);

/** A name the native grammar can carry: bare, or quoted when it holds a space. */
export const nativeName = (name: string): string =>
  /\s/.test(name) ? `"${name}"` : name;

/** The `//` trailing comment a converted line keeps, when it kept one. */
export const trailingOf = (comment: string | null): string =>
  comment === null ? '' : ` //${comment}`;

/** Whitespace tokens, quoted runs keeping their quotes for `cleanLabel` to lift. */
export const tokensOf = (text: string): string[] =>
  text.match(/"[^"]*"|\S+/g) ?? [];

/** One relation line respaced, its label cleaned, or bare when it carried none. */
const relationLine = (
  from: string,
  token: string,
  to: string,
  label: string | undefined,
  trailing: string
): string => {
  const cleaned = label === undefined ? '' : cleanLabel(label);
  const head = `${nativeName(cleanLabel(from))} ${token} ${nativeName(cleanLabel(to))}`;

  return (cleaned === '' ? head : `${head} : ${cleaned}`) + trailing;
};

/** The crowfoot token a quoted cardinality pair names, or `null` when it names none. */
const crowToken = (
  fromCard: string,
  arrow: string,
  toCard: string
): string | null => {
  const fromWord = CARD_WORDS[fromCard.trim()];
  const toWord = CARD_WORDS[toCard.trim()];
  if (fromWord === undefined || toWord === undefined) {
    return null;
  }

  return (
    CROW_BY_CARDS.get(`${fromWord}|${toWord}|${arrow.includes('.')}`) ?? null
  );
};

/**
 * One ER attribute line converted: Mermaid writes `type name key`, the
 * native grammar reads `name type key`, so the first two non-key tokens
 * swap; `pk`/`fk` survive lowercased in any position, a quoted trailing
 * comment drops silently, and a `uk` key drops with a warning for the line.
 */
export const erdField = (
  trimmed: string,
  line: number,
  diagnostics: Diagnostic[]
): string => {
  let dropped = false;
  let key = '';
  const rest: string[] = [];
  for (const token of tokensOf(trimmed)) {
    const cleaned = cleanLabel(token);
    const lower = cleaned.toLowerCase();
    if (lower === 'pk' || lower === 'fk') {
      key = key === '' ? lower : key;
    } else if (lower === 'uk') {
      dropped = true;
    } else if (rest.length < 2) {
      rest.push(cleaned);
    }
  }
  if (dropped) {
    diagnostics.push(droppedWarning(line, trimmed));
  }
  const [type, name] = rest.length < 2 ? [undefined, rest[0]] : rest;

  return [name ?? '', type ?? '', key].filter(Boolean).join(' ');
};

/**
 * One class member line converted and filed: a method (it carries
 * parentheses, or follows a `--` divider) is kept as written for the
 * native methods after the divider; any other line swaps its leading
 * visibility-kept `type name` to the native name-first field.
 */
export const classMember = (
  block: ClassBlock,
  trimmed: string,
  line: number,
  comment: string | null,
  diagnostics: Diagnostic[]
): void => {
  const trailing = trailingOf(comment);
  if (/^<<.*>>$/.test(trimmed)) {
    diagnostics.push(droppedWarning(line, trimmed));
    const bucket = block.inMethods ? block.methods : block.fields;
    bucket.push(droppedLine(trimmed));

    return;
  }
  if (/^-{2,}$/.test(trimmed)) {
    block.inMethods = true;

    return;
  }
  if (block.inMethods || /\(.*\)/.test(trimmed)) {
    block.methods.push(trimmed + trailing);

    return;
  }
  const vis = /^([+\-#~])\s*(.+)$/.exec(trimmed);
  const tokens = tokensOf(vis?.[2] ?? trimmed).filter(
    (token) => cleanLabel(token) !== '$' && cleanLabel(token) !== '*'
  );
  const name = cleanLabel(tokens.at(-1) ?? '').replace(/[*$]+$/, '');
  const type = tokens
    .slice(0, -1)
    .map((token) => cleanLabel(token))
    .join(' ');
  const field = `${vis?.[1] ?? ''}${name}${type === '' ? '' : ` ${type}`}`;
  block.fields.push(field + trailing);
};

/** The lines a finished block earns: one line when empty, else fields, divider when methods follow. */
export const blockLines = (block: ClassBlock): string[] => {
  if (block.fields.length === 0 && block.methods.length === 0) {
    return [`class ${nativeName(block.name)} {}${block.trailing}`];
  }

  return [
    `class ${nativeName(block.name)} {${block.trailing}`,
    ...block.fields,
    ...(block.methods.length === 0 ? [] : ['--', ...block.methods]),
    '}',
  ];
};

/** Flush the open block, if any, into `outputs` and clear it. */
const flushBlock = (state: MermaidClassState, outputs: string[]): void => {
  if (state.block !== null) {
    // A pre-scanned class entry prints at its first line, so an open one
    // at the end of the diagram has already been emitted and is owed
    // nothing; an ERD block never is, and prints here as before.
    if (!state.emitted.has(state.block.name.toLowerCase())) {
      outputs.push(...blockLines(state.block));
    }
    state.block = null;
  }
};

/** Whether a line is a relation, and the buffered relation it becomes once respaced. */
export const relationOf = (
  trimmed: string,
  state: MermaidClassState,
  trailing: string
): BufferedRelation | null => {
  const name = String.raw`("(?:[^"\\]|\\.)*"|\S+)`;
  if (state.kind === 'class') {
    const quoted = new RegExp(
      String.raw`^${name}\s*"([^"]*)"\s*(\.\.>?|-->|--|->)\s*"([^"]*)"\s*${name}(?:\s*:\s*(.*))?$`
    ).exec(trimmed);
    if (quoted !== null) {
      const token = crowToken(
        quoted[2] ?? '',
        quoted[3] ?? '',
        quoted[4] ?? ''
      );

      return token === null
        ? null
        : {
            from: cleanLabel(quoted[1] ?? ''),
            line: relationLine(
              quoted[1] ?? '',
              token,
              quoted[5] ?? '',
              quoted[6],
              trailing
            ),
            to: cleanLabel(quoted[5] ?? ''),
          };
    }
  }
  const generic = new RegExp(
    String.raw`^${name}\s+(\S+)\s+${name}(?:\s*:\s*(.*))?$`
  ).exec(trimmed);
  if (generic === null) {
    return null;
  }
  const token = generic[2] ?? '';
  const known =
    state.kind === 'erd' ? ER_TOKENS.has(token) : CLASS_TOKENS.has(token);
  const coarse = /^[1NM]:[1NM]$/i.test(token);
  if (!(known || coarse)) {
    return null;
  }
  // A plain class `-->` would read natively as a swapped association, so it
  // becomes the headless association `--`: the arrowhead is lost, but the
  // endpoints and label stay right, which a dashed dependency would not.
  const nativeToken = state.kind === 'class' && token === '-->' ? '--' : token;

  return {
    from: cleanLabel(generic[1] ?? ''),
    line: relationLine(
      generic[1] ?? '',
      nativeToken,
      generic[3] ?? '',
      generic[4],
      trailing
    ),
    to: cleanLabel(generic[3] ?? ''),
  };
};
/**
 * Finish a class conversion: flush any open block, close any open
 * namespace, declare empty blocks for relation endpoints nothing
 * declared (as the flowchart half does for its bare ids, so their nodes
 * still appear), then the buffered relations themselves.
 */
export const flushMermaidClass = (
  state: MermaidClassState,
  outputs: string[]
): void => {
  flushBlock(state, outputs);
  while (state.groups > 0) {
    state.groups -= 1;
    outputs.push('}');
  }
  // Safety net for a registry entry no line claimed: print it here,
  // ahead of the synthesized relation endpoints, rather than lose it.
  for (const entry of state.classes.values()) {
    const key = entry.name.toLowerCase();
    if (!state.emitted.has(key)) {
      state.emitted.add(key);
      state.declared.add(key);
      outputs.push(...blockLines(entry));
    }
  }
  for (const relation of state.relations) {
    for (const name of [relation.from, relation.to]) {
      const key = name.toLowerCase();
      if (!state.declared.has(key)) {
        state.declared.add(key);
        outputs.push(`class ${nativeName(name)} {}`);
      }
    }
  }
  outputs.push(...state.relations.map((relation) => relation.line));
  state.relations = [];
};
