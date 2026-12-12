import type { Endpoint, Shape } from './schema';

/**
 * `endpoint` rebound to its copy through `remap`. An end bound to a shape the
 * copy did not bring keeps its binding — a same-board copy stays joined to the
 * original it left behind — and a free end travels as authored.
 */
const reboundEndpoint = (
  endpoint: Endpoint,
  remap: ReadonlyMap<string, string>
): Endpoint => {
  if (endpoint.kind !== 'bound') {
    return endpoint;
  }
  const id = remap.get(endpoint.shapeId);

  return id === undefined ? endpoint : { ...endpoint, shapeId: id };
};

/**
 * `shape` with every shape id it carries rewritten through `remap`, the
 * old-to-new map of a copy: a connector's bound ends rebind to the copies, and
 * a frame's `source.generatedIds` name the copied shapes they generated. A
 * generated id the copy did not bring is dropped rather than left pointing at
 * the original: generated shapes are the frame's children, so a subtree copy
 * brings them all, and anything else names nothing this copy owns. Fields
 * that are not shape ids stand untouched — an image's `fileId` names bytes and
 * an icon's or badge's name names dataset art. The shape's own id and its
 * parent are the caller's to mint.
 */
export const remapShapeReferences = (
  shape: Shape,
  remap: ReadonlyMap<string, string>
): Shape => {
  if (shape.kind === 'connector') {
    return {
      ...shape,
      from: reboundEndpoint(shape.from, remap),
      to: reboundEndpoint(shape.to, remap),
    };
  }
  if (shape.kind === 'frame' && shape.source !== undefined) {
    return {
      ...shape,
      source: {
        ...shape.source,
        generatedIds: shape.source.generatedIds.flatMap((id) => {
          const copy = remap.get(id);

          return copy === undefined ? [] : [copy];
        }),
      },
    };
  }

  return shape;
};
