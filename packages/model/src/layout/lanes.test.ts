import { type GraphDiagram, parse } from '@kiyora/dsl';
import {
  type Bounds,
  type Layout,
  layoutGraph,
  type NodePlacement,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const FRAME: Bounds = { h: 600, w: 800, x: 100, y: 100 };

const graph = (source: string): GraphDiagram => {
  const { diagram } = parse(source);
  if (diagram.kind !== 'graph') {
    throw new Error('the fixture is not a graph');
  }

  return diagram;
};

const inLanes = (source: string, lanes: readonly string[]): Layout =>
  layoutGraph(graph(source), FRAME, { lanes });

const place = (result: Layout, id: string): NodePlacement => {
  const found = result.nodes.find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`no placement for ${id}`);
  }

  return found;
};

const TWO_LANES = [
  'direction right',
  'group Customer { Place, Pick }',
  'group Warehouse { Ship, Pack }',
  'Place -> Pick',
  'Pick -> Ship',
  'Ship -> Pack',
].join('\n');

describe('lanes in the layered layout', () => {
  it('aligns rank zero across lanes and stacks the bands disjointly', () => {
    const result = inLanes(TWO_LANES, ['customer', 'warehouse']);
    const placeNode = place(result, 'place');
    const pick = place(result, 'pick');
    const ship = place(result, 'ship');
    const pack = place(result, 'pack');

    // The cross-lane Pick -> Ship edge does not rank Ship after Pick:
    // each lane ranks on its own intra-lane links only.
    expect(placeNode.rank).toBe(0);
    expect(ship.rank).toBe(0);
    expect(pick.rank).toBe(1);
    expect(pack.rank).toBe(1);
    expect(ship.x).toBe(placeNode.x);
    expect(pack.x).toBe(pick.x);
    expect(placeNode.y).toBeLessThan(ship.y);
    expect(placeNode.y + placeNode.h).toBeLessThanOrEqual(ship.y);
    expect(pick.y + pick.h).toBeLessThanOrEqual(pack.y);
    // The bands keep the lane gap between them: the next lane's label strip
    // clears this band's bottom border.
    expect(ship.y - (placeNode.y + placeNode.h)).toBe(56);
  });

  it('puts an ungrouped node in a pseudo-lane band last', () => {
    const source = `${TWO_LANES}\nLoose -> Place`;
    const result = inLanes(source, ['customer', 'warehouse']);
    const loose = place(result, 'loose');
    const ship = place(result, 'ship');

    expect(loose.rank).toBe(0);
    expect(loose.x).toBe(place(result, 'place').x);
    expect(loose.y).toBeGreaterThan(ship.y);
    expect(ship.y + ship.h).toBeLessThanOrEqual(loose.y);
  });

  it('stretches every lane group to the widest lane width', () => {
    const source = [
      'direction right',
      'group Customer { Place, Pick }',
      'group Warehouse { Ship }',
      'Place -> Pick',
      'Pick -> Ship',
    ].join('\n');
    const result = inLanes(source, ['customer', 'warehouse']);
    const customer = result.groups.find((one) => one.id === 'customer');
    const warehouse = result.groups.find((one) => one.id === 'warehouse');

    expect(customer).toBeDefined();
    expect(warehouse).toBeDefined();
    expect(warehouse?.w).toBe(customer?.w);
    expect(warehouse?.w).toBeGreaterThan(place(result, 'ship').w);
    expect(warehouse?.x).toBe(customer?.x);
  });

  it('degenerates a single lane to the global placement', () => {
    const source = 'direction right\ngroup Lane { A, B }\nA -> B';
    const global = layoutGraph(graph(source), FRAME);

    expect(inLanes(source, ['lane'])).toEqual(global);
    expect(layoutGraph(graph(source), FRAME, { lanes: [] })).toEqual(global);
  });

  it('keeps a nested group contiguous within its lane', () => {
    const source = [
      'direction right',
      'group Lane {',
      '  group Inner {',
      '    X',
      '    Y',
      '  }',
      '  Z',
      '}',
    ].join('\n');
    const result = inLanes(source, ['lane']);
    const x = place(result, 'x');
    const y = place(result, 'y');
    const z = place(result, 'z');

    expect([x.rank, y.rank, z.rank]).toEqual([0, 0, 0]);
    expect(y.y > x.y ? y.y - x.y : x.y - y.y).toBe(x.h + 40);
    // The direct lane member leads the rank; the nested pair follows together.
    expect(z.y).toBeLessThan(Math.min(x.y, y.y));
  });
});
