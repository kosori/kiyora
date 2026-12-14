'use client';

import type { Viewport } from '@kiyora/editor';
import { sourceState } from '@kiyora/editor';
import { useBoard, useEditor } from '@kiyora/editor/react';
import type { Board, FrameShape, Measurer } from '@kiyora/model';
import { convertMermaid, diagnoseSource, titleTextOf } from '@kiyora/model';
import type { KeyboardEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '~/components/ui/button';
import { createTextMeasurer } from '~/lib/text-measurer';
import { CodeDiagnosticList } from './code-diagnostic-list';
import { CodeLinkChip } from './code-link-chip';
import { CodeMermaidHint } from './code-mermaid-hint';
import { SAMPLE_SOURCE } from './code-sample';
import { CodeStaleDialog } from './code-stale-dialog';
import type { CodeDrafts } from './source-drafts';
import { SourceEditor, type SourceEditorHandle } from './source-editor';
import { useCodeDrafts } from './use-code-drafts';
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
  // Made only after the fonts are ready, so widths are never taken from a
  // fallback face the labels do not draw in; one promise serves every apply.
  const measurerRef = useRef<Promise<Measurer> | null>(null);
  const { drafts, reloadDrafts, replaceDrafts, saveFailed } = useCodeDrafts(
    board.id
  );
  const [sampleUntouched, setSampleUntouched] = useState(true);
  const [armedText, setArmedText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<{
    forValue: string;
    message: string;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [convertedFrom, setConvertedFrom] = useState<string | null>(null);
  const foundFrame =
    linkedFrameId === null
      ? undefined
      : board.shapes.find((shape) => shape.id === linkedFrameId);
  const frame = foundFrame?.kind === 'frame' ? foundFrame : null;
  useEffect(() => {
    // biome-ignore lint/suspicious/noUnnecessaryConditions: the mounted editor sets its handle before effects run
    editorRef.current?.focus();
  }, []);

  // Unlinking re-reads the stored drafts, so a transferred orphan draft shows.
  useEffect(() => {
    if (linkedFrameId === null) {
      reloadDrafts();
    }
  }, [linkedFrameId, reloadDrafts]);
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
  const converted = useMemo(() => convertMermaid(value), [value]);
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
      replaceDrafts(nextDrafts);
      return;
    }
    const nextDrafts: CodeDrafts = { ...drafts, unbound: next };
    replaceDrafts(nextDrafts);
  };
  const unlink = () => {
    onLinkedFrameChange(null);
    if (drafts.unbound === undefined) {
      setSampleUntouched(true);
    }
    setArmedText(null);
    setStatusText(null);
  };
  const runApply = async (force = false, textOverride?: string) => {
    // Any attempt closes the confirmation first, so a rejection is never trapped behind it.
    setConfirming(false);
    const text = textOverride ?? value;
    measurerRef.current ??= document.fonts.ready.then(() =>
      createTextMeasurer()
    );
    const measure = await measurerRef.current;
    const applied = clearMode ? '' : text;
    const outcome =
      frame === null
        ? editor.generateSource(text, {
            measure,
            ...(viewport === undefined ? {} : { viewport }),
          })
        : editor.applySource(frame.id, applied, { force, measure });

    if (outcome.status === 'needs-confirm') {
      setConfirming(true);
      return;
    }
    if (outcome.status === 'rejected' || outcome.status === 'missing') {
      setStatusText({
        forValue: text,
        message:
          outcome.status === 'rejected'
            ? 'Couldn’t draw this. Check the code and try again.'
            : 'That frame is gone — code kept as draft.',
      });
      return;
    }

    setArmedText(null);
    if (outcome.status === 'generated') {
      const cleared: CodeDrafts =
        drafts.frames === undefined ? {} : { frames: drafts.frames };
      replaceDrafts(cleared);
      if (outcome.frameId !== undefined) {
        onLinkedFrameChange(outcome.frameId);
      }
      setStatusText({
        forValue: text,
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
      replaceDrafts(cleared);
    }
    setStatusText({
      forValue: text,
      message: clearMode
        ? 'Cleared diagram. Undo restores it.'
        : force
          ? 'Rebuilt from the code. You can undo this.'
          : tally(outcome, 'Updated'),
    });
  };
  const tryApply = async () => {
    if (value.trim() === '' && !clearMode) {
      return;
    }
    if (!clearMode && errorCount > 0 && armed === null) {
      setArmedText(armedKey);
      return;
    }
    await runApply(false);
  };
  /** Leaves the converted text in the editor and remembers it for the note. */
  const convertNow = () => {
    if (converted === null) {
      return;
    }
    onChange(converted.text);
    setConvertedFrom(converted.text);
  };
  /** Converts first, then applies the converted text in the same gesture. */
  const convertAndApply = async () => {
    if (converted === null) {
      tryApply();
      return;
    }
    onChange(converted.text);
    setConvertedFrom(converted.text);
    const errors = diagnoseSource(converted.text).filter(
      (diagnostic) => diagnostic.severity === 'error'
    ).length;
    if (errors > 0 && armed === null) {
      setArmedText(`${linkedFrameId ?? ''}\u0000${converted.text}`);
      return;
    }
    await runApply(false, converted.text);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) {
      return;
    }
    event.preventDefault();
    if (converted === null) {
      tryApply();
    } else {
      convertAndApply();
    }
  };
  const revealDiagnostic = (line: number, column: number) => {
    // biome-ignore lint/suspicious/noUnnecessaryConditions: the mounted editor sets its handle
    editorRef.current?.revealLine(line, column);
  };

  /** Cancels the stale confirmation, leaving board and text untouched. */
  const cancelConfirm = () => setConfirming(false);
  /** Confirms the stale confirmation, forcing the apply it paused. */
  const confirmApply = () => runApply(true);
  const buttonLabel = clearMode
    ? 'Clear diagram'
    : armed === null
      ? converted === null
        ? frame === null
          ? 'Generate diagram'
          : 'Update diagram'
        : frame === null
          ? 'Convert Mermaid & generate'
          : 'Convert Mermaid & update'
      : frame === null
        ? 'Generate anyway'
        : 'Apply anyway';

  return (
    <section
      className='flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-3'
      data-testid='code'
    >
      {frame === null ? null : (
        <CodeLinkChip
          generatedPresent={generatedPresent}
          label={label}
          onUnlink={unlink}
          stale={state.stale}
        />
      )}
      {frame !== null && state.pending ? (
        <p
          className='rounded border border-border bg-muted px-2 py-1 text-xs'
          data-testid='code-pending'
        >
          Pending — not applied
        </p>
      ) : null}
      <CodeMermaidHint onConvert={convertNow} value={value} />
      <SourceEditor
        diagnostics={diagnosticLines}
        onChange={onChange}
        onKeyDown={onKeyDown}
        ref={editorRef}
        value={value}
      />
      {saveFailed ? (
        <p
          className='text-destructive text-xs'
          data-testid='code-draft-save-status'
          role='status'
        >
          Draft couldn't be saved in this browser.
        </p>
      ) : null}
      {convertedFrom !== null && convertedFrom === value ? (
        <p
          className='text-muted-foreground text-xs'
          data-testid='code-mermaid-note'
        >
          Converted from Mermaid.
        </p>
      ) : null}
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
      <CodeDiagnosticList
        diagnostics={diagnostics}
        onSelect={revealDiagnostic}
      />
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
        onClick={converted === null ? tryApply : convertAndApply}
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
        confirmLabel={clearMode ? 'Clear diagram' : 'Use code version'}
        label={label}
        onCancel={cancelConfirm}
        onConfirm={confirmApply}
        open={confirming}
        remaining={generatedPresent}
      />
    </section>
  );
};
