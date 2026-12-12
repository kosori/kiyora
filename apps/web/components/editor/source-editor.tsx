'use client';

import { parse } from '@kiyora/dsl';
import type {
  KeyboardEvent,
  ChangeEvent as ReactChangeEvent,
  MouseEvent as ReactMouseEvent,
  Ref,
} from 'react';
import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type SuggestionItem, suggestionsFor } from './code-autocomplete';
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

/** The id of the completion listbox, named by the textarea's combobox. */
const LIST_ID = 'code-ac-list';

/** An open completion list: its items, the active one, and where an accept replaces from. */
type Popup = {
  activeIndex: number;
  items: readonly SuggestionItem[];
  replaceFrom: number;
};

/** The graph node labels a source parses to, or none for another diagram kind. */
const nodeNamesOf = (text: string): string[] => {
  const { diagram } = parse(text);

  return diagram.kind === 'graph'
    ? diagram.nodes.map((node) => node.label)
    : [];
};

/** The caret's zero-based line and column in `text`. */
const caretAt = (
  text: string,
  caret: number
): { column: number; line: number } => {
  const before = text.slice(0, caret);
  const lineStart = before.lastIndexOf('\n') + 1;

  return {
    column: caret - lineStart,
    line: before.split('\n').length - 1,
  };
};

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
  const [popup, setPopup] = useState<Popup | null>(null);
  const [suppressedAt, setSuppressedAt] = useState<{
    caret: number;
    value: string;
  } | null>(null);
  const [caretPos, setCaretPos] = useState({ column: 0, line: 0 });
  const lines = useMemo(() => highlightSource(value), [value]);

  /** Accepts one completion: replaces its token, then puts the caret after the insert. */
  const accept = (item: SuggestionItem, from: number) => {
    const textarea = textareaRef.current;
    const caret = textarea?.selectionStart ?? caretPos.column;
    const next = value.slice(0, from) + item.insert + value.slice(caret);
    onChange(next);
    setPopup(null);
    const position = from + item.insert.length;
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(position, position);
      setCaretPos(caretAt(next, position));
    });
  };

  /** Forwards the textarea's text on a change, opening completions at the new caret. */
  const onTextChange = (event: ReactChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    const caret = event.target.selectionStart ?? next.length;
    setCaretPos(caretAt(next, caret));
    const composingEvent = event.nativeEvent as InputEvent;
    if (!(composingEvent.isComposing || composing)) {
      const suggestions = suggestionsFor(next, caret, nodeNamesOf(next));
      const suppressed =
        suppressedAt?.value === next && suppressedAt.caret === caret;
      if (suggestions !== null && !suppressed) {
        setPopup({
          activeIndex: 0,
          items: suggestions.items,
          replaceFrom: suggestions.replaceFrom,
        });
      } else if (suggestions === null) {
        setPopup(null);
      }
    }
    onChange(next);
  };

  /** Keeps the listbox under the caret after a click or an arrow move. */
  const onSelect = () => {
    const caret = textareaRef.current?.selectionStart ?? 0;
    setCaretPos(caretAt(value, caret));
  };

  /** Marks the composition's start, hiding the backdrop until it ends. */
  const onCompositionStart = () => setComposing(true);

  /** Marks the composition's end, bringing the backdrop back. */
  const onCompositionEnd = () => setComposing(false);

  /** Accepts one listed completion with the mouse, keeping the textarea's focus. */
  const onOptionMouseDown =
    (item: SuggestionItem, from: number) =>
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      accept(item, from);
    };

  /**
   * The listbox's keys, before the panel's. Mod+Enter is the panel's apply and
   * is never consumed here, so it bubbles on to the panel handler unchanged;
   * while the list is open the arrows cycle it, Enter accepts the active item,
   * Tab accepts the first, and Escape closes it until the text or caret moves.
   */
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      onKeyDown?.(event);
      return;
    }
    if (
      event.ctrlKey &&
      !event.metaKey &&
      (event.code === 'Space' || event.key === ' ')
    ) {
      event.preventDefault();
      const caret = event.currentTarget.selectionStart ?? value.length;
      const suggestions = suggestionsFor(value, caret, nodeNamesOf(value));
      setSuppressedAt(null);
      if (suggestions !== null) {
        setPopup({
          activeIndex: 0,
          items: suggestions.items,
          replaceFrom: suggestions.replaceFrom,
        });
      }
      return;
    }
    if (popup !== null && popup.items.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setPopup({
          ...popup,
          activeIndex:
            (popup.activeIndex + step + popup.items.length) %
            popup.items.length,
        });
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const item = popup.items[popup.activeIndex];
        if (item !== undefined) {
          accept(item, popup.replaceFrom);
        }
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        const [item] = popup.items;
        if (item !== undefined) {
          accept(item, popup.replaceFrom);
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        const caret = event.currentTarget.selectionStart ?? value.length;
        setSuppressedAt({ caret, value });
        setPopup(null);
        return;
      }
    }
    onKeyDown?.(event);
  };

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
        aria-activedescendant={
          popup === null ? undefined : `code-ac-${popup.activeIndex}`
        }
        aria-autocomplete='list'
        aria-controls={LIST_ID}
        aria-expanded={popup !== null}
        aria-label='Source'
        className={`${LAYER_CLASS} absolute inset-0 resize-none overflow-auto bg-transparent outline-none selection:bg-blue-500/30 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 ${
          composing ? 'text-inherit' : 'text-transparent caret-current'
        }`}
        data-testid='code-source'
        onChange={onTextChange}
        onCompositionEnd={onCompositionEnd}
        onCompositionStart={onCompositionStart}
        onKeyDown={handleKeyDown}
        onScroll={syncScroll}
        onSelect={onSelect}
        ref={textareaRef}
        role='combobox'
        spellCheck={false}
        style={{ tabSize: 2 }}
        value={value}
        wrap='off'
      />
      {popup === null || popup.items.length === 0 ? null : (
        <div
          aria-label='Suggestions'
          className='absolute z-20 max-h-40 min-w-36 overflow-y-auto rounded border border-border bg-background py-1 shadow-md'
          id={LIST_ID}
          role='listbox'
          style={{
            left: `min(calc(0.5rem + ${caretPos.column}ch), calc(100% - 9.5rem))`,
            top: `min(calc(0.5rem + ${(caretPos.line + 1) * 20}px), calc(100% - 10.5rem))`,
          }}
        >
          {popup.items.map((item, index) => (
            <div
              aria-selected={index === popup.activeIndex}
              className={`cursor-pointer px-2 py-0.5 font-mono text-xs ${
                index === popup.activeIndex ? 'bg-muted' : ''
              }`}
              id={`code-ac-${index}`}
              key={`${item.label}-${index}`}
              onMouseDown={onOptionMouseDown(item, popup.replaceFrom)}
              role='option'
              tabIndex={-1}
            >
              {item.insert}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
