import { LAYOUT_NODE, type Measurer, sizeOfLabel } from '@kiyora/model';
import { describe, expect, it } from 'vitest';

/** A deterministic measurer: every character is ten board units wide. */
const fake: Measurer = (run) => run.text.length * 10;

describe('sizing a node by its label', () => {
  it('takes the default box exactly when no measurer is handed over', () => {
    expect(sizeOfLabel('Box')).toEqual({ h: 100, w: 160 });
    expect(sizeOfLabel('Averylongnodenamewithmanycharacters')).toEqual({
      h: LAYOUT_NODE.h,
      w: LAYOUT_NODE.w,
    });
    expect(sizeOfLabel('')).toEqual({ h: LAYOUT_NODE.h, w: LAYOUT_NODE.w });
  });

  it('keeps the default box for a label the measurer finds short', () => {
    expect(sizeOfLabel('Hi', fake)).toEqual({ h: 100, w: 160 });
    expect(sizeOfLabel('', fake)).toEqual({ h: 100, w: 160 });
  });

  it('widens to the measured width plus the widening', () => {
    // Twenty characters at ten units each: 200 measured, 232 with widening.
    expect(sizeOfLabel('a'.repeat(20), fake)).toEqual({ h: 100, w: 232 });
  });

  it('caps the width at the widest label box', () => {
    expect(sizeOfLabel('a'.repeat(100), fake)).toEqual({ h: 100, w: 360 });
  });

  it('measures the widest hard-broken line, not the whole label', () => {
    // The second line measures 300, so the box is 332 wide however short
    // the first line is.
    expect(sizeOfLabel(`aaaa\n${'a'.repeat(30)}`, fake)).toEqual({
      h: 100,
      w: 332,
    });
  });

  it('honours a narrower clamp and widening when a family asks for its own', () => {
    // The fake counts ten a character, so 'Hi' measures 20, plus the asked
    // 24, clamped up to the asked 80 floor; a long label caps at 240.
    expect(
      sizeOfLabel('Hi', fake, { maxW: 240, minW: 80, widening: 24 }).w
    ).toBe(80);
    expect(
      sizeOfLabel('a'.repeat(30), fake, { maxW: 240, minW: 80, widening: 24 }).w
    ).toBe(240);
  });

  it('measures at the asked size, so a larger font-size earns a wider box', () => {
    /** A measurer whose width scales with the run's size, as a real one does. */
    const scaling: Measurer = (run) => run.text.length * run.size * 0.5;

    // Twenty characters: 160 at the default 16, 280 at 28, each plus widening.
    expect(sizeOfLabel('a'.repeat(20), scaling).w).toBe(192);
    expect(sizeOfLabel('a'.repeat(20), scaling, { size: 28 }).w).toBe(312);
  });

  it('grows taller by the lines the paint wrap needs at the capped width', () => {
    // Twenty ten-character words: at width 360 less its padding each line
    // holds three words, so the label wraps to seven lines and the box is
    // seven lines of 16 at 1.3 plus both paddings, rounded.
    const label = Array.from({ length: 20 }, () => 'a'.repeat(10)).join(' ');

    expect(sizeOfLabel(label, fake)).toEqual({ h: 162, w: 360 });
  });
});
