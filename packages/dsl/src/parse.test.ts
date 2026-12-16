import { describe, expect, test } from 'vitest';

import {
	type Diagram,
	type GraphDiagram,
	type MindMapDiagram,
	parse,
} from './index';

function assertGraph(diagram: Diagram): asserts diagram is GraphDiagram {
	expect(diagram.kind).toBe('graph');
	if (diagram.kind !== 'graph') {
		throw new Error(`Expected graph diagram, got ${diagram.kind}`);
	}
}

function assertMindmap(diagram: Diagram): asserts diagram is MindMapDiagram {
	expect(diagram.kind).toBe('mindmap');
	if (diagram.kind !== 'mindmap') {
		throw new Error(`Expected mindmap diagram, got ${diagram.kind}`);
	}
}

describe('parse', () => {
	test('handles empty and whitespace-only input as an empty graph Diagram', () => {
		expect(parse('')).toEqual({
			diagnostics: [],
			diagram: {
				direction: 'right',
				edges: [],
				groups: [],
				kind: 'graph',
				nodes: [],
				title: '',
			},
		});
		expect(parse('  \n\t\n  ')).toEqual({
			diagnostics: [],
			diagram: {
				direction: 'right',
				edges: [],
				groups: [],
				kind: 'graph',
				nodes: [],
				title: '',
			},
		});
	});

	test('defaults bpmn to right while flowchart and orgchart default down', () => {
		const bpmn = parse('bpmn\nA -> B');
		assertGraph(bpmn.diagram);

		expect(bpmn.diagram.direction).toBe('right');
		expect(bpmn.diagram.nodes.map((node) => node.shape)).toEqual([
			'rectangle',
			'rectangle',
		]);

		for (const family of ['flowchart', 'orgchart']) {
			const result = parse(`${family}\nA -> B`);
			assertGraph(result.diagram);

			expect(result.diagram.direction).toBe('down');
			expect(result.diagram.nodes.map((node) => node.shape)).toEqual([
				'rectangle',
				'rectangle',
			]);
		}
	});

	test('drops a malformed edge and continues parsing later statements', () => {
		const result = parse('A ->\nB\nC -> D');
		assertGraph(result.diagram);

		expect(result.diagram.nodes.map((node) => node.id)).toEqual([
			'b',
			'c',
			'd',
		]);
		expect(result.diagram.edges).toEqual([
			{
				from: 'c',
				span: {
					end: { column: 6, line: 3 },
					start: { column: 1, line: 3 },
				},
				to: 'd',
			},
		]);
		expect(result.diagnostics).toMatchObject([
			{
				code: 'expected-node-name',
				severity: 'error',
				span: {
					end: { column: 4, line: 1 },
					start: { column: 1, line: 1 },
				},
			},
		]);
	});

	test('keeps the statements around a warning', () => {
		const result = parse('Before\nWarned [not-a-shape]\nAfter');
		assertGraph(result.diagram);

		expect(result.diagram.nodes.map((node) => node.id)).toEqual([
			'before',
			'warned',
			'after',
		]);
		expect(result.diagnostics).toMatchObject([
			{
				code: 'unknown-attribute',
				message: 'unknown attribute "not-a-shape"',
				severity: 'warning',
				span: { start: { line: 2 } },
			},
		]);
	});

	test('reports unclosed groups while retaining their partial content', () => {
		const result = parse('group Services {\nCache\n');
		assertGraph(result.diagram);

		expect(result.diagram.groups.map((group) => group.id)).toEqual([
			'services',
		]);
		expect(result.diagram.nodes.map((node) => node.id)).toEqual(['cache']);
		expect(result.diagnostics).toMatchObject([
			{
				code: 'unclosed-block',
				severity: 'error',
				span: {
					end: { column: 1, line: 3 },
					start: { column: 1, line: 3 },
				},
			},
		]);
	});

	test('drops an unclosed attribute statement and continues parsing', () => {
		const result = parse('Cache [red\nDatabase');
		assertGraph(result.diagram);

		expect(result.diagram.nodes.map((node) => node.id)).toEqual(['database']);
		expect(result.diagnostics[0]).toMatchObject({
			code: 'unclosed-block',
			severity: 'error',
		});
	});

	test('reports an unmatched closing block as an error and continues', () => {
		const result = parse('}\nCache');
		assertGraph(result.diagram);

		expect(result.diagram.nodes.map((node) => node.id)).toEqual(['cache']);
		expect(result.diagnostics[0]).toMatchObject({
			code: 'unmatched-block',
			severity: 'error',
		});
	});

	test('does not turn an empty explicit id into a node', () => {
		const result = parse('= Cache\nDatabase');
		assertGraph(result.diagram);

		expect(result.diagram.nodes.map((node) => node.id)).toEqual(['database']);
		expect(result.diagnostics[0]).toMatchObject({
			code: 'expected-node-name',
			severity: 'error',
		});
	});

	test('parses node statements with spans', () => {
		const result = parse('Cache [cylinder, red]\n');
		assertGraph(result.diagram);
		expect(result.diagram.nodes).toHaveLength(1);
		expect(result.diagram.nodes[0]?.id).toBe('cache');
		expect(result.diagram.nodes[0]?.label).toBe('Cache');
		expect(result.diagram.nodes[0]?.shape).toBe('cylinder');
		expect(result.diagram.nodes[0]?.color).toBe('red');
		expect(result.diagram.nodes[0]?.span).toEqual({
			end: { column: 21, line: 1 },
			start: { column: 1, line: 1 },
		});
		expect(result.diagnostics).toEqual([]);
	});

	test('adds the edge statement span to every produced edge', () => {
		const result = parse('A, B -> C\n');
		assertGraph(result.diagram);

		expect(result.diagram.edges).toHaveLength(2);
		expect(result.diagram.edges[0]?.span).toEqual({
			end: { column: 9, line: 1 },
			start: { column: 1, line: 1 },
		});
		expect(result.diagram.edges[1]?.span).toEqual({
			end: { column: 9, line: 1 },
			start: { column: 1, line: 1 },
		});
	});

	test('parses flow attributes on edges and attaches to AST', () => {
		const result = parse(
			'A -> B [flow]\nC -> D [flow: true]\nE -> F [flow: false]\n'
		);
		assertGraph(result.diagram);
		expect(result.diagnostics).toEqual([]);
		expect(result.diagram.edges).toHaveLength(3);
		expect(result.diagram.edges[0]?.flow).toBe(true);
		expect(result.diagram.edges[1]?.flow).toBe(true);
		expect(result.diagram.edges[2]?.flow).toBeUndefined();
	});

	test('uses a later explicit statement name as the redeclared node label', () => {
		const result = parse('Cache [red]\ncache = Cache Server\n');
		assertGraph(result.diagram);
		const [node] = result.diagram.nodes;

		expect(node?.label).toBe('Cache Server');
		expect(node?.color).toBe('red');
	});

	test('statemachine diagram defaults nodes without explicit shape to stadiums', () => {
		const result = parse(
			'statemachine\nStateA -> StateB\nExplicit [diamond]\nBoxed [rectangle]\n'
		);
		assertGraph(result.diagram);

		const stateA = result.diagram.nodes.find((n) => n.id === 'statea');
		const stateB = result.diagram.nodes.find((n) => n.id === 'stateb');
		const explicit = result.diagram.nodes.find((n) => n.id === 'explicit');
		const boxed = result.diagram.nodes.find((n) => n.id === 'boxed');

		expect(stateA?.shape).toBe('stadium');
		expect(stateA?.corner).toBeUndefined();

		expect(stateB?.shape).toBe('stadium');
		expect(stateB?.corner).toBeUndefined();

		expect(explicit?.shape).toBe('diamond');
		expect(explicit?.corner).toBeUndefined();

		expect(boxed?.shape).toBe('rectangle');
	});

	const findAsteriskNode = (diagram: GraphDiagram) =>
		diagram.nodes.find((n) => n.label === '[*]' || n.id === '[*]');

	test('statemachine diagram infers [*] with outgoing edges as start state', () => {
		const result = parse('statemachine\n[*] -> StateA\n');
		assertGraph(result.diagram);

		const startNode = findAsteriskNode(result.diagram);
		expect(startNode).toBeDefined();
		expect(startNode?.shape).toBe('circle');
		expect(startNode?.fill).toBe('bold');
		expect(startNode?.color).toBe('gray');
	});

	test('statemachine diagram infers [*] strictly as edge target as end state', () => {
		const result = parse('statemachine\nStateA -> [*]\n');
		assertGraph(result.diagram);

		const endNode = findAsteriskNode(result.diagram);
		expect(endNode).toBeDefined();
		expect(endNode?.shape).toBe('double-circle');
		expect(endNode?.fill).toBeUndefined();
		expect(endNode?.color).toBeUndefined();
	});

	test('statemachine diagram defaults isolated [*] without edges to start state', () => {
		const result = parse('statemachine\n[*]\n');
		assertGraph(result.diagram);

		const node = findAsteriskNode(result.diagram);
		expect(node).toBeDefined();
		expect(node?.shape).toBe('circle');
		expect(node?.fill).toBe('bold');
		expect(node?.color).toBe('gray');
	});

	test('statemachine diagram infers [*] with multiple incoming edges and no outgoing edges as end state', () => {
		const result = parse('statemachine\nStateA -> [*]\nStateB -> [*]\n');
		assertGraph(result.diagram);

		const endNode = findAsteriskNode(result.diagram);
		expect(endNode).toBeDefined();
		expect(endNode?.shape).toBe('double-circle');
		expect(endNode?.fill).toBeUndefined();
		expect(endNode?.color).toBeUndefined();
	});

	const assertSingleAsteriskState = (diagram: GraphDiagram) => {
		const asteriskNodes = diagram.nodes.filter(
			(n) => n.label === '[*]' || n.id === '[*]'
		);
		expect(asteriskNodes).toHaveLength(1);
		expect(asteriskNodes[0]?.shape).toBe('circle');
		expect(asteriskNodes[0]?.fill).toBe('bold');
		expect(asteriskNodes[0]?.color).toBe('gray');
	};

	test('statemachine diagram resolves multiple [*] references to a single node', () => {
		const { diagram } = parse('statemachine\n[*] -> Active\n[*] -> Standby\n');
		assertGraph(diagram);
		assertSingleAsteriskState(diagram);
	});

	test('statemachine diagram preserves single node deduplication when [*] appears as both source and target', () => {
		const { diagram } = parse('statemachine\n[*] -> Active\nActive -> [*]\n');
		assertGraph(diagram);
		assertSingleAsteriskState(diagram);
	});

	test('reports an unsupported family once and still parses the rest of the file', () => {
		for (const family of ['wireframe', 'infographic', 'chart']) {
			const result = parse(`${family}\nLater Node\nOther -> Last`);

			expect(result.diagnostics).toEqual([
				{
					code: 'unsupported-family',
					message: `unsupported family "${family}"`,
					severity: 'error',
					span: {
						end: { column: family.length, line: 1 },
						start: { column: 1, line: 1 },
					},
				},
			]);
			assertGraph(result.diagram);
			expect(result.diagram.nodes.map((node) => node.id)).toEqual([
				'later-node',
				'other',
				'last',
			]);
			expect(result.diagram.edges).toHaveLength(1);
		}
	});

	test('refuses an unsupported header with trailing args by first token, and still parses the rest as a graph', () => {
		const chart = parse('chart bar\nLater Node\nOther -> Last');

		expect(chart.diagnostics).toEqual([
			{
				code: 'unsupported-family',
				message: 'unsupported family "chart"',
				severity: 'error',
				span: {
					end: { column: 5, line: 1 },
					start: { column: 1, line: 1 },
				},
			},
		]);
		assertGraph(chart.diagram);
		expect(chart.diagram.nodes.map((node) => node.id)).toEqual([
			'later-node',
			'other',
			'last',
		]);
		expect(chart.diagram.edges).toHaveLength(1);

		const timeline = parse('timeline 2020\nLater Node\nOther -> Last');

		expect(timeline.diagnostics).toEqual([
			{
				code: 'unsupported-family',
				message: 'unsupported family "timeline"',
				severity: 'error',
				span: {
					end: { column: 8, line: 1 },
					start: { column: 1, line: 1 },
				},
			},
		]);
		assertGraph(timeline.diagram);
		expect(timeline.diagram.nodes.map((node) => node.id)).toEqual([
			'later-node',
			'other',
			'last',
		]);
		expect(timeline.diagram.edges).toHaveLength(1);
	});

	test('draws a capitalised native word and a refusal word in a declaration as graph nodes', () => {
		const capitalised = parse('Timeline\nA -> B');

		expect(capitalised.diagnostics).toEqual([]);
		assertGraph(capitalised.diagram);
		expect(capitalised.diagram.nodes.map((node) => node.id)).toEqual([
			'timeline',
			'a',
			'b',
		]);
		expect(capitalised.diagram.edges).toHaveLength(1);

		for (const source of [
			'timeline = X\ntimeline -> Y',
			'venn -> db',
			'chart = Revenue\nchart -> db',
		]) {
			const result = parse(source);

			expect(result.diagnostics).toEqual([]);
			assertGraph(result.diagram);
			expect(result.diagram.edges.length).toBeGreaterThan(0);
		}
	});

	test('parses empty sequence diagram with optional title', () => {
		const emptyResult = parse('sequence\n');
		expect(emptyResult).toEqual({
			diagnostics: [],
			diagram: {
				actors: [],
				kind: 'sequence',
				messages: [],
				title: '',
			},
		});

		const titledResult = parse('sequence\ntitle My Flow\n');
		expect(titledResult).toEqual({
			diagnostics: [],
			diagram: {
				actors: [],
				kind: 'sequence',
				messages: [],
				title: 'My Flow',
			},
		});

		const leadingTitleResult = parse('title My Flow\nsequence\n');
		expect(leadingTitleResult).toEqual({
			diagnostics: [],
			diagram: {
				actors: [],
				kind: 'sequence',
				messages: [],
				title: 'My Flow',
			},
		});
	});

	test('parses actors and messages in a sequence diagram', () => {
		const source = `sequence
title Auth Flow
actor Client
server = "Auth Server"
Client -> server: Login Request
server --> Client: Token
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		expect(result.diagram.kind).toBe('sequence');
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.title).toBe('Auth Flow');
			expect(result.diagram.actors).toEqual([
				{
					id: 'client',
					label: 'Client',
					span: {
						end: { column: 12, line: 3 },
						start: { column: 1, line: 3 },
					},
				},
				{
					id: 'server',
					label: 'Auth Server',
					span: {
						end: { column: 22, line: 4 },
						start: { column: 1, line: 4 },
					},
				},
			]);
			expect(result.diagram.messages).toEqual([
				{
					from: 'client',
					label: 'Login Request',
					span: {
						end: { column: 31, line: 5 },
						start: { column: 1, line: 5 },
					},
					to: 'server',
				},
				{
					dashed: true,
					from: 'server',
					label: 'Token',
					span: {
						end: { column: 24, line: 6 },
						start: { column: 1, line: 6 },
					},
					to: 'client',
				},
			]);
		}
	});

	test('auto-declares implicit actors from message endpoints', () => {
		const source = `sequence
A -> B: ping
B -> C
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(
				result.diagram.actors.map((a) => ({ id: a.id, label: a.label }))
			).toEqual([
				{ id: 'a', label: 'A' },
				{ id: 'b', label: 'B' },
				{ id: 'c', label: 'C' },
			]);
			expect(result.diagram.messages.length).toBe(2);
			expect(result.diagram.messages[0]).toMatchObject({
				from: 'a',
				label: 'ping',
				to: 'b',
			});
			expect(result.diagram.messages[1]).toMatchObject({
				from: 'b',
				to: 'c',
			});
			expect(result.diagram.messages[1]?.label).toBeUndefined();
		}
	});

	test('swaps reverse sequence arrows, marks bidirectional ones, and splits chained messages per hop', () => {
		const source = `sequence
A <- B: pull
A <-- B: reply
A <-> B: sync
A <--> B: sync2
A -> B -> C: multi
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual(['a', 'b', 'c']);
			expect(result.diagram.messages).toMatchObject([
				{ from: 'b', label: 'pull', to: 'a' },
				{ dashed: true, from: 'b', label: 'reply', to: 'a' },
				{ bidirectional: true, from: 'a', label: 'sync', to: 'b' },
				{ bidirectional: true, from: 'a', label: 'sync2', to: 'b' },
				{ from: 'a', label: 'multi', to: 'b' },
				{ from: 'b', label: 'multi', to: 'c' },
			]);
			expect(result.diagram.messages[0]?.bidirectional).toBeUndefined();
			expect(result.diagram.messages[4]?.bidirectional).toBeUndefined();
		}
	});

	test('keeps the first title in a graph and warns on the second, word and keyed alike', () => {
		const word = parse('title First\ntitle Second\nA');
		const keyed = parse('title First\ntitle: Second\nA');

		for (const result of [word, keyed]) {
			expect(result.diagram.kind).toBe('graph');
			if (result.diagram.kind === 'graph') {
				expect(result.diagram.title).toBe('First');
				expect(result.diagram.nodes.map((n) => n.label)).toEqual(['A']);
			}
			expect(result.diagnostics).toMatchObject([
				{
					code: 'attribute-ignored',
					message: 'duplicate title ignored',
					severity: 'warning',
				},
			]);
		}
	});

	test('keeps the first title in sequence, class and mindmap diagrams, warning on the second', () => {
		const sequence = parse('sequence\ntitle First\ntitle Second\nA -> B');
		const klass = parse('class\ntitle First\ntitle Second\ntable Users {\n}');
		const mindmap = parse('mindmap\ntitle First\ntitle Second\n- Root');

		for (const result of [sequence, klass, mindmap]) {
			expect(result.diagram.title).toBe('First');
			expect(result.diagnostics).toMatchObject([
				{
					code: 'attribute-ignored',
					message: 'duplicate title ignored',
					severity: 'warning',
				},
			]);
		}
	});

	test('reads the arrows directive in word and keyed form, warning on an unknown route', () => {
		const word = parse('arrows elbow\nA -> B');
		const keyed = parse('arrows: curved\nA -> B');
		const unknown = parse('arrows: wobbly\nA -> B');

		expect(word.diagram.kind).toBe('graph');
		if (word.diagram.kind === 'graph') {
			expect(word.diagram.arrows).toBe('elbow');
			expect(word.diagram.nodes.map((n) => n.label)).toEqual(['A', 'B']);
		}
		expect(word.diagnostics).toEqual([]);
		if (keyed.diagram.kind === 'graph') {
			expect(keyed.diagram.arrows).toBe('curved');
		}
		expect(keyed.diagnostics).toEqual([]);
		if (unknown.diagram.kind === 'graph') {
			expect(unknown.diagram.arrows).toBeUndefined();
		}
		expect(unknown.diagnostics).toMatchObject([
			{ code: 'unknown-attribute', severity: 'warning' },
		]);
	});

	test('reads the keyed font-size directive onto the graph, clamped with a warning out of range', () => {
		const keyed = parse('font-size: 28\nA -> B');
		const clamped = parse('font-size: 99\nA');
		const bogus = parse('font-size: big\nA');

		if (keyed.diagram.kind === 'graph') {
			expect(keyed.diagram.fontSize).toBe(28);
		}
		expect(keyed.diagnostics).toEqual([]);
		if (clamped.diagram.kind === 'graph') {
			expect(clamped.diagram.fontSize).toBe(40);
		}
		expect(clamped.diagnostics).toMatchObject([
			{
				code: 'attribute-ignored',
				message: 'font-size 99 is out of range 10..40; clamped to 40',
				severity: 'warning',
			},
		]);
		if (bogus.diagram.kind === 'graph') {
			expect(bogus.diagram.fontSize).toBeUndefined();
		}
		expect(bogus.diagnostics).toMatchObject([
			{
				code: 'unknown-attribute',
				message: 'font-size "big" is not a number',
				severity: 'warning',
			},
		]);
	});

	test('warn-drops the word forms of font-size, spine and fit, leaving no junk nodes', () => {
		const fontWord = parse('font-size 28\nA -> B');
		const fontAlpha = parse('fontsize 28\nA -> B');
		const spineWord = parse('spine A -> B\nA');
		const fitWord = parse('fit wide\nA');
		const fitKeyed = parse('fit: 16:9\nA');

		for (const result of [fontWord, fontAlpha]) {
			if (result.diagram.kind === 'graph') {
				expect(result.diagram.fontSize).toBeUndefined();
				expect(result.diagram.nodes.map((n) => n.label)).toEqual(['A', 'B']);
			}
			expect(result.diagnostics).toMatchObject([
				{
					code: 'attribute-ignored',
					message: 'font-size needs a colon; word form ignored',
					severity: 'warning',
				},
			]);
		}
		if (spineWord.diagram.kind === 'graph') {
			expect(spineWord.diagram.spine).toBeUndefined();
			expect(spineWord.diagram.nodes.map((n) => n.label)).toEqual(['A']);
			expect(spineWord.diagram.edges).toEqual([]);
		}
		expect(spineWord.diagnostics).toMatchObject([
			{
				code: 'attribute-ignored',
				message: 'spine needs a colon; word form ignored',
				severity: 'warning',
			},
		]);
		for (const result of [fitWord, fitKeyed]) {
			if (result.diagram.kind === 'graph') {
				expect(result.diagram.nodes.map((n) => n.label)).toEqual(['A']);
			}
			expect(result.diagnostics).toMatchObject([
				{
					code: 'attribute-ignored',
					message: "fit isn't drawn yet",
					severity: 'warning',
				},
			]);
		}
	});

	test('warns on a per-node font-size attribute as on any unknown attribute key', () => {
		const result = parse('A [font-size: 28]');

		expect(result.diagnostics).toMatchObject([
			{
				code: 'unknown-attribute',
				message: 'unknown attribute "font-size"',
				severity: 'warning',
			},
		]);
		if (result.diagram.kind === 'graph') {
			expect(result.diagram.fontSize).toBeUndefined();
		}
	});

	test('reads the keyed spine directive as node ids in chain order, declaring its nodes', () => {
		const result = parse('spine: A -> B -> C\nA -> B\nB -> C\nC -> D');
		const undeclared = parse('spine: A -> B\nC');

		if (result.diagram.kind === 'graph') {
			expect(result.diagram.spine).toEqual(['a', 'b', 'c']);
		}
		expect(result.diagnostics).toEqual([]);
		if (undeclared.diagram.kind === 'graph') {
			expect(undeclared.diagram.spine).toEqual(['a', 'b']);
			expect(undeclared.diagram.nodes.map((n) => n.id)).toEqual([
				'c',
				'a',
				'b',
			]);
		}
	});

	test('warns and consumes font-size in a mindmap instead of taking it as the central node', () => {
		const result = parse('mindmap\nfont-size: 28\nRoot\n- Branch');

		expect(result.diagnostics).toMatchObject([
			{
				code: 'attribute-ignored',
				message: "font-size: isn't supported in mindmap diagrams; ignored",
				severity: 'warning',
			},
		]);
		if (result.diagram.kind === 'mindmap') {
			expect(result.diagram.root.label).toBe('Root');
		}
	});

	test('gives duplicate mindmap labels distinct branch ids', () => {
		const result = parse('mindmap\nRoot\n- Same\n- Same\n  - Same');

		expect(result.diagram.kind).toBe('mindmap');
		if (result.diagram.kind === 'mindmap') {
			const ids: string[] = [];
			const walk = (branch: typeof result.diagram.root): void => {
				ids.push(branch.id);
				branch.children.forEach(walk);
			};
			walk(result.diagram.root);
			expect(new Set(ids).size).toBe(ids.length);
			expect(result.diagram.root.children.map((c) => c.label)).toEqual([
				'Same',
				'Same',
			]);
			expect(result.diagram.root.children[1]?.children[0]?.label).toBe('Same');
		}
	});

	test('ignores unhandled raw text without instantiating garbage actors', () => {
		const source = `sequence
actor Client
server = "Auth Server"
Client -> server: Login
random unhandled text
another rogue line
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual([
				'client',
				'server',
			]);
			expect(result.diagram.messages).toHaveLength(1);
			expect(result.diagram.messages[0]).toMatchObject({
				from: 'client',
				label: 'Login',
				to: 'server',
			});
		}
	});

	test('reports expected-node-name when actor statement has no name', () => {
		const source = `sequence
actor
actor Client
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([
			{
				code: 'expected-node-name',
				message: 'expected an actor name',
				severity: 'error',
				span: {
					end: { column: 5, line: 2 },
					start: { column: 1, line: 2 },
				},
			},
		]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual(['client']);
		}
	});

	test('keeps self-messages in the AST like any other message', () => {
		const source = `sequence
Alice -> Alice: self call
Alice -> Bob: ok
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		expect(result.diagram.kind).toBe('sequence');
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual(['alice', 'bob']);
			expect(result.diagram.messages).toMatchObject([
				{ from: 'alice', label: 'self call', to: 'alice' },
				{ from: 'alice', label: 'ok', to: 'bob' },
			]);
			expect(result.diagram.activations).toBeUndefined();
			expect(result.diagram.notes).toBeUndefined();
		}
	});

	test('records activations with the row count at each line, auto-declaring the actor', () => {
		const source = `sequence
Alice -> Bob: hello
activate Bob
Bob -> Alice: reply
deactivate Bob
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.activations).toMatchObject([
				{ actor: 'bob', index: 1, kind: 'activate' },
				{ actor: 'bob', index: 2, kind: 'deactivate' },
			]);
			expect(result.diagram.activations?.[0]?.span.start.line).toBe(3);
		}
	});

	test('warns on a deactivate with no activate, and still records it', () => {
		const result = parse('sequence\ndeactivate Bob\n');

		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				code: 'unmatched-block',
				message: 'deactivate without activate for "Bob"',
				severity: 'warning',
			}),
		]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual(['bob']);
			expect(result.diagram.activations).toMatchObject([
				{ actor: 'bob', index: 0, kind: 'deactivate' },
			]);
		}
	});

	test('records notes left, right and over, keeping colons in the text', () => {
		const source = `sequence
Alice -> Bob: hello
note right of Bob: at 10:30
note left of Alice: hi
note over Alice, Bob: both
note over Bob : solo
Bob -> Alice: reply
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.notes).toMatchObject([
				{ actors: ['bob'], index: 1, placement: 'right', text: 'at 10:30' },
				{ actors: ['alice'], index: 2, placement: 'left', text: 'hi' },
				{
					actors: ['alice', 'bob'],
					index: 3,
					placement: 'over',
					text: 'both',
				},
				{ actors: ['bob'], index: 4, placement: 'over', text: 'solo' },
			]);
		}
	});

	test('ignores a note line with no colon, declaring no junk actor', () => {
		const result = parse('sequence\nnote over Bob hi there\nAlice -> Carol: ok\n');

		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.notes).toBeUndefined();
			expect(result.diagram.actors.map((a) => a.id)).toEqual([
				'alice',
				'carol',
			]);
		}
	});

	test('records flat block branches with depth, row spans, labels and separators', () => {
		const source = `sequence
loop "Daily" {
Alice -> Bob: ping
}
alt Balance ok {
Alice -> Bob: approve
} else Balance low {
Bob -> Alice: reject
}
par Both {
Alice -> Bob: left
} and {
Bob -> Alice: right
}
loop Outer {
opt Inner {
Alice -> Bob: deep
}
}
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.blocks).toMatchObject([
				{ depth: 0, endRow: 1, kind: 'loop', label: 'Daily', startRow: 0 },
				{ depth: 0, endRow: 2, kind: 'alt', label: 'Balance ok', startRow: 1 },
				{
					depth: 0,
					endRow: 3,
					kind: 'alt',
					label: 'Balance low',
					sep: 'else',
					startRow: 2,
				},
				{ depth: 0, endRow: 4, kind: 'par', label: 'Both', startRow: 3 },
				{ depth: 0, endRow: 5, kind: 'par', sep: 'and', startRow: 4 },
				{ depth: 0, endRow: 6, kind: 'loop', label: 'Outer', startRow: 5 },
				{ depth: 1, endRow: 6, kind: 'opt', label: 'Inner', startRow: 5 },
			]);
			expect(result.diagram.blocks?.[0]?.span.start.line).toBe(2);
			expect(result.diagram.blocks?.[2]?.span.start.line).toBe(7);
			expect(result.diagram.blocks?.[6]?.span.start.line).toBe(16);
			expect(result.diagram.messages).toHaveLength(6);
		}
	});

	test('closes unclosed blocks at the last row, one error per open branch at its opening span', () => {
		const result = parse(
			'sequence\nloop Outer {\nopt Inner {\nAlice -> Bob: deep'
		);

		expect(result.diagnostics).toEqual([
			{
				code: 'unclosed-block',
				message: 'unclosed loop block',
				severity: 'error',
				span: expect.objectContaining({
					start: { column: 1, line: 2 },
				}),
			},
			{
				code: 'unclosed-block',
				message: 'unclosed opt block',
				severity: 'error',
				span: expect.objectContaining({
					start: { column: 1, line: 3 },
				}),
			},
		]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.blocks).toMatchObject([
				{ endRow: 1, kind: 'loop', startRow: 0 },
				{ endRow: 1, kind: 'opt', startRow: 0 },
			]);
		}
	});

	test('errors on a stray closing brace or separator and consumes the line', () => {
		const result = parse('sequence\n}\n} else {\nAlice -> Bob: hi');

		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				code: 'unmatched-block',
				message: 'unmatched closing block',
				severity: 'error',
			}),
			expect.objectContaining({
				code: 'unmatched-block',
				message: 'unmatched closing block',
				severity: 'error',
			}),
		]);
		expect(result.diagnostics.map((d) => d.span.start.line)).toEqual([2, 3]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.blocks).toBeUndefined();
			expect(result.diagram.messages).toHaveLength(1);
		}
	});

	test('warns on a braceless block opener, unless the line is a message from a participant named like a kind', () => {
		const result = parse(
			'sequence\nloop Daily\nloop -> Bob: hi\nAlice -> Bob: ok'
		);

		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				code: 'unmatched-block',
				message: '"loop Daily" opens no block',
				severity: 'warning',
			}),
		]);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.actors.map((a) => a.id)).toEqual([
				'loop',
				'bob',
				'alice',
			]);
			expect(result.diagram.messages).toMatchObject([
				{ from: 'loop', label: 'hi', to: 'bob' },
				{ from: 'alice', label: 'ok', to: 'bob' },
			]);
			expect(result.diagram.blocks).toBeUndefined();
		}
	});

	test('warns on a bare end, else or and, while an end named as a message end still parses', () => {
		const result = parse('sequence\nend\nelse\nand\nAlice -> end: x');

		expect(result.diagnostics.map((d) => d.message)).toEqual([
			'"end" without a block',
			'"else" without a block',
			'"and" without a block',
		]);
		expect(
			result.diagnostics.every(
				(d) => d.code === 'unmatched-block' && d.severity === 'warning'
			)
		).toBe(true);
		if (result.diagram.kind === 'sequence') {
			expect(result.diagram.messages).toMatchObject([
				{ from: 'alice', label: 'x', to: 'end' },
			]);
			expect(result.diagram.blocks).toBeUndefined();
		}
	});

	test('delegates mindmap keyword to parseMindmap and extracts title and central node', () => {
		const source = `mindmap
title: Product Roadmap
central: Core Platform
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		assertMindmap(result.diagram);
		expect(result.diagram.title).toBe('Product Roadmap');
		expect(result.diagram.root.label).toBe('Core Platform');
		expect(result.diagram.root.id).toBe('core-platform');
		expect(result.diagram.root.children).toEqual([]);
	});

	test('parses nested branches, bullet styles, and inline attributes', () => {
		const source = `mindmap
title: Project Structure
root: Root Node
- Frontend [blue, bold]
  - Web App
  - Mobile App [teal]
* Backend
  * API Gateway
    * Auth Service
`;
		const result = parse(source);
		expect(result.diagnostics).toEqual([]);
		assertMindmap(result.diagram);
		expect(result.diagram.title).toBe('Project Structure');
		expect(result.diagram.root.label).toBe('Root Node');
		expect(result.diagram.root.span).toEqual({
			end: { column: 16, line: 3 },
			start: { column: 7, line: 3 },
		});

		const [frontend, backend] = result.diagram.root.children;
		expect(frontend).toBeDefined();
		expect(backend).toBeDefined();

		expect(frontend?.label).toBe('Frontend');
		expect(frontend?.span).toEqual({
			end: { column: 11, line: 4 },
			start: { column: 3, line: 4 },
		});
		expect(frontend?.color).toBe('blue');
		expect(frontend?.fill).toBe('bold');
		expect(frontend?.children).toHaveLength(2);
		expect(frontend?.children[0]?.label).toBe('Web App');
		expect(frontend?.children[1]?.label).toBe('Mobile App');
		expect(frontend?.children[1]?.color).toBe('teal');

		expect(backend?.label).toBe('Backend');
		expect(backend?.children).toHaveLength(1);
		expect(backend?.children[0]?.label).toBe('API Gateway');
		expect(backend?.children[0]?.children).toHaveLength(1);
		expect(backend?.children[0]?.children[0]?.label).toBe('Auth Service');
	});

	test('infers central node from first bare line and falls back sensibly', () => {
		const bareFirst = `mindmap
Implicit Central
  - Child A
`;
		const res1 = parse(bareFirst);
		assertMindmap(res1.diagram);
		expect(res1.diagram.root.label).toBe('Implicit Central');
		expect(res1.diagram.root.children).toHaveLength(1);
		expect(res1.diagram.root.children[0]?.label).toBe('Child A');

		const emptyHeader = parse('mindmap');
		assertMindmap(emptyHeader.diagram);
		expect(emptyHeader.diagram.title).toBe('');
		expect(emptyHeader.diagram.root.label).toBe('Central');
		expect(emptyHeader.diagram.root.id).toBe('central');
		expect(emptyHeader.diagram.root.children).toEqual([]);
	});

	test('degrades gracefully on malformed mindmap input, empty bullets, comments, and unclosed attrs', () => {
		const malformed = `mindmap
title: "Resilient Mindmap"
// this is a comment
central: Root

- 
* [invalid-attr
- Valid Branch [green]
      - Far Indented Child
  - De-indented Sibling
`;
		const result = parse(malformed);
		assertMindmap(result.diagram);
		expect(result.diagram.title).toBe('Resilient Mindmap');
		expect(result.diagram.root.label).toBe('Root');
		expect(result.diagram.root.children.length).toBeGreaterThan(0);

		const validBranch = result.diagram.root.children.find(
			(child) => child.label === 'Valid Branch'
		);
		expect(validBranch).toBeDefined();
		expect(validBranch?.color).toBe('green');
		expect(validBranch?.children[0]?.label).toBe('Far Indented Child');
		expect(validBranch?.children[1]?.label).toBe('De-indented Sibling');
	});

	test('parses nodes with CSS named colors and hex color codes', () => {
		const result = parse(
			'Server [color: tomato]\nDatabase [color: "#00ffff"]\nClient [#00ff00]\n'
		);
		assertGraph(result.diagram);
		expect(result.diagnostics).toEqual([]);
		const server = result.diagram.nodes.find((n) => n.id === 'server');
		const db = result.diagram.nodes.find((n) => n.id === 'database');
		const client = result.diagram.nodes.find((n) => n.id === 'client');
		expect(server?.color).toBe('red');
		expect(db?.color).toBe('teal');
		expect(client?.color).toBe('green');
	});

	test('parses numeric width attribute on nodes and edges, stripping invalid chars', () => {
		const result = parse(
			'Box [width: 150]\n' +
				'Card [width: "200px"]\n' +
				'Banner [width: "80%"]\n' +
				'Invalid [width: "abc"]\n' +
				'Box -> Card [width: 4]\n' +
				'Card -> Banner [width: "6px"]\n'
		);
		assertGraph(result.diagram);
		expect(result.diagnostics).toEqual([]);

		const box = result.diagram.nodes.find((n) => n.id === 'box');
		const card = result.diagram.nodes.find((n) => n.id === 'card');
		const banner = result.diagram.nodes.find((n) => n.id === 'banner');
		const invalid = result.diagram.nodes.find((n) => n.id === 'invalid');

		expect(box?.width).toBe(150);
		expect(card?.width).toBe(200);
		expect(banner?.width).toBe(80);
		expect(invalid?.width).toBeUndefined();

		const edge1 = result.diagram.edges.find(
			(e) => e.from === 'box' && e.to === 'card'
		);
		const edge2 = result.diagram.edges.find(
			(e) => e.from === 'card' && e.to === 'banner'
		);

		expect(edge1?.width).toBe(4);
		expect(edge2?.width).toBe(6);
	});

	test('parses numeric value and score attributes on nodes and edges, stripping invalid chars', () => {
		const result = parse(
			'Box [score: 95]\n' +
				'Card [value: "100pts"]\n' +
				'Banner [score: "4.5", value: 10]\n' +
				'Invalid [score: "abc", value: "xyz"]\n' +
				'Box -> Card [value: 12]\n' +
				'Card -> Banner [score: 99]\n'
		);
		assertGraph(result.diagram);
		expect(result.diagnostics).toEqual([]);

		const box = result.diagram.nodes.find((n) => n.id === 'box');
		const card = result.diagram.nodes.find((n) => n.id === 'card');
		const banner = result.diagram.nodes.find((n) => n.id === 'banner');
		const invalid = result.diagram.nodes.find((n) => n.id === 'invalid');

		expect(box?.score).toBe(95);
		expect(card?.value).toBe(100);
		expect(banner?.score).toBe(4.5);
		expect(banner?.value).toBe(10);
		expect(invalid?.score).toBeUndefined();
		expect(invalid?.value).toBeUndefined();

		const edge1 = result.diagram.edges.find(
			(e) => e.from === 'box' && e.to === 'card'
		);
		const edge2 = result.diagram.edges.find(
			(e) => e.from === 'card' && e.to === 'banner'
		);

		expect(edge1?.value).toBe(12);
		expect(edge2?.score).toBe(99);
	});

	test('parses link and icon attributes on edges and preserves them in AST', () => {
		const result = parse(
			'A -> B [link: "https://example.com", icon: "cloud"]\n'
		);
		assertGraph(result.diagram);
		expect(result.diagnostics).toEqual([]);

		const edge = result.diagram.edges.find(
			(e) => e.from === 'a' && e.to === 'b'
		);
		expect(edge?.link).toBe('https://example.com');
		expect(edge?.icon).toBe('cloud');
	});
});
