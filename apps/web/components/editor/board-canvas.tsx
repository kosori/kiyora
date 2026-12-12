'use client';

import {
  type CommandHost,
  type ContextMenuHit,
  isInkTool,
  type Point,
  revealCamera,
  selectionBounds,
  shapeAt,
  toWorld,
  type Viewport,
  visibleBounds,
} from '@kiyora/editor';
import { useBoard, useEditor, useSelection } from '@kiyora/editor/react';
import {
  CANVAS_ENTRY,
  paintBoard,
  type Shape,
  type TableCell,
  tableCellAt,
} from '@kiyora/model';
import { cn } from 'cn';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createTextMeasurer } from '~/lib/text-measurer';
import { CameraControls } from './camera-controls';
import { CommandPalette } from './command-palette';
import { ContextMenu } from './context-menu';
import { useCopyPng } from './copy-png-context';
import { DotGrid } from './dot-grid';
import { EmptyState } from './empty-state';
import { FindBox } from './find-box';
import { Guides } from './guides';
import { HistoryControls } from './history-controls';
import { Marquee } from './marquee';
import { PaintNode } from './paint-node';
import { ResizeRefusal } from './resize-refusal';
import { SelectionFrame } from './selection-frame';
import { SelectionToolbar } from './selection-toolbar';
import { TextEditor } from './text-editor';
import { useBoardPointer } from './use-board-pointer';
import { useCameraSurface } from './use-camera-surface';
import { useIconSet } from './use-icon-set';
import { useShortcuts } from './use-shortcuts';

type Props = {
  onShowShortcuts: () => void;
  onOpenDeck: () => void;
  onOpenCode: () => void;
  onImportFile: () => void;
  onEditAsCode: (frameId: string) => void;
  onViewportChange?: (viewport: Viewport) => void;
};

/**
 * Paints the board through the camera. Every coordinate, colour and width comes
 * from the walker; the camera only decides where the board sits on screen. The
 * paint is server-rendered, and `data-ready` announces the moment the canvas has
 * measured itself — the precondition for any camera action.
 *
 * The canvas also hands the walker the board box the view shows, so only the
 * shapes in view are in the DOM. The server has no viewport, so the first,
 * server-rendered pass is the whole board; the same measurement that sets
 * `data-ready` narrows it.
 *
 * The pointer handlers sit on the wrapper rather than the canvas so the camera's
 * own pointer plumbing on the `<svg>` is untouched; a pointer event bubbles from
 * the canvas to here, and each tool's handlers ignore the other's. The selection
 * frame and the marquee ride inside the camera's group, so they hug the board
 * wherever the camera takes it.
 *
 * Text is measured by the app's canvas measurer and painted by the walker like
 * every other coordinate, so `apps/web` never wraps or places a word itself. A
 * double click on a shape opens the label overlay here, on the canvas.
 *
 * A right-click opens a context menu at the pointer for whatever it hits — a
 * shape, a locked shape, a frame, or empty canvas. Its listener sits on the canvas itself, so
 * chrome around the board keeps its own menu. The menu is display state beside
 * the canvas, so neither it nor the selection it reads can reach the document.
 *
 * The board group is unselectable, so a drag that starts on a label's words
 * begins a gesture rather than a text-selection drag — Chromium cancels that
 * drag, and the placement never completes. Keeping the text hit-testable rather
 * than removing it with `pointer-events` leaves a label's link clickable.
 *
 * The canvas is one tab stop whatever the board holds. Pressing Enter on it
 * enters shape navigation, where the arrows step the selection spatially and
 * the camera follows; Escape leaves, and focus stays here throughout.
 */
export const BoardCanvas = ({
  onShowShortcuts,
  onOpenDeck,
  onOpenCode,
  onImportFile,
  onEditAsCode,
  onViewportChange,
}: Props) => {
  const board = useBoard();
  const editor = useEditor();
  const selection = useSelection();
  const surface = useCameraSurface();
  const [editing, setEditing] = useState<{
    cell?: TableCell;
    id: string;
  } | null>(null);
  const [finding, setFinding] = useState(false);
  const [menu, setMenu] = useState<{
    hit: ContextMenuHit;
    x: number;
    y: number;
  } | null>(null);
  const [palette, setPalette] = useState(false);
  const openEditor = useCallback((shape: Shape, point: Point) => {
    if (shape.kind !== 'data-table') {
      setEditing({ id: shape.id });
      return;
    }
    const cell = tableCellAt(shape, point);
    if (cell !== null) {
      setEditing({ cell, id: shape.id });
    }
  }, []);
  const closeEditor = useCallback(() => setEditing(null), []);
  const openFind = useCallback(() => setFinding(true), []);
  const closeFind = useCallback(() => setFinding(false), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const showPalette = useCallback(() => setPalette(true), []);
  const pointer = useBoardPointer(surface.hand, openEditor);
  const measure = useMemo(() => createTextMeasurer(), []);
  const icons = useIconSet();
  const { copy: copyPng } = useCopyPng();
  const { camera } = surface.view;

  useShortcuts(
    onShowShortcuts,
    surface.intent,
    openFind,
    showPalette,
    copyPng,
    surface.ref,
    onImportFile,
    onEditAsCode
  );

  /**
   * A navigation step moves the selection without a pointer to show where it
   * went, so the camera follows: the new selection is brought into view by the
   * least pan that shows it, and a selection already in view leaves the camera
   * alone. The effect reads the board and camera through the engine rather than
   * depending on them, so a camera write cannot re-trigger it.
   */
  useEffect(() => {
    if (!surface.view.navigating) {
      return;
    }
    const bounds = selectionBounds(board, selection);
    if (bounds === null || surface.viewport.w <= 0 || surface.viewport.h <= 0) {
      return;
    }
    editor.setCamera(
      revealCamera(editor.getView().camera, surface.viewport, bounds)
    );
  }, [board, editor, selection, surface.view.navigating, surface.viewport]);

  /** Reports the canvas's measured size upward, so a generation can land at its centre. */
  useEffect(() => {
    onViewportChange?.(surface.viewport);
  }, [onViewportChange, surface.viewport]);

  /** Navigation belongs to the canvas, so focus leaving it leaves the mode. */
  useEffect(() => {
    const element = surface.ref.current;
    if (element === null) {
      return;
    }
    const leave = () => editor.setNavigating(false);
    element.addEventListener('focusout', leave);

    return () => element.removeEventListener('focusout', leave);
  }, [editor, surface.ref]);

  /**
   * The palette's own host. Pan is a held key and a chooser has no keyup, so
   * choosing it releases the pan at once instead of leaving the hand stuck.
   */
  const paletteHost = useMemo<CommandHost>(
    () => ({
      camera: (action, phase) => {
        surface.intent.run(action, phase);
        if (action === 'pan') {
          surface.intent.run('pan', 'up');
        }
      },
      copyPng,
      onEditAsCode,
      openFile: onImportFile,
      openFind,
      showPalette,
      showShortcuts: onShowShortcuts,
    }),
    [
      copyPng,
      onEditAsCode,
      onImportFile,
      onShowShortcuts,
      openFind,
      showPalette,
      surface.intent,
    ]
  );

  const openContextMenu = useCallback(
    (event: MouseEvent, element: SVGSVGElement) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const at = { x: event.clientX - box.left, y: event.clientY - box.top };
      const shape = shapeAt(board.shapes, toWorld(camera, at), true);
      if (shape !== null && !editor.getSelection().includes(shape.id)) {
        editor.setSelection([shape.id]);
      }
      const owner =
        shape === null
          ? undefined
          : board.shapes.find(
              (candidate) =>
                candidate.kind === 'frame' &&
                candidate.source?.generatedIds.includes(shape.id)
            );
      let hit: ContextMenuHit = { kind: 'shape' };
      if (shape === null) {
        hit = { kind: 'empty' };
      } else if (shape.locked) {
        hit = { kind: 'locked' };
      } else if (shape.kind === 'frame') {
        hit = { frameId: shape.id, kind: 'frame' };
      } else if (owner !== undefined) {
        hit = { frameId: owner.id, kind: 'generated' };
      } else if (shape.kind === 'connector') {
        hit = { kind: 'connector' };
      }
      setMenu({ ...at, hit });
    },
    [board.shapes, camera, editor]
  );

  useEffect(() => {
    const element = surface.ref.current;
    if (element === null) {
      return;
    }
    const onContextMenu = (event: MouseEvent) => {
      openContextMenu(event, element);
    };
    element.addEventListener('contextmenu', onContextMenu);

    return () => element.removeEventListener('contextmenu', onContextMenu);
  }, [openContextMenu, surface.ref]);

  const view = useMemo(
    () =>
      surface.viewport.w > 0 && surface.viewport.h > 0
        ? visibleBounds(camera, surface.viewport)
        : null,
    [camera, surface.viewport]
  );
  const paint = useMemo(
    () =>
      paintBoard(board, {
        files: board.files,
        icons,
        measure,
        theme: board.settings.theme,
        ...(view === null ? {} : { view }),
      }),
    [board, icons, measure, view]
  );

  return (
    <>
      <div className='relative h-full w-full' {...pointer}>
        <svg
          aria-label='Board'
          className={cn(
            'h-full w-full touch-none',
            surface.hand
              ? 'cursor-grab'
              : isInkTool(surface.view.tool)
                ? 'cursor-crosshair'
                : 'cursor-default'
          )}
          data-ready={surface.ready ? 'true' : undefined}
          data-testid='canvas'
          id='board'
          ref={surface.ref}
          role='img'
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the board is one tab stop, and Enter on it is how a keyboard enters shape navigation
          tabIndex={0}
          xmlns='http://www.w3.org/2000/svg'
          {...surface.handlers}
        >
          <rect
            data-testid='canvas-fill'
            fill={CANVAS_ENTRY[board.settings.theme]}
            height='100%'
            width='100%'
          />
          <DotGrid camera={camera} theme={board.settings.theme} />
          <g
            className='select-none'
            data-testid='board'
            transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}
          >
            <PaintNode paint={paint} />
            <Guides />
            <SelectionFrame />
            <Marquee />
          </g>
        </svg>
        <ResizeRefusal />
        {menu === null ? null : (
          <ContextMenu
            at={menu}
            hit={menu.hit}
            host={paletteHost}
            onClose={closeMenu}
          />
        )}
        {finding ? (
          <FindBox onClose={closeFind} viewport={surface.viewport} />
        ) : null}
        {editing === null ? null : (
          <TextEditor
            cell={editing.cell}
            measure={measure}
            onDone={closeEditor}
            shapeId={editing.id}
          />
        )}
        {board.shapes.length === 0 && editing === null && !surface.view.zen ? (
          <EmptyState
            onCreateSlides={onOpenDeck}
            onImportFile={onImportFile}
            onOpenCode={onOpenCode}
          />
        ) : null}
        {selection.length > 0 && !surface.view.zen ? (
          <SelectionToolbar />
        ) : null}
        {board.shapes.some((shape) => shape.locked) &&
        selection.length === 0 &&
        !surface.view.zen ? (
          <p
            className='pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 rounded-full bg-[var(--chrome-surface)] px-3 py-1 text-muted-foreground text-xs shadow-[0_0_0_1px_var(--chrome-ring)]'
            data-testid='locked-hint'
          >
            Alt-click a locked shape to select it
          </p>
        ) : null}
        {surface.view.zen ? null : (
          <div className='absolute bottom-4 left-4 z-10 flex items-center gap-2'>
            <CameraControls
              fit={surface.actions.fit}
              reset={surface.actions.reset}
              zoom={camera.zoom}
              zoomIn={surface.actions.zoomIn}
              zoomOut={surface.actions.zoomOut}
            />
            <HistoryControls />
          </div>
        )}
      </div>
      <CommandPalette
        host={paletteHost}
        onOpenChange={setPalette}
        open={palette}
      />
    </>
  );
};
