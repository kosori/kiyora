'use client';

import type {
  KeyboardEvent,
  ChangeEvent as ReactChangeEvent,
  Ref,
} from 'react';
import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  highlightSource,
  type SourceToken,
  type SourceTokenKind,
} from './code-highlight';

/** What a panel can ask the editor to do: focus it, or reveal one place in it. */
export type SourceEditorHandle = {
  focus: () => void;
  getTextarea: () => HTMLTextAreaElement | null;
  revealLine: (line: number, column: number) => void;
};

type Props = {
  /** Per-line diagnostic severity, keyed by one-based line. */
  diagnostics: ReadonlyMap<number, 'error' | 'warning'>;
  onChange: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  ref?: Ref<SourceEditorHandle>;
  value: string;
};

/** The text layer both the coloured backdrop and the textarea share. */
const LAYER_CLASS = 'p-2 font-mono text-xs leading-5 whitespace-pre';

/** The drawing ink of each token kind over the panel's card. */
const TOKEN_CLASS: Record<SourceTokenKind, string> = {
  'attr-key': 'text-amber-500',
  'attr-value': 'text-amber-300',
  comment: 'text-muted-foreground italic',
  connector: 'text-sky-400',
  keyword: 'text-violet-400',
  number: 'text-orange-300',
  plain: '',
  string: 'text-green-400',
};

/**
 * One line of the coloured backdrop: its tokens, and — when the line carries
 * a diagnostic — the wash and edge that mark it. An empty line still takes
 * its row, so the backdrop and the textarea keep the same heights.
 */
const HighlightLine = ({
  diagnostics,
  line,
  severity,
}: {
  diagnostics: SourceToken[];
  line: number;
  severity: 'error' | 'warning' | undefined;
}) => (
  <div
    className={
      severity === 'error'
        ? '-ml-[2px] border-l-2 border-l-red-500 bg-red-500/10 pl-[2px]'
        : severity === 'warning'
          ? '-ml-[2px] border-l-2 border-l-amber-500 bg-amber-500/10 pl-[2px]'
          : undefined
    }
    data-line={line}
  >
    {diagnostics.map((token, index) =>
      token.kind === 'plain' ? (
        <span key={index}>{token.text}</span>
      ) : (
        <span className={TOKEN_CLASS[token.kind]} key={index}>
          {token.text}
        </span>
      )
    )}
    {diagnostics.length === 0 ? '\u00a0' : null}
  </div>
);

/**
 * The code editor: a textarea over a coloured backdrop of the same text. The
 * textarea's ink is transparent and its caret is not, so the words a person
 * reads are the backdrop's and the words they type are the textarea's; the
 * two layers share one text style and scroll together. While an IME
 * composition runs, the backdrop hides and the textarea shows its own ink, so
 * the composing text is never doubled.
 */
export const SourceEditor = ({
  diagnostics,
  onChange,
  onKeyDown,
  ref,
  value,
}: Props) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLPreElement>(null);
  const [composing, setComposing] = useState(false);
  const lines = useMemo(() => highlightSource(value), [value]);

  /** Forwards the textarea's text on a change. */
  const onTextChange = (event: ReactChangeEvent<HTMLTextAreaElement>) => {
    onChange(event.target.value);
  };

  /** Marks the composition's start, hiding the backdrop until it ends. */
  const onCompositionStart = () => setComposing(true);

  /** Marks the composition's end, bringing the backdrop back. */
  const onCompositionEnd = () => setComposing(false);

  /** Mirrors the textarea's scroll onto the backdrop. */
  const syncScroll = useCallback(() => {
    const textarea = textareaRef.current;
    const backdrop = backdropRef.current;
    if (textarea === null || backdrop === null) {
      return;
    }
    backdrop.scrollTop = textarea.scrollTop;
    backdrop.scrollLeft = textarea.scrollLeft;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => textareaRef.current?.focus(),
      getTextarea: () => textareaRef.current,
      revealLine: (line, column) => {
        const textarea = textareaRef.current;
        if (textarea === null) {
          return;
        }
        const rows = value.split('\n');
        let caret = 0;
        for (let current = 1; current < line; current += 1) {
          caret += (rows[current - 1]?.length ?? 0) + 1;
        }
        caret += Math.max(0, column - 1);
        textarea.focus();
        textarea.setSelectionRange(
          Math.min(caret, value.length),
          Math.min(caret, value.length)
        );
        textarea.scrollTop = Math.max(0, (line - 1) * 20 - 40);
        textarea.scrollLeft = Math.max(0, (column - 1) * 7.2 - 40);
        syncScroll();
      },
    }),
    [syncScroll, value]
  );

  return (
    <div className='relative min-h-40 flex-1 overflow-hidden rounded border border-border bg-background'>
      <pre
        aria-hidden='true'
        className={`${LAYER_CLASS} pointer-events-none absolute inset-0 overflow-hidden ${
          composing ? 'opacity-0' : ''
        }`}
        ref={backdropRef}
        style={{ tabSize: 2 }}
      >
        {lines.map((tokens, index) => (
          <HighlightLine
            diagnostics={tokens}
            key={index}
            line={index + 1}
            severity={diagnostics.get(index + 1)}
          />
        ))}
      </pre>
      <textarea
        aria-label='Source'
        className={`${LAYER_CLASS} absolute inset-0 resize-none overflow-auto bg-transparent outline-none selection:bg-blue-500/30 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 ${
          composing ? 'text-inherit' : 'text-transparent caret-current'
        }`}
        data-testid='code-source'
        onChange={onTextChange}
        onCompositionEnd={onCompositionEnd}
        onCompositionStart={onCompositionStart}
        onKeyDown={onKeyDown}
        onScroll={syncScroll}
        ref={textareaRef}
        spellCheck={false}
        style={{ tabSize: 2 }}
        value={value}
        wrap='off'
      />
    </div>
  );
};
