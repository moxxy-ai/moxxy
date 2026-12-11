import { describe, expect, it } from 'vitest';
import { providerLabel } from './provider-label';

describe('providerLabel', () => {
  it('names a service people know by its vendor name', () => {
    expect(providerLabel('ai-gateway')).toBe('Vercel AI Gateway');
    expect(providerLabel('openai')).toBe('OpenAI');
  });

  it('keeps any other provider id as it is', () => {
    expect(providerLabel('local')).toBe('local');
  });
});
