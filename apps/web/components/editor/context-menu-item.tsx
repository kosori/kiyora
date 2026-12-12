'use client';

import {
  commandId,
  keyshortcutsFor,
  type ContextMenuItem as MenuItem,
} from '@kiyora/editor';
import { useCallback } from 'react';
import { Button } from '~/components/ui/button';
import { usePlatform } from './use-platform';

type Props = {
  item: MenuItem;
  onChoose: (item: MenuItem) => void;
};

/** One command in the context menu: its copy, and whether the selection allows it. */
export const ContextMenuItem = ({ item, onChoose }: Props) => {
  const platform = usePlatform();
  const choose = useCallback(() => onChoose(item), [item, onChoose]);

  return (
    <Button
      aria-keyshortcuts={
        item.type === 'command'
          ? keyshortcutsFor(item.command, platform)
          : undefined
      }
      className='w-full justify-start font-normal'
      data-testid={
        item.type === 'command'
          ? `context-menu-${commandId(item.command)}`
          : 'context-menu-edit-as-code'
      }
      disabled={item.disabled}
      onClick={choose}
      role='menuitem'
      size='sm'
      variant='ghost'
    >
      {item.label}
    </Button>
  );
};
