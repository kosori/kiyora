/**
 * Sequence diagram statement parser.
 *
 * Line-oriented: blank lines and `//` comments are ignored.
 * The `sequence` header selects this parser. Directives such as `title`
 * configure diagram-level properties.
 */

import {
	findConnector,
	findToken,
	scanHops,
	spanAt,
	splitOn,
	stripComment,
	unquote,
} from './scan';
import type {
	Activation,
	Actor,
	Diagnostic,
	Message,
	ParseResult,
	SeqBlock,
	SeqBlockKind,
	SeqNote,
	Span,
} from './types';
import {
	ARROWS,
	isBack,
	isBidirectional,
	isDotted,
	slugify,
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

type SequenceState = {
	actorByKey: Map<string, string>;
	actors: Actor[];
	usedIds: Set<string>;
};

function getOrCreateActor(
	state: SequenceState,
	name: string,
	id: string | undefined,
	span: Span
): string {
	const key = (id ?? name).toLowerCase();
	const existing =
		state.actorByKey.get(key) ?? state.actorByKey.get(name.toLowerCase());
	if (existing) {
		const existingActor = state.actors.find((actor) => actor.id === existing);
		if (existingActor && id !== undefined) {
			existingActor.label = name;
		}
		return existing;
	}
	const aid = uniqueId(id || slugify(name), state.usedIds);
	state.actors.push({
		id: aid,
		label: name,
		span,
	});
	state.actorByKey.set(key, aid);
	state.actorByKey.set(name.toLowerCase(), aid);
	state.actorByKey.set(aid.toLowerCase(), aid);
	return aid;
}

/** Parse Kira source as a sequence-family diagram. */
export function parseSequence(source: string): ParseResult {
	const diagnostics: Diagnostic[] = [];
	const state: SequenceState = {
		actorByKey: new Map(),
		actors: [],
		usedIds: new Set(),
	};
	const activations: Activation[] = [];
	const blocks: SeqBlock[] = [];
	const blockStack: SeqBlock[] = [];
	const notes: SeqNote[] = [];
	const activationCounts = new Map<string, number>();
	let rowIndex = 0;
	const messages: Message[] = [];
	let title = '';

	const lines = source.split('\n');
	for (const [lineIndex, raw] of lines.entries()) {
		const rawLine = stripComment(raw).trim();
		if (!rawLine || rawLine.toLowerCase() === 'sequence') {
			continue;
		}

		const lineNo = lineIndex + 1;
		const lineSpan = spanAt(lineNo, 1, rawLine.length);

		const titleWord = /^title\s+(\S.*)$/i.exec(rawLine);
		if (titleWord) {
			if (title) {
				diagnostics.push({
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
				diagnostics.push({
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

		const separatorWord = /^\}\s*(else|and)\b\s*(.*?)\s*\{$/i.exec(rawLine);
		if (separatorWord) {
			const current = blockStack.at(-1);
			if (current === undefined) {
				diagnostics.push({
					code: 'unmatched-block',
					message: 'unmatched closing block',
					severity: 'error',
					span: lineSpan,
				});
			} else {
				current.endRow = rowIndex;
				blockStack.pop();
				const sepLabel = unquote(separatorWord[2]?.trim() ?? '');
				const record: SeqBlock = {
					depth: current.depth,
					endRow: rowIndex,
					kind: current.kind,
					...(sepLabel ? { label: sepLabel } : {}),
					sep: (separatorWord[1] ?? '').toLowerCase() as SeqBlock['sep'],
					span: lineSpan,
					startRow: rowIndex,
				};
				blocks.push(record);
				blockStack.push(record);
			}
			continue;
		}

		if (/^\}$/.test(rawLine)) {
			const current = blockStack.pop();
			if (current === undefined) {
				diagnostics.push({
					code: 'unmatched-block',
					message: 'unmatched closing block',
					severity: 'error',
					span: lineSpan,
				});
			} else {
				current.endRow = rowIndex;
			}
			continue;
		}

		const openWord = /^(loop|alt|opt|par|break)\b\s*(.*?)\s*\{$/i.exec(rawLine);
		if (openWord) {
			const cond = unquote(openWord[2]?.trim() ?? '');
			const record: SeqBlock = {
				depth: blockStack.length,
				endRow: rowIndex,
				kind: (openWord[1] ?? '').toLowerCase() as SeqBlockKind,
				...(cond ? { label: cond } : {}),
				span: lineSpan,
				startRow: rowIndex,
			};
			blocks.push(record);
			blockStack.push(record);
			continue;
		}

		if (
			/^(loop|alt|opt|par|break)\b/i.test(rawLine) &&
			findConnector(rawLine, ARROWS) === null
		) {
			diagnostics.push({
				code: 'unmatched-block',
				message: `"${rawLine}" opens no block`,
				severity: 'warning',
				span: lineSpan,
			});
			continue;
		}

		const bareWord = /^(end|else|and)$/i.exec(rawLine);
		if (bareWord) {
			diagnostics.push({
				code: 'unmatched-block',
				message: `"${(bareWord[1] ?? '').toLowerCase()}" without a block`,
				severity: 'warning',
				span: lineSpan,
			});
			continue;
		}

		const activationWord = /^(activate|deactivate)\s+(.+)$/i.exec(rawLine);
		if (activationWord) {
			const kind = (activationWord[1] ?? '').toLowerCase();
			const name = unquote(activationWord[2]?.trim() ?? '');
			if (name) {
				const actorId = getOrCreateActor(state, name, undefined, lineSpan);
				const count = activationCounts.get(actorId) ?? 0;
				if (kind === 'activate') {
					activationCounts.set(actorId, count + 1);
				} else if (count > 0) {
					activationCounts.set(actorId, count - 1);
				} else {
					diagnostics.push({
						code: 'unmatched-block',
						message: `deactivate without activate for "${name}"`,
						severity: 'warning',
						span: lineSpan,
					});
				}
				activations.push({
					actor: actorId,
					index: rowIndex,
					kind: kind as Activation['kind'],
					span: lineSpan,
				});
			}
			continue;
		}

		const noteWord = /^note\s+(left|right|over)\b/i.exec(rawLine);
		if (noteWord) {
			const placement = (noteWord[1] ?? '').toLowerCase() as SeqNote['placement'];
			const afterPlacement = rawLine.slice(noteWord[0].length).trim();
			const rest =
				placement === 'over'
					? afterPlacement
					: /^of\s+/i.exec(afterPlacement)
						? afterPlacement.replace(/^of\s+/i, '')
						: '';
			const colonIdx = rest.indexOf(':');
			// A note line with no colon names no note: it falls through as an
			// unknown line, silently ignored like other unhandled sequence lines.
			if (colonIdx === -1) {
				continue;
			}
			const actorIds = splitOn(rest.slice(0, colonIdx), ',')
				.map((part) => unquote(part.trim()))
				.filter((part) => part.length > 0)
				.map((name) => getOrCreateActor(state, name, undefined, lineSpan));
			if (actorIds.length > 0) {
				notes.push({
					actors: actorIds,
					index: rowIndex,
					placement,
					span: lineSpan,
					text: unquote(rest.slice(colonIdx + 1).trim()),
				});
				rowIndex += 1;
			}
			continue;
		}

		const anchor = findConnector(rawLine, ARROWS);
		if (anchor) {
			const colonIdx = findToken(rawLine, ':', anchor.index + 1);
			const headText = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
			let labelPart: string | undefined;
			if (colonIdx !== -1) {
				const after = rawLine.slice(colonIdx + 1).trim();
				labelPart = unquote(after) || undefined;
			}

			const h = scanHops(headText, ARROWS);
			if (h) {
				const firstSegment = h.first.trim();
				if (!firstSegment) {
					continue;
				}
				let fromId = getOrCreateActor(
					state,
					unquote(firstSegment),
					undefined,
					lineSpan
				);
				for (const hop of h.hops) {
					const toSegment = hop.segment.trim();
					if (!toSegment) {
						break;
					}
					const toId = getOrCreateActor(
						state,
						unquote(toSegment),
						undefined,
						lineSpan
					);
					const back = isBack(hop.token);
					const message: Message = {
						from: back ? toId : fromId,
						span: lineSpan,
						to: back ? fromId : toId,
					};
					if (labelPart !== undefined) {
						message.label = labelPart;
					}
					if (isDotted(hop.token)) {
						message.dashed = true;
					}
					if (isBidirectional(hop.token)) {
						message.bidirectional = true;
					}
					messages.push(message);
					rowIndex += 1;
					fromId = toId;
				}
			}
			continue;
		}

		if (/^actor\b/i.test(rawLine)) {
			const decl = rawLine.replace(/^actor\s*/i, '').trim();
			if (!decl) {
				diagnostics.push({
					code: 'expected-node-name',
					message: 'expected an actor name',
					severity: 'error',
					span: lineSpan,
				});
				continue;
			}
			const { id, name } = parseName(decl);
			if (name) {
				getOrCreateActor(state, name, id, lineSpan);
			}
			continue;
		}

		const eqIdx = findToken(rawLine, '=');
		if (eqIdx !== -1) {
			const { id, name } = parseName(rawLine);
			if (id && name) {
				getOrCreateActor(state, name, id, lineSpan);
			}
		}
	}

	for (const record of blockStack) {
		record.endRow = rowIndex;
		diagnostics.push({
			code: 'unclosed-block',
			message: `unclosed ${record.kind} block`,
			severity: 'error',
			span: record.span,
		});
	}

	return {
		diagnostics,
		diagram: {
			...(activations.length > 0 ? { activations } : {}),
			actors: state.actors,
			...(blocks.length > 0 ? { blocks } : {}),
			kind: 'sequence',
			messages,
			...(notes.length > 0 ? { notes } : {}),
			title,
		},
	};
}
