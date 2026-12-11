'use client';

import { convertMermaid } from '@kiyora/model';
import { Button } from '~/components/ui/button';

type Props = {
  /** Converting `value`, and leaving the converted text in the editor. */
  onConvert: () => void;
  /** The panel's current text. */
  value: string;
};

/**
 * The Mermaid hint: when the text reads as a Mermaid diagram the converter
 * covers, say so and offer the conversion; native text earns nothing here.
 */
export const CodeMermaidHint = ({ onConvert, value }: Props) => {
  if (convertMermaid(value) === null) {
    return null;
  }

  return (
    <div
      className='flex items-center justify-between gap-2 rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-xs'
      data-testid='code-mermaid-hint'
    >
      <span>Looks like Mermaid.</span>
      <Button
        data-testid='code-mermaid-convert'
        onClick={onConvert}
        size='sm'
        variant='outline'
      >
        Convert now
      </Button>
    </div>
  );
};
