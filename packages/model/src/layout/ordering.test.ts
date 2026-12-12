import { type GraphDiagram, parse } from '@kiyora/dsl';
import {
  type Bounds,
  LAYOUT_GAP,
  LAYOUT_INSET,
  LAYOUT_NODE,
  layoutGraph,
  type NodePlacement,
  paddedBounds,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const FRAME: Bounds = { h: 800, w: 1600, x: 100, y: 100 };

const graph = (source: string): GraphDiagram => {
  const { diagram } = parse(source);
  if (diagram.kind !== 'graph') {
    throw new Error('the fixture is not a graph');
  }

  return diagram;
};

const layout = (source: string) => layoutGraph(graph(source), FRAME);

const node = (source: string, id: string): NodePlacement => {
  const found = layout(source).nodes.find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`no placement for ${id}`);
  }

  return found;
};

const overlaps = (a: Bounds, b: Bounds): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The cross pitch between neighbouring centres on one rank at default size. */
const pitch = LAYOUT_NODE.h + LAYOUT_GAP;

describe('group-contiguous ordering', () => {
  it('leads a rank with ungrouped nodes, then keeps one group together', () => {
    const source = 'direction down\nA\nB\nC\ngroup G { A, C }';
    const a = node(source, 'a');
    const b = node(source, 'b');
    const c = node(source, 'c');

    // B is ungrouped (the empty chain key) and leads; A and C follow as one
    // block a single pitch apart, though B was declared between them.
    expect(b.x).toBeLessThan(a.x);
    expect(c.x - a.x).toBe(LAYOUT_NODE.w + LAYOUT_GAP);
  });
});

describe('the constrained barycentre', () => {
  it('reorders a rank to follow the order of its predecessors', () => {
    // Q is declared before P, but P hangs from X and Q from Y, X before Y.
    const source = 'direction right\nQ\nP\nX -> P\nY -> Q';
    const p = node(source, 'p');
    const q = node(source, 'q');
    const x = node(source, 'x');
    const y = node(source, 'y');

    expect(p.y).toBeLessThan(q.y);
    expect(p.y + p.h / 2).toBe(x.y + x.h / 2);
    expect(q.y + q.h / 2).toBe(y.y + y.h / 2);
  });
});

describe('alignment to the previous rank', () => {
  it('straightens a chain onto one row, off the widest-rank centre', () => {
    // E and F widen rank 0, so centring alone would put B, C and D on the
    // block centre; alignment pulls each onto its predecessor's centre.
    const source = 'direction right\nA -> B\nB -> C\nC -> D\nE\nF';
    const centres = ['a', 'b', 'c', 'd'].map((id) => {
      const placement = node(source, id);
      return placement.y + placement.h / 2;
    });

    expect(centres).toEqual([
      FRAME.y + LAYOUT_INSET + LAYOUT_NODE.h / 2,
      FRAME.y + LAYOUT_INSET + LAYOUT_NODE.h / 2,
      FRAME.y + LAYOUT_INSET + LAYOUT_NODE.h / 2,
      FRAME.y + LAYOUT_INSET + LAYOUT_NODE.h / 2,
    ]);
  });

  it('leaves the diamond middles on their golden centres', () => {
    const source = 'direction right\nA -> B\nA -> C\nB -> D\nC -> D\nE';
    const a = node(source, 'a');
    const b = node(source, 'b');
    const c = node(source, 'c');
    const d = node(source, 'd');

    expect(b.y + b.h / 2).toBe(a.y + a.h / 2);
    expect(c.y + c.h / 2).toBe(b.y + b.h / 2 + pitch);
    expect(d.y + d.h / 2).toBe((b.y + b.h / 2 + (c.y + c.h / 2)) / 2);
  });

  it('gives the arch leaf the API centre and packs Cache past it', () => {
    const source =
      'direction right\nBrowser -> CDN\nMobile -> CDN\nCDN -> LoadBalancer\n' +
      'LoadBalancer -> API\nAPI -> Cache\nCache -> Database\nAPI -> Queue';
    const api = node(source, 'api');
    const cache = node(source, 'cache');
    const database = node(source, 'database');
    const queue = node(source, 'queue');
    const widest = 2 * LAYOUT_NODE.h + LAYOUT_GAP;
    const apiCentre =
      FRAME.y + LAYOUT_INSET + (widest - LAYOUT_NODE.h) / 2 + LAYOUT_NODE.h / 2;

    expect(api.y + api.h / 2).toBe(apiCentre);
    expect(queue.y + queue.h / 2).toBe(apiCentre);
    expect(cache.y + cache.h / 2).toBe(apiCentre + pitch);
    expect(database.y + database.h / 2).toBe(cache.y + cache.h / 2);
  });
});

describe('spine alignment', () => {
  /** The placement of `id` under `source`, with its `spine:` chain handed over as the bridge hands it. */
  const spined = (source: string, id: string): NodePlacement => {
    const diagram = graph(source);
    const found = layoutGraph(diagram, FRAME, {
      spine: diagram.spine === undefined ? [] : [diagram.spine],
    }).nodes.find((one) => one.id === id);
    if (found === undefined) {
      throw new Error(`no placement for ${id}`);
    }

    return found;
  };

  it('holds a spine chain on one row across its rank, leaving the rest of the chain where alignment put it', () => {
    // P pulls B (and C behind it) off A's row; the spine pulls them back,
    // while D, past the spine's end, keeps the row alignment gave it.
    const source =
      'direction right\nspine: A -> B -> C\nA\nP -> B\nB -> C\nC -> D';
    const centre = (id: string): number => {
      const placement = spined(source, id);
      return placement.y + placement.h / 2;
    };

    expect(centre('b')).toBe(centre('a'));
    expect(centre('c')).toBe(centre('a'));
    expect(centre('d')).not.toBe(centre('a'));
    expect(centre('d')).toBe(centre('p'));

    const plainCentre = (id: string): number => {
      const placement = node(source, id);
      return placement.y + placement.h / 2;
    };
    expect(plainCentre('b')).not.toBe(plainCentre('a'));
  });

  it('holds a spine chain on one column when the graph flows down', () => {
    const source =
      'direction down\nspine: A -> B -> C\nA\nP -> B\nB -> C\nC -> D';
    const centre = (id: string): number => {
      const placement = spined(source, id);
      return placement.x + placement.w / 2;
    };

    expect(centre('b')).toBe(centre('a'));
    expect(centre('c')).toBe(centre('a'));
    expect(centre('d')).not.toBe(centre('a'));
    expect(centre('d')).toBe(centre('p'));
  });
});

describe('outsider push-out', () => {
  it('pushes a node out of a group box it does not belong to', () => {
    const source = 'direction down\ngroup G { A, C }\nA -> B\nB -> C';
    const result = layout(source);
    const a = result.nodes.find((one) => one.id === 'a');
    const b = result.nodes.find((one) => one.id === 'b');
    const c = result.nodes.find((one) => one.id === 'c');

    if (a === undefined || b === undefined || c === undefined) {
      throw new Error('a placement is missing');
    }

    const members: Bounds = {
      h: Math.max(a.y + a.h, c.y + c.h) - Math.min(a.y, c.y),
      w: Math.max(a.x + a.w, c.x + c.w) - Math.min(a.x, c.x),
      x: Math.min(a.x, c.x),
      y: Math.min(a.y, c.y),
    };

    expect(overlaps(b, paddedBounds(members))).toBe(false);
    expect(b.x).toBe(a.x + LAYOUT_NODE.w + LAYOUT_GAP);
  });
});
