/**
 * Graph-family statement parser: nodes, comma-separated node lists, quoted
 * names, groups (including nesting), and edges.
 *
 * Line-oriented: a statement ends at a newline; blank lines and `//`
 * comments are ignored. Nodes are declared by name (`Cache`) or with an
 * explicit id (`cache-1 = Cache Server`); ids are slugified with `-2`/`-3`
 * deduplication and lookup is case-insensitive by name or explicit id.
 * Redeclaring a node merges attributes: earlier attributes are preserved,
 * new ones fill gaps, and the later label wins. An attribute block at the
 * end of a comma-separated list applies to every node in the list.
 *
 * Edge statements connect nodes: solid (`->`), dashed (`-->`, `<--`), dotted
 * (`-.->`, `..>`, `<-.-`, `<..`), bidirectional (`<->`, `<-->`, `<..>`,
 * `<-.->`), and reverse (`<-`, `<--`, `<..`) arrows, plus the bare `>`/`<`
 * shorthand and `<>`. Chains (`A -> B -> C`) produce one edge per hop, and
 * comma sources/targets fan out and in (`A, B -> C, D`). An optional
 * `: label` after the first connector labels every edge of the statement;
 * a trailing attribute block applies to the edges. Nodes first seen inside
 * an edge are auto-declared; self-edges are reported with a `self-edge`
 * diagnostic and dropped. Edges inside a group carry that group on the
 * nodes they declare.
 *
 * Groups (`group Name { A, B }`) may nest; a node opened inside a group
 * carries that group's id as its `group`, and nested groups record their
 * parent. Every produced item carries a full `Span`; unknown
 * attribute/shape/color tokens produce warning diagnostics with
 * kebab-case codes and parsing continues.
 */

import { type Attrs, parseAttrs } from './attributes';
import {
	findConnector,
	findToken,
	scanHops,
	spanAt,
	splitListOffsets,
	splitOn,
	splitTrailingAttrs,
	stripComment,
	unquote,
} from './scan';

import type {
	Diagnostic,
	Edge,
	Group,
	LegendEntry,
	Node,
	NumericAttrs,
	ParseResult,
	Span,
} from './types';
import type { Family } from './vocab';
import {
	ARROWS,
	FAMILIES,
	isBack,
	isBidirectional,
	isDotted,
	resolveFill,
	slugify,
	uniqueId,
	unsupportedFamilyWord,
} from './vocab';

const STATEMACHINE_START_KEYWORDS = ['start', 'begin', 'initial'] as const;
const STATEMACHINE_END_KEYWORDS = ['end', 'final', 'stop', 'done'] as const;
const BRACKET_CONTENT_OFFSET = 2; // +1 to advance past '[', +1 for 1-based column offset

/**
 * The `font-size:` range Kiyora accepts: an out-of-range value is clamped into
 * it with a warning, never silently dropped or let through at face value.
 */
const FONT_SIZE_MIN = 10;
const FONT_SIZE_MAX = 40;

/**
 * Split trailing attribute block off a node statement or endpoint, protecting
 * the statemachine `[*]` start/end state syntax from being treated as a bare
 * attribute block.
 */
function splitNodeAttrs(
	family: Family | null,
	source: string
): { attrs: string | null; rest: string } {
	if (family === 'statemachine' && source.trim() === '[*]') {
		return { attrs: null, rest: source };
	}
	return splitTrailingAttrs(source);
}
type GraphState = {
	arrows?: 'curved' | 'elbow' | 'straight';
	defaultFill?: 'pastel' | 'bold' | 'outline';
	diagnostics: Diagnostic[];
	direction?: 'right' | 'down' | 'left' | 'up';
	edges: Edge[];
	family: Family | null;
	fontSize?: number;
	groupByKey: Map<string, string>;
	groups: Group[];
	icons?: 'badge' | 'inside';
	inLegend: boolean;
	kanban: boolean;
	legend: LegendEntry[];
	nodeByKey: Map<string, string>;
	nodes: Node[];
	spineNames?: string[];
	spineSpan?: Span;
	title: string;
	usedIds: Set<string>;
};

/** Parse Kira source as a graph-family diagram (v1 default family). */
export function parseGraph(source: string): ParseResult {
	const state: GraphState = {
		diagnostics: [],
		edges: [],
		family: null,
		groupByKey: new Map(),
		groups: [],
		inLegend: false,
		kanban: false,
		legend: [],
		nodeByKey: new Map(),
		nodes: [],
		title: '',
		usedIds: new Set(),
	};
	const lines = source.split('\n');
	const groupStack: string[] = [];
	for (let i = 0; i < lines.length; i += 1) {
		const lineNo = i + 1;
		const line = stripComment(lines[i] ?? '').trim();
		if (!line) {
			continue;
		}
		const span = spanAt(lineNo, 1, line.length);
		// A statement cannot be recovered when its attribute block or quote is
		// unfinished. Drop it rather than turning the malformed source into a
		// surprising node label, then continue with the next line.
		if (hasUnclosedQuote(line) || hasUnclosedBracket(line)) {
			state.diagnostics.push({
				code: 'unclosed-block',
				message: hasUnclosedBracket(line)
					? 'unclosed attribute block'
					: 'unclosed quoted name',
				severity: 'error',
				span,
			});
			continue;
		}
		// The first non-empty line picks the family. A recognized graph
		// header (whole-line match) selects that family; a recognized but
		// unsupported header (first-token match) is reported once with
		// `unsupported-family` and consumed, then the remaining lines parse
		// as the default architecture family; anything else falls through.
		if (state.family === null) {
			const detect = detectFamily(line, span, state.diagnostics);
			state.family = detect.family ?? 'architecture';
			if (detect.skipLine) {
				continue;
			}
		}
		// Directives may appear anywhere, on their own lines.
		if (consumeDirective(state, line, span)) {
			continue;
		}
		if (/^group\b/.test(line)) {
			if (/^group\b.*\{.*\}$/.test(line)) {
				parseInlineGroup(state, groupStack, line, lineNo, span);
			} else if (/^group\b.*\{$/.test(line)) {
				parseGroupOpen(state, groupStack, line, lineNo, span);
			} else {
				state.diagnostics.push({
					code: 'expected-node-name',
					message: 'expected a node name',
					severity: 'error',
					span,
				});
			}
			continue;
		}
		if (/^\}\s*$/.test(line)) {
			if (groupStack.length === 0) {
				state.diagnostics.push({
					code: 'unmatched-block',
					message: 'unmatched closing block',
					severity: 'error',
					span,
				});
			} else {
				groupStack.pop();
			}
			continue;
		}
		// An edge statement if any arrow token appears outside quotes and
		// brackets. Nodes first seen here are auto-declared; self-edges are
		// reported and dropped.
		if (findConnector(line, ARROWS) !== null) {
			parseEdgeLine(state, groupStack.at(-1), line, lineNo);
			continue;
		}
		// A node statement or comma-separated node list; a trailing
		// `[ … ]` block applies to every node in the list. Inside a
		// group, every line is treated the same way (group members are
		// ordinary node statements that carry the group), and members
		// may carry their own trailing attributes.
		const inGroup = groupStack.at(-1);
		const { attrs, rest } = splitNodeAttrs(state.family, line);
		const a = parseAttrs(
			attrs ?? '',
			lineNo,
			rest.length + 2,
			state.diagnostics
		);
		for (const part of splitList(rest)) {
			const text = part.trim();
			if (!text) {
				continue;
			}
			const { id, name } = parseName(text);
			if (!name) {
				state.diagnostics.push({
					code: 'expected-node-name',
					message: 'expected a node name',
					severity: 'error',
					span,
				});
				continue;
			}
			getOrCreateNode(state, name, a, id, span, inGroup);
		}
	}
	if (state.inLegend) {
		state.diagnostics.push({
			code: 'unclosed-block',
			message: 'unclosed legend block',
			severity: 'error',
			span: endSpan(lines.length, lines.at(-1) ?? ''),
		});
	}
	for (const _group of groupStack) {
		state.diagnostics.push({
			code: 'unclosed-block',
			message: 'unclosed group block',
			severity: 'error',
			span: endSpan(lines.length, lines.at(-1) ?? ''),
		});
	}
	return {
		diagnostics: state.diagnostics,
		diagram: buildDiagram(state),
	};
}

/** Count unescaped quote delimiters in a line. */
function hasUnclosedQuote(line: string): boolean {
	let quoted = false;
	for (const character of line) {
		if (character === '"') {
			quoted = !quoted;
		}
	}
	return quoted;
}

/** Report an unmatched opening attribute bracket as malformed input. */
function hasUnclosedBracket(line: string): boolean {
	let depth = 0;
	let quoted = false;
	for (const character of line) {
		if (character === '"') {
			quoted = !quoted;
		} else if (!quoted && character === '[') {
			depth += 1;
		} else if (!quoted && character === ']') {
			depth -= 1;
		}
	}
	return depth > 0;
}

/** Span at the final non-empty line, used for end-of-input diagnostics. */
function endSpan(line: number, text: string): Span {
	return spanAt(Math.max(1, line), 1, text.trim().length);
}

/** The family selected by the first non-empty line, if the line was a header. */
type FamilyDetect = { family: Family | null; skipLine: boolean };

/**
 * Detect a family header on the first non-empty line. A recognized graph
 * keyword selects that family (the line is consumed). A recognized but
 * unsupported family — matched by first token, `unsupportedFamilyWord` —
 * produces one `unsupported-family` error at the first token and the line
 * is consumed; the rest of the file keeps parsing. Anything else is left
 * for the regular statement parser with the default architecture family.
 */
function detectFamily(
	line: string,
	span: Span,
	diagnostics: Diagnostic[]
): FamilyDetect {
	const word = line.toLowerCase();
	const family = FAMILIES[word];
	if (family !== undefined) {
		return { family: family as Family, skipLine: true };
	}
	const refused = unsupportedFamilyWord(line);
	if (refused !== null) {
		diagnostics.push({
			code: 'unsupported-family',
			message: `unsupported family "${refused}"`,
			severity: 'error',
			span: spanAt(span.start.line, 1, refused.length),
		});
		return { family: null, skipLine: true };
	}
	return { family: null, skipLine: false };
}

/** Warn that a second title was consumed and ignored: the first title wins. */
function pushDuplicateTitle(state: GraphState, span: Span): void {
	state.diagnostics.push({
		code: 'attribute-ignored',
		message: 'duplicate title ignored',
		severity: 'warning',
		span,
	});
}

/**
 * Set the diagram's label size from a `font-size:` value. A non-numeric value
 * warns (`unknown-attribute`) and is ignored; a numeric one outside 10..40 is
 * clamped into range with an `attribute-ignored` warning naming the claim.
 */
function applyFontSize(state: GraphState, value: string, span: Span): void {
	const trimmed = value.trim();
	const size = Number.parseFloat(trimmed);
	if (!Number.isFinite(size)) {
		state.diagnostics.push({
			code: 'unknown-attribute',
			message: `font-size "${trimmed}" is not a number`,
			severity: 'warning',
			span,
		});
		return;
	}
	const clamped = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, size));
	if (clamped !== size) {
		state.diagnostics.push({
			code: 'attribute-ignored',
			message: `font-size ${size} is out of range ${FONT_SIZE_MIN}..${FONT_SIZE_MAX}; clamped to ${clamped}`,
			severity: 'warning',
			span,
		});
	}
	state.fontSize = clamped;
}

/**
 * The node names a `spine:` value chains, in chain order: the leading segment
 * and one segment per connector, each one name (its trailing attrs dropped).
 * A value with no connector names a one-node spine.
 */
function spineNamesOf(value: string): string[] {
	const names: string[] = [];
	const take = (segment: string): void => {
		const { rest } = splitNodeAttrs(null, segment);
		const { name } = parseName(rest.trim());
		if (name) {
			names.push(name);
		}
	};
	const hops = scanHops(value, ARROWS);
	if (hops === null) {
		take(value);
		return names;
	}
	take(hops.first);
	for (const hop of hops.hops) {
		take(hop.segment);
	}
	return names;
}

/** Set the diagram's arrow route from an `arrows` value, warning on an unknown one. */
function applyArrows(state: GraphState, value: string, span: Span): void {
	const v = value.trim().toLowerCase();
	if (v === 'straight' || v === 'elbow' || v === 'curved') {
		state.arrows = v;
		return;
	}
	state.diagnostics.push({
		code: 'unknown-attribute',
		message: `arrows "${value.trim()}" is not supported (straight, elbow, curved)`,
		severity: 'warning',
		span,
	});
}

/**
 * Consume a directive line, returning true when the line was a directive.
 * Directives follow the reference precedence: legend rows while inside a
 * legend block, `}` closing a legend, `legend {` opening a block, then
 * `direction`, `kanban`, `title`, `colorMode`, and the `key: value` forms.
 * A `}` that is not inside a legend is left for group handling.
 */
function consumeDirective(
	state: GraphState,
	line: string,
	span: Span
): boolean {
	if (state.inLegend && !line.startsWith('}')) {
		const colon = findColon(line);
		if (colon) {
			state.legend.push({
				label: unquote(colon.value),
				swatch: unquote(colon.key),
			});
		} else {
			state.diagnostics.push({
				code: 'expected-colon',
				message: 'legend rows are `swatch: meaning`',
				severity: 'error',
				span,
			});
		}
		return true;
	}
	if (line.startsWith('}')) {
		if (state.inLegend) {
			state.inLegend = false;
			return true;
		}
		return false;
	}
	// Inline legend: `legend { green: ready, red: blocked }`.
	const inlineLegend = /^legend\s*\{([^}]*)\}\s*$/i.exec(line);
	if (inlineLegend) {
		for (const part of splitOn(inlineLegend[1] ?? '', ',')) {
			const item = part.trim();
			if (!item) {
				continue;
			}
			const colon = findColon(item);
			if (!colon) {
				state.diagnostics.push({
					code: 'expected-colon',
					message: 'legend entries are `swatch: meaning`',
					severity: 'error',
					span,
				});
				continue;
			}
			state.legend.push({
				label: unquote(colon.value),
				swatch: unquote(colon.key),
			});
		}
		return true;
	}
	if (/^legend\b.*\{$/i.test(line)) {
		state.inLegend = true;
		return true;
	}
	const directionWord = /^direction\s+(right|down|left|up)$/i.exec(line);
	if (directionWord) {
		state.direction = directionWord[1]?.toLowerCase() as
			| 'right'
			| 'down'
			| 'left'
			| 'up';
		return true;
	}
	if (/^kanban$/i.test(line)) {
		state.kanban = true;
		return true;
	}
	const titleWord = /^title\s+(\S.*)$/i.exec(line);
	if (titleWord) {
		if (state.title) {
			pushDuplicateTitle(state, span);
		} else {
			state.title = unquote(titleWord[1]?.trim() ?? '');
		}
		return true;
	}
	const arrowsWord = /^arrows\s+(\S+)$/i.exec(line);
	if (arrowsWord) {
		applyArrows(state, arrowsWord[1] ?? '', span);
		return true;
	}
	const colorMode = /^colormode\b\s*:?\s*(.*)$/i.exec(line);
	if (colorMode) {
		const v = (colorMode[1] ?? '').trim().toLowerCase();
		const fill = resolveFill(v);
		if (fill === null) {
			state.diagnostics.push({
				code: 'unknown-attribute',
				message: `colorMode "${v}" is not supported (pastel, bold, outline)`,
				severity: 'warning',
				span,
			});
		} else {
			state.defaultFill = fill;
		}
		return true;
	}
	// Word forms of the keyed `font-size:`/`spine:`/`fit` directives. Upstream
	// the word forms of `font-size` and `spine` fall through to junk nodes; a
	// junk node is a silent invention, so Kiyora deliberately warn-drops the
	// line instead — a deliberate honesty divergence from Koboyo (ADR-0015 A9).
	const fontSizeWord = /^(font-size|fontsize)\s+(\S.*)$/i.exec(line);
	if (fontSizeWord) {
		state.diagnostics.push({
			code: 'attribute-ignored',
			message: 'font-size needs a colon; word form ignored',
			severity: 'warning',
			span,
		});
		return true;
	}
	const spineWord = /^spine\s+(\S.*)$/i.exec(line);
	if (spineWord) {
		state.diagnostics.push({
			code: 'attribute-ignored',
			message: 'spine needs a colon; word form ignored',
			severity: 'warning',
			span,
		});
		return true;
	}
	const fitWord = /^fit\s+(\S.*)$/i.exec(line);
	if (fitWord) {
		state.diagnostics.push({
			code: 'attribute-ignored',
			message: "fit isn't drawn yet",
			severity: 'warning',
			span,
		});
		return true;
	}
	// Only the hyphenated keyed spelling is honoured upstream; `fontsize:` is
	// left to fall through like any other unrecognized line.
	const fontSizeKeyed = /^font-size\s*:\s*(.+)$/i.exec(line);
	if (fontSizeKeyed) {
		applyFontSize(state, fontSizeKeyed[1] ?? '', span);
		return true;
	}
	const spineKeyed = /^spine\s*:\s*(.+)$/i.exec(line);
	if (spineKeyed) {
		state.spineNames = spineNamesOf(spineKeyed[1] ?? '');
		state.spineSpan = span;
		return true;
	}
	const fitKeyed = /^fit\s*:\s*(.+)$/i.exec(line);
	if (fitKeyed) {
		state.diagnostics.push({
			code: 'attribute-ignored',
			message: "fit isn't drawn yet",
			severity: 'warning',
			span,
		});
		return true;
	}
	const keyed = /^(title|direction|icons|arrows)\s*:\s*(.+)$/i.exec(line);
	if (keyed) {
		const key = (keyed[1] ?? '').toLowerCase();
		const val = (keyed[2] ?? '').trim();
		if (key === 'title') {
			if (state.title) {
				pushDuplicateTitle(state, span);
			} else {
				state.title = unquote(val);
			}
		} else if (key === 'arrows') {
			applyArrows(state, val, span);
		} else if (key === 'direction') {
			const v = val.toLowerCase();
			if (['down', 'right', 'up', 'left'].includes(v)) {
				state.direction = v as 'right' | 'down' | 'left' | 'up';
			} else {
				state.diagnostics.push({
					code: 'unknown-attribute',
					message: `direction "${val}" is not supported (right, down, left, up)`,
					severity: 'warning',
					span,
				});
			}
		} else {
			const v = val.toLowerCase();
			if (v === 'inside' || v === 'badge' || v === 'hanging') {
				state.icons = v === 'inside' ? 'inside' : 'badge';
			} else {
				state.diagnostics.push({
					code: 'unknown-attribute',
					message: `icons "${val}" is not supported (badge, inside)`,
					severity: 'warning',
					span,
				});
			}
		}
		return true;
	}
	return false;
}

/**
 * Assemble the final `GraphDiagram` from accumulated state: per-family
 * default shapes and direction, the `swimlanes` flag for bpmn, `variant`
 * for orgchart/statemachine, the colorMode default fill, and the optional
 * legend.
 */
function buildDiagram(state: GraphState): {
	arrows?: 'curved' | 'elbow' | 'straight';
	direction?: 'right' | 'down' | 'left' | 'up';
	edges: Edge[];
	fontSize?: number;
	groups: Group[];
	icons?: 'badge' | 'inside';
	kanban?: boolean;
	kind: 'graph';
	legend?: LegendEntry[];
	nodes: Node[];
	spine?: string[];
	swimlanes?: boolean;
	title: string;
	variant?: 'orgchart' | 'statemachine';
} {
	const family = state.family ?? 'architecture';
	// Spine names declare their nodes here, after every statement has had its
	// say, so a spine naming only undeclared nodes still lays them out — in
	// source order after the statements that declared theirs.
	let spine: string[] | undefined;
	if (state.spineNames !== undefined && state.spineNames.length > 0) {
		const span = state.spineSpan ?? spanAt(1, 1, 0);
		spine = state.spineNames.map((name) => {
			const groupId = state.groupByKey.get(name.toLowerCase());
			return groupId !== undefined
				? groupId
				: getOrCreateNode(state, name, {}, undefined, span);
		});
	}
	const isBlock =
		family === 'flowchart' || family === 'bpmn' || family === 'orgchart';
	const flowsDown = family === 'flowchart' || family === 'orgchart';
	for (const node of state.nodes) {
		if (family !== 'statemachine') {
			if (isBlock) {
				node.shape ??= 'rectangle';
			}
			continue;
		}

		const id = node.id.toLowerCase();
		const label = node.label.toLowerCase();
		const isAsterisk = id === '[*]' || label === '[*]';
		const isTarget = isAsterisk && state.edges.some((e) => e.to === node.id);
		const isSource = isAsterisk && state.edges.some((e) => e.from === node.id);

		const isEnd =
			(isAsterisk && isTarget && !isSource) ||
			STATEMACHINE_END_KEYWORDS.some((kw) => kw === id || kw === label);

		const isStart =
			(isAsterisk && !isEnd) ||
			STATEMACHINE_START_KEYWORDS.some((kw) => kw === id || kw === label);

		if (isStart) {
			node.shape ??= 'circle';
			node.fill ??= 'bold';
			node.color ??= 'gray';
			continue;
		}

		if (isEnd) {
			node.shape ??= 'double-circle';
			continue;
		}

		if (!node.shape) {
			node.shape = 'rectangle';
			node.corner ??= 'rounded';
		}
	}
	if (state.defaultFill) {
		for (const node of state.nodes) {
			node.fill ??= state.defaultFill;
		}
	}
	const diagram: {
		arrows?: 'curved' | 'elbow' | 'straight';
		direction?: 'right' | 'down' | 'left' | 'up';
		edges: Edge[];
		fontSize?: number;
		groups: Group[];
		icons?: 'badge' | 'inside';
		kanban?: boolean;
		kind: 'graph';
		legend?: LegendEntry[];
		nodes: Node[];
		spine?: string[];
		swimlanes?: boolean;
		title: string;
		variant?: 'orgchart' | 'statemachine';
	} = {
		direction: state.direction ?? (flowsDown ? 'down' : 'right'),
		edges: state.edges,
		groups: state.groups,
		kind: 'graph',
		nodes: state.nodes,
		title: state.title,
	};
	if (state.arrows) {
		diagram.arrows = state.arrows;
	}
	if (state.fontSize !== undefined) {
		diagram.fontSize = state.fontSize;
	}
	if (spine !== undefined) {
		diagram.spine = spine;
	}
	if (state.icons) {
		diagram.icons = state.icons;
	}
	if (family === 'bpmn') {
		diagram.swimlanes = true;
	}
	if (state.kanban) {
		diagram.kanban = true;
	}
	if (family === 'orgchart') {
		diagram.variant = 'orgchart';
	} else if (family === 'statemachine') {
		diagram.variant = 'statemachine';
	}
	if (state.legend.length > 0) {
		diagram.legend = state.legend;
	}
	return diagram;
}

/** Open a multi-line group: `group Name [attrs] {`. */
function parseGroupOpen(
	state: GraphState,
	groupStack: string[],
	line: string,
	lineNo: number,
	span: Span
): void {
	const { attrs, rest } = splitTrailingAttrs(line.replace(/\{\s*$/, ''));
	const a = parseAttrs(attrs ?? '', lineNo, rest.length + 2, state.diagnostics);
	const label = unquote(
		rest.replace(/^group\b/, '').trim() || `Group ${state.groups.length + 1}`
	);
	const parent = groupStack.at(-1);
	groupStack.push(getOrCreateGroup(state, label, parent, a, span));
}

/** Parse an inline group: `group Name { A, B }`. */
function parseInlineGroup(
	state: GraphState,
	groupStack: string[],
	line: string,
	lineNo: number,
	span: Span
): void {
	const m = /^group\b([^{]*)\{(.*)\}$/.exec(line);
	if (!m) {
		return;
	}
	const head = m[1] ?? '';
	const { attrs, rest } = splitTrailingAttrs(head);
	const a = parseAttrs(attrs ?? '', lineNo, rest.length + 2, state.diagnostics);
	const label = unquote(rest.trim() || `Group ${state.groups.length + 1}`);
	const parent = groupStack.at(-1);
	const gid = getOrCreateGroup(state, label, parent, a, span);
	for (const member of splitList(m[2] ?? '')) {
		const text = member.trim();
		if (!text) {
			continue;
		}
		const { attrs: memberAttrs, rest: memberRest } = splitNodeAttrs(
			state.family,
			text
		);
		const ma = parseAttrs(
			memberAttrs ?? '',
			lineNo,
			span.start.column + memberRest.length + 2,
			state.diagnostics
		);
		const { id, name } = parseName(memberRest);
		if (!name) {
			continue;
		}
		getOrCreateNode(state, name, ma, id, span, gid);
	}
}

function assignMetrics(
	target: NumericAttrs,
	attrs: Attrs,
	preserveExisting = false
): void {
	if (
		attrs.width !== undefined &&
		(!preserveExisting || target.width === undefined)
	) {
		target.width = attrs.width;
	}
	if (
		attrs.score !== undefined &&
		(!preserveExisting || target.score === undefined)
	) {
		target.score = attrs.score;
	}
	if (
		attrs.value !== undefined &&
		(!preserveExisting || target.value === undefined)
	) {
		target.value = attrs.value;
	}
}

/**
 * Parse an edge statement: `A -> B`, chains, fan-out/fan-in, labels, and a
 * trailing attribute block applied to the edges. `:` splits the statement
 * into head (nodes + connectors) and an optional label part whose own
 * trailing `[ … ]` block holds the edge attributes.
 */
function parseEdgeLine(
	state: GraphState,
	inGroup: string | undefined,
	line: string,
	lineNo: number
): void {
	const anchor = findConnector(line, ARROWS);
	if (!anchor) {
		return;
	}
	const colonIdx = findToken(line, ':', anchor.index + 1);
	let headText = colonIdx === -1 ? line : line.slice(0, colonIdx);
	let labelPart: string | undefined;
	let attrs: Attrs = {};
	if (colonIdx === -1) {
		const trimmed = line.trimEnd();
		if (!(state.family === 'statemachine' && trimmed.endsWith('[*]'))) {
			const { attrs: rawAttrs, rest } = splitTrailingAttrs(line);
			if (rawAttrs !== null) {
				headText = rest;
				const blockStart = rest.length + BRACKET_CONTENT_OFFSET;
				attrs = parseAttrs(rawAttrs, lineNo, blockStart, state.diagnostics);
			}
		}
	} else {
		const after = line.slice(colonIdx + 1);
		const trimmed = after.trim();
		const leading = after.length - trimmed.length;
		const { attrs: rawAttrs, rest } = splitTrailingAttrs(trimmed);
		labelPart = unquote(rest.trim()) || undefined;
		if (rawAttrs !== null) {
			const blockStart =
				colonIdx + 1 + leading + rest.length + BRACKET_CONTENT_OFFSET;
			attrs = parseAttrs(rawAttrs, lineNo, blockStart, state.diagnostics);
		}
	}

	const h = scanHops(headText, ARROWS);
	if (!h) {
		return;
	}
	const lineSpan = spanAt(lineNo, 1, line.length);
	const nodeSnapshot = state.nodes.map((node) => ({ ...node }));
	const edgeSnapshot = state.edges.slice();
	const keySnapshot = new Map(state.nodeByKey);
	const usedIdSnapshot = new Set(state.usedIds);
	const restoreStatement = (): void => {
		state.nodes = nodeSnapshot.map((node) => ({ ...node }));
		state.edges = edgeSnapshot.slice();
		state.nodeByKey = keySnapshot;
		state.usedIds = usedIdSnapshot;
	};
	if (hasEmptyListItem(h.first)) {
		state.diagnostics.push({
			code: 'expected-node-name',
			message: 'edge needs both ends',
			severity: 'error',
			span: lineSpan,
		});
		return;
	}
	let sources = endpointNodes(state, h.first, 0, lineNo, inGroup, lineSpan);
	for (const hop of h.hops) {
		if (hasEmptyListItem(hop.segment)) {
			state.diagnostics.push({
				code: 'expected-node-name',
				message: 'edge needs both ends',
				severity: 'error',
				span: lineSpan,
			});
			restoreStatement();
			return;
		}
		const targets = endpointNodes(
			state,
			hop.segment,
			hop.start,
			lineNo,
			inGroup,
			lineSpan
		);
		if (sources.length === 0 || targets.length === 0) {
			state.diagnostics.push({
				code: 'expected-node-name',
				message: 'edge needs both ends',
				severity: 'error',
				span: lineSpan,
			});
			restoreStatement();
			return;
		}
		const back = isBack(hop.token);
		const dashed = isDotted(hop.token);
		const bidirectional = isBidirectional(hop.token);
		for (const a of sources) {
			for (const b of targets) {
				if (a === b) {
					state.diagnostics.push({
						code: 'self-edge',
						message: 'self-edges are not drawn',
						severity: 'error',
						span: lineSpan,
					});
					continue;
				}
				const edge: Edge = {
					from: back ? b : a,
					span: lineSpan,
					to: back ? a : b,
				};
				if (labelPart !== undefined) {
					edge.label = labelPart;
				}
				if (dashed) {
					edge.dashed = true;
				}
				if (bidirectional) {
					edge.bidirectional = true;
				}
				if (attrs.color) {
					edge.color = attrs.color;
				}
				if (attrs.flow) {
					edge.flow = true;
				}
				if (attrs.icon) {
					edge.icon = attrs.icon;
				}
				if (attrs.link) {
					edge.link = attrs.link;
				}
				assignMetrics(edge, attrs);
				if (attrs.head) {
					edge.head = attrs.head;
				}
				if (attrs.invisible) {
					edge.invisible = true;
				}
				if (back) {
					edge.back = true;
				}
				state.edges.push(edge);
			}
		}
		sources = targets;
	}
}

/** Return true when a comma-separated endpoint contains an empty item. */
function hasEmptyListItem(source: string): boolean {
	return splitListOffsets(source).some(({ item }) => item.trim().length === 0);
}

/**
 * Resolve the nodes named by one comma-separated edge segment, auto-declaring
 * any node first seen here with a slugified id and the statement span.
 */
function endpointNodes(
	state: GraphState,
	segment: string,
	offset: number,
	lineNo: number,
	inGroup: string | undefined,
	span: Span
): string[] {
	const out: string[] = [];
	for (const { item, offset: itemOffset } of splitListOffsets(segment)) {
		const text = item.trim();
		if (!text) {
			continue;
		}
		// Use the raw item so `rest` keeps any leading whitespace,
		// matching the node-statement convention of `rest.length + 2`
		// for the first character after `[`.
		const { attrs, rest } = splitNodeAttrs(state.family, item);
		if (attrs === null) {
			const { id, name } = parseName(text);
			if (!name) {
				continue;
			}
			// A declared group name used as an edge endpoint resolves to
			// the group id, matching node auto-declaration reserves.
			const groupId = state.groupByKey.get(name.toLowerCase());
			if (groupId !== undefined) {
				out.push(groupId);
				continue;
			}
			out.push(getOrCreateNode(state, name, {}, id, span, inGroup));
		} else {
			const a = parseAttrs(
				attrs,
				lineNo,
				offset + itemOffset + rest.length + 2,
				state.diagnostics
			);
			const { id, name } = parseName(rest.trim());
			if (!name) {
				continue;
			}
			out.push(getOrCreateNode(state, name, a, id, span, inGroup));
		}
	}
	return out;
}

/** Get-or-create a group by label; nested groups record their parent. */
function getOrCreateGroup(
	state: GraphState,
	label: string,
	parent: string | undefined,
	attrs: Attrs,
	span: Span
): string {
	const key = label.toLowerCase();
	const existing = state.groups.find((g) => g.label.toLowerCase() === key);
	if (existing) {
		return existing.id;
	}
	const id = uniqueId(slugify(label), state.usedIds);
	const group: Group = { id, label, span };
	if (attrs.color) {
		group.color = attrs.color;
	}
	if (attrs.icon) {
		group.icon = attrs.icon;
	}
	if (parent) {
		group.parent = parent;
	}
	state.groups.push(group);
	state.groupByKey.set(key, id);
	return id;
}

/**
 * Get-or-create a node by name (with optional explicit id), merging
 * attributes on redeclaration: earlier attributes are preserved, new ones
 * fill gaps, and the later label wins.
 */
function getOrCreateNode(
	state: GraphState,
	name: string,
	attrs: Attrs,
	id: string | undefined,
	span: Span,
	group?: string
): string {
	const keys = new Set<string>(
		[
			(id ?? name).toLowerCase(),
			name.toLowerCase(),
			attrs.label?.toLowerCase() ?? '',
		].filter(Boolean)
	);
	let existing: string | undefined;
	for (const k of keys) {
		const hit = state.nodeByKey.get(k);
		if (hit !== undefined) {
			existing = hit;
			break;
		}
	}
	if (existing) {
		const node = state.nodes.find((n) => n.id === existing);
		if (node) {
			if (group && !node.group) {
				node.group = group;
			}
			// Merge: earlier attributes are preserved, new ones fill gaps,
			// and the later label wins.
			if (node.icon === undefined && attrs.icon !== undefined) {
				node.icon = attrs.icon;
			}
			if (node.shape === undefined && attrs.shape !== undefined) {
				node.shape = attrs.shape;
			}
			if (node.color === undefined && attrs.color !== undefined) {
				node.color = attrs.color;
			}
			if (node.fill === undefined && attrs.fill !== undefined) {
				node.fill = attrs.fill;
			}
			if (node.corner === undefined && attrs.corner !== undefined) {
				node.corner = attrs.corner;
			}
			if (node.labelColor === undefined && attrs.labelColor !== undefined) {
				node.labelColor = attrs.labelColor;
			}
			if (attrs.shadow) {
				node.shadow = true;
			}
			if (node.link === undefined && attrs.link !== undefined) {
				node.link = attrs.link;
			}
			assignMetrics(node, attrs, true);
			node.label = attrs.label ?? name;
		}
		return existing;
	}
	const nid = uniqueId(id || slugify(name), state.usedIds);
	const node: Node = { id: nid, label: attrs.label ?? name, span };
	if (group) {
		node.group = group;
	}
	if (attrs.icon) {
		node.icon = attrs.icon;
	}
	if (attrs.shape) {
		node.shape = attrs.shape;
	}
	if (attrs.color) {
		node.color = attrs.color;
	}
	if (attrs.fill) {
		node.fill = attrs.fill;
	}
	if (attrs.corner) {
		node.corner = attrs.corner;
	}
	if (attrs.labelColor) {
		node.labelColor = attrs.labelColor;
	}
	if (attrs.shadow) {
		node.shadow = true;
	}
	if (attrs.link) {
		node.link = attrs.link;
	}
	assignMetrics(node, attrs);
	state.nodes.push(node);
	for (const k of keys) {
		state.nodeByKey.set(k, nid);
	}
	return nid;
}

/** Parse an optional `id = Label` prefix off a name token. */
function parseName(text: string): { id?: string; name: string } {
	const i = findEquals(text);
	if (i === -1) {
		return { name: unquote(text) };
	}
	const key = text.slice(0, i).trim();
	const value = unquote(text.slice(i + 1));
	if (key.length === 0 || value.length === 0) {
		return { name: '' };
	}
	return /^[A-Za-z0-9_-]+$/.test(key)
		? { id: key.toLowerCase(), name: value }
		: { name: '' };
}

function findEquals(source: string): number {
	for (let i = 0; i < source.length; i += 1) {
		if (source[i] === '=') {
			return i;
		}
	}
	return -1;
}

/** Split a comma list into trimmed non-empty items (quote/bracket aware). */
function splitList(source: string): string[] {
	return splitOn(source, ',')
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

/** Split a `key: value` item on the first `:` outside quotes/brackets. */
function findColon(source: string): { key: string; value: string } | null {
	const i = findToken(source, ':');
	if (i === -1) {
		return null;
	}
	return { key: source.slice(0, i).trim(), value: source.slice(i + 1).trim() };
}
