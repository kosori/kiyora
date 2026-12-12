/**
 * The Kiyora DSL parser contract: Diagram AST, diagnostics, and spans.
 *
 * `parse` never throws and never returns null. Problems are reported as
 * diagnostics: an `error` means that statement was dropped, a `warning`
 * means it parsed with a caveat.
 */

/** A 1-based `{ line, column }` position within Kira source text. */
export type Position = {
	column: number;
	line: number;
};

/** A source range, 1-based inclusive start and end positions. */
export type Span = {
	end: Position;
	start: Position;
};

/** Machine-readable diagnostic codes emitted by the v1 parser. */
export type DiagnosticCode =
	| 'attribute-ignored'
	| 'expected-colon'
	| 'expected-node-name'
	| 'unclosed-block'
	| 'unknown-attribute'
	| 'unknown-color'
	| 'unknown-shape'
	| 'unmatched-block'
	| 'unsupported-family'
	| 'self-edge';

/** A reported problem with Kiyora DSL source. */
export type Diagnostic = {
	code: DiagnosticCode;
	message: string;
	severity: 'error' | 'warning';
	span: Span;
};

/** One of the 9 v1 palette color tokens (plus `grey`/`purple` aliases). */
export type Color =
	| 'blue'
	| 'green'
	| 'red'
	| 'orange'
	| 'violet'
	| 'teal'
	| 'pink'
	| 'yellow'
	| 'gray';

/** Fill styles: the default fill a node gets without an explicit fill. */
export type Fill = 'pastel' | 'bold' | 'outline';

/** Corner styles. */
export type Corner = 'sharp' | 'rounded';

/** A node inside a graph-family Diagram. */
export type Node = {
	color?: Color;
	corner?: Corner;
	fill?: Fill;
	group?: string;
	icon?: string;
	id: string;
	label: string;
	labelColor?: Color;
	link?: string;
	score?: number;
	shadow?: boolean;
	shape?: string;
	span: Span;
	value?: number;
	width?: number;
};

/** A group of nodes inside a graph-family Diagram. */
export type Group = {
	color?: Color;
	frame?: string;
	icon?: string;
	id: string;
	label: string;
	parent?: string;
	span: Span;
};

/** A directed connection between two nodes inside a graph-family Diagram. */
export type Edge = {
	back?: boolean;
	bidirectional?: boolean;
	color?: Color;
	dashed?: boolean;
	flow?: boolean;
	from: string;
	head?: string;
	icon?: string;
	invisible?: boolean;
	label?: string;
	link?: string;
	score?: number;
	span: Span;
	to: string;
	value?: number;
	width?: number;
};

/** Numeric styling metrics shared by nodes, edges, and attribute blocks. */
export type NumericAttrs = {
	score?: number;
	value?: number;
	width?: number;
};

/** A legend entry: a swatch meaning pair declared with `legend { … }`. */
export type LegendEntry = {
	label: string;
	swatch: string;
};

/** A graph-family diagram: nodes, edges, groups, and diagram-level settings. */
export type GraphDiagram = {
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
	/** A `spine:` chain, held as node ids in chain order: a layout-only alignment constraint, drawn with no connectors of its own. */
	spine?: string[];
	swimlanes?: boolean;
	title: string;
	/** Sub-variant of the graph family: `orgchart` and `statemachine` (reference semantics). */
	variant?: 'orgchart' | 'statemachine';
};

/** A participant in a sequence diagram. */
export type Actor = {
	id: string;
	label: string;
	span: Span;
};

/** A communication between actors in a sequence diagram. */
export type Message = {
	bidirectional?: boolean;
	dashed?: boolean;
	from: string;
	label?: string;
	span: Span;
	to: string;
};

/** One `activate`/`deactivate` of an actor, at the row count when it was read. */
export type Activation = {
	actor: string;
	index: number;
	kind: 'activate' | 'deactivate';
	span: Span;
};

/** The fragment kinds a sequence block may open. */
export type SeqBlockKind = 'alt' | 'break' | 'loop' | 'opt' | 'par';

/** One flat branch record of a sequence block, closed at its `endRow`. */
export type SeqBlock = {
	depth: number;
	endRow: number;
	kind: SeqBlockKind;
	label?: string;
	sep?: 'else' | 'and';
	span: Span;
	startRow: number;
};

/** A `note left/right of …` or `note over …` annotation at its row count. */
export type SeqNote = {
	actors: string[];
	index: number;
	placement: 'left' | 'right' | 'over';
	span: Span;
	text: string;
};

/** A sequence-family diagram: actors, messages, and title. */
export type SequenceDiagram = {
	activations?: Activation[];
	actors: Actor[];
	blocks?: SeqBlock[];
	kind: 'sequence';
	messages: Message[];
	notes?: SeqNote[];
	title: string;
};

/** A field or method inside an ERD/class entity. */
export type EntityField = {
	key?: 'pk' | 'fk';
	name: string;
	type?: string;
	visibility?: 'public' | 'private' | 'protected' | 'package';
};

/** An entity or class in a class-family diagram. */
export type Entity = {
	color?: Color;
	fields?: EntityField[];
	group?: string;
	id: string;
	label: string;
	methods?: EntityField[];
	span: Span;
};

/** A relationship between two entities. */
export type Relation = {
	cardinality?: string;
	dashed?: boolean;
	from: string;
	fromCard?: string;
	identifying?: boolean;
	kind?: string;
	label?: string;
	span: Span;
	to: string;
	toCard?: string;
};

/** A class-family diagram (ERD or UML class). */
export type ClassDiagram = {
	direction?: 'right' | 'down' | 'left' | 'up';
	entities: Entity[];
	groups: Group[];
	kind: 'class';
	relations: Relation[];
	title: string;
};

/** A node branch in a mindmap. */
export type MindMapBranch = {
	children: MindMapBranch[];
	color?: Color;
	fill?: Fill;
	id: string;
	label: string;
	span: Span;
};

/** A mindmap diagram tree. */
export type MindMapDiagram = {
	kind: 'mindmap';
	root: MindMapBranch;
	title: string;
};

/** Every Diagram is discriminated by `kind`. */
export type Diagram =
	| ClassDiagram
	| GraphDiagram
	| SequenceDiagram
	| MindMapDiagram;

/** The result of parsing Kira source: a best-effort Diagram plus diagnostics. */
export type ParseResult = {
	diagnostics: Diagnostic[];
	diagram: Diagram;
};
