/**
 * The Kiyora DSL parser: turns Kira source text into a typed `Diagram` AST
 * plus a list of diagnostics with full source spans.
 *
 * Tolerant contract (ADR-0001): `parse` never throws and never returns null.
 * An `error`-severity diagnostic means that statement was dropped; a
 * `warning` means it parsed with a caveat. Parsing continues past malformed
 * statements, and unclosed blocks are reported at end of input.
 *
 * Module layout: AST types live in `./types`, the vocabulary (shapes, colors,
 * aliases, resolution helpers) in `./vocab`, quote/bracket-aware scanning in
 * `./scan`, attribute-block parsing in `./attributes`, and the graph-family
 * statement parser in `./graph`. Scanner internals are not exported; this
 * entry point is the package's public surface.
 */

import { parseClass } from './class';
import { parseGraph } from './graph';
import { parseMindmap } from './mindmap';
import { stripComment } from './scan';
import { parseSequence } from './sequence';
import type { ParseResult } from './types';

export { parseClass } from './class';
export { parseMindmap } from './mindmap';
export { parseSequence } from './sequence';
export type {
	Activation,
	Actor,
	ClassDiagram,
	Color,
	Corner,
	Diagnostic,
	DiagnosticCode,
	Diagram,
	Edge,
	Entity,
	EntityField,
	Fill,
	GraphDiagram,
	Group,
	LegendEntry,
	Message,
	MindMapBranch,
	MindMapDiagram,
	Node,
	NumericAttrs,
	ParseResult,
	Position,
	Relation,
	SeqBlock,
	SeqBlockKind,
	SeqNote,
	SequenceDiagram,
	Span,
} from './types';
export type { Direction, Family, Frame, Head, Shape } from './vocab';
/** Canonical shape names, aliases, palette colors, style tokens, and resolution helpers. */
export {
	ARROWS,
	CARDINALITY,
	CHART_KINDS,
	CLASS_ARROWS,
	COLOR_ALIASES,
	COLORS,
	CORNERS,
	CROWS,
	DIRECTIONS,
	FAMILIES,
	FILLS,
	FRAMES,
	HEADS,
	NATIVE_REFUSED_FAMILIES,
	resolveColor,
	resolveCorner,
	resolveFill,
	resolveFrame,
	resolveHead,
	resolveShape,
	SHAPE_ALIASES,
	SHAPES,
	STANDALONE_FAMILIES,
	slugify,
	UML_RELATIONS,
	UNSUPPORTED_GRAPH_FAMILIES,
	uniqueId,
	unsupportedFamilyWord,
} from './vocab';

/**
 * Parse Kiyora DSL source text into a `Diagram` plus diagnostics.
 *
 * Tolerant contract: never throws, never returns null. Every problem is
 * reported as a diagnostic with a source span, and parsing continues past
 * malformed statements.
 *
 * Supports the graph family (architecture, flowchart, bpmn, orgchart,
 * statemachine) and sequence family.
 */
export function parse(source: string): ParseResult {
	const lines = source.split('\n');
	for (const raw of lines) {
		const line = stripComment(raw).trim();
		if (!line) {
			continue;
		}
		const lower = line.toLowerCase();
		if (lower === 'sequence') {
			return parseSequence(source);
		}
		if (lower === 'mindmap') {
			return parseMindmap(source);
		}
		if (lower === 'class' || lower === 'erd' || lower === 'uml') {
			return parseClass(source);
		}
		if (/^(title\b|colormode\b)/i.test(line)) {
			continue;
		}
		break;
	}
	return parseGraph(source);
}
