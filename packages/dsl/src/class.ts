import { parseAttrs } from './attributes';
import {
	findConnector,
	findToken,
	spanAt,
	splitOn,
	splitTrailingAttrs,
	stripComment,
	unquote,
} from './scan';
import type {
	ClassDiagram,
	Diagnostic,
	Entity,
	EntityField,
	Group,
	ParseResult,
	Relation,
	Span,
} from './types';
import {
	CARDINALITY,
	CLASS_ARROWS,
	CROWS,
	slugify,
	UML_RELATIONS,
	uniqueId,
} from './vocab';

function parseName(text: string): { id?: string; name: string } {
	const i = findToken(text, '=');
	if (i === -1) {
		return { name: unquote(text) };
	}
	const left = text.slice(0, i).trim();
	const right = text.slice(i + 1).trim();
	return {
		id: left,
		name: unquote(right),
	};
}

type ClassState = {
	currentEntity: Entity | null;
	diagnostics: Diagnostic[];
	entities: Entity[];
	entityByKey: Map<string, string>;
	groupByKey: Map<string, string>;
	groupStack: string[];
	groups: Group[];
	relations: Relation[];
	usedIds: Set<string>;
};

function getOrCreateGroup(
	state: ClassState,
	label: string,
	attrs: { label?: string; color?: string; frame?: string },
	parent?: string,
	span?: Span
): string {
	const key = label.toLowerCase();
	const existing = state.groupByKey.get(key);
	if (existing) {
		return existing;
	}
	const id = uniqueId(slugify(label), state.usedIds);
	const group: Group = {
		id,
		label: attrs.label || label,
		span: span || {
			end: { column: 1, line: 1 },
			start: { column: 1, line: 1 },
		},
	};
	if (attrs.color) {
		group.color = attrs.color as never;
	}
	if (attrs.frame) {
		group.frame = attrs.frame;
	}
	if (parent && parent !== id) {
		group.parent = parent;
	}
	state.groups.push(group);
	state.groupByKey.set(key, id);
	return id;
}

/**
 * The crowfoot card word a coarse cardinality side names: `1` is exactly
 * one, and `N`/`M` are swallowed into one-or-many — the `||--|{` glyphs,
 * never the zero-or-more `o{` ones.
 */
function cardWord(side: string): string {
	return side === '1' ? 'one' : 'one-or-many';
}

/**
 * Find a coarse cardinality token (`X:Y`, each side `1`, `N` or `M`, any
 * case) among a line's whitespace tokens, past the first token so a from-name
 * precedes it. Returns the token's offset, its length, and both sides
 * canonicalised uppercase, or `null`. Finer spellings (`0..1`, `1..*`) are
 * deliberately not matched: upstream refuses them too.
 */
function cardinalityToken(
	line: string
): { index: number; length: number; x: string; y: string } | null {
	for (const match of line.matchAll(/\S+/g)) {
		const sides = /^([1NM]):([1NM])$/i.exec(match[0] ?? '');
		const index = match.index ?? 0;
		if (sides && index > 0) {
			return {
				index,
				length: (match[0] ?? '').length,
				x: (sides[1] ?? '').toUpperCase(),
				y: (sides[2] ?? '').toUpperCase(),
			};
		}
	}
	return null;
}

function lookupEntity(state: ClassState, name: string): string | null {
	const direct = state.entityByKey.get(name.toLowerCase());
	if (direct) {
		return direct;
	}
	const dot = name.lastIndexOf('.');
	if (dot > 0) {
		return (
			state.entityByKey.get(name.slice(0, dot).trim().toLowerCase()) ?? null
		);
	}
	return null;
}

export function parseClass(source: string): ParseResult {
	const state: ClassState = {
		currentEntity: null,
		diagnostics: [],
		entities: [],
		entityByKey: new Map(),
		groupByKey: new Map(),
		groupStack: [],
		groups: [],
		relations: [],
		usedIds: new Set(),
	};
	let title = '';
	let direction: ClassDiagram['direction'];
	// The family the first significant line names, for directive warnings that
	// name it upstream (`font-size: isn't supported in erd diagrams; ignored`).
	const firstWord = source
		.split('\n')
		.map((one) => stripComment(one).trim().toLowerCase())
		.find((one) => one !== '')
		?.split(/\s+/)[0];
	const fam =
		firstWord === 'erd' || firstWord === 'class' || firstWord === 'uml'
			? firstWord
			: 'class';

	const lines = source.split('\n');
	for (const [lineIndex, raw] of lines.entries()) {
		const rawLine = stripComment(raw).trim();
		if (!rawLine) {
			continue;
		}

		const lineNo = lineIndex + 1;
		const lineSpan = spanAt(lineNo, 1, rawLine.length);

		if (['class', 'erd', 'uml'].includes(rawLine.toLowerCase())) {
			continue;
		}

		// Diagram-level directives upstream honours only in the graph family:
		// consumed here with the warning upstream gives, before any entity or
		// relation reading can mistake them for one. `fit:` is warn-drop only
		// (its layout is deferred), in both its spellings, as in graph.
		const unsupportedKeyed = /^(font-size|spine)\s*:/i.exec(rawLine);
		if (unsupportedKeyed) {
			state.diagnostics.push({
				code: 'attribute-ignored',
				message: `${(unsupportedKeyed[1] ?? '').toLowerCase()}: isn't supported in ${fam} diagrams; ignored`,
				severity: 'warning',
				span: lineSpan,
			});
			continue;
		}
		if (/^fit\s*:\s*(.+)$/i.test(rawLine) || /^fit\s+(\S.*)$/i.test(rawLine)) {
			state.diagnostics.push({
				code: 'attribute-ignored',
				message: "fit isn't drawn yet",
				severity: 'warning',
				span: lineSpan,
			});
			continue;
		}

		// A close line wearing `[attrs]` still closes: upstream accepts it and
		// applies no colour, and the attrs are silently ignored here too.
		if (state.currentEntity && /^\}\s*(\[.*\])?\s*$/.test(rawLine)) {
			state.currentEntity = null;
			continue;
		}

		if (state.currentEntity) {
			const trimmed = rawLine.replace(/,$/, '').trim();
			if (/^-{2,}$/.test(trimmed)) {
				state.currentEntity.methods ??= [];
				continue;
			}

			const vis = /^([+\-#~])\s*(.+)$/.exec(trimmed);
			const visibilitySymbol = vis ? vis[1] : undefined;
			const restOfLine = vis ? vis[2] || '' : trimmed;
			const visibility: EntityField['visibility'] =
				visibilitySymbol === '+'
					? 'public'
					: visibilitySymbol === '-'
						? 'private'
						: visibilitySymbol === '#'
							? 'protected'
							: visibilitySymbol === '~'
								? 'package'
								: undefined;

			const parts = splitOn(restOfLine, ' ')
				.map((token) => token.trim())
				.filter(Boolean);
			if (parts.length === 0) {
				continue;
			}

			const name = unquote(parts[0] || '');
			let type: string | undefined;
			let key: EntityField['key'];

			for (const token of parts.slice(1)) {
				const normalizedToken = token.toLowerCase();
				if (normalizedToken === 'pk' || normalizedToken === 'fk') {
					key = normalizedToken as 'pk' | 'fk';
				} else if (type) {
					state.diagnostics.push({
						code: 'unknown-attribute',
						message: `extra field token "${token}"`,
						severity: 'warning',
						span: lineSpan,
					});
				} else {
					type = token;
				}
			}

			const field: EntityField = { key, name, type, visibility };
			if (state.currentEntity.methods === undefined) {
				if (state.currentEntity.fields === undefined) {
					state.currentEntity.fields = [];
				}
				state.currentEntity.fields.push(field);
			} else {
				state.currentEntity.methods.push(field);
			}
			continue;
		}

		const titleWord = /^title\s+(\S.*)$/i.exec(rawLine);
		if (titleWord) {
			if (title) {
				state.diagnostics.push({
					code: 'attribute-ignored',
					message: 'duplicate title ignored',
					severity: 'warning',
					span: lineSpan,
				});
			} else {
				title = unquote(titleWord[1]?.trim() ?? '');
			}
			continue;
		}
		const keyedTitle = /^title\s*:\s*(.+)$/i.exec(rawLine);
		if (keyedTitle) {
			if (title) {
				state.diagnostics.push({
					code: 'attribute-ignored',
					message: 'duplicate title ignored',
					severity: 'warning',
					span: lineSpan,
				});
			} else {
				title = unquote(keyedTitle[1]?.trim() ?? '');
			}
			continue;
		}

		const dirMatch = /^direction\s+(right|down|left|up)$/i.exec(rawLine);
		if (dirMatch) {
			direction = dirMatch[1]?.toLowerCase() as ClassDiagram['direction'];
			continue;
		}
		const dirKeyed = /^direction\s*:\s*(.+)$/i.exec(rawLine);
		if (dirKeyed) {
			const val = (dirKeyed[1] ?? '').trim();
			const v = val.toLowerCase();
			if (['down', 'left', 'right', 'up'].includes(v)) {
				direction = v as ClassDiagram['direction'];
			} else {
				state.diagnostics.push({
					code: 'unknown-attribute',
					message: `direction "${val}" is not supported (right, down, left, up)`,
					severity: 'warning',
					span: lineSpan,
				});
			}
			continue;
		}

		if (/^\}\s*(\[.*\])?\s*$/.test(rawLine)) {
			if (state.groupStack.length > 0) {
				state.groupStack.pop();
			} else {
				state.diagnostics.push({
					code: 'unmatched-block',
					message: 'unmatched }',
					severity: 'error',
					span: lineSpan,
				});
			}
			continue;
		}

		const groupMatch = /^group\b([^{]*)\{$/i.exec(rawLine);
		if (groupMatch) {
			const { attrs, rest } = splitTrailingAttrs(groupMatch[1]?.trim() || '');
			const groupAttrs = parseAttrs(attrs ?? '', lineNo, 1, state.diagnostics);
			const label = unquote(rest) || `Group ${state.groups.length + 1}`;
			state.groupStack.push(
				getOrCreateGroup(
					state,
					label,
					groupAttrs,
					state.groupStack.at(-1),
					lineSpan
				)
			);
			continue;
		}

		if (rawLine.endsWith('{') || /\{\s*\}$/.test(rawLine)) {
			const inline = /\{\s*\}$/.test(rawLine);
			const cleaned = rawLine.replace(/\{\s*\}?$/, '').trim();
			const noKeyword = cleaned.replace(/^(class|table|entity)\s+/i, '').trim();

			const { attrs, rest } = splitTrailingAttrs(noKeyword);
			const entityAttrs = parseAttrs(attrs ?? '', lineNo, 1, state.diagnostics);
			const { id, name } = parseName(rest);

			if (!name) {
				state.diagnostics.push({
					code: 'expected-node-name',
					message: 'table needs a name',
					severity: 'error',
					span: lineSpan,
				});
				continue;
			}

			const eid = uniqueId(id ?? slugify(name), state.usedIds);
			const entity: Entity = {
				id: eid,
				label: entityAttrs.label ?? name,
				span: lineSpan,
			};
			if (entityAttrs.color) {
				entity.color = entityAttrs.color as never;
			}
			if (state.groupStack.length > 0) {
				entity.group = state.groupStack.at(-1);
			}

			state.entities.push(entity);
			state.entityByKey.set((id ?? name).toLowerCase(), eid);
			state.entityByKey.set(name.toLowerCase(), eid);

			if (!inline) {
				state.currentEntity = entity;
			}
			continue;
		}

		const anchor = findConnector(rawLine, CLASS_ARROWS);

		const card = cardinalityToken(rawLine);
		if (card && (!anchor || card.index < anchor.index)) {
			const after = rawLine.slice(card.index + card.length).trim();
			if (after !== '') {
				const fromName = unquote(
					rawLine.slice(0, card.index).replace(/\s+/g, ' ').trim()
				);
				const colonIdx = findToken(after, ':');
				const toSegment = colonIdx === -1 ? after : after.slice(0, colonIdx);
				const toName = unquote(toSegment.replace(/\s+/g, ' ').trim());
				const labelPart =
					colonIdx === -1
						? undefined
						: unquote(after.slice(colonIdx + 1).trim()) || undefined;

				const fromId = lookupEntity(state, fromName);
				const toId = lookupEntity(state, toName);

				if (!(fromId && toId)) {
					state.diagnostics.push({
						code: 'expected-node-name',
						message: `relation references an undeclared table (${
							fromId ? toName : fromName
						})`,
						severity: 'error',
						span: lineSpan,
					});
					continue;
				}

				const relation: Relation = {
					cardinality: `${card.x}:${card.y}`,
					from: fromId,
					fromCard: cardWord(card.x),
					span: lineSpan,
					to: toId,
					toCard: cardWord(card.y),
				};
				if (labelPart) {
					relation.label = labelPart;
				}
				state.relations.push(relation);
				continue;
			}
		}

		if (anchor) {
			const colonIdx = findToken(rawLine, ':', anchor.index + 1);
			const headText = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
			let labelPart: string | undefined;
			if (colonIdx !== -1) {
				const after = rawLine.slice(colonIdx + 1).trim();
				labelPart = unquote(after) || undefined;
			}

			const connector = findConnector(headText, CLASS_ARROWS);
			if (connector) {
				const fromSegment = headText.slice(0, connector.index).trim();
				const toSegment = headText
					.slice(connector.index + connector.token.length)
					.trim();

				const fromName = unquote(fromSegment);
				const toName = unquote(toSegment);

				const fromId = lookupEntity(state, fromName);
				const toId = lookupEntity(state, toName);

				if (!(fromId && toId)) {
					state.diagnostics.push({
						code: 'expected-node-name',
						message: `relation references an undeclared table (${
							fromId ? toName : fromName
						})`,
						severity: 'error',
						span: lineSpan,
					});
					continue;
				}

				const { token } = connector;
				const crow = CROWS[token];
				const uml = UML_RELATIONS[token];
				const cardinality = CARDINALITY[token.toLowerCase()];
				const swap = uml?.swap ?? cardinality?.swap ?? false;

				const relation: Relation = {
					from: swap ? toId : fromId,
					span: lineSpan,
					to: swap ? fromId : toId,
				};

				if (cardinality) {
					relation.cardinality = cardinality.value;
				}
				if (crow) {
					relation.fromCard = crow.from;
					relation.toCard = crow.to;
					if (crow.identifying === false) {
						relation.identifying = false;
					}
				}
				if (uml) {
					relation.kind = uml.kind;
				}
				if (labelPart) {
					relation.label = labelPart;
				}
				if (token.includes('.') || token.includes('--')) {
					relation.dashed = true;
				}

				state.relations.push(relation);
				continue;
			}
		}

		state.diagnostics.push({
			code: 'expected-node-name',
			message: 'expected a table or relation',
			severity: 'error',
			span: lineSpan,
		});
	}

	if (state.currentEntity) {
		state.diagnostics.push({
			code: 'unclosed-block',
			message: 'unclosed table block',
			severity: 'warning',
			span: spanAt(lines.length, 1, 1),
		});
	}

	return {
		diagnostics: state.diagnostics,
		diagram: {
			direction,
			entities: state.entities,
			groups: state.groups,
			kind: 'class',
			relations: state.relations,
			title,
		},
	};
}
