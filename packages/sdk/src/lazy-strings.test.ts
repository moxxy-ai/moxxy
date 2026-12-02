import { describe, expect, it } from 'vitest';
import { toolResultBytes } from './elision-state.js';
import { jsonLength, LAZY_STRING_LENGTHS } from './lazy-strings.js';

/** An object like a restored picture: `base64` read on demand, its length told up front. */
function heldOnDemand(base64: string, rest: Record<string, unknown> = {}): Record<string, unknown> {
  const holder: Record<string, unknown> = { mediaType: 'image/png' };
  Object.defineProperty(holder, 'base64', {
    enumerable: true,
    get: () => {
      throw new Error('sizing read the picture');
    },
  });
  Object.assign(holder, rest);
  Object.defineProperty(holder, LAZY_STRING_LENGTHS, { value: { base64: base64.length } });
  return holder;
}

describe('jsonLength', () => {
  it('is the length of the JSON, for any value', () => {
    for (const value of ['text', 42, null, undefined, { a: [1, 'two', { three: true }] }, [], 'ż "quoted"\n']) {
      expect(jsonLength(value)).toBe(JSON.stringify(value ?? '').length);
    }
  });

  it('sizes a picture held on demand, and the ones beside it, without reading them', () => {
    const [main, more] = ['QUJD'.repeat(5000), 'REVG'.repeat(3000)];
    const output = heldOnDemand(main, { forModel: 'Two screenshots', moreImages: [heldOnDemand(more), { mediaType: 'image/png', base64: 'AAAA' }] });
    const plain = {
      mediaType: 'image/png',
      base64: main,
      forModel: 'Two screenshots',
      moreImages: [{ mediaType: 'image/png', base64: more }, { mediaType: 'image/png', base64: 'AAAA' }],
    };

    expect(jsonLength(output)).toBe(JSON.stringify(plain).length);
    expect(toolResultBytes(output)).toBe(JSON.stringify(plain).length);
  });
});
