'use client';

import type { Diagnostic } from '@kiyora/dsl';
import type { MouseEvent } from 'react';

type Props = {
  diagnostics: readonly Diagnostic[];
  /** Reveal one diagnostic's line in the editor. */
  onSelect: (line: number, column: number) => void;
};

/**
 * The panel's diagnostic list: one button per diagnostic, severity first,
 * so clicking a problem puts its line on screen.
 */
export const CodeDiagnosticList = ({ diagnostics, onSelect }: Props) => {
  if (diagnostics.length === 0) {
    return null;
  }
  const onDiagnostic = (event: MouseEvent<HTMLButtonElement>) => {
    const line = Number(event.currentTarget.dataset.line);
    const column = Number(event.currentTarget.dataset.column);
    onSelect(line, Number.isInteger(column) ? column : 1);
  };

  return (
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
  );
};
