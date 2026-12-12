'use client';

import { IconX } from '@tabler/icons-react';
import { Button } from '~/components/ui/button';

type Props = {
  /** How many shapes this code generated are still on the canvas. */
  generatedPresent: number;
  /** The linked frame's name. */
  label: string;
  /** Stop editing this diagram. */
  onUnlink: () => void;
  /** Whether the generated shapes were edited by hand since. */
  stale: boolean;
};

/**
 * The linked-frame chip: names the diagram the panel writes to, warns when
 * its generated shapes were edited by hand, and offers the unlink.
 */
export const CodeLinkChip = ({
  generatedPresent,
  label,
  onUnlink,
  stale,
}: Props) => (
  <div
    className={`flex items-start justify-between gap-2 rounded border px-2 py-1 text-xs ${
      stale ? 'border-amber-500/50 bg-amber-500/10' : 'border-border bg-muted'
    }`}
    data-testid='code-link'
  >
    {stale ? (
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
      onClick={onUnlink}
      size='icon-xs'
      variant='ghost'
    >
      <IconX />
    </Button>
  </div>
);
