import {
  type Bounds,
  boardBounds,
  boundsOfShapes,
  type FrameShape,
  frameStampStyle,
  type Measurer,
  mapSource,
  nextId,
  type Shape,
  SOURCE_INSET,
  subtreeIds,
} from '@kiyora/model';
import { fitCamera, toWorld, type Viewport, viewCentre } from './camera';
import { DEFAULT_FRAME_SIZE } from './placement';
import type { StoreCore } from './store-core';

/**
 * What a Source command did, in numbers a panel can read aloud: how many
 * figures, connectors and groups it stamped. `applied` replaced a frame's
 * generated shapes, `generated` stamped a new frame, `needs-confirm` left a
 * stale frame untouched until the caller asks, `missing` named no frame, and
 * `rejected` refused an unreadable text. The last three stamp nothing, so
 * their counts are zero. `frameId` names the frame a success wrote to.
 */
export type SourceOutcome = {
  connectors: number;
  figures: number;
  frameId?: string;
  groups: number;
  status: 'applied' | 'generated' | 'needs-confirm' | 'missing' | 'rejected';
};

/**
 * Whether an apply may replace a stale frame without asking, and the measurer
 * graph nodes widen to their labels under. Absent, nodes take the default box.
 */
export type SourceApplyOptions = {
  force?: boolean;
  measure?: Measurer;
};

/**
 * Where a generated frame lands when the board holds nothing to its right,
 * and the measurer graph nodes widen to their labels under.
 */
export type SourceGenerateOptions = {
  measure?: Measurer;
  viewport?: Viewport;
};

/** The gap a generated frame keeps from everything already on the board. */
export const GENERATED_GAP = 64;

/** The commands that carry a frame's Source onto the board. */
export type SourceCommands = {
  /**
   * Applies `text` to the frame `frameId` names: the shapes its previous Source
   * generated are replaced, the new ones join the frame, and the text is stored
   * with them. One call is one gesture, so one undo takes the whole apply back.
   *
   * A stale frame is left untouched unless `force` is set, so a hand edit to a
   * generated shape is never discarded on a keystroke; the caller asks, and
   * cancelling simply does nothing. A text that stamps nothing and earns an
   * error is `rejected` with zero counts, the same way: no shapes move, the
   * stored text stays.
   */
  applySource: (
    frameId: string,
    text: string,
    options?: SourceApplyOptions
  ) => SourceOutcome;
  /**
   * Generates `text` into a new frame of its own, to the right of everything
   * the board already holds — or at the centre of `viewport` on an empty
   * board — sized to hold what it stamps. The frame and its shapes land as one
   * gesture, so one undo takes them all back, and the frame is left selected
   * and fitted whole in the view. A text that stamps nothing is `rejected`: no
   * frame is born for an empty diagram.
   */
  generateSource: (
    text: string,
    options?: SourceGenerateOptions
  ) => SourceOutcome;
};

/** A zero-count outcome: the command stamped nothing. */
const emptyOutcome = (status: SourceOutcome['status']): SourceOutcome => ({
  connectors: 0,
  figures: 0,
  groups: 0,
  status,
});

/**
 * The counts a stamp earns: connectors and groups by their kind, and every
 * other stamped shape — figures and the title stamp alike — as a figure.
 */
const countsOf = (shapes: readonly Shape[]): SourceOutcome => {
  const connectors = shapes.filter(
    (shape) => shape.kind === 'connector'
  ).length;
  const groups = shapes.filter((shape) => shape.kind === 'group').length;

  return {
    connectors,
    figures: shapes.length - connectors - groups,
    groups,
    status: 'applied',
  };
};

/** The frame `frameId` names, or `null` when no frame holds it. */
const frameOf = (
  shapes: readonly Shape[],
  frameId: string
): FrameShape | null => {
  const shape = shapes.find((one) => one.id === frameId);

  return shape?.kind === 'frame' ? shape : null;
};

/**
 * The frame grown to hold `generated` with the same inset the mapping left
 * around it. It only ever grows: a frame a person sized for a slide keeps that
 * size even when the next diagram is smaller or empty.
 */
const grownToFit = (
  frame: FrameShape,
  generated: readonly Shape[],
  context: readonly Shape[]
): FrameShape => {
  const box = boundsOfShapes(generated, context);
  if (box === null) {
    return frame;
  }
  const w = Math.max(frame.w, box.x + box.w + SOURCE_INSET - frame.x);
  const h = Math.max(frame.h, box.y + box.h + SOURCE_INSET - frame.y);

  return w === frame.w && h === frame.h ? frame : { ...frame, h, w };
};

/** The smallest box a generated frame is born with, in board units. */
const FITTED_MIN = { h: 120, w: 160 } as const;

/**
 * The frame fitted tight around `extent`: the extent grown by `inset` on
 * every side, never below the smallest born box. A newborn frame holds what
 * it stamps and no provisional slack; the second pass proves it, and the
 * grow-once fallback below still catches a spill.
 */
const fittedAround = (
  frame: FrameShape,
  extent: Bounds,
  inset: number = SOURCE_INSET
): FrameShape => ({
  ...frame,
  h: Math.max(FITTED_MIN.h, extent.h + inset * 2),
  w: Math.max(FITTED_MIN.w, extent.w + inset * 2),
  x: extent.x - inset,
  y: extent.y - inset,
});

/**
 * The frame grown just enough to hold `box` with `inset` to spare on every
 * side. Grow-only, like `grownToFit`: a box already inside leaves the frame
 * exactly as it was. The born frame's one spill fallback uses it; the
 * wrapper itself is fitted tight instead.
 */
const grownAround = (
  frame: FrameShape,
  box: Bounds,
  inset: number
): FrameShape => {
  const x = Math.min(frame.x, box.x - inset);
  const y = Math.min(frame.y, box.y - inset);
  const right = Math.max(frame.x + frame.w, box.x + box.w + inset);
  const bottom = Math.max(frame.y + frame.h, box.y + box.h + inset);

  return { ...frame, h: bottom - y, w: right - x, x, y };
};

/**
 * The Source commands' wiring: the one write funnel. The parser and the mapping
 * stay in `model`, so this module only decides what an apply replaces, what a
 * generation stamps, and what a frame remembers.
 */
export const createSourceCommands = (core: StoreCore): SourceCommands => ({
  applySource: (frameId, text, options = {}) => {
    const board = core.board();
    const frame = frameOf(board.shapes, frameId);
    if (frame === null) {
      return emptyOutcome('missing');
    }
    if (frame.source?.stale === true && options.force !== true) {
      return emptyOutcome('needs-confirm');
    }

    const replaced = new Set(
      subtreeIds(board, frame.source?.generatedIds ?? [])
    );
    const kept = board.shapes.filter((shape) => !replaced.has(shape.id));
    const mapped = mapSource(
      text,
      frame,
      core.style(),
      kept,
      options.measure === undefined ? {} : { measure: options.measure }
    );
    const generated = mapped.shapes;

    // An unreadable source stamps nothing and keeps the last good text: the
    // caller leaves the draft on screen with its diagnostics. An empty source
    // earns no error, so it still applies and clears what it generated.
    if (
      generated.length === 0 &&
      mapped.diagnostics.some((diagnostic) => diagnostic.severity === 'error')
    ) {
      return emptyOutcome('rejected');
    }
    const updated: FrameShape = {
      ...grownToFit(frame, generated, [...kept, ...generated]),
      source: {
        generatedIds: generated.map((shape) => shape.id),
        stale: false,
        text,
      },
    };

    core.change({
      ...board,
      shapes: [
        ...kept.map((shape) => (shape.id === frame.id ? updated : shape)),
        ...generated,
      ],
    });

    return { ...countsOf(generated), frameId: frame.id, status: 'applied' };
  },

  generateSource: (text, options = {}) => {
    const board = core.board();
    const style = core.style();
    const bounds = boardBounds(board);
    const { viewport } = options;
    const origin =
      bounds === null
        ? viewport !== undefined && viewport.w > 0 && viewport.h > 0
          ? toWorld(core.view().camera, viewCentre(viewport))
          : { x: 0, y: 0 }
        : { x: bounds.x + bounds.w + GENERATED_GAP, y: bounds.y };
    const used = new Set(board.shapes.map((shape) => shape.id));
    const provisional: FrameShape = {
      ...DEFAULT_FRAME_SIZE,
      clip: true,
      id: nextId('frame', used),
      kind: 'frame',
      locked: false,
      opacity: 1,
      parentId: null,
      rotation: 0,
      style: frameStampStyle(style),
      variant: 'plain',
      x: origin.x,
      y: origin.y,
    };

    const mappingOptions =
      options.measure === undefined ? {} : { measure: options.measure };
    const first = mapSource(
      text,
      provisional,
      style,
      board.shapes,
      mappingOptions
    );
    if (first.shapes.length === 0) {
      return emptyOutcome('rejected');
    }

    // Two passes, so the frame is born holding what it stamps: the first map
    // measures against a default frame, the wrapper fits tight around that
    // extent, and the second map stamps the same shapes — same ids,
    // deterministically — inside the wrapper. If the second extent still
    // spills, the wrapper grows once more without a remap, keeping the
    // shapes where they landed.
    const firstExtent = boundsOfShapes(first.shapes, [
      ...board.shapes,
      ...first.shapes,
    ]);
    const wrapper =
      firstExtent === null
        ? provisional
        : fittedAround(provisional, firstExtent);
    const mapped = mapSource(
      text,
      wrapper,
      style,
      board.shapes,
      mappingOptions
    );
    if (mapped.shapes.length === 0) {
      return emptyOutcome('rejected');
    }
    const extent = boundsOfShapes(mapped.shapes, [
      ...board.shapes,
      ...mapped.shapes,
    ]);
    const exceeds =
      extent !== null &&
      (extent.x < wrapper.x ||
        extent.y < wrapper.y ||
        extent.x + extent.w > wrapper.x + wrapper.w ||
        extent.y + extent.h > wrapper.y + wrapper.h);
    const born =
      extent === null || !exceeds
        ? wrapper
        : grownAround(wrapper, extent, SOURCE_INSET);
    const frame: FrameShape = {
      ...born,
      clip: true,
      parentId: null,
      source: {
        generatedIds: mapped.shapes.map((shape) => shape.id),
        stale: false,
        text,
      },
    };

    core.change({
      ...board,
      shapes: [...board.shapes, frame, ...mapped.shapes],
    });

    // View only, never history: the new frame is the selection, and the
    // camera fits it whole in the viewport. No viewport — or a zero one,
    // which fits nothing — leaves the camera exactly as it was.
    core.select([frame.id]);
    if (viewport !== undefined && viewport.w > 0 && viewport.h > 0) {
      core.setView({
        ...core.view(),
        camera: fitCamera(
          { h: frame.h, w: frame.w, x: frame.x, y: frame.y },
          viewport
        ),
      });
    }

    return {
      ...countsOf(mapped.shapes),
      frameId: frame.id,
      status: 'generated',
    };
  },
});
