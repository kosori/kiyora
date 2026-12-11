'use client';

import type { Viewport } from '@kiyora/editor';
import { sourceState } from '@kiyora/editor';
import { useBoard, useEditor } from '@kiyora/editor/react';
import type { Board, FrameShape } from '@kiyora/model';
import { diagnoseSource, titleTextOf } from '@kiyora/model';
import { IconX } from '@tabler/icons-react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '~/components/ui/button';
import { SAMPLE_SOURCE } from './code-sample';
import { CodeStaleDialog } from './code-stale-dialog';
import {
  type CodeDrafts,
  codeDraftsKey,
  loadCodeDrafts,
  saveCodeDrafts,
} from './source-drafts';
import { SourceEditor, type SourceEditorHandle } from './source-editor';
import { usePlatform } from './use-platform';

type Props = {
  /** The frame this panel writes to, lifted to the shell so it survives closing. */
  linkedFrameId: string | null;
  onLinkedFrameChange: (frameId: string | null) => void;
  viewport?: Viewport;
};

/**
 * The frame a selection proposes linking to: the selected frame, or the frame
 * whose Source generated the one selected shape.
 */
export const selectedFrame = (
  board: Board,
  selection: readonly string[]
): FrameShape | null => {
  if (selection.length !== 1) {
    return null;
  }
  const chosen = board.shapes.find(
    (shape) => shape.kind === 'frame' && selection.includes(shape.id)
  );
  if (chosen?.kind === 'frame') {
    return chosen;
  }
  const source = board.shapes.find(
    (shape) =>
      shape.kind === 'frame' &&
      shape.source?.generatedIds.some((id) => selection.includes(id))
  );

  return source?.kind === 'frame' ? source : null;
};

/** The count clause a successful apply reads aloud. */
const tally = (
  outcome: { connectors: number; figures: number },
  verb: 'Added' | 'Updated'
): string =>
  `${verb} ${outcome.figures} shape${outcome.figures === 1 ? '' : 's'} · ${outcome.connectors} connector${outcome.connectors === 1 ? '' : 's'}.`;

/**
 * The diagram-as-code panel: drafts kept per board, one apply gesture. Linked
 * it updates its frame; unlinked it generates a new one. Typing only writes
 * the draft — an error arms the apply, and a second press goes ahead.
 */
export const CodePanel = ({
  linkedFrameId,
  onLinkedFrameChange,
  viewport,
}: Props) => {
  const editor = useEditor();
  const board = useBoard();
  const platform = usePlatform();
  const editorRef = useRef<SourceEditorHandle>(null);
  const [drafts, setDrafts] = useState<CodeDrafts>({});
  const [sampleUntouched, setSampleUntouched] = useState(true);
  const [armedText, setArmedText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<{
    forValue: string;
    message: string;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const foundFrame =
    linkedFrameId === null
      ? undefined
      : board.shapes.find((shape) => shape.id === linkedFrameId);
  const frame = foundFrame?.kind === 'frame' ? foundFrame : null;
  useEffect(() => {
    // biome-ignore lint/suspicious/noUnnecessaryConditions: the mounted editor sets its handle before effects run
    editorRef.current?.focus();
    setDrafts(loadCodeDrafts(board.id));
    const onStorage = (event: StorageEvent) => {
      if (event.key === codeDraftsKey(board.id)) {
        setDrafts(loadCodeDrafts(board.id));
      }
    };
    window.addEventListener('storage', onStorage);

    return () => window.removeEventListener('storage', onStorage);
  }, [board.id]);
  const value =
    frame === null
      ? (drafts.unbound ?? (sampleUntouched ? SAMPLE_SOURCE : ''))
      : (drafts.frames?.[frame.id] ?? frame.source?.text ?? '');

  // Arming and status are keyed to the text (and link) that earned them, so
  // typing or relinking dismisses them by derivation, not by effect.
  const armedKey = `${linkedFrameId ?? ''}\u0000${value}`;
  const armed = armedText === armedKey ? armedText : null;
  const status = statusText?.forValue === value ? statusText.message : null;
  const diagnostics = useMemo(() => diagnoseSource(value), [value]);
  const diagnosticLines = new Map<number, 'error' | 'warning'>();
  for (const diagnostic of diagnostics) {
    const { line } = diagnostic.span.start;
    if (diagnosticLines.get(line) !== 'error') {
      diagnosticLines.set(line, diagnostic.severity);
    }
  }
  const errorCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === 'error'
  ).length;
  const state = sourceState(frame?.source, value);
  const shapeIds = new Set(board.shapes.map((shape) => shape.id));
  const generatedPresent =
    frame?.source?.generatedIds.filter((id) => shapeIds.has(id)).length ?? 0;
  const clearMode =
    frame !== null && value.trim() === '' && generatedPresent > 0;
  const label =
    frame === null
      ? ''
      : (frame.text?.trim().split('\n')[0] ?? '') ||
        titleTextOf(frame.source?.text ?? '') ||
        'frame';
  const onChange = (next: string) => {
    setSampleUntouched(false);
    if (frame !== null) {
      const stored = frame.source?.text ?? '';
      const frames =
        next === stored
          ? Object.fromEntries(
              Object.entries(drafts.frames ?? {}).filter(
                ([id]) => id !== frame.id
              )
            )
          : { ...drafts.frames, [frame.id]: next };
      const nextDrafts: CodeDrafts = { ...drafts, frames };
      setDrafts(nextDrafts);
      saveCodeDrafts(board.id, nextDrafts);
      return;
    }
    const nextDrafts: CodeDrafts = { ...drafts, unbound: next };
    setDrafts(nextDrafts);
    saveCodeDrafts(board.id, nextDrafts);
  };
  const unlink = () => {
    onLinkedFrameChange(null);
    if (drafts.unbound === undefined) {
      setSampleUntouched(true);
    }
    setArmedText(null);
    setStatusText(null);
  };
  const runApply = (force = false) => {
    const outcome =
      frame === null
        ? editor.generateSource(
            value,
            viewport === undefined ? {} : { viewport }
          )
        : editor.applySource(frame.id, clearMode ? '' : value, { force });

    if (outcome.status === 'needs-confirm') {
      setConfirming(true);
      return;
    }
    if (outcome.status === 'rejected' || outcome.status === 'missing') {
      setStatusText({
        forValue: value,
        message:
          outcome.status === 'rejected'
            ? 'Couldn’t draw this. Check the code and try again.'
            : 'That frame is gone — code kept as draft.',
      });
      return;
    }

    setConfirming(false);
    setArmedText(null);
    if (outcome.status === 'generated') {
      const cleared: CodeDrafts =
        drafts.frames === undefined ? {} : { frames: drafts.frames };
      setDrafts(cleared);
      saveCodeDrafts(board.id, cleared);
      if (outcome.frameId !== undefined) {
        onLinkedFrameChange(outcome.frameId);
      }
      setStatusText({
        forValue: value,
        message: force
          ? 'Rebuilt from the code. You can undo this.'
          : tally(outcome, 'Added'),
      });
      return;
    }
    if (frame !== null) {
      const frames = Object.fromEntries(
        Object.entries(drafts.frames ?? {}).filter(([id]) => id !== frame.id)
      );
      const cleared: CodeDrafts = { ...drafts, frames };
      setDrafts(cleared);
      saveCodeDrafts(board.id, cleared);
    }
    setStatusText({
      forValue: value,
      message: clearMode
        ? 'Cleared diagram. Undo restores it.'
        : force
          ? 'Rebuilt from the code. You can undo this.'
          : tally(outcome, 'Updated'),
    });
  };
  const tryApply = () => {
    if (value.trim() === '' && !clearMode) {
      return;
    }
    if (!clearMode && errorCount > 0 && armed === null) {
      setArmedText(armedKey);
      return;
    }
    runApply(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) {
      return;
    }
    event.preventDefault();
    tryApply();
  };
  const onDiagnostic = (event: MouseEvent<HTMLButtonElement>) => {
    const line = Number(event.currentTarget.dataset.line);
    const column = Number(event.currentTarget.dataset.column);
    if (Number.isInteger(line)) {
      // biome-ignore lint/suspicious/noUnnecessaryConditions: the mounted editor sets its handle
      editorRef.current?.revealLine(
        line,
        Number.isInteger(column) ? column : 1
      );
    }
  };

  /** Cancels the stale confirmation, leaving board and text untouched. */
  const cancelConfirm = () => setConfirming(false);

  /** Confirms the stale confirmation, forcing the apply it paused. */
  const confirmApply = () => runApply(true);
  const buttonLabel = clearMode
    ? 'Clear diagram'
    : armed === null
      ? frame === null
        ? 'Generate diagram'
        : 'Update diagram'
      : frame === null
        ? 'Generate anyway'
        : 'Apply anyway';

  return (
    <section
      className='flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-3'
      data-testid='code'
    >
      {frame === null ? null : (
        <div
          className={`flex items-start justify-between gap-2 rounded border px-2 py-1 text-xs ${
            state.stale
              ? 'border-amber-500/50 bg-amber-500/10'
              : 'border-border bg-muted'
          }`}
          data-testid='code-link'
        >
          {state.stale ? (
            <span>
              {`“${label}” was edited on the canvas. Updating from this code replaces those edits.`}
              <span className='block'>
                {`${generatedPresent} shapes this code generated are still on the canvas.`}
              </span>
            </span>
          ) : (
            <span>{`Editing “${label}”. Updating replaces it and keeps shapes added by hand.`}</span>
          )}
          <Button
            aria-label='Stop editing this diagram'
            data-testid='code-unlink'
            onClick={unlink}
            size='icon-xs'
            variant='ghost'
          >
            <IconX />
          </Button>
        </div>
      )}
      {frame !== null && state.pending ? (
        <p
          className='rounded border border-border bg-muted px-2 py-1 text-xs'
          data-testid='code-pending'
        >
          Pending — not applied
        </p>
      ) : null}
      <SourceEditor
        diagnostics={diagnosticLines}
        onChange={onChange}
        onKeyDown={onKeyDown}
        ref={editorRef}
        value={value}
      />
      {armed !== null && errorCount > 0 ? (
        <p
          className='rounded border border-border px-2 py-1 text-xs'
          data-testid='code-armed'
          role='alert'
        >
          {errorCount === 1
            ? '⚠ 1 error — that line will be skipped'
            : `⚠ ${errorCount} errors — those lines will be skipped`}
        </p>
      ) : null}
      {diagnostics.length > 0 ? (
        <ul
          aria-label='Diagnostics'
          className='flex shrink-0 flex-col gap-1'
          data-testid='code-diagnostics'
        >
          {diagnostics.map((diagnostic, index) => (
            <li key={`${diagnostic.span.start.line}-${index}`}>
              <button
                className={`w-full rounded border border-border px-2 py-1 text-left text-xs hover:bg-muted ${
                  diagnostic.severity === 'error'
                    ? 'text-destructive'
                    : 'text-muted-foreground'
                }`}
                data-column={diagnostic.span.start.column}
                data-line={diagnostic.span.start.line}
                data-severity={diagnostic.severity}
                data-testid='code-diagnostic'
                onClick={onDiagnostic}
                type='button'
              >
                <span className='font-medium'>{diagnostic.severity}</span>
                <span> · {diagnostic.message}</span>
                <span className='ml-1 opacity-70'>
                  Line {diagnostic.span.start.line}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {status === null ? null : (
        <p className='text-xs' data-testid='code-status' role='status'>
          {status}
        </p>
      )}
      <p className='text-muted-foreground text-xs' id='code-hint'>
        {platform === 'macos'
          ? `⌘ + ↵ to ${frame === null ? 'generate' : 'update'}`
          : `Ctrl + ↵ to ${frame === null ? 'generate' : 'update'}`}
      </p>
      <Button
        data-testid='code-apply'
        disabled={value.trim() === '' && !clearMode}
        onClick={tryApply}
        size='sm'
        variant='outline'
      >
        {buttonLabel}
      </Button>
      {value.trim() === '' && !clearMode ? (
        <p
          className='text-muted-foreground text-xs'
          data-testid='code-empty-hint'
        >
          Nothing to draw yet. Add a node or an edge.
        </p>
      ) : null}
      <CodeStaleDialog
        confirmLabel={clearMode ? 'Clear anyway' : 'Apply anyway'}
        label={label}
        onCancel={cancelConfirm}
        onConfirm={confirmApply}
        open={confirming}
        remaining={generatedPresent}
      />
    </section>
  );
};
