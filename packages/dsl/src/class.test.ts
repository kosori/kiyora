import { describe, expect, test } from 'vitest';
import { parseClass } from './class';

describe('parseClass', () => {
	test('parses visibility modifiers with and without spaces', () => {
		const source = `class
User {
  + id int pk
  +name string
  - passwordHash string
  # secretToken string
  ~ internalFlag bool
  ---
  + getEmail() string
  -hashPassword()
}
`;
		const result = parseClass(source);
		expect(result.diagnostics).toEqual([]);
		expect(result.diagram.kind).toBe('class');
		if (result.diagram.kind !== 'class') {
			return;
		}

		const [entity] = result.diagram.entities;
		expect(entity?.label).toBe('User');
		expect(entity?.fields).toEqual([
			{ key: 'pk', name: 'id', type: 'int', visibility: 'public' },
			{ name: 'name', type: 'string', visibility: 'public' },
			{ name: 'passwordHash', type: 'string', visibility: 'private' },
			{ name: 'secretToken', type: 'string', visibility: 'protected' },
			{ name: 'internalFlag', type: 'bool', visibility: 'package' },
		]);
		expect(entity?.methods).toEqual([
			{ name: 'getEmail()', type: 'string', visibility: 'public' },
			{ name: 'hashPassword()', visibility: 'private' },
		]);
	});

	const TABLES = [
		'class',
		'class Users {',
		'  id int pk',
		'}',
		'class Posts {',
		'  id int pk',
		'}',
	].join('\n');

	test('parses a coarse cardinality relation, cards as written, label centre-only', () => {
		const result = parseClass(`${TABLES}\nUsers 1:N Posts: writes`);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.relations).toHaveLength(1);
		expect(result.diagram.relations[0]).toMatchObject({
			cardinality: '1:N',
			from: 'users',
			fromCard: 'one',
			label: 'writes',
			to: 'posts',
			toCard: 'one-or-many',
		});
	});

	test('parses the reverse cardinality and canonicalises lowercase sides', () => {
		const result = parseClass(`${TABLES}\nUsers n:1 Posts`);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.relations[0]).toMatchObject({
			cardinality: 'N:1',
			fromCard: 'one-or-many',
			toCard: 'one',
		});
		expect(result.diagram.relations[0]?.label).toBeUndefined();
	});

	test('refuses a finer cardinality spelling as upstream does', () => {
		const result = parseClass(`${TABLES}\nUsers 0..1 Posts`);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.relations).toEqual([]);
		expect(result.diagnostics).toEqual([
			expect.objectContaining({ code: 'expected-node-name', severity: 'error' }),
		]);
	});

	test('refuses a cardinality relation naming an undeclared table', () => {
		const result = parseClass(`${TABLES}\nGhosts 1:N Posts`);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.relations).toEqual([]);
		expect(result.diagnostics).toEqual([
			expect.objectContaining({ code: 'expected-node-name', severity: 'error' }),
		]);
	});

	test('parses dotted crowfoot tokens as non-identifying dashed relations', () => {
		const result = parseClass(`${TABLES}\nUsers ||..o{ Posts`);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.relations[0]).toMatchObject({
			dashed: true,
			fromCard: 'one',
			identifying: false,
			toCard: 'many',
		});
	});

	test('reaches the shadowed UML tokens: --> swaps, ..> depends', () => {
		const forward = parseClass(`${TABLES}\nUsers --> Posts`);
		const dotted = parseClass(`${TABLES}\nUsers ..> Posts`);
		expect(forward.diagnostics).toEqual([]);
		expect(dotted.diagnostics).toEqual([]);
		if (forward.diagram.kind !== 'class' || dotted.diagram.kind !== 'class') {
			return;
		}

		expect(forward.diagram.relations[0]).toMatchObject({
			from: 'posts',
			kind: 'association',
			to: 'users',
		});
		expect(dotted.diagram.relations[0]).toMatchObject({
			from: 'posts',
			kind: 'dependency',
			to: 'users',
		});
	});

	test('closes an entity block wearing attrs, then goes on reading', () => {
		const source = [
			'class',
			'class Users {',
			'  id int pk',
			'}[red]',
			'class Posts {',
			'  id int pk',
			'}',
			'Users 1:N Posts',
		].join('\n');
		const result = parseClass(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind !== 'class') {
			return;
		}

		expect(result.diagram.entities.map((entity) => entity.label)).toEqual([
			'Users',
			'Posts',
		]);
		expect(result.diagram.entities[0]?.fields).toEqual([
			{ key: 'pk', name: 'id', type: 'int' },
		]);
		expect(result.diagram.relations).toHaveLength(1);
	});

	test('closes a group wearing attrs, leaving later entities groupless', () => {
		const source = [
			'class',
			'group Core {',
			'class Users {}',
			'}[red]',
			'class Posts {}',
		].join('\n');
		const result = parseClass(source);
		expect(result.diagnostics).toEqual([]);
		if (result.diagram.kind !== 'class') {
			return;
		}

		const [users, posts] = result.diagram.entities;
		expect(users?.group).toBeDefined();
		expect(posts?.group).toBeUndefined();
	});

	test('warns and consumes font-size, spine and fit naming the family, as upstream does', () => {
		const erd = parseClass(
			'erd\nfont-size: 28\nspine: A -> B\nfit: wide\nclass A {}'
		);
		const klass = parseClass('class\nfont-size: 28\nclass A {}');
		const unheaded = parseClass('font-size: 28\nclass A {}');
		const fitWord = parseClass('erd\nfit wide\nclass A {}');

		expect(erd.diagnostics).toMatchObject([
			{
				code: 'attribute-ignored',
				message: "font-size: isn't supported in erd diagrams; ignored",
				severity: 'warning',
			},
			{
				code: 'attribute-ignored',
				message: "spine: isn't supported in erd diagrams; ignored",
				severity: 'warning',
			},
			{
				code: 'attribute-ignored',
				message: "fit isn't drawn yet",
				severity: 'warning',
			},
		]);
		if (erd.diagram.kind === 'class') {
			expect(erd.diagram.entities.map((e) => e.label)).toEqual(['A']);
		}
		expect(klass.diagnostics).toMatchObject([
			{
				message: "font-size: isn't supported in class diagrams; ignored",
			},
		]);
		expect(unheaded.diagnostics).toMatchObject([
			{
				message: "font-size: isn't supported in class diagrams; ignored",
			},
		]);
		expect(fitWord.diagnostics).toMatchObject([
			{ message: "fit isn't drawn yet", severity: 'warning' },
		]);
	});

	test('takes direction in the keyed spelling and warns on an unknown value', () => {
		const down = parseClass(`class\ndirection: down\nclass A {}`);
		const bogus = parseClass(`class\ndirection: diagonal\nclass A {}`);
		if (down.diagram.kind !== 'class' || bogus.diagram.kind !== 'class') {
			return;
		}

		expect(down.diagnostics).toEqual([]);
		expect(down.diagram.direction).toBe('down');
		expect(bogus.diagram.direction).toBeUndefined();
		expect(bogus.diagnostics).toEqual([
			expect.objectContaining({
				code: 'unknown-attribute',
				message: 'direction "diagonal" is not supported (right, down, left, up)',
				severity: 'warning',
			}),
		]);
	});
});
