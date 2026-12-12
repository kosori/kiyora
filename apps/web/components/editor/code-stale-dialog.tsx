'use client';

import { useEffect, useRef } from 'react';
import { Button } from '~/components/ui/button';

type Props = {
  /** What the confirm button does to the stale diagram. */
  confirmLabel: string;
  /** The frame's name, as the linked chip shows it. */
  label: string;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  /** How many shapes this code generated are still on the canvas. */
  remaining: number;
};

/**
 * The stale confirmation: applying over a frame whose generated shapes were
 * edited by hand discards those edits, so the panel asks first and cancelling
 * changes nothing. Shapes added inside the frame by hand are not generated
 * shapes and always survive.
 */
export const CodeStaleDialog = ({
  confirmLabel,
  label,
  onCancel,
  onConfirm,
  open,
  remaining,
}: Props) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) {
      return;
    }
    if (open && !element.open) {
      element.showModal();
      return;
    }
    if (!open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      aria-label='What you have on the canvas'
      className='m-auto w-80 rounded-lg border border-border bg-background p-6 text-foreground outline-none backdrop:bg-foreground/20'
      data-testid='code-confirm'
      onClose={onCancel}
      ref={dialogRef}
    >
      <h2 className='font-heading font-semibold text-base'>
        What you have on the canvas.
      </h2>
      <p className='mt-2 text-muted-foreground text-xs'>
        {`“${label}” was edited on the canvas. Updating from this code replaces those edits. `}
        {`${remaining} shapes this code generated are still on the canvas.`}
      </p>
      <div className='mt-4 flex justify-end gap-2'>
        <Button
          data-testid='code-confirm-cancel'
          onClick={onCancel}
          size='sm'
          variant='outline'
        >
          Keep canvas
        </Button>
        <Button data-testid='code-confirm-apply' onClick={onConfirm} size='sm'>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
};
