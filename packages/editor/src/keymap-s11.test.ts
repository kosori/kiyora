import { resolveKey, shortcutReference } from '@kiyora/editor';
import { describe, expect, it } from 'vitest';

describe('the S11 keys', () => {
  it('binds the shifted digits to fit, focus-selection and reset', () => {
    expect(resolveKey({ key: '!', shift: true })).toEqual({
      action: 'fit',
      kind: 'camera',
    });
    expect(resolveKey({ key: '1', shift: true })).toEqual({
      action: 'fit',
      kind: 'camera',
    });
    expect(resolveKey({ key: '@', shift: true })).toEqual({
      action: 'focus-selection',
      kind: 'camera',
    });
    expect(resolveKey({ key: ')', shift: true })).toEqual({
      action: 'reset',
      kind: 'camera',
    });
    expect(resolveKey({ command: true, key: '0' })).toEqual({
      action: 'reset',
      kind: 'camera',
    });
    expect(resolveKey({ key: '1' })).toBeNull();
  });

  it('shows the camera keys in the reference, read from the keymap', () => {
    const rows = shortcutReference('other');

    expect(rows.find((row) => row.label === 'Zoom to fit')?.keys).toEqual([
      'Shift + 1',
    ]);
    expect(rows.find((row) => row.label === 'Zoom to selection')?.keys).toEqual(
      ['Shift + 2']
    );
    expect(rows.find((row) => row.label === 'Reset view')?.keys).toEqual([
      'Shift + 0',
      'Ctrl + 0',
    ]);
  });

  it('binds o to the ellipse tool, leaving command-o to open-file', () => {
    expect(resolveKey({ key: 'o' })).toEqual({
      kind: 'tool',
      tool: 'ellipse',
    });
    expect(resolveKey({ command: true, key: 'o' })).toEqual({
      kind: 'open-file',
    });

    const rows = shortcutReference('other');

    expect(rows.find((row) => row.label === 'Ellipse')?.keys).toEqual(['O']);
    expect(rows.find((row) => row.label === 'Open file')?.keys).toEqual([
      'Ctrl + O',
    ]);
  });

  it('binds select-all on the command key only', () => {
    expect(resolveKey({ command: true, key: 'a' })).toEqual({
      kind: 'select-all',
    });
    expect(resolveKey({ command: true, key: 'a', shift: true })).toBeNull();
    expect(resolveKey({ key: 'a' })).toBeNull();
    expect(
      shortcutReference('other').find((row) => row.label === 'Select all')?.keys
    ).toEqual(['Ctrl + A']);
  });

  it('aliases zen to Alt+Z beside the backslash', () => {
    expect(resolveKey({ alt: true, key: 'z' })).toEqual({ kind: 'zen' });
    expect(
      shortcutReference('other').find((row) => row.label === 'Zen mode')?.keys
    ).toEqual(['\\', 'Alt + Z']);
  });
});
