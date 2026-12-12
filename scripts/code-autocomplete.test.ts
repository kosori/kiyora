import { describe, expect, it } from 'vitest';
import { suggestionsFor } from '../apps/web/components/editor/code-autocomplete';

/** The first suggestion's inserted text, failing the test when there is none. */
const firstInsert = (value: string, caret: number, names: string[] = []) => {
  const result = suggestionsFor(value, caret, names);
  if (result === null) {
    throw new Error(`no suggestions for ${value} at ${caret}`);
  }

  return result;
};

describe('code autocomplete', () => {
  it('completes a header word to its family', () => {
    const result = firstInsert('seq', 3);

    expect(result.items[0]?.insert).toBe('sequence');
    expect(result.replaceFrom).toBe(0);
  });

  it('completes an attribute key, inserting its colon', () => {
    const result = firstInsert('Box [co', 7);

    expect(result.items[0]?.insert).toBe('color: ');
    expect('Box [co'.slice(0, result.replaceFrom)).toBe('Box [');
  });

  it('completes an attribute value by its key', () => {
    const value = 'Box [shape: el';
    const result = firstInsert(value, value.length);

    expect(result.items.map((item) => item.insert)).toEqual(['ellipse']);
  });

  it('offers no completion for a free-text attribute', () => {
    const value = 'Box [label: hi';

    expect(suggestionsFor(value, value.length, [])).toBeNull();
  });

  it('completes a direction value', () => {
    const value = 'direction do';
    const result = firstInsert(value, value.length);

    expect(result.items[0]?.insert).toBe('down');
  });

  it('completes a connector token prefix', () => {
    const value = 'A -';
    const result = firstInsert(value, value.length);

    expect(result.items.map((item) => item.insert)).toContain('->');
    expect(result.replaceFrom).toBe(2);
  });

  it('completes a node name, excluding the caret token itself', () => {
    const value = 'Cache -> Da';
    const result = firstInsert(value, value.length, [
      'Cache',
      'Database',
      'Da',
    ]);

    expect(result.items.map((item) => item.label)).toEqual(['Database']);
  });
});
