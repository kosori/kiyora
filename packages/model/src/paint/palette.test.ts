import { COLORS, CORNERS, FILLS } from '@kiyora/dsl';
import {
  contrastForeground,
  cornerSchema,
  DASHES,
  dashSchema,
  FILL_ALPHA,
  FOREGROUND,
  fillStyleSchema,
  GROUP_ALPHA,
  PALETTE,
  paletteColourSchema,
} from '@kiyora/model';
import { describe, expect, it } from 'vitest';

const sorted = (values: readonly string[]): string[] => [...values].sort();

describe('the palette', () => {
  it('names exactly the grammar colours, so a colour added to either side fails here', () => {
    expect(sorted(paletteColourSchema.options)).toEqual(sorted(COLORS));
    expect(sorted(Object.keys(PALETTE))).toEqual(sorted(COLORS));
  });

  it('fills exactly the grammar fill styles, so a style added to either side fails here', () => {
    expect(sorted(fillStyleSchema.options)).toEqual(sorted(FILLS));
  });

  it('keeps the foreground outside the palette, so the grammar still names nine colours', () => {
    expect(sorted(COLORS)).not.toContain(FOREGROUND);
    expect(sorted(Object.keys(PALETTE))).not.toContain(FOREGROUND);
  });

  it('names exactly the grammar corners, so a corner added to either side fails here', () => {
    expect(sorted(cornerSchema.options)).toEqual(sorted(CORNERS));
  });

  it('paints pastel at 0.35 and a group container at 0.1', () => {
    expect(FILL_ALPHA).toEqual({ bold: 1, outline: 0, pastel: 0.35 });
    expect(GROUP_ALPHA).toBe(0.1);
  });

  it('picks ink over a tinted fill and paper over a saturated one', () => {
    expect(contrastForeground('rgba(25, 113, 194, 0.35)', 'light')).toBe(
      '#1e1e1e'
    );
    expect(contrastForeground('#1971c2', 'light')).toBe('#ffffff');
    // Dark blue pastel (116, 192, 252 at 0.35 over the dark canvas) stays dark, so paper reads.
    expect(contrastForeground('rgba(116, 192, 252, 0.35)', 'dark')).toBe(
      '#ffffff'
    );
  });

  it('offers the three stroke patterns a provisional stroke needs', () => {
    expect(sorted(dashSchema.options)).toEqual(sorted(DASHES));
    expect(sorted(DASHES)).toEqual(['dashed', 'dotted', 'solid']);
  });
});
